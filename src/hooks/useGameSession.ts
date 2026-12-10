import {useCallback, useEffect, useRef, useState} from 'react';
import {getAvatarById, getRandomAvatarId} from '../engine/avatars.ts';
import {
  addHumanPlayer,
  createInitialRoomState,
  forceAdvancePhase,
  getNextPendingHumanId,
  handleChatSubmission,
  handleWhisperSubmission,
  projectStateForPlayer,
  removeLocalHumanPlayer,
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
  joinRelayGuestRoom,
  startRelayHostRoom,
  type RelaySessionHandle,
} from '../services/relayMultiplayer.ts';

const PLAYER_ID_KEY = 'traditori_player_id';
const PLAYER_NAME_KEY = 'traditori_player_name';
const PLAYER_AVATAR_KEY = 'traditori_player_avatar_id';
const SOLO_SAVE_KEY = 'traditori_solo_offline_save_v1';
const CUSTOM_SERVER_KEY = 'traditori_custom_server_url_v1';
const PUBLIC_TABLE_VIEWER_ID = '__PUBLIC_TABLE__';

const SECRET_TURN_PHASES = new Set<GamePhase>([
  'ROLE_REVEAL',
  'MISSION',
  'MINI_GAME',
  'BANISHMENT_VOTE',
  'NIGHT_CONCLAVE',
  'FIRE_OF_TRUTH',
]);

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

