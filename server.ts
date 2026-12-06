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
  projectStateForPlayer,
  startMatch,
  submitPlayerAction,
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

async function startServer() {
  const app = express();
  app.use(express.json());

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

        const room = rooms.get(roomCode);
        if (!room) {
          safeSend(ws, {
            type: 'ERROR',
            payload: {message: `Stanza ${roomCode} non trovata. Verifica il codice condiviso.`},
          });
          return;
        }

        const joinRes = addHumanPlayer(room.state, playerId, playerName);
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
        room.state.phase = 'LOBBY';
        room.state.round = 0;
        room.state.winner = null;
        room.state.winReason = null;
        room.state.updatedAt = Date.now();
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
        room.clients.delete(client);
        actor.connected = false;
        client.roomCode = null;
        broadcastRoomState(room);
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
