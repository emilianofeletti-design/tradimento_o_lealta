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

interface SseClient {
  res: express.Response;
  playerId: string;
}

interface RoomRecord {
  state: RoomGameState;
  clients: Set<ClientSocket>;
  sseClients: Set<SseClient>;
  pendingPushes: Map<string, Array<{title: string; body: string}>>;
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

function safeSseSend(res: express.Response, payload: unknown): boolean {
  if (res.writableEnded || res.destroyed) return false;
  try {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function broadcastRoomState(
  room: RoomRecord,
  pushNotification?: {title: string; body: string; onlyPlayerId?: string}
) {
  const deliveredPushTo = new Set<string>();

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
      deliveredPushTo.add(client.playerId);
    }
  }

  for (const sse of Array.from(room.sseClients)) {
    const view = projectStateForPlayer(room.state, sse.playerId);
    if (!safeSseSend(sse.res, {type: 'STATE_SYNC', payload: view})) {
      room.sseClients.delete(sse);
      continue;
    }
    if (
      pushNotification &&
      (!pushNotification.onlyPlayerId || pushNotification.onlyPlayerId === sse.playerId)
    ) {
      if (
        safeSseSend(sse.res, {
          type: 'TURN_PUSH',
          payload: {title: pushNotification.title, body: pushNotification.body},
        })
      ) {
        deliveredPushTo.add(sse.playerId);
      }
    }
  }

  // Queue push notifications for HTTP polling clients that do not currently have a WS/SSE stream open
  if (pushNotification) {
    for (const p of room.state.players) {
      if (p.isBot || p.hasLeft) continue;
      if (pushNotification.onlyPlayerId && pushNotification.onlyPlayerId !== p.id) continue;
      if (deliveredPushTo.has(p.id)) continue;
      const queue = room.pendingPushes.get(p.id) ?? [];
      queue.push({title: pushNotification.title, body: pushNotification.body});
      if (queue.length > 6) queue.shift();
      room.pendingPushes.set(p.id, queue);
    }
  }
}

function createRoomRecord(params: {
  playerId: string;
  playerName: string;
  avatarId?: string;
  tactics?: MatchTactics;
}): {roomCode: string; room: RoomRecord} {
  const roomCode = getUniqueCode();
  const state = createInitialRoomState({
    roomCode,
    mode: 'MULTIPLAYER',
    hostId: params.playerId,
    hostName: params.playerName,
    hostAvatarId: params.avatarId,
    tactics: params.tactics,
  });
  const room: RoomRecord = {
    state,
    clients: new Set(),
    sseClients: new Set(),
    pendingPushes: new Map(),
    createdAt: Date.now(),
  };
  rooms.set(roomCode, room);
  return {roomCode, room};
}

function executeRoomCommand(
  room: RoomRecord,
  roomCode: string,
  playerId: string,
  msg: Record<string, unknown>
): {ok: boolean; error?: string; left?: boolean} {
  const type = String(msg.type || '');
  const actor = room.state.players.find((p) => p.id === playerId);
  if (!actor) return {ok: false, error: 'Giocatore non presente nella stanza.'};

  actor.connected = true;

  if (type === 'UPDATE_AVATAR') {
    const avatarId = typeof msg.avatarId === 'string' ? msg.avatarId.trim() : '';
    if (avatarId === 'RESHUFFLE_BOTS' && !actor.isHost) return {ok: true};
    updatePlayerAvatar(room.state, playerId, avatarId);
    broadcastRoomState(room);
    return {ok: true};
  }

  if (type === 'UPDATE_TACTICS') {
    if (!actor.isHost) return {ok: true};
    updateRoomTactics(room.state, (msg.tactics || {}) as Partial<MatchTactics>);
    broadcastRoomState(room);
    return {ok: true};
  }

  if (type === 'START_MATCH') {
    if (!actor.isHost) return {ok: false, error: 'Solo l’host può avviare la partita.'};
    const startRes = startMatch(room.state);
    if (!startRes.ok) {
      return {ok: false, error: startRes.error || 'Impossibile avviare.'};
    }
    broadcastRoomState(room, PHASE_NOTIFICATION_COPY.ROLE_REVEAL);
    return {ok: true};
  }

  if (type === 'RESTART_TO_LOBBY') {
    if (!actor.isHost) return {ok: true};
    resetRoomToLobby(room.state);
    broadcastRoomState(room);
    return {ok: true};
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

    const result = submitPlayerAction(room.state, playerId, action);
    const notif =
      result.advanced && result.phaseChangedTo
        ? PHASE_NOTIFICATION_COPY[result.phaseChangedTo]
        : undefined;
    broadcastRoomState(room, notif);
    return {ok: true};
  }

  if (type === 'SEND_WHISPER') {
    const receiverId = String(msg.receiverId || '').trim();
    const text = String(msg.text || '').trim();
    const res = handleWhisperSubmission(room.state, playerId, receiverId, text);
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
    return {ok: true};
  }

  if (type === 'CHAT_MESSAGE') {
    const text = String(msg.text || '');
    const channel = msg.channel === 'TRAITORS' ? 'TRAITORS' : 'PUBLIC';
    const tactical = msg.tactical as {intent: TacticalIntent; targetId: string} | undefined;

    const created = handleChatSubmission(room.state, playerId, text, channel, tactical);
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
    return {ok: true};
  }

  if (type === 'LEAVE_ROOM') {
    const leaveRes = leaveRoomPlayer(room.state, playerId);
    for (const sse of Array.from(room.sseClients)) {
      if (sse.playerId === playerId) {
        room.sseClients.delete(sse);
        try {
          sse.res.end();
        } catch {
          // Ignore already closed stream
        }
      }
    }
    room.pendingPushes.delete(playerId);

    if (
      room.clients.size === 0 &&
      room.sseClients.size === 0 &&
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
    return {ok: true, left: true};
  }

  return {ok: false, error: 'Comando non riconosciuto.'};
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
      playerCount: room.state.players.filter((p) => !p.isBot && !p.hasLeft).length,
      totalSeats: room.state.players.length,
    });
  });

  // Authoritative HTTP + SSE Multiplayer Transport (automatic fallback when WebSockets are blocked by proxies/networks)
  app.post('/api/mp/create', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const playerId = String(body.playerId || '').trim();
    const playerName = String(body.playerName || 'Host').trim();
    const avatarId = typeof body.avatarId === 'string' ? body.avatarId.trim() : undefined;
    const tactics = body.tactics as MatchTactics | undefined;
    if (!playerId) {
      res.status(400).json({ok: false, error: 'Identificativo giocatore mancante.'});
      return;
    }
    const {roomCode, room} = createRoomRecord({playerId, playerName, avatarId, tactics});
    res.status(201).json({
      ok: true,
      roomCode,
      view: projectStateForPlayer(room.state, playerId),
    });
  });

  app.post('/api/mp/join', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const roomCode = String(body.roomCode || '').toUpperCase().trim();
    const playerId = String(body.playerId || '').trim();
    const playerName = String(body.playerName || 'Giocatore').trim();
    const avatarId = typeof body.avatarId === 'string' ? body.avatarId.trim() : undefined;

    if (!playerId || !roomCode) {
      res.status(400).json({ok: false, error: 'Codice stanza o identificativo mancante.'});
      return;
    }

    const room = rooms.get(roomCode);
    if (!room) {
      res.status(404).json({
        ok: false,
        error: `Stanza ${roomCode} non trovata. Verifica il codice condiviso.`,
      });
      return;
    }

    const joinRes = addHumanPlayer(room.state, playerId, playerName, avatarId);
    if (!joinRes.ok) {
      res.status(403).json({ok: false, error: joinRes.error || 'Accesso negato.'});
      return;
    }

    broadcastRoomState(room);
    res.json({
      ok: true,
      roomCode,
      view: projectStateForPlayer(room.state, playerId),
    });
  });

  app.post('/api/mp/command', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const roomCode = String(body.roomCode || '').toUpperCase().trim();
    const playerId = String(body.playerId || '').trim();
    const room = rooms.get(roomCode);
    if (!room) {
      res.status(404).json({ok: false, error: 'La stanza non esiste più.'});
      return;
    }

    const result = executeRoomCommand(room, roomCode, playerId, body);
    if (!result.ok) {
      res.status(400).json({ok: false, error: result.error || 'Operazione non riuscita.'});
      return;
    }
    if (result.left) {
      res.json({ok: true, left: true});
      return;
    }

    const pushes = room.pendingPushes.get(playerId) ?? [];
    room.pendingPushes.delete(playerId);
    res.json({
      ok: true,
      view: projectStateForPlayer(room.state, playerId),
      pushes,
    });
  });

  app.get('/api/mp/state/:code/:playerId', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().trim();
    const playerId = String(req.params.playerId || '').trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ok: false, error: 'La stanza non esiste più.'});
      return;
    }
    const player = room.state.players.find((p) => p.id === playerId);
    if (!player) {
      res.status(404).json({ok: false, error: 'Giocatore non trovato nella stanza.'});
      return;
    }
    player.connected = true;
    const pushes = room.pendingPushes.get(playerId) ?? [];
    room.pendingPushes.delete(playerId);
    res.json({
      ok: true,
      view: projectStateForPlayer(room.state, playerId),
      pushes,
    });
  });

  app.get('/api/mp/stream/:code/:playerId', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().trim();
    const playerId = String(req.params.playerId || '').trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ok: false, error: 'La stanza non esiste più.'});
      return;
    }
    const player = room.state.players.find((p) => p.id === playerId);
    if (!player) {
      res.status(404).json({ok: false, error: 'Giocatore non trovato nella stanza.'});
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    // Replace any stale SSE stream for the same playerId
    for (const existing of Array.from(room.sseClients)) {
      if (existing.playerId === playerId) {
        room.sseClients.delete(existing);
        try {
          existing.res.end();
        } catch {
          // Ignore
        }
      }
    }

    const sseClient: SseClient = {res, playerId};
    room.sseClients.add(sseClient);
    player.connected = true;

    safeSseSend(res, {type: 'STATE_SYNC', payload: projectStateForPlayer(room.state, playerId)});
    const queued = room.pendingPushes.get(playerId) ?? [];
    room.pendingPushes.delete(playerId);
    for (const push of queued) {
      safeSseSend(res, {type: 'TURN_PUSH', payload: push});
    }

    const keepAlive = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(keepAlive);
        room.sseClients.delete(sseClient);
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        room.sseClients.delete(sseClient);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      room.sseClients.delete(sseClient);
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
    if (pathname === '/ws' || pathname.endsWith('/ws')) {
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
        const {roomCode, room} = createRoomRecord({playerId, playerName, avatarId, tactics});
        room.clients.add(client);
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

      if (type === 'LEAVE_ROOM') {
        const roomCode = client.roomCode;
        const playerId = client.playerId;
        room.clients.delete(client);
        client.roomCode = null;
        client.playerId = null;
        executeRoomCommand(room, roomCode, playerId, msg);
        return;
      }

      const cmdRes = executeRoomCommand(room, client.roomCode, client.playerId, msg);
      if (!cmdRes.ok && cmdRes.error) {
        safeSend(ws, {type: 'ERROR', payload: {message: cmdRes.error}});
      }
    });

    ws.on('close', () => {
      if (client.roomCode && client.playerId) {
        const room = rooms.get(client.roomCode);
        if (room) {
          room.clients.delete(client);
          const stillConnected =
            Array.from(room.clients).some((c) => c.playerId === client.playerId) ||
            Array.from(room.sseClients).some((s) => s.playerId === client.playerId);
          const p = room.state.players.find((pl) => pl.id === client.playerId);
          if (p && !stillConnected) {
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
      if (
        room.clients.size === 0 &&
        room.sseClients.size === 0 &&
        now - room.state.updatedAt > 6 * 60 * 60 * 1000
      ) {
        rooms.delete(code);
      }
    }
  }, 2000);

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ok: false, error: 'Endpoint API non trovato.'});
  });

  app.use('/src/assets', express.static(path.resolve(__dirname, 'src/assets')));

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {server},
        hmr: process.env.DISABLE_HMR === 'true' ? false : {server},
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