function normalizeServerOrigin(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function buildWsUrl(customServerUrl: string): string {
  if (customServerUrl) {
    const url = new URL('./ws', `${normalizeServerOrigin(customServerUrl)}/`);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.toString();
  }
  const url = new URL('./ws', window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

function buildApiUrl(subPath: string, customServerUrl: string): string {
  if (customServerUrl) {
    return new URL(`./api/mp/${subPath}`, `${normalizeServerOrigin(customServerUrl)}/`).toString();
  }
  return new URL(`./api/mp/${subPath}`, window.location.href).toString();
}

function buildHealthUrl(customServerUrl: string): string {
  if (customServerUrl) {
    return new URL('./api/health', `${normalizeServerOrigin(customServerUrl)}/`).toString();
  }
  return new URL('./api/health', window.location.href).toString();
}

function isStaticHostingHostname(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.endsWith('.github.io') ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.netlify.app') ||
    host.endsWith('.vercel.app') ||
    window.location.protocol === 'file:'
  );
}

export interface HandoffTarget {
  playerId: string;
  playerName: string;
  initials: string;
  accentHex: string;
  avatarId?: string;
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
  const [customServerUrl, setCustomServerUrlState] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(CUSTOM_SERVER_KEY) || '';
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
  const [hasLocalBackend, setHasLocalBackend] = useState<boolean | null>(null);

  // Pass-and-Play privacy handoff state
  const [handoffLocked, setHandoffLocked] = useState<boolean>(false);
  const [handoffTarget, setHandoffTarget] = useState<HandoffTarget | null>(null);

  const soloStateRef = useRef<RoomGameState | null>(null);
  const activeLocalPlayerIdRef = useRef<string>(playerId);
  const transportRef = useRef<'NONE' | 'WS' | 'HTTP' | 'RELAY'>('NONE');
  const wsRef = useRef<WebSocket | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const relayRef = useRef<RelaySessionHandle | null>(null);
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

  const setCustomServerUrl = useCallback((rawUrl: string) => {
    const normalized = normalizeServerOrigin(rawUrl);
    setCustomServerUrlState(normalized);
    if (typeof window !== 'undefined') {
      if (normalized) {
        localStorage.setItem(CUSTOM_SERVER_KEY, normalized);
      } else {
        localStorage.removeItem(CUSTOM_SERVER_KEY);
      }
    }
  }, []);

  // Quietly detect whether an Express/Node server is available (skip HTTP probe on known static hosts like github.io)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!customServerUrl && isStaticHostingHostname()) {
      setHasLocalBackend(false);
      return;
    }

    let cancelled = false;
    setHasLocalBackend(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);

    fetch(buildHealthUrl(customServerUrl), {cache: 'no-store', signal: controller.signal})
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
  }, [customServerUrl]);

  const persistLocalState = useCallback((state: RoomGameState | null) => {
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

  const buildHandoffFor = useCallback(
    (state: RoomGameState, targetId: string): HandoffTarget | null => {
      const p = state.players.find((pl) => pl.id === targetId && !pl.isBot);
      if (!p) return null;
      return {
        playerId: p.id,
        playerName: p.name,
        initials: p.initials,
        accentHex: p.accentHex,
        avatarId: p.avatarId,
      };
    },
    []
  );

  const syncLocalView = useCallback(
    (state: RoomGameState, viewerId: string, requireHandoff = false) => {
      activeLocalPlayerIdRef.current = viewerId;
      setView(projectStateForPlayer(state, viewerId));
      if (state.mode === 'PASS_AND_PLAY' && requireHandoff && viewerId !== PUBLIC_TABLE_VIEWER_ID) {
        const target = buildHandoffFor(state, viewerId);
        setHandoffTarget(target);
        setHandoffLocked(Boolean(target));
      } else {
        setHandoffLocked(false);
        setHandoffTarget(null);
      }
    },
    [buildHandoffFor]
  );

  const unlockHandoff = useCallback(() => {
    setHandoffLocked(false);
  }, []);

  const switchPassAndPlayViewer = useCallback(
    (targetId: string, lockPrivacy = true) => {
      const st = soloStateRef.current;
      if (!st || st.mode !== 'PASS_AND_PLAY') return;
      if (targetId === PUBLIC_TABLE_VIEWER_ID) {
        syncLocalView(st, PUBLIC_TABLE_VIEWER_ID, false);
        return;
      }
      const sameViewer = activeLocalPlayerIdRef.current === targetId;
      syncLocalView(st, targetId, lockPrivacy && !sameViewer);
    },
    [syncLocalView]
  );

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
    if (relayRef.current) {
      try {
        relayRef.current.close();
      } catch {
        // Ignore close error
      }
      relayRef.current = null;
    }
    transportRef.current = 'NONE';
    activeRoomRef.current = null;
    hasSyncedRoomRef.current = false;
    setWsStatus('IDLE');
  }, [clearTimers]);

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
        `stream/${encodeURIComponent(roomCode)}/${encodeURIComponent(playerId)}`,
        customServerUrl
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
            `state/${encodeURIComponent(activeRoomRef.current.roomCode)}/${encodeURIComponent(playerId)}`,
            customServerUrl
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
    [clearTimers, closeSocket, customServerUrl, onPushNotify, playerId]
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
        const res = await fetch(buildApiUrl(endpoint, customServerUrl), {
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
          if (!customServerUrl) {
            closeSocket();
            transportRef.current = 'RELAY';
            if (mode === 'CREATE_ROOM') {
              const cleanName = String(payload.playerName || playerName || 'Capitano');
              relayRef.current = startRelayHostRoom({
                playerId,
                playerName: cleanName,
                avatarId: playerAvatarId,
                tactics: payload.tactics as MatchTactics | undefined,
                onViewSync: (synced) => {
                  setError(null);
                  setView(synced);
                  activeRoomRef.current = {roomCode: synced.roomCode, name: cleanName};
                },
                onPushNotify: (title, body) => onPushNotify(title, body, 'gold'),
                onStatus: setWsStatus,
                onError: (msg) => setError(msg),
              });
            } else {
              const cleanCode = String(payload.roomCode || '');
              const cleanName = String(payload.playerName || playerName || 'Ospite');
              activeRoomRef.current = {roomCode: cleanCode, name: cleanName};
              relayRef.current = joinRelayGuestRoom({
                roomCode: cleanCode,
                playerId,
                playerName: cleanName,
                avatarId: playerAvatarId,
                onViewSync: (synced) => {
                  setError(null);
                  setView(synced);
                },
                onPushNotify: (title, body) => onPushNotify(title, body, 'gold'),
                onStatus: setWsStatus,
                onError: (msg) => setError(msg),
              });
            }
            return;
          }
          setWsStatus('IDLE');
          setError(
            'Il server personalizzato non risponde come JSON. Verifica l’URL o lascialo vuoto per usare il relay gratuito.'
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

        setHasLocalBackend(true);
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
        if (!customServerUrl) {
          closeSocket();
          transportRef.current = 'RELAY';
          if (mode === 'CREATE_ROOM') {
            const cleanName = String(payload.playerName || playerName || 'Capitano');
            relayRef.current = startRelayHostRoom({
              playerId,
              playerName: cleanName,
              avatarId: playerAvatarId,
              tactics: payload.tactics as MatchTactics | undefined,
              onViewSync: (synced) => {
                setError(null);
                setView(synced);
                activeRoomRef.current = {roomCode: synced.roomCode, name: cleanName};
              },
              onPushNotify: (title, body) => onPushNotify(title, body, 'gold'),
              onStatus: setWsStatus,
              onError: (msg) => setError(msg),
            });
          } else {
            const cleanCode = String(payload.roomCode || '');
            const cleanName = String(payload.playerName || playerName || 'Ospite');
            activeRoomRef.current = {roomCode: cleanCode, name: cleanName};
            relayRef.current = joinRelayGuestRoom({
              roomCode: cleanCode,
              playerId,
              playerName: cleanName,
              avatarId: playerAvatarId,
              onViewSync: (synced) => {
                setError(null);
                setView(synced);
              },
              onPushNotify: (title, body) => onPushNotify(title, body, 'gold'),
              onStatus: setWsStatus,
              onError: (msg) => setError(msg),
            });
          }
          return;
        }
        setWsStatus('IDLE');
        setError(
          'Nessun server stanze raggiungibile all’URL indicato. Lascia vuoto URL Server per usare il relay gratuito o usa "Passa il Telefono".'
        );
      }
    },
    [customServerUrl, onPushNotify, playerAvatarId, playerId, playerName, startHttpRealtime, closeSocket]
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
          setError('Connessione al server persa. Puoi riprovare o giocare offline.');
        }
      };

      let ws: WebSocket;
      try {
        ws = new WebSocket(buildWsUrl(customServerUrl));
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
            setHasLocalBackend(true);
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
    [
      clearTimers,
      closeSocket,
      customServerUrl,
      fallbackToHttp,
      onPushNotify,
      playerAvatarId,
      playerId,
      playerName,
    ]
  );

  const sendMultiplayerMessage = useCallback(
    async (payload: Record<string, unknown>) => {
      if (transportRef.current === 'RELAY' && relayRef.current) {
        relayRef.current.sendCommand(payload);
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
        const res = await fetch(buildApiUrl('command', customServerUrl), {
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
    [customServerUrl, onPushNotify, playerId]
  );

  const startRelayHost = useCallback(
    (cleanName: string, tactics?: MatchTactics) => {
      closeSocket();
      setError(null);
      transportRef.current = 'RELAY';
      relayRef.current = startRelayHostRoom({
        playerId,
        playerName: cleanName,
        avatarId: playerAvatarId,
        tactics,
        onViewSync: (synced) => {
          setError(null);
          setView(synced);
          activeRoomRef.current = {roomCode: synced.roomCode, name: cleanName};
        },
        onPushNotify: (title, body) => {
          onPushNotify(title, body, 'gold');
        },
        onStatus: setWsStatus,
        onError: (msg) => setError(msg),
      });
    },
    [closeSocket, onPushNotify, playerAvatarId, playerId]
  );

  const startRelayGuest = useCallback(
    (cleanCode: string, cleanName: string) => {
      closeSocket();
      setError(null);
      transportRef.current = 'RELAY';
      activeRoomRef.current = {roomCode: cleanCode, name: cleanName};
      relayRef.current = joinRelayGuestRoom({
        roomCode: cleanCode,
        playerId,
        playerName: cleanName,
        avatarId: playerAvatarId,
        onViewSync: (synced) => {
          setError(null);
          setView(synced);
        },
        onPushNotify: (title, body) => {
          onPushNotify(title, body, 'gold');
        },
        onStatus: setWsStatus,
        onError: (msg) => setError(msg),
      });
    },
    [closeSocket, onPushNotify, playerAvatarId, playerId]
  );

  // Create online multiplayer room (uses local Node server if present, or zero-key MQTT relay on static sites like GitHub Pages)
  const createMultiplayerRoom = useCallback(
    (name: string, tactics?: MatchTactics) => {
      const cleanName = name.trim() || 'Capitano';
      setPlayerName(cleanName);
      soloStateRef.current = null;
      setHandoffLocked(false);
      setHandoffTarget(null);

      if (!customServerUrl && (hasLocalBackend === false || isStaticHostingHostname())) {
        startRelayHost(cleanName, tactics);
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
    [
      customServerUrl,
      hasLocalBackend,
      openWebSocket,
      playerAvatarId,
      playerId,
      setPlayerName,
      startRelayHost,
    ]
  );

  // Join existing online multiplayer room
  const joinMultiplayerRoom = useCallback(
    (roomCode: string, name: string) => {
      const cleanCode = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      const cleanName = name.trim() || 'Ospite';
      if (cleanCode.length < 4) {
        setError('Inserisci un codice stanza valido (6 caratteri).');
        return;
      }
      setPlayerName(cleanName);
      soloStateRef.current = null;
      setHandoffLocked(false);
      setHandoffTarget(null);

      if (!customServerUrl && (hasLocalBackend === false || isStaticHostingHostname())) {
        startRelayGuest(cleanCode, cleanName);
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
    [
      customServerUrl,
      hasLocalBackend,
      openWebSocket,
      playerAvatarId,
      playerId,
      setPlayerName,
      startRelayGuest,
    ]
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
      persistLocalState(state);
      syncLocalView(state, playerId, false);
    },
    [closeSocket, persistLocalState, playerAvatarId, playerId, setPlayerName, syncLocalView]
  );

  // Create Pass-and-Play local table lobby (2-12 friends on one shared device, 0 keys / 0 server)
  const startPassAndPlayLobby = useCallback(
    (name: string, tactics?: MatchTactics) => {
      closeSocket();
      setError(null);
      const cleanName = name.trim() || 'Giocatore 1';
      setPlayerName(cleanName);
      const state = createInitialRoomState({
        roomCode: 'TAVOLO',
        mode: 'PASS_AND_PLAY',
        hostId: playerId,
        hostName: cleanName,
        hostAvatarId: playerAvatarId,
        tactics,
      });
      // Add starter second human player so friends can add/edit right away
      addHumanPlayer(state, `loc_${Date.now().toString(36)}_2`, 'Giocatore 2');
      persistLocalState(state);
      syncLocalView(state, playerId, false);
    },
    [closeSocket, persistLocalState, playerAvatarId, playerId, setPlayerName, syncLocalView]
  );

  const addPassAndPlayPlayer = useCallback(
    (name: string) => {
      const st = soloStateRef.current;
      if (!st || st.mode !== 'PASS_AND_PLAY') return;
      const humansCount = st.players.filter((p) => !p.isBot).length;
      const cleanName = name.trim().slice(0, 20) || `Giocatore ${humansCount + 1}`;
      const localId = `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const res = addHumanPlayer(st, localId, cleanName);
      if (!res.ok) {
        setError(res.error || 'Impossibile aggiungere giocatore.');
        return;
      }
      setError(null);
      persistLocalState(st);
      syncLocalView(st, activeLocalPlayerIdRef.current, false);
    },
    [persistLocalState, syncLocalView]
  );

  const removePassAndPlayPlayer = useCallback(
    (targetId: string) => {
      const st = soloStateRef.current;
      if (!st || st.mode !== 'PASS_AND_PLAY') return;
      removeLocalHumanPlayer(st, targetId);
      persistLocalState(st);
      const nextViewer =
        activeLocalPlayerIdRef.current === targetId ? playerId : activeLocalPlayerIdRef.current;
      syncLocalView(st, nextViewer, false);
    },
    [persistLocalState, playerId, syncLocalView]
  );

  const setPlayerAvatarId = useCallback(
    (nextAvatarId: string, targetLocalId?: string) => {
      if (!getAvatarById(nextAvatarId)) return;
      const st = soloStateRef.current;
      const editingId = targetLocalId || playerId;
      if (editingId === playerId) {
        setPlayerAvatarIdState(nextAvatarId);
        if (typeof window !== 'undefined') {
          localStorage.setItem(PLAYER_AVATAR_KEY, nextAvatarId);
        }
      }
      if (st) {
        updatePlayerAvatar(st, editingId, nextAvatarId);
        persistLocalState(st);
        syncLocalView(st, activeLocalPlayerIdRef.current, false);
        return;
      }
      void sendMultiplayerMessage({type: 'UPDATE_AVATAR', avatarId: nextAvatarId});
    },
    [persistLocalState, playerId, sendMultiplayerMessage, syncLocalView]
  );

  const reshuffleBotAvatars = useCallback(() => {
    const st = soloStateRef.current;
    if (st) {
      updatePlayerAvatar(st, playerId, 'RESHUFFLE_BOTS');
      persistLocalState(st);
      syncLocalView(st, activeLocalPlayerIdRef.current, false);
      return;
    }
    void sendMultiplayerMessage({type: 'UPDATE_AVATAR', avatarId: 'RESHUFFLE_BOTS'});
  }, [persistLocalState, playerId, sendMultiplayerMessage, syncLocalView]);

  // Resume saved offline match (Solo or Pass-and-Play)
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
      if (parsed.mode === 'PASS_AND_PLAY') {
        if (SECRET_TURN_PHASES.has(parsed.phase)) {
          const nextId =
            getNextPendingHumanId(parsed) ||
            parsed.players.find((p) => !p.isBot && p.alive)?.id ||
            playerId;
          syncLocalView(parsed, nextId, true);
        } else {
          syncLocalView(parsed, PUBLIC_TABLE_VIEWER_ID, false);
        }
      } else {
        syncLocalView(parsed, playerId, false);
      }
    } catch {
      localStorage.removeItem(SOLO_SAVE_KEY);
      setHasSavedSolo(false);
    }
  }, [closeSocket, playerId, syncLocalView]);

  const leaveSession = useCallback(() => {
    if (transportRef.current === 'RELAY' && relayRef.current) {
      relayRef.current.close();
      relayRef.current = null;
    } else if (transportRef.current === 'WS' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({type: 'LEAVE_ROOM'}));
    } else if (activeRoomRef.current) {
      const roomCode = activeRoomRef.current.roomCode;
      void fetch(buildApiUrl('command', customServerUrl), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({type: 'LEAVE_ROOM', roomCode, playerId}),
        keepalive: true,
      }).catch(() => {});
    }
    closeSocket();
    soloStateRef.current = null;
    setHandoffLocked(false);
    setHandoffTarget(null);
    setView(null);
    setError(null);
  }, [closeSocket, customServerUrl, playerId]);

  const updateTactics = useCallback(
    (patch: Partial<MatchTactics>) => {
      const st = soloStateRef.current;
      if (st) {
        updateRoomTactics(st, patch);
        persistLocalState(st);
        syncLocalView(st, activeLocalPlayerIdRef.current, false);
        return;
      }
      void sendMultiplayerMessage({type: 'UPDATE_TACTICS', tactics: patch});
    },
    [persistLocalState, sendMultiplayerMessage, syncLocalView]
  );

  const launchMatch = useCallback(
    (forcedRole?: Role) => {
      setError(null);
      const st = soloStateRef.current;
      if (st) {
        const res = startMatch(st, forcedRole);
        if (!res.ok) {
          setError(res.error || 'Impossibile avviare la partita.');
          return;
        }
        persistLocalState(st);
        if (st.mode === 'PASS_AND_PLAY') {
          const firstHuman =
            getNextPendingHumanId(st) ||
            st.players.find((p) => !p.isBot && p.alive)?.id ||
            playerId;
          syncLocalView(st, firstHuman, true);
        } else {
          syncLocalView(st, playerId, false);
          const p = LOCAL_PHASE_PUSH.ROLE_REVEAL;
          onPushNotify(p.title, p.body, p.tone);
        }
        return;
      }
      void sendMultiplayerMessage({type: 'START_MATCH'});
    },
    [onPushNotify, persistLocalState, playerId, sendMultiplayerMessage, syncLocalView]
  );

  const restartToLobby = useCallback(() => {
    const st = soloStateRef.current;
    if (st) {
      resetRoomToLobby(st);
      persistLocalState(st);
      syncLocalView(st, playerId, false);
      return;
    }
    void sendMultiplayerMessage({type: 'RESTART_TO_LOBBY'});
  }, [persistLocalState, playerId, sendMultiplayerMessage, syncLocalView]);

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
      const st = soloStateRef.current;
      if (st) {
        if (st.mode === 'PASS_AND_PLAY') {
          const actingId = activeLocalPlayerIdRef.current;
          const prevPhase = st.phase;

          // On shared group phases (ROUND_TABLE, BANISHMENT_REVEAL, BREAKFAST_REVEAL), allow single-tap table advance
          if (
            action.type === 'FORCE_ADVANCE' ||
            (action.type === 'CONFIRM_READY' &&
              (st.phase === 'ROUND_TABLE' ||
                st.phase === 'BANISHMENT_REVEAL' ||
                st.phase === 'BREAKFAST_REVEAL'))
          ) {
            forceAdvancePhase(st);
          } else {
            submitPlayerAction(st, actingId, action);
          }

          persistLocalState(st);

          if (st.phase !== prevPhase) {
            if (st.phase === 'GAME_OVER') {
              const firstHuman = st.players.find((p) => !p.isBot)?.id || playerId;
              syncLocalView(st, firstHuman, false);
              const notif = LOCAL_PHASE_PUSH.GAME_OVER;
              onPushNotify(notif.title, notif.body, notif.tone);
            } else if (SECRET_TURN_PHASES.has(st.phase)) {
              const firstPending =
                getNextPendingHumanId(st) ||
                st.players.find((p) => !p.isBot && p.alive)?.id ||
                playerId;
              syncLocalView(st, firstPending, true);
            } else {
              // Public table phase: neutral view with zero secrets leaked
              syncLocalView(st, PUBLIC_TABLE_VIEWER_ID, false);
            }
            return;
          }

          // Phase didn't change yet
          if (st.phase === 'MINI_GAME' && action.type === 'MINI_GAME_SUBMIT') {
            // Stay on same player so they see their puzzle result before passing phone
            syncLocalView(st, actingId, false);
            return;
          }

          if (SECRET_TURN_PHASES.has(st.phase)) {
            const nextPending = getNextPendingHumanId(st, actingId);
            if (nextPending && nextPending !== actingId) {
              syncLocalView(st, nextPending, true);
              return;
            }
          }

          syncLocalView(st, actingId, false);
          return;
        }

        const res = submitPlayerAction(st, playerId, action);
        persistLocalState(st);
        syncLocalView(st, playerId, false);
        if (res.advanced && res.phaseChangedTo && LOCAL_PHASE_PUSH[res.phaseChangedTo]) {
          const notif = LOCAL_PHASE_PUSH[res.phaseChangedTo];
          onPushNotify(notif.title, notif.body, notif.tone);
        }
        return;
      }
      void sendMultiplayerMessage({type: 'PLAYER_ACTION', action});
    },
    [onPushNotify, persistLocalState, playerId, sendMultiplayerMessage, syncLocalView]
  );

  const sendWhisper = useCallback(
    (receiverId: string, text: string) => {
      const cleanText = text.trim();
      if (!cleanText || !receiverId) return;
      const st = soloStateRef.current;
      if (st) {
        const senderId =
          st.mode === 'PASS_AND_PLAY' ? activeLocalPlayerIdRef.current : playerId;
        if (senderId === PUBLIC_TABLE_VIEWER_ID) return;
        const res = handleWhisperSubmission(st, senderId, receiverId, cleanText);
        persistLocalState(st);
        syncLocalView(st, senderId, false);
        if (res && res.eavesdrops.some((e) => e.interceptedBy === senderId)) {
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
    [onPushNotify, persistLocalState, playerId, sendMultiplayerMessage, syncLocalView]
  );

  const sendChat = useCallback(
    (
      text: string,
      channel: 'PUBLIC' | 'TRAITORS',
      tactical?: {intent: TacticalIntent; targetId: string}
    ) => {
      const st = soloStateRef.current;
      if (st) {
        const senderId =
          st.mode === 'PASS_AND_PLAY' ? activeLocalPlayerIdRef.current : playerId;
        if (senderId === PUBLIC_TABLE_VIEWER_ID) return;
        handleChatSubmission(st, senderId, text, channel, tactical);
        persistLocalState(st);
        syncLocalView(st, senderId, false);
        return;
      }
      void sendMultiplayerMessage({type: 'CHAT_MESSAGE', text, channel, tactical});
    },
    [persistLocalState, playerId, sendMultiplayerMessage, syncLocalView]
  );

  // Cleanup socket/SSE on unmount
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
    customServerUrl,
    setCustomServerUrl,
    hasLocalBackend,
    handoffLocked,
    handoffTarget,
    unlockHandoff,
    switchPassAndPlayViewer,
    addPassAndPlayPlayer,
    removePassAndPlayPlayer,
    view,
    wsStatus,
    error,
    clearError: () => setError(null),
    hasSavedSolo,
    createMultiplayerRoom,
    joinMultiplayerRoom,
    startSoloOfflineLobby,
    startPassAndPlayLobby,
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
