import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import express from 'express';
import {WebSocket, WebSocketServer} from 'ws';
import {
  addHumanPlayer,
  createInitialRoomState,
  forceAdvancePhase,
  generateRoomCode,
  handleChatSubmission,
  handleWhisperSubmission,
  leaveRoomPlayer,
  projectStateForPlayer,
  resetRoomToLobby,
  startMatch,
  submitPlayerAction,
  updatePlayerAvatar,
  updateRoomTactics,
} from './src/engine/gameMaster.ts';
import type {
  FireChoice,
  MatchTactics,
  MissionStance,
  RoomGameState,
  TacticalIntent,
} from './src/engine/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientSocket {
  ws: WebSocket;
  roomCode: string | null;
  playerId: string | null;
}

interface RoomRecord {
  state: RoomGameState;
  clients: Set<ClientSocket>;
  createdAt: number;
}

const rooms = new Map<string, RoomRecord>();

const PHASE_NOTIFICATION_COPY: Record<string, {title: string; body: string}> = {
  ROLE_REVEAL: {
    title: 'Ruoli Assegnati',
    body: 'Tocca il tuo schermo in segreto per scoprire se sei Leale o Traditore.',
  },
  MISSION: {
    title: 'Nuova Prova del Tesoro',
    body: 'Scegli in segreto se contribuire, cercare lo Scudo o sabotare.',
  },
  MINI_GAME: {
    title: "Sfida d'Abilità del Castello",
    body: 'Risolvi il rompicapo per ottenere lo Scudo o evitare il malus.',
  },
  ROUND_TABLE: {
    title: 'Tavola Rotonda Aperta',
    body: 'Discuti in chat le eliminazioni e prepara il tuo voto.',
  },
  BANISHMENT_VOTE: {
    title: 'È il momento del Voto',
    body: 'Scrivi in segreto sulla lavagna chi vuoi mandare in esilio.',
  },
  BANISHMENT_REVEAL: {
    title: 'Verdetto della Tavola',
    body: 'I voti sono stati svelati. Scopri chi lascia il Castello.',
  },
  NIGHT_CONCLAVE: {
    title: 'Notte al Castello',
    body: 'Completa in segreto la tua azione notturna sul telefono.',
  },
  BREAKFAST_REVEAL: {
    title: 'Colazione al Castello',
    body: 'Scopri chi è sopravvissuto alla notte.',
  },
  FIRE_OF_TRUTH: {
    title: 'Fuoco della Verità',
    body: 'Decisione finale: fermare il gioco o esiliare ancora?',
  },
  GAME_OVER: {
    title: 'Partita Conclusa',
    body: 'Tutte le identità sono state svelate.',
  },
};

