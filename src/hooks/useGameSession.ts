import {useCallback, useEffect, useRef, useState} from 'react';
import {onAuthStateChanged, type User} from 'firebase/auth';
import type {Unsubscribe} from 'firebase/firestore';
import {getAvatarById, getRandomAvatarId} from '../engine/avatars.ts';
import {
  createInitialRoomState,
  handleChatSubmission,
  handleWhisperSubmission,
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
  GamePhase,
  MatchTactics,
  MissionStance,
  Role,
  RoomGameState,
  TacticalIntent,
} from '../engine/types.ts';
import {
  FIREBASE_PROJECT_ID,
  auth,
  isCloudConfigured,
  signInWithGooglePopup,
  signOutFirebase,
} from '../firebase.ts';
import {
  createCloudRoom,
  joinCloudRoom,
  mutateCloudRoom,
  subscribeCloudRoom,
  type CloudCommand,
} from '../services/cloudMultiplayer.ts';

const PLAYER_ID_KEY = 'traditori_player_id';
const PLAYER_NAME_KEY = 'traditori_player_name';
const PLAYER_AVATAR_KEY = 'traditori_player_avatar_id';
const SOLO_SAVE_KEY = 'traditori_solo_offline_save_v1';

function getOrCreatePlayerId(): string {
  if (typeof window === 'undefined') return 'plr_local';
  const existing = localStorage.getItem(PLAYER_ID_KEY);
  if (existing) return existing;
  const created = `plr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  localStorage.setItem(PLAYER_ID_KEY, created);
  return created;
}

const LOCAL_PHASE_PUSH: Record<
  string,
  {title: string; body: string; tone?: 'gold' | 'danger' | 'emerald'}
> = {
  ROLE_REVEAL: {
    title: 'Ruolo Assegnato',
    body: 'Scopri in segreto la tua fazione sul dispositivo.',
    tone: 'gold',
  },
  MISSION: {
    title: 'Prova del Tesoro',
    body: 'Scegli la tua mossa tattica per il montepremi o lo Scudo.',
    tone: 'gold',
  },
  MINI_GAME: {
    title: "Sfida d'Abilità del Castello",
    body: 'Risolvi il rompicapo per ottenere lo Scudo o evitare il malus.',
    tone: 'gold',
  },
  ROUND_TABLE: {
    title: 'Tavola Rotonda',
    body: 'I PNG hanno espresso i loro sospetti. Discuti e reagisci.',
    tone: 'gold',
  },
  BANISHMENT_VOTE: {
    title: 'Votazione di Esilio',
    body: 'Esprimi il tuo voto segreto sulla lavagna.',
    tone: 'danger',
  },
  BANISHMENT_REVEAL: {
    title: 'Verdetto dell’Esilio',
    body: 'I voti del tavolo sono stati svelati.',
    tone: 'gold',
  },
  NIGHT_CONCLAVE: {
    title: 'Notte al Castello',
    body: 'Completa la tua mossa notturna in segreto.',
    tone: 'danger',
  },
  BREAKFAST_REVEAL: {
    title: 'Colazione al Castello',
    body: 'Scopri l’esito della notte.',
    tone: 'gold',
  },
  FIRE_OF_TRUTH: {
    title: 'Fuoco della Verità',
    body: 'Decidi se fermare il gioco o continuare ad esiliare.',
    tone: 'gold',
  },
  GAME_OVER: {
    title: 'Partita Conclusa',
    body: 'Tutte le identità sono state svelate.',
    tone: 'emerald',
  },
};

function buildWsUrl(): string {
  const url = new URL('./ws', window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

function buildApiUrl(subPath: string): string {
  return new URL(`./api/mp/${subPath}`, window.location.href).toString();
}

function buildHealthUrl(): string {
  return new URL('./api/health', window.location.href).toString();
}

function formatCloudAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as {code?: unknown}).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (code.includes('unauthorized-domain') || msg.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'questo dominio';
    return `Dominio ${host} non ancora autorizzato in Firebase Auth. Aggiungi "${host}" in Firebase Console → Authentication → Settings → Authorized domains (progetto ${FIREBASE_PROJECT_ID}).`;
  }
  if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
    return 'Accesso Google annullato. Accedi con Google per usare le stanze multiplayer cloud.';
  }
  if (code.includes('popup-blocked')) {
    return 'Il browser ha bloccato la finestra di accesso Google. Consenti i popup per questo sito e riprova.';
  }
  if (msg.toLowerCase().includes('quota exceeded')) {
    return 'Limite giornaliero gratuito del database cloud raggiunto. Si azzererà domani o puoi giocare subito in Modalità Singolo Offline.';
  }
  if (msg.toLowerCase().includes('configurazione firebase cloud mancante')) {
    return msg;
  }
  return 'Impossibile completare l’accesso al multiplayer cloud. Riprova o usa la Modalità Singolo Offline.';
}

export function useGameSession(
  onPushNotify: (title: string, body: string, tone?: 'gold' | 'danger' | 'emerald' | 'neutral') => void
) {
  const [playerId] = useState<string>(() => getOrCreatePlayerId());
  const [playerName, setPlayerNameState] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(PLAYER_NAME_KEY) || '';
  });
  const [playerAvatarId, setPlayerAvatarIdState] = useState<string>(() => {
    if (typeof window === 'undefined') return 'av_01';
    const saved = localStorage.getItem(PLAYER_AVATAR_KEY);
    if (saved && getAvatarById(saved)) return saved;
    const initial = getRandomAvatarId();
    localStorage.setItem(PLAYER_AVATAR_KEY, initial);
    return initial;
  });
  const [view, setView] = useState<ClientGameView | null>(null);
  const [wsStatus, setWsStatus] = useState<'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING'>(
    'IDLE'
  );
  const [error, setError] = useState<string | null>(null);
  const [hasSavedSolo, setHasSavedSolo] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(localStorage.getItem(SOLO_SAVE_KEY));
  });

  // Firebase Cloud Auth & Backend detection state
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [hasLocalBackend, setHasLocalBackend] = useState<boolean | null>(null);

  const soloStateRef = useRef<RoomGameState | null>(null);
  const transportRef = useRef<'NONE' | 'WS' | 'HTTP' | 'FIREBASE'>('NONE');
  const wsRef = useRef<WebSocket | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const cloudUnsubRef = useRef<Unsubscribe | null>(null);
  const cloudTimerRef = useRef<number | null>(null);
  const lastCloudPhaseRef = useRef<GamePhase | null>(null);
  const activeRoomRef = useRef<{roomCode: string; name: string} | null>(null);
  const hasSyncedRoomRef = useRef<boolean>(false);
  const sessionGenRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const wsConnectTimeoutRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const setPlayerName = useCallback((name: string) => {
    setPlayerNameState(name);
    if (typeof window !== 'undefined') {
      localStorage.setItem(PLAYER_NAME_KEY, name);
    }
  }, []);

  // Track Firebase Auth state
  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (user?.displayName) {
        setPlayerNameState((prev) => {
          if (prev.trim().length > 0) return prev;
          const firstName = user.displayName!.trim().split(/\s+/)[0].slice(0, 20);
          if (firstName && typeof window !== 'undefined') {
            localStorage.setItem(PLAYER_NAME_KEY, firstName);
          }
          return firstName || prev;
        });
      }
    });
    return unsub;
  }, []);

  // Quietly detect whether a local/Express Node backend is serving /api/health (false on GitHub Pages)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);

    fetch(buildHealthUrl(), {cache: 'no-store', signal: controller.signal})
      .then(async (res) => {
        window.clearTimeout(timer);
        if (cancelled) return;
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          setHasLocalBackend(false);
          return;
        }
        const data = (await res.json()) as {ok?: boolean};
        if (!cancelled) {
          setHasLocalBackend(Boolean(data?.ok));
        }
      })
      .catch(() => {
        window.clearTimeout(timer);
        if (!cancelled) {
          setHasLocalBackend(false);
        }
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const persistSoloState = useCallback((state: RoomGameState | null) => {
    soloStateRef.current = state;
    if (typeof window === 'undefined') return;
    if (!state) {
      localStorage.removeItem(SOLO_SAVE_KEY);
      setHasSavedSolo(false);
      return;
    }
    try {
      localStorage.setItem(SOLO_SAVE_KEY, JSON.stringify(state));
      setHasSavedSolo(true);
    } catch {
      // Storage quota fallback
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsConnectTimeoutRef.current) {
      window.clearTimeout(wsConnectTimeoutRef.current);
      wsConnectTimeoutRef.current = null;
    }
    if (pingTimerRef.current) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (cloudTimerRef.current) {
      window.clearInterval(cloudTimerRef.current);
      cloudTimerRef.current = null;
    }
  }, []);

  const closeSocket = useCallback(() => {
    sessionGenRef.current += 1;
    clearTimers();
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      try {
        wsRef.current.close();
      } catch {
        // Ignore close error
      }
      wsRef.current = null;
    }
    if (sseRef.current) {
      sseRef.current.onopen = null;
      sseRef.current.onmessage = null;
      sseRef.current.onerror = null;
      try {
        sseRef.current.close();
      } catch {
        // Ignore close error
      }
      sseRef.current = null;
    }
    if (cloudUnsubRef.current) {
      try {
        cloudUnsubRef.current();
      } catch {
        // Ignore unsubscribe error
      }
      cloudUnsubRef.current = null;
    }
    lastCloudPhaseRef.current = null;
    transportRef.current = 'NONE';
    activeRoomRef.current = null;
    hasSyncedRoomRef.current = false;
    setWsStatus('IDLE');
  }, [clearTimers]);

  const attachCloudRoomListener = useCallback(
    (roomCode: string, name: string, uid: string, initialPhase: GamePhase, gen: number) => {
      if (gen !== sessionGenRef.current) return;
      transportRef.current = 'FIREBASE';
      activeRoomRef.current = {roomCode, name};
      hasSyncedRoomRef.current = true;
      lastCloudPhaseRef.current = initialPhase;
      setWsStatus('CONNECTED');

      const isHostRef = {current: false};
      const phaseEndsAtRef = {current: null as number | null};

      cloudUnsubRef.current = subscribeCloudRoom(roomCode, uid, {
        onSync: (syncedView, meta) => {
          if (gen !== sessionGenRef.current) return;
          isHostRef.current = meta.isHost;
          phaseEndsAtRef.current = syncedView.phaseEndsAt;
          setWsStatus('CONNECTED');
          setError(null);
          setView(syncedView);

          if (lastCloudPhaseRef.current && lastCloudPhaseRef.current !== meta.phase) {
            const notif = LOCAL_PHASE_PUSH[meta.phase];
            if (notif) {
              onPushNotify(notif.title, notif.body, notif.tone);
            }
          }
          lastCloudPhaseRef.current = meta.phase;
        },
        onClosed: (reason) => {
          if (gen !== sessionGenRef.current) return;
          closeSocket();
          setView(null);
          setError(reason);
        },
        onError: (err) => {
          if (gen !== sessionGenRef.current) return;
          setWsStatus('RECONNECTING');
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.toLowerCase().includes('quota exceeded')) {
            setError(
              'Limite giornaliero del database cloud raggiunto. Riprova domani o gioca in Modalità Singolo Offline.'
            );
          }
        },
      });

      // Host advances expired phase timers automatically in serverless cloud mode
      cloudTimerRef.current = window.setInterval(() => {
        if (gen !== sessionGenRef.current) return;
        if (
          isHostRef.current &&
          phaseEndsAtRef.current &&
          Date.now() >= phaseEndsAtRef.current
        ) {
          void mutateCloudRoom({roomCode, command: {type: 'CHECK_TIMER'}}).catch(() => {});
        }
      }, 2500);
    },
    [closeSocket, onPushNotify]
  );

  const startHttpRealtime = useCallback(
    (roomCode: string, name: string, gen: number) => {
      if (gen !== sessionGenRef.current) return;
      clearTimers();
      if (sseRef.current) {
        sseRef.current.onopen = null;
        sseRef.current.onmessage = null;
        sseRef.current.onerror = null;
        sseRef.current.close();
        sseRef.current = null;
      }

      transportRef.current = 'HTTP';
      activeRoomRef.current = {roomCode, name};
      hasSyncedRoomRef.current = true;
      setWsStatus('CONNECTED');

      const streamUrl = buildApiUrl(
        `stream/${encodeURIComponent(roomCode)}/${encodeURIComponent(playerId)}`
      );

      if (typeof EventSource !== 'undefined') {
        try {
          const es = new EventSource(streamUrl);
          sseRef.current = es;

          es.onopen = () => {
            if (gen !== sessionGenRef.current) return;
            setWsStatus('CONNECTED');
          };

          es.onmessage = (event) => {
            if (gen !== sessionGenRef.current) return;
            try {
              const msg = JSON.parse(event.data);
              if (msg.type === 'STATE_SYNC' && msg.payload) {
                setView(msg.payload as ClientGameView);
                setWsStatus('CONNECTED');
              } else if (msg.type === 'TURN_PUSH' && msg.payload) {
                onPushNotify(msg.payload.title, msg.payload.body, 'gold');
              }
            } catch {
              // Ignore malformed SSE frames
            }
          };

          es.onerror = () => {
            // EventSource retries automatically; backup poller below maintains continuity
          };
        } catch {
          // Fallback to polling loop below
        }
      }

      let tickCount = 0;
      pollTimerRef.current = window.setInterval(async () => {
        if (gen !== sessionGenRef.current || !activeRoomRef.current) return;
        tickCount += 1;
        const sseOpen = sseRef.current?.readyState === EventSource.OPEN;
        if (sseOpen && tickCount % 2 !== 0) return;

        try {
          const stateUrl = buildApiUrl(
            `state/${encodeURIComponent(activeRoomRef.current.roomCode)}/${encodeURIComponent(playerId)}`
          );
          const res = await fetch(stateUrl, {cache: 'no-store'});
          if (gen !== sessionGenRef.current) return;
          const contentType = res.headers.get('content-type') || '';
          if (!contentType.includes('application/json')) {
            setWsStatus('RECONNECTING');
            return;
          }
          const data = (await res.json()) as {
            ok?: boolean;
            view?: ClientGameView;
            pushes?: Array<{title: string; body: string}>;
            error?: string;
          };
          if (res.status === 404 && data.ok === false) {
            setError(data.error || 'La stanza non esiste più.');
            closeSocket();
            setView(null);
            return;
          }
          if (res.ok && data.ok && data.view) {
            setView(data.view);
            setWsStatus('CONNECTED');
            if (Array.isArray(data.pushes)) {
              for (const p of data.pushes) {
                onPushNotify(p.title, p.body, 'gold');
              }
            }
          }
        } catch {
          if (gen === sessionGenRef.current) {
            setWsStatus('RECONNECTING');
          }
        }
      }, 3000);
    },
    [clearTimers, closeSocket, onPushNotify, playerId]
  );

  const fallbackToHttp = useCallback(
    async (
      mode: 'CREATE_ROOM' | 'JOIN_ROOM',
      payload: Record<string, unknown>,
      gen: number
    ) => {
      if (gen !== sessionGenRef.current) return;
      const endpoint = mode === 'CREATE_ROOM' ? 'create' : 'join';
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 7000);

      try {
        const res = await fetch(buildApiUrl(endpoint), {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(payload),
          signal: controller.signal,
          cache: 'no-store',
        });
        window.clearTimeout(timeoutId);
        if (gen !== sessionGenRef.current) return;

        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          setHasLocalBackend(false);
          setWsStatus('IDLE');
          setError(
            'Sei su hosting statico (es. GitHub Pages): accedi con Google qui sopra per usare le stanze multiplayer cloud in tempo reale.'
          );
          return;
        }

        const data = (await res.json()) as {
          ok?: boolean;
          roomCode?: string;
          view?: ClientGameView;
          error?: string;
        };

        if (gen !== sessionGenRef.current) return;

        if (!res.ok || !data.ok || !data.view) {
          setWsStatus('IDLE');
          setError(data.error || 'Impossibile collegarsi alla stanza multiplayer.');
          return;
        }

        setError(null);
        setView(data.view);
        const syncedCode = data.roomCode || data.view.roomCode;
        const syncedName =
          data.view.players.find((p) => p.id === playerId)?.name ||
          String(payload.playerName || playerName || 'Giocatore');
        startHttpRealtime(syncedCode, syncedName, gen);
      } catch {
        window.clearTimeout(timeoutId);
        if (gen !== sessionGenRef.current) return;
        setHasLocalBackend(false);
        setWsStatus('IDLE');
        setError(
          'Server locale non raggiungibile: accedi con Google qui sopra per giocare sulle stanze multiplayer cloud (funziona anche da GitHub Pages).'
        );
      }
    },
    [playerId, playerName, startHttpRealtime]
  );

  const openWebSocket = useCallback(
    (
      onOpenPayload: Record<string, unknown>,
      roomMeta?: {roomCode: string; name: string},
      existingGen?: number
    ) => {
      let gen: number;
      if (typeof existingGen === 'number') {
        gen = existingGen;
        clearTimers();
        if (wsRef.current) {
          wsRef.current.onopen = null;
          wsRef.current.onmessage = null;
          wsRef.current.onerror = null;
          wsRef.current.onclose = null;
          try {
            wsRef.current.close();
          } catch {
            // Ignore
          }
          wsRef.current = null;
        }
      } else {
        closeSocket();
        gen = sessionGenRef.current;
      }

      setError(null);
      setWsStatus(hasSyncedRoomRef.current ? 'RECONNECTING' : 'CONNECTING');
      if (roomMeta) activeRoomRef.current = roomMeta;

      let settledFallback = false;
      const initialType =
        onOpenPayload.type === 'CREATE_ROOM' || onOpenPayload.type === 'JOIN_ROOM'
          ? onOpenPayload.type
          : null;

      const triggerHttpFallback = () => {
        if (settledFallback || gen !== sessionGenRef.current) return;
        settledFallback = true;
        clearTimers();
        if (wsRef.current) {
          wsRef.current.onopen = null;
          wsRef.current.onmessage = null;
          wsRef.current.onerror = null;
          wsRef.current.onclose = null;
          try {
            wsRef.current.close();
          } catch {
            // Ignore
          }
          wsRef.current = null;
        }
        if (initialType) {
          void fallbackToHttp(initialType, onOpenPayload, gen);
        } else {
          setWsStatus('IDLE');
          setError('Connessione al server persa. Puoi riprovare o giocare in Modalità Offline.');
        }
      };

      let ws: WebSocket;
      try {
        ws = new WebSocket(buildWsUrl());
      } catch {
        triggerHttpFallback();
        return;
      }

      wsRef.current = ws;

      wsConnectTimeoutRef.current = window.setTimeout(() => {
        if (gen !== sessionGenRef.current || settledFallback) return;
        if (ws.readyState !== WebSocket.OPEN || !hasSyncedRoomRef.current) {
          triggerHttpFallback();
        }
      }, 2800);

      ws.onopen = () => {
        if (gen !== sessionGenRef.current || settledFallback) {
          ws.close();
          return;
        }
        transportRef.current = 'WS';
        ws.send(JSON.stringify(onOpenPayload));
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({type: 'PING'}));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        if (gen !== sessionGenRef.current || settledFallback) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'PONG') return;
          if (msg.type === 'STATE_SYNC' && msg.payload) {
            if (wsConnectTimeoutRef.current) {
              window.clearTimeout(wsConnectTimeoutRef.current);
              wsConnectTimeoutRef.current = null;
            }
            const synced = msg.payload as ClientGameView;
            hasSyncedRoomRef.current = true;
            setWsStatus('CONNECTED');
            setError(null);
            setView(synced);
            activeRoomRef.current = {
              roomCode: synced.roomCode,
              name:
                synced.players.find((p) => p.id === playerId)?.name ||
                playerName ||
                'Giocatore',
            };
          } else if (msg.type === 'TURN_PUSH' && msg.payload) {
            onPushNotify(msg.payload.title, msg.payload.body, 'gold');
          } else if (msg.type === 'ERROR' && msg.payload?.message) {
            if (wsConnectTimeoutRef.current) {
              window.clearTimeout(wsConnectTimeoutRef.current);
              wsConnectTimeoutRef.current = null;
            }
            setError(msg.payload.message);
            if (!hasSyncedRoomRef.current) {
              settledFallback = true;
              activeRoomRef.current = null;
              setWsStatus('IDLE');
              ws.close();
            }
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onerror = () => {
        if (gen !== sessionGenRef.current || settledFallback) return;
        if (!hasSyncedRoomRef.current) {
          triggerHttpFallback();
        }
      };

      ws.onclose = () => {
        if (pingTimerRef.current) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (wsConnectTimeoutRef.current) {
          window.clearTimeout(wsConnectTimeoutRef.current);
          wsConnectTimeoutRef.current = null;
        }
        if (gen !== sessionGenRef.current || settledFallback) return;

        if (!hasSyncedRoomRef.current) {
          triggerHttpFallback();
          return;
        }

        if (!activeRoomRef.current) {
          setWsStatus('IDLE');
          return;
        }

        setWsStatus('RECONNECTING');
        const rejoin = activeRoomRef.current;
        reconnectTimerRef.current = window.setTimeout(() => {
          if (gen !== sessionGenRef.current) return;
          hasSyncedRoomRef.current = false;
          openWebSocket(
            {
              type: 'JOIN_ROOM',
              roomCode: rejoin.roomCode,
              playerId,
              playerName: rejoin.name,
              avatarId: playerAvatarId,
            },
            rejoin,
            gen
          );
        }, 2000);
      };
    },
    [clearTimers, closeSocket, fallbackToHttp, onPushNotify, playerAvatarId, playerId, playerName]
  );

  const sendMultiplayerMessage = useCallback(
    async (payload: CloudCommand) => {
      if (transportRef.current === 'FIREBASE') {
        const room = activeRoomRef.current;
        if (!room) return;
        const gen = sessionGenRef.current;
        try {
          const res = await mutateCloudRoom({roomCode: room.roomCode, command: payload});
          if (gen !== sessionGenRef.current) return;
          if (!res.ok) {
            if (res.error) setError(res.error);
            return;
          }
          if (res.view) {
            setView(res.view);
          }
          if (res.eavesdropNotif) {
            onPushNotify(
              'Hai origliato un sussurro!',
              'Un sussurro frammentato nei corridoi è stato trascritto nel tuo Dossier.',
              'gold'
            );
          }
        } catch (err) {
          if (gen === sessionGenRef.current) {
            setError(formatCloudAuthError(err));
          }
        }
        return;
      }

      if (transportRef.current === 'WS' && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(payload));
        return;
      }

      const room = activeRoomRef.current;
      if (!room) return;
      const gen = sessionGenRef.current;
      try {
        const res = await fetch(buildApiUrl('command'), {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            ...payload,
            roomCode: room.roomCode,
            playerId,
          }),
          cache: 'no-store',
        });
        if (gen !== sessionGenRef.current) return;
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          setWsStatus('RECONNECTING');
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          view?: ClientGameView;
          pushes?: Array<{title: string; body: string}>;
          error?: string;
        };
        if (gen !== sessionGenRef.current) return;
        if (!res.ok || !data.ok) {
          if (data.error) setError(data.error);
          return;
        }
        setWsStatus('CONNECTED');
        if (data.view) {
          setView(data.view);
        }
        if (Array.isArray(data.pushes)) {
          for (const p of data.pushes) {
            onPushNotify(p.title, p.body, 'gold');
          }
        }
      } catch {
        if (gen === sessionGenRef.current) {
          setWsStatus('RECONNECTING');
        }
      }
    },
    [onPushNotify, playerId]
  );

  const signInCloud = useCallback(async () => {
    setError(null);
    try {
      const cred = await signInWithGooglePopup();
      return cred.user;
    } catch (err) {
      setError(formatCloudAuthError(err));
      return null;
    }
  }, []);

  const signOutCloud = useCallback(async () => {
    if (transportRef.current === 'FIREBASE') {
      const room = activeRoomRef.current;
      if (room) {
        await mutateCloudRoom({roomCode: room.roomCode, command: {type: 'LEAVE_ROOM'}}).catch(
          () => {}
        );
      }
      closeSocket();
      setView(null);
    }
    await signOutFirebase().catch(() => {});
  }, [closeSocket]);

  const startCloudCreate = useCallback(
    async (cleanName: string, tactics?: MatchTactics) => {
      closeSocket();
      const gen = sessionGenRef.current;
      setError(null);
      setWsStatus('CONNECTING');

      if (!isCloudConfigured || !auth) {
        setWsStatus('IDLE');
        setError(
          'Configurazione Firebase Cloud mancante in questa build: imposta i GitHub Secrets VITE_FIREBASE_* nel repository oppure gioca subito in Modalità Singolo Offline.'
        );
        return;
      }

      let activeUser = auth.currentUser;
      if (!activeUser) {
        try {
          const cred = await signInWithGooglePopup();
          activeUser = cred.user;
        } catch (err) {
          if (gen !== sessionGenRef.current) return;
          setWsStatus('IDLE');
          setError(formatCloudAuthError(err));
          return;
        }
      }

      if (gen !== sessionGenRef.current || !activeUser) return;

      try {
        const created = await createCloudRoom({
          playerName: cleanName,
          avatarId: playerAvatarId,
          tactics,
        });
        if (gen !== sessionGenRef.current) return;
        setView(created.view);
        attachCloudRoomListener(
          created.roomCode,
          cleanName,
          activeUser.uid,
          created.view.phase,
          gen
        );
      } catch (err) {
        if (gen !== sessionGenRef.current) return;
        setWsStatus('IDLE');
        setError(formatCloudAuthError(err));
      }
    },
    [attachCloudRoomListener, closeSocket, playerAvatarId]
  );

  const startCloudJoin = useCallback(
    async (cleanCode: string, cleanName: string) => {
      closeSocket();
      const gen = sessionGenRef.current;
      setError(null);
      setWsStatus('CONNECTING');

      if (!isCloudConfigured || !auth) {
        setWsStatus('IDLE');
        setError(
          'Configurazione Firebase Cloud mancante in questa build: imposta i GitHub Secrets VITE_FIREBASE_* nel repository oppure gioca subito in Modalità Singolo Offline.'
        );
        return;
      }

      let activeUser = auth.currentUser;
      if (!activeUser) {
        try {
          const cred = await signInWithGooglePopup();
          activeUser = cred.user;
        } catch (err) {
          if (gen !== sessionGenRef.current) return;
          setWsStatus('IDLE');
          setError(formatCloudAuthError(err));
          return;
        }
      }

      if (gen !== sessionGenRef.current || !activeUser) return;

      try {
        const joined = await joinCloudRoom({
          roomCode: cleanCode,
          playerName: cleanName,
          avatarId: playerAvatarId,
        });
        if (gen !== sessionGenRef.current) return;
        if (!joined.ok) {
          setWsStatus('IDLE');
          setError(joined.error);
          return;
        }
        setView(joined.view);
        attachCloudRoomListener(
          joined.roomCode,
          cleanName,
          activeUser.uid,
          joined.view.phase,
          gen
        );
      } catch (err) {
        if (gen !== sessionGenRef.current) return;
        setWsStatus('IDLE');
        setError(formatCloudAuthError(err));
      }
    },
    [attachCloudRoomListener, closeSocket, playerAvatarId]
  );

  // Create online multiplayer room (uses Firebase Cloud whenever signed in OR on static hosts like GitHub Pages)
  const createMultiplayerRoom = useCallback(
    (name: string, tactics?: MatchTactics) => {
      const cleanName = name.trim() || 'Capitano';
      setPlayerName(cleanName);
      soloStateRef.current = null;

      if (auth?.currentUser || hasLocalBackend === false) {
        void startCloudCreate(cleanName, tactics);
        return;
      }

      openWebSocket({
        type: 'CREATE_ROOM',
        playerId,
        playerName: cleanName,
        avatarId: playerAvatarId,
        tactics,
      });
    },
    [hasLocalBackend, openWebSocket, playerAvatarId, playerId, setPlayerName, startCloudCreate]
  );

  // Join existing online multiplayer room
  const joinMultiplayerRoom = useCallback(
    (roomCode: string, name: string) => {
      const cleanCode = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      const cleanName = name.trim() || 'Ospite';
      if (cleanCode.length < 6) {
        setError('Inserisci un codice stanza valido (6 caratteri).');
        return;
      }
      setPlayerName(cleanName);
      soloStateRef.current = null;

      if (auth?.currentUser || hasLocalBackend === false) {
        void startCloudJoin(cleanCode, cleanName);
        return;
      }

      openWebSocket(
        {
          type: 'JOIN_ROOM',
          roomCode: cleanCode,
          playerId,
          playerName: cleanName,
          avatarId: playerAvatarId,
        },
        {roomCode: cleanCode, name: cleanName}
      );
    },
    [hasLocalBackend, openWebSocket, playerAvatarId, playerId, setPlayerName, startCloudJoin]
  );

  // Create offline solo lobby
  const startSoloOfflineLobby = useCallback(
    (name: string, tactics?: MatchTactics) => {
      closeSocket();
      setError(null);
      const cleanName = name.trim() || 'Stratega';
      setPlayerName(cleanName);
      const state = createInitialRoomState({
        roomCode: 'OFFLINE',
        mode: 'SOLO_OFFLINE',
        hostId: playerId,
        hostName: cleanName,
        hostAvatarId: playerAvatarId,
        tactics,
      });
      persistSoloState(state);
      setView(projectStateForPlayer(state, playerId));
    },
    [closeSocket, persistSoloState, playerAvatarId, playerId, setPlayerName]
  );

  const setPlayerAvatarId = useCallback(
    (nextAvatarId: string) => {
      if (!getAvatarById(nextAvatarId)) return;
      setPlayerAvatarIdState(nextAvatarId);
      if (typeof window !== 'undefined') {
        localStorage.setItem(PLAYER_AVATAR_KEY, nextAvatarId);
      }
      if (soloStateRef.current) {
        updatePlayerAvatar(soloStateRef.current, playerId, nextAvatarId);
        persistSoloState(soloStateRef.current);
        setView(projectStateForPlayer(soloStateRef.current, playerId));
        return;
      }
      void sendMultiplayerMessage({type: 'UPDATE_AVATAR', avatarId: nextAvatarId});
    },
    [persistSoloState, playerId, sendMultiplayerMessage]
  );

  const reshuffleBotAvatars = useCallback(() => {
    if (soloStateRef.current) {
      updatePlayerAvatar(soloStateRef.current, playerId, 'RESHUFFLE_BOTS');
      persistSoloState(soloStateRef.current);
      setView(projectStateForPlayer(soloStateRef.current, playerId));
      return;
    }
    void sendMultiplayerMessage({type: 'UPDATE_AVATAR', avatarId: 'RESHUFFLE_BOTS'});
  }, [persistSoloState, playerId, sendMultiplayerMessage]);

  // Resume saved solo offline match
  const resumeSoloOffline = useCallback(() => {
    if (typeof window === 'undefined') return;
    const raw = localStorage.getItem(SOLO_SAVE_KEY);
    if (!raw) return;
    try {
      closeSocket();
      const parsed = JSON.parse(raw) as RoomGameState;
      parsed.usedEventTitles = parsed.usedEventTitles ?? [];
      parsed.usedMiniGameKeys = parsed.usedMiniGameKeys ?? [];
      parsed.eavesdrops = parsed.eavesdrops ?? [];
      parsed.whispers = parsed.whispers ?? [];
      soloStateRef.current = parsed;
      setView(projectStateForPlayer(parsed, playerId));
    } catch {
      localStorage.removeItem(SOLO_SAVE_KEY);
      setHasSavedSolo(false);
    }
  }, [closeSocket, playerId]);

  const leaveSession = useCallback(() => {
    if (transportRef.current === 'FIREBASE' && activeRoomRef.current) {
      const roomCode = activeRoomRef.current.roomCode;
      void mutateCloudRoom({roomCode, command: {type: 'LEAVE_ROOM'}}).catch(() => {});
    } else if (transportRef.current === 'WS' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({type: 'LEAVE_ROOM'}));
    } else if (activeRoomRef.current) {
      const roomCode = activeRoomRef.current.roomCode;
      void fetch(buildApiUrl('command'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({type: 'LEAVE_ROOM', roomCode, playerId}),
        keepalive: true,
      }).catch(() => {});
    }
    closeSocket();
    soloStateRef.current = null;
    setView(null);
    setError(null);
  }, [closeSocket, playerId]);

  const updateTactics = useCallback(
    (patch: Partial<MatchTactics>) => {
      if (soloStateRef.current) {
        updateRoomTactics(soloStateRef.current, patch);
        persistSoloState(soloStateRef.current);
        setView(projectStateForPlayer(soloStateRef.current, playerId));
        return;
      }
      void sendMultiplayerMessage({type: 'UPDATE_TACTICS', tactics: patch});
    },
    [persistSoloState, playerId, sendMultiplayerMessage]
  );

  const launchMatch = useCallback(
    (forcedRole?: Role) => {
      setError(null);
      if (soloStateRef.current) {
        const res = startMatch(soloStateRef.current, forcedRole);
        if (!res.ok) {
          setError(res.error || 'Impossibile avviare la partita.');
          return;
        }
        persistSoloState(soloStateRef.current);
        setView(projectStateForPlayer(soloStateRef.current, playerId));
        const p = LOCAL_PHASE_PUSH.ROLE_REVEAL;
        onPushNotify(p.title, p.body, p.tone);
        return;
      }
      void sendMultiplayerMessage({type: 'START_MATCH'});
    },
    [onPushNotify, persistSoloState, playerId, sendMultiplayerMessage]
  );

  const restartToLobby = useCallback(() => {
    if (soloStateRef.current) {
      resetRoomToLobby(soloStateRef.current);
      persistSoloState(soloStateRef.current);
      setView(projectStateForPlayer(soloStateRef.current, playerId));
      return;
    }
    void sendMultiplayerMessage({type: 'RESTART_TO_LOBBY'});
  }, [persistSoloState, playerId, sendMultiplayerMessage]);

  const sendAction = useCallback(
    (
      action:
        | {type: 'CONFIRM_READY'}
        | {type: 'MISSION_STANCE'; stance: MissionStance}
        | {type: 'MINI_GAME_SUBMIT'; won: boolean; answer?: string}
        | {type: 'BANISHMENT_VOTE'; targetId: string}
        | {type: 'NIGHT_ACTION'; targetId: string; mode?: 'MURDER' | 'RECRUIT'}
        | {type: 'FIRE_CHOICE'; choice: FireChoice}
        | {type: 'FORCE_ADVANCE'}
    ) => {
      if (soloStateRef.current) {
        const res = submitPlayerAction(soloStateRef.current, playerId, action);
        persistSoloState(soloStateRef.current);
        setView(projectStateForPlayer(soloStateRef.current, playerId));
        if (res.advanced && res.phaseChangedTo && LOCAL_PHASE_PUSH[res.phaseChangedTo]) {
          const notif = LOCAL_PHASE_PUSH[res.phaseChangedTo];
          onPushNotify(notif.title, notif.body, notif.tone);
        }
        return;
      }
      void sendMultiplayerMessage({type: 'PLAYER_ACTION', action});
    },
    [onPushNotify, persistSoloState, playerId, sendMultiplayerMessage]
  );

  const sendWhisper = useCallback(
    (receiverId: string, text: string) => {
      const cleanText = text.trim();
      if (!cleanText || !receiverId) return;
      if (soloStateRef.current) {
        const res = handleWhisperSubmission(soloStateRef.current, playerId, receiverId, cleanText);
        persistSoloState(soloStateRef.current);
        setView(projectStateForPlayer(soloStateRef.current, playerId));
        if (res && res.eavesdrops.some((e) => e.interceptedBy === playerId)) {
          onPushNotify(
            'Hai origliato un sussurro!',
            'Un sussurro frammentato nei corridoi è stato trascritto nel tuo Dossier.',
            'gold'
          );
        }
        return;
      }
      void sendMultiplayerMessage({type: 'SEND_WHISPER', receiverId, text: cleanText});
    },
    [onPushNotify, persistSoloState, playerId, sendMultiplayerMessage]
  );

  const sendChat = useCallback(
    (
      text: string,
      channel: 'PUBLIC' | 'TRAITORS',
      tactical?: {intent: TacticalIntent; targetId: string}
    ) => {
      if (soloStateRef.current) {
        handleChatSubmission(soloStateRef.current, playerId, text, channel, tactical);
        persistSoloState(soloStateRef.current);
        setView(projectStateForPlayer(soloStateRef.current, playerId));
        return;
      }
      void sendMultiplayerMessage({type: 'CHAT_MESSAGE', text, channel, tactical});
    },
    [persistSoloState, playerId, sendMultiplayerMessage]
  );

  // Cleanup socket/SSE/Firestore listener on unmount
  useEffect(() => {
    return () => {
      closeSocket();
    };
  }, [closeSocket]);

  return {
    playerId,
    playerName,
    setPlayerName,
    playerAvatarId,
    setPlayerAvatarId,
    reshuffleBotAvatars,
    view,
    wsStatus,
    error,
    clearError: () => setError(null),
    hasSavedSolo,
    cloudUser,
    authReady,
    hasLocalBackend,
    signInCloud,
    signOutCloud,
    createMultiplayerRoom,
    joinMultiplayerRoom,
    startSoloOfflineLobby,
    resumeSoloOffline,
    leaveSession,
    updateTactics,
    launchMatch,
    restartToLobby,
    sendAction,
    sendWhisper,
    sendChat,
  };
}
