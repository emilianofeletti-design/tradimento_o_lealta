import mqtt, {type MqttClient} from 'mqtt';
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
} from '../engine/gameMaster.ts';
import type {
  ClientGameView,
  FireChoice,
  MatchTactics,
  MissionStance,
  RoomGameState,
  TacticalIntent,
} from '../engine/types.ts';

const RELAY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
] as const;

const TOPIC_PREFIX = 'traditori_lealta_free_v1/rooms';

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

export interface RelaySessionHandle {
  sendCommand: (payload: Record<string, unknown>) => void;
  close: () => void;
}

function connectBrokerWithFallback(
  clientIdPrefix: string,
  onConnected: (client: MqttClient) => void,
  onStatus: (status: 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING') => void,
  onFatalError: (message: string) => void
): {cancel: () => void; getClient: () => MqttClient | null} {
  let activeClient: MqttClient | null = null;
  let cancelled = false;
  let settledInitial = false;
  let brokerIdx = 0;
  let attemptTimer: number | null = null;

  const clearAttemptTimer = () => {
    if (attemptTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(attemptTimer);
      attemptTimer = null;
    }
  };

  const tryNextBroker = () => {
    if (cancelled) return;
    clearAttemptTimer();

    if (activeClient) {
      try {
        activeClient.removeAllListeners();
        activeClient.end(true);
      } catch {
        // Ignore cleanup errors
      }
      activeClient = null;
    }

    if (brokerIdx >= RELAY_BROKERS.length) {
      onStatus('IDLE');
      onFatalError(
        'Impossibile raggiungere il server stanze gratuito. Verifica la connessione internet o prova "Passa il Telefono".'
      );
      return;
    }

    const url = RELAY_BROKERS[brokerIdx++];
    onStatus(settledInitial ? 'RECONNECTING' : 'CONNECTING');

    const client = mqtt.connect(url, {
      clientId: `${clientIdPrefix}_${Math.random().toString(36).slice(2, 10)}`,
      clean: true,
      keepalive: 25,
      connectTimeout: 5000,
      reconnectPeriod: settledInitial ? 3000 : 0,
    });
    activeClient = client;

    if (!settledInitial && typeof window !== 'undefined') {
      attemptTimer = window.setTimeout(() => {
        if (!settledInitial && !cancelled) {
          tryNextBroker();
        }
      }, 4800);
    }

    client.on('connect', () => {
      if (cancelled || activeClient !== client) {
        try {
          client.end(true);
        } catch {
          // Ignore
        }
        return;
      }
      clearAttemptTimer();
      settledInitial = true;
      onStatus('CONNECTED');
      onConnected(client);
    });

    client.on('reconnect', () => {
      if (!cancelled && settledInitial) {
        onStatus('RECONNECTING');
      }
    });

    client.on('offline', () => {
      if (!cancelled && settledInitial) {
        onStatus('RECONNECTING');
      }
    });

    client.on('error', () => {
      if (!settledInitial && !cancelled && activeClient === client) {
        tryNextBroker();
      }
    });
  };

  tryNextBroker();

  return {
    cancel: () => {
      cancelled = true;
      clearAttemptTimer();
      if (activeClient) {
        try {
          activeClient.removeAllListeners();
          activeClient.end(true);
        } catch {
          // Ignore
        }
        activeClient = null;
      }
    },
    getClient: () => activeClient,
  };
}

export function startRelayHostRoom(params: {
  playerId: string;
  playerName: string;
  avatarId?: string;
  tactics?: MatchTactics;
  onViewSync: (view: ClientGameView) => void;
  onPushNotify: (title: string, body: string) => void;
  onStatus: (status: 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING') => void;
  onError: (message: string) => void;
}): RelaySessionHandle {
  const roomCode = generateRoomCode();
  const state: RoomGameState = createInitialRoomState({
    roomCode,
    mode: 'MULTIPLAYER',
    hostId: params.playerId,
    hostName: params.playerName,
    hostAvatarId: params.avatarId,
    tactics: params.tactics,
  });

  const prefix = `${TOPIC_PREFIX}/${roomCode}`;
  const cmdTopic = `${prefix}/cmd`;
  const guestSecrets = new Map<string, string>();
  let currentClient: MqttClient | null = null;
  let closed = false;

  const broadcastAll = (pushNotification?: {
    title: string;
    body: string;
    onlyPlayerId?: string;
  }) => {
    if (closed) return;
    // Update local host UI immediately
    params.onViewSync(projectStateForPlayer(state, params.playerId));
    if (
      pushNotification &&
      (!pushNotification.onlyPlayerId || pushNotification.onlyPlayerId === params.playerId)
    ) {
      params.onPushNotify(pushNotification.title, pushNotification.body);
    }

    if (!currentClient || !currentClient.connected) return;
    for (const p of state.players) {
      if (p.isBot || p.hasLeft || p.id === params.playerId) continue;
      const secret = guestSecrets.get(p.id);
      if (!secret) continue;
      const view = projectStateForPlayer(state, p.id);
      currentClient.publish(
        `${prefix}/view/${p.id}/${secret}`,
        JSON.stringify({type: 'STATE_SYNC', payload: view}),
        {qos: 1, retain: false}
      );
      if (
        pushNotification &&
        (!pushNotification.onlyPlayerId || pushNotification.onlyPlayerId === p.id)
      ) {
        currentClient.publish(
          `${prefix}/push/${p.id}/${secret}`,
          JSON.stringify({
            type: 'TURN_PUSH',
            payload: {title: pushNotification.title, body: pushNotification.body},
          }),
          {qos: 1, retain: false}
        );
      }
    }
  };

  const handleHostCommand = (
    actorId: string,
    msg: Record<string, unknown>,
    secret?: string
  ) => {
    const type = String(msg.type || '');
    const isHostActor = actorId === params.playerId;

    if (type === 'JOIN_ROOM' && !isHostActor) {
      if (!secret) return;
      const guestName = String(msg.playerName || 'Ospite').trim();
      const guestAvatarId = typeof msg.avatarId === 'string' ? msg.avatarId.trim() : undefined;
      const joinRes = addHumanPlayer(state, actorId, guestName, guestAvatarId);
      if (!joinRes.ok) {
        if (currentClient?.connected) {
          currentClient.publish(
            `${prefix}/err/${actorId}/${secret}`,
            JSON.stringify({
              type: 'ERROR',
              payload: {message: joinRes.error || 'Accesso negato.'},
            }),
            {qos: 1, retain: false}
          );
        }
        return;
      }
      guestSecrets.set(actorId, secret);
      broadcastAll();
      return;
    }

    // Validate guest secret on non-host commands
    if (!isHostActor) {
      if (!secret || guestSecrets.get(actorId) !== secret) return;
    }

    const actor = state.players.find((p) => p.id === actorId);
    if (!actor) return;
    actor.connected = true;

    if (type === 'UPDATE_AVATAR') {
      const avatarId = typeof msg.avatarId === 'string' ? msg.avatarId.trim() : '';
      if (avatarId === 'RESHUFFLE_BOTS' && !actor.isHost) return;
      updatePlayerAvatar(state, actorId, avatarId);
      broadcastAll();
      return;
    }

    if (type === 'UPDATE_TACTICS') {
      if (!actor.isHost) return;
      updateRoomTactics(state, (msg.tactics || {}) as Partial<MatchTactics>);
      broadcastAll();
      return;
    }

    if (type === 'START_MATCH') {
      if (!actor.isHost) return;
      const startRes = startMatch(state);
      if (!startRes.ok) {
        params.onError(startRes.error || 'Impossibile avviare la partita.');
        return;
      }
      broadcastAll(PHASE_NOTIFICATION_COPY.ROLE_REVEAL);
      return;
    }

    if (type === 'RESTART_TO_LOBBY') {
      if (!actor.isHost) return;
      resetRoomToLobby(state);
      broadcastAll();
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

      const result = submitPlayerAction(state, actorId, action);
      const notif =
        result.advanced && result.phaseChangedTo
          ? PHASE_NOTIFICATION_COPY[result.phaseChangedTo]
          : undefined;
      broadcastAll(notif);
      return;
    }

    if (type === 'SEND_WHISPER') {
      const receiverId = String(msg.receiverId || '').trim();
      const text = String(msg.text || '').trim();
      const res = handleWhisperSubmission(state, actorId, receiverId, text);
      if (res) {
        for (const ev of res.eavesdrops) {
          broadcastAll({
            title: 'Hai origliato un sussurro!',
            body: `Hai colto un frammento tra ${ev.speakerName} e ${ev.listenerName}.`,
            onlyPlayerId: ev.interceptedBy,
          });
        }
        broadcastAll();
      }
      return;
    }

    if (type === 'CHAT_MESSAGE') {
      const text = String(msg.text || '');
      const channel = msg.channel === 'TRAITORS' ? 'TRAITORS' : 'PUBLIC';
      const tactical = msg.tactical as {intent: TacticalIntent; targetId: string} | undefined;
      const created = handleChatSubmission(state, actorId, text, channel, tactical);
      if (created) {
        const targetNotif =
          tactical?.intent === 'ACCUSE'
            ? {
                title: 'Sei stato accusato!',
                body: `${actor.name} ha lanciato un'accusa contro di te alla Tavola Rotonda.`,
                onlyPlayerId: tactical.targetId,
              }
            : undefined;
        broadcastAll(targetNotif);
      }
      return;
    }

    if (type === 'LEAVE_ROOM' && !isHostActor) {
      const leaveRes = leaveRoomPlayer(state, actorId);
      guestSecrets.delete(actorId);
      const notif =
        leaveRes.advanced && leaveRes.phaseChangedTo
          ? PHASE_NOTIFICATION_COPY[leaveRes.phaseChangedTo]
          : undefined;
      broadcastAll(notif);
    }
  };

  // Phase countdown watcher on Host browser
  const timerId =
    typeof window !== 'undefined'
      ? window.setInterval(() => {
          if (closed) return;
          if (
            state.phaseEndsAt &&
            Date.now() >= state.phaseEndsAt &&
            state.phase !== 'LOBBY' &&
            state.phase !== 'GAME_OVER'
          ) {
            const prev = state.phase;
            forceAdvancePhase(state);
            if (state.phase !== prev) {
              broadcastAll(PHASE_NOTIFICATION_COPY[state.phase]);
            }
          }
        }, 1500)
      : null;

  const connector = connectBrokerWithFallback(
    `tol_h_${roomCode}`,
    (client) => {
      currentClient = client;
      client.subscribe(cmdTopic, {qos: 1}, (err) => {
        if (!err && !closed) {
          broadcastAll();
        }
      });
      client.on('message', (topic, raw) => {
        if (closed || topic !== cmdTopic) return;
        try {
          const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
          const actorId = String(parsed.playerId || '').trim();
          const secret =
            typeof parsed.clientSecret === 'string' ? parsed.clientSecret.trim() : undefined;
          if (!actorId) return;
          handleHostCommand(actorId, parsed, secret);
        } catch {
          // Ignore malformed JSON frames
        }
      });
    },
    params.onStatus,
    (msg) => {
      if (!closed) params.onError(msg);
    }
  );

  return {
    sendCommand: (payload) => {
      if (closed) return;
      handleHostCommand(params.playerId, payload);
    },
    close: () => {
      closed = true;
      if (timerId !== null && typeof window !== 'undefined') {
        window.clearInterval(timerId);
      }
      connector.cancel();
    },
  };
}

export function joinRelayGuestRoom(params: {
  roomCode: string;
  playerId: string;
  playerName: string;
  avatarId?: string;
  onViewSync: (view: ClientGameView) => void;
  onPushNotify: (title: string, body: string) => void;
  onStatus: (status: 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING') => void;
  onError: (message: string) => void;
}): RelaySessionHandle {
  const cleanCode = params.roomCode.toUpperCase().trim();
  const prefix = `${TOPIC_PREFIX}/${cleanCode}`;
  const cmdTopic = `${prefix}/cmd`;
  const clientSecret = `${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  const viewTopic = `${prefix}/view/${params.playerId}/${clientSecret}`;
  const errTopic = `${prefix}/err/${params.playerId}/${clientSecret}`;
  const pushTopic = `${prefix}/push/${params.playerId}/${clientSecret}`;

  let currentClient: MqttClient | null = null;
  let closed = false;
  let hasSynced = false;

  const joinTimeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => {
          if (!closed && !hasSynced) {
            closed = true;
            connector.cancel();
            params.onStatus('IDLE');
            params.onError(
              `Stanza ${cleanCode} non trovata o host non online. Controlla il codice stanza.`
            );
          }
        }, 8500)
      : null;

  const clearJoinTimeout = () => {
    if (joinTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(joinTimeoutId);
    }
  };

  const connector = connectBrokerWithFallback(
    `tol_g_${cleanCode}`,
    (client) => {
      currentClient = client;
      client.subscribe([viewTopic, errTopic, pushTopic], {qos: 1}, (err) => {
        if (err || closed) return;
        client.publish(
          cmdTopic,
          JSON.stringify({
            type: 'JOIN_ROOM',
            roomCode: cleanCode,
            playerId: params.playerId,
            playerName: params.playerName,
            avatarId: params.avatarId,
            clientSecret,
          }),
          {qos: 1, retain: false}
        );
      });

      client.on('message', (topic, raw) => {
        if (closed) return;
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            payload?: Record<string, unknown>;
          };
          if (topic === viewTopic && msg.type === 'STATE_SYNC' && msg.payload) {
            hasSynced = true;
            clearJoinTimeout();
            params.onViewSync(msg.payload as unknown as ClientGameView);
          } else if (topic === pushTopic && msg.type === 'TURN_PUSH' && msg.payload) {
            params.onPushNotify(String(msg.payload.title || ''), String(msg.payload.body || ''));
          } else if (topic === errTopic && msg.type === 'ERROR' && msg.payload?.message) {
            clearJoinTimeout();
            params.onError(String(msg.payload.message));
            if (!hasSynced) {
              closed = true;
              params.onStatus('IDLE');
              connector.cancel();
            }
          }
        } catch {
          // Ignore malformed JSON frames
        }
      });
    },
    params.onStatus,
    (msg) => {
      clearJoinTimeout();
      if (!closed) {
        closed = true;
        params.onError(msg);
      }
    }
  );

  return {
    sendCommand: (payload) => {
      if (closed || !currentClient || !currentClient.connected) return;
      currentClient.publish(
        cmdTopic,
        JSON.stringify({
          ...payload,
          playerId: params.playerId,
          clientSecret,
        }),
        {qos: 1, retain: false}
      );
    },
    close: () => {
      if (!closed && currentClient?.connected) {
        try {
          currentClient.publish(
            cmdTopic,
            JSON.stringify({
              type: 'LEAVE_ROOM',
              playerId: params.playerId,
              clientSecret,
            }),
            {qos: 1, retain: false}
          );
        } catch {
          // Ignore
        }
      }
      closed = true;
      clearJoinTimeout();
      connector.cancel();
    },
  };
}