function safeSend(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoomState(
  room: RoomRecord,
  pushNotification?: {title: string; body: string; onlyPlayerId?: string}
) {
  for (const client of room.clients) {
    if (!client.playerId) continue;
    const view = projectStateForPlayer(room.state, client.playerId);
    safeSend(client.ws, {type: 'STATE_SYNC', payload: view});
    if (
      pushNotification &&
      (!pushNotification.onlyPlayerId || pushNotification.onlyPlayerId === client.playerId)
    ) {
      safeSend(client.ws, {
        type: 'TURN_PUSH',
        payload: {title: pushNotification.title, body: pushNotification.body},
      });
    }
  }
}

function getUniqueCode(): string {
  for (let i = 0; i < 20; i++) {
    const code = generateRoomCode();
    if (!rooms.has(code)) return code;
  }
  return `${generateRoomCode().slice(0, 4)}${Date.now().toString(36).slice(-2).toUpperCase()}`;
}

const ALLOWED_FEEDBACK_CATEGORIES = new Set(['bug', 'suggestion', 'gameplay']);
const feedbackRateBuckets = new Map<string, number[]>();
const FEEDBACK_WINDOW_MS = 10 * 60 * 1000;
const FEEDBACK_MAX_PER_WINDOW = 8;
const MAX_FEEDBACK_FILE_BYTES = 5 * 1024 * 1024;

function isFeedbackRateLimited(ipKey: string, now: number): boolean {
  const recent = (feedbackRateBuckets.get(ipKey) || []).filter(
    (ts) => now - ts < FEEDBACK_WINDOW_MS
  );
  if (recent.length >= FEEDBACK_MAX_PER_WINDOW) {
    feedbackRateBuckets.set(ipKey, recent);
    return true;
  }
  recent.push(now);
  feedbackRateBuckets.set(ipKey, recent);
  if (feedbackRateBuckets.size > 500) {
    for (const [key, timestamps] of feedbackRateBuckets.entries()) {
      if (timestamps.every((ts) => now - ts >= FEEDBACK_WINDOW_MS)) {
        feedbackRateBuckets.delete(key);
      }
    }
  }
  return false;
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '32kb'}));

  app.get('/api/health', (_req, res) => {
    res.json({ok: true, activeRooms: rooms.size});
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({exists: false});
      return;
    }
    res.json({
      exists: true,
      roomCode: code,
      phase: room.state.phase,
      playerCount: room.state.players.filter((p) => !p.isBot).length,
      totalSeats: room.state.players.length,
    });
  });

  app.post('/api/feedback', async (req, res) => {
    const now = Date.now();
    const ipKey = String(req.socket.remoteAddress || 'unknown').slice(0, 64);
    if (isFeedbackRateLimited(ipKey, now)) {
      res.status(429).json({ok: false, error: 'Troppi invii ravvicinati. Riprova tra qualche minuto.'});
      return;
    }

    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    if (!body) {
      res.status(400).json({ok: false, error: 'Richiesta non valida.'});
      return;
    }

    const category = typeof body.category === 'string' ? body.category.trim() : '';
    if (!ALLOWED_FEEDBACK_CATEGORIES.has(category)) {
      res.status(400).json({ok: false, error: 'Categoria non valida.'});
      return;
    }

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (message.length < 5 || message.length > 2000) {
      res.status(400).json({ok: false, error: 'Il messaggio deve contenere tra 5 e 2000 caratteri.'});
      return;
    }

    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
    const nickname = typeof body.nickname === 'string' ? body.nickname.trim().slice(0, 40) : 'Anonimo';

    let safeDiagnostics: Record<string, string | number | boolean> | undefined;
    if (body.diagnostics && typeof body.diagnostics === 'object' && !Array.isArray(body.diagnostics)) {
      const d = body.diagnostics as Record<string, unknown>;
      safeDiagnostics = {};
      if (typeof d.phase === 'string') safeDiagnostics.phase = d.phase.slice(0, 40);
      if (typeof d.round === 'number' && Number.isFinite(d.round)) safeDiagnostics.round = Math.max(0, Math.min(99, Math.trunc(d.round)));
      if (typeof d.mode === 'string') safeDiagnostics.mode = d.mode.slice(0, 30);
      if (typeof d.playersCount === 'number' && Number.isFinite(d.playersCount)) {
        safeDiagnostics.playersCount = Math.max(0, Math.min(20, Math.trunc(d.playersCount)));
      }
      if (typeof d.viewport === 'string') safeDiagnostics.viewport = d.viewport.slice(0, 24);
      if (typeof d.standalonePwa === 'boolean') safeDiagnostics.standalonePwa = d.standalonePwa;
    }

    const entry = {
      id: `fb_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date(now).toISOString(),
      category,
      title,
      nickname: nickname || 'Anonimo',
      message,
      diagnostics: safeDiagnostics,
    };

    try {
      const dataDir = path.resolve(__dirname, 'data');
      const feedbackFile = path.resolve(dataDir, 'feedback.jsonl');
      if (!feedbackFile.startsWith(dataDir + path.sep)) {
        res.status(500).json({ok: false, error: 'Percorso di salvataggio non valido.'});
        return;
      }
      await fs.mkdir(dataDir, {recursive: true});
      let currentSize = 0;
      try {
        const stat = await fs.stat(feedbackFile);
        currentSize = stat.size;
      } catch {
        currentSize = 0;
      }
      if (currentSize < MAX_FEEDBACK_FILE_BYTES) {
        await fs.appendFile(feedbackFile, `${JSON.stringify(entry)}\n`, 'utf8');
      }
      res.status(201).json({ok: true, id: entry.id});
    } catch {
      res.status(500).json({ok: false, error: 'Impossibile salvare la segnalazione sul server.'});
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({noServer: true});

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      const url = new URL(req.url || '', `http://${req.headers.host || 'localhost'}`);
      pathname = url.pathname;
    } catch {
      pathname = (req.url || '').split('?')[0];
    }
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (ws) => {
    const client: ClientSocket = {ws, roomCode: null, playerId: null};

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        safeSend(ws, {type: 'ERROR', payload: {message: 'Messaggio non valido.'}});
        return;
      }

      const type = String(msg.type || '');

      if (type === 'PING') {
        safeSend(ws, {type: 'PONG'});
        return;
      }

      if (type === 'CREATE_ROOM') {
        const playerId = String(msg.playerId || '').trim();
        const playerName = String(msg.playerName || 'Host').trim();
        const avatarId = typeof msg.avatarId === 'string' ? msg.avatarId.trim() : undefined;
        const tactics = msg.tactics as MatchTactics | undefined;
        if (!playerId) {
          safeSend(ws, {type: 'ERROR', payload: {message: 'Identificativo giocatore mancante.'}});
          return;
        }
        const roomCode = getUniqueCode();
        const state = createInitialRoomState({
          roomCode,
          mode: 'MULTIPLAYER',
          hostId: playerId,
          hostName: playerName,
          hostAvatarId: avatarId,
          tactics,
        });
        const room: RoomRecord = {state, clients: new Set([client]), createdAt: Date.now()};
        rooms.set(roomCode, room);
        client.roomCode = roomCode;
        client.playerId = playerId;
        broadcastRoomState(room);
        return;
      }

      if (type === 'JOIN_ROOM') {
        const roomCode = String(msg.roomCode || '').toUpperCase().trim();
        const playerId = String(msg.playerId || '').trim();
        const playerName = String(msg.playerName || 'Giocatore').trim();
        const avatarId = typeof msg.avatarId === 'string' ? msg.avatarId.trim() : undefined;

        const room = rooms.get(roomCode);
        if (!room) {
          safeSend(ws, {
            type: 'ERROR',
            payload: {message: `Stanza ${roomCode} non trovata. Verifica il codice condiviso.`},
          });
          return;
        }

        const joinRes = addHumanPlayer(room.state, playerId, playerName, avatarId);
        if (!joinRes.ok) {
          safeSend(ws, {type: 'ERROR', payload: {message: joinRes.error || 'Accesso negato.'}});
          return;
        }

        // Remove any previous socket for the same playerId in this room
        for (const existing of room.clients) {
          if (existing.playerId === playerId && existing !== client) {
            room.clients.delete(existing);
          }
        }
        client.roomCode = roomCode;
        client.playerId = playerId;
        room.clients.add(client);
        broadcastRoomState(room);
        return;
      }

      if (!client.roomCode || !client.playerId) {
        safeSend(ws, {type: 'ERROR', payload: {message: 'Non sei connesso ad alcuna stanza.'}});
        return;
      }

      const room = rooms.get(client.roomCode);
      if (!room) {
        safeSend(ws, {type: 'ERROR', payload: {message: 'La stanza non esiste più.'}});
        return;
      }

      const actor = room.state.players.find((p) => p.id === client.playerId);
      if (!actor) return;

      if (type === 'UPDATE_AVATAR') {
        const avatarId = typeof msg.avatarId === 'string' ? msg.avatarId.trim() : '';
        if (avatarId === 'RESHUFFLE_BOTS' && !actor.isHost) return;
        updatePlayerAvatar(room.state, client.playerId, avatarId);
        broadcastRoomState(room);
        return;
      }

      if (type === 'UPDATE_TACTICS') {
        if (!actor.isHost) return;
        updateRoomTactics(room.state, (msg.tactics || {}) as Partial<MatchTactics>);
        broadcastRoomState(room);
        return;
      }

      if (type === 'START_MATCH') {
        if (!actor.isHost) return;
        const startRes = startMatch(room.state);
        if (!startRes.ok) {
          safeSend(ws, {type: 'ERROR', payload: {message: startRes.error || 'Impossibile avviare.'}});
          return;
        }
        broadcastRoomState(room, PHASE_NOTIFICATION_COPY.ROLE_REVEAL);
        return;
      }

      if (type === 'RESTART_TO_LOBBY') {
        if (!actor.isHost) return;
        resetRoomToLobby(room.state);
        broadcastRoomState(room);
        return;
      }

      if (type === 'PLAYER_ACTION') {
        const action = msg.action as
          | {type: 'CONFIRM_READY'}
          | {type: 'MISSION_STANCE'; stance: MissionStance}
          | {type: 'MINI_GAME_SUBMIT'; won: boolean; answer?: string}
          | {type: 'BANISHMENT_VOTE'; targetId: string}
          | {type: 'NIGHT_ACTION'; targetId: string; mode?: 'MURDER' | 'RECRUIT'}
          | {type: 'FIRE_CHOICE'; choice: FireChoice}
          | {type: 'FORCE_ADVANCE'};

        const result = submitPlayerAction(room.state, client.playerId, action);
        const notif =
          result.advanced && result.phaseChangedTo
            ? PHASE_NOTIFICATION_COPY[result.phaseChangedTo]
            : undefined;
        broadcastRoomState(room, notif);
        return;
      }

      if (type === 'SEND_WHISPER') {
        const receiverId = String(msg.receiverId || '').trim();
        const text = String(msg.text || '').trim();
        const res = handleWhisperSubmission(room.state, client.playerId, receiverId, text);
        if (res) {
          for (const ev of res.eavesdrops) {
            broadcastRoomState(room, {
              title: 'Hai origliato un sussurro!',
              body: `Hai colto un frammento tra ${ev.speakerName} e ${ev.listenerName}.`,
              onlyPlayerId: ev.interceptedBy,
            });
          }
          broadcastRoomState(room);
        }
        return;
      }

      if (type === 'CHAT_MESSAGE') {
        const text = String(msg.text || '');
        const channel = msg.channel === 'TRAITORS' ? 'TRAITORS' : 'PUBLIC';
        const tactical = msg.tactical as {intent: TacticalIntent; targetId: string} | undefined;

        const created = handleChatSubmission(room.state, client.playerId, text, channel, tactical);
        if (created) {
          const targetNotif =
            tactical?.intent === 'ACCUSE'
              ? {
                  title: 'Sei stato accusato!',
                  body: `${actor.name} ha lanciato un'accusa contro di te alla Tavola Rotonda.`,
                  onlyPlayerId: tactical.targetId,
                }
              : undefined;
          broadcastRoomState(room, targetNotif);
        }
        return;
      }

      if (type === 'LEAVE_ROOM') {
        const leaveRes = leaveRoomPlayer(room.state, client.playerId);
        const roomCode = client.roomCode;
        room.clients.delete(client);
        client.roomCode = null;
        client.playerId = null;
        if (
          room.clients.size === 0 &&
          room.state.players.every((p) => p.isBot || p.hasLeft)
        ) {
          rooms.delete(roomCode);
        } else {
          const notif =
            leaveRes.advanced && leaveRes.phaseChangedTo
              ? PHASE_NOTIFICATION_COPY[leaveRes.phaseChangedTo]
              : undefined;
          broadcastRoomState(room, notif);
        }
      }
    });

    ws.on('close', () => {
      if (client.roomCode && client.playerId) {
        const room = rooms.get(client.roomCode);
        if (room) {
          room.clients.delete(client);
          const p = room.state.players.find((pl) => pl.id === client.playerId);
          if (p) {
            p.connected = false;
            room.state.updatedAt = Date.now();
            broadcastRoomState(room);
          }
        }
      }
    });
  });

  // Periodic room timer checker & stale room cleanup
  setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (
        room.state.phaseEndsAt &&
        now >= room.state.phaseEndsAt &&
        room.state.phase !== 'LOBBY' &&
        room.state.phase !== 'GAME_OVER'
      ) {
        const prev = room.state.phase;
        forceAdvancePhase(room.state);
        if (room.state.phase !== prev) {
          broadcastRoomState(room, PHASE_NOTIFICATION_COPY[room.state.phase]);
        }
      }
      // Clean up abandoned rooms older than 6 hours with zero connected clients
      if (room.clients.size === 0 && now - room.state.updatedAt > 6 * 60 * 60 * 1000) {
        rooms.delete(code);
      }
    }
  }, 2000);

  app.use('/src/assets', express.static(path.resolve(__dirname, 'src/assets')));

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {server},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Traditori server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
