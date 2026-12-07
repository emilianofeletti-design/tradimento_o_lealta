import {useCallback, useEffect, useRef, useState} from 'react';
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
  MatchTactics,
  MissionStance,
  Role,
  RoomGameState,
  TacticalIntent,
} from '../engine/types.ts';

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

const LOCAL_PHASE_PUSH: Record<string, {title: string; body: string; tone?: 'gold' | 'danger' | 'emerald'}> = {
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
  const [wsStatus, setWsStatus] = useState<'IDLE' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING'>('IDLE');
  const [error, setError] = useState<string | null>(null);
  const [hasSavedSolo, setHasSavedSolo] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(localStorage.getItem(SOLO_SAVE_KEY));
  });

  const soloStateRef = useRef<RoomGameState | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const activeRoomRef = useRef<{roomCode: string; name: string} | null>(null);
  const hasSyncedRoomRef = useRef<boolean>(false);
  const reconnectTimerRef = useRef<number | null>(null);

  const setPlayerName = useCallback((name: string) => {
    setPlayerNameState(name);
    if (typeof window !== 'undefined') {
      localStorage.setItem(PLAYER_NAME_KEY, name);
    }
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

  const closeSocket = useCallback(() => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    activeRoomRef.current = null;
    setWsStatus('IDLE');
  }, []);

  const openWebSocket = useCallback(
    (onOpenPayload: Record<string, unknown>, roomMeta?: {roomCode: string; name: string}) => {
      closeSocket();
      setError(null);
      setWsStatus('CONNECTING');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;
      hasSyncedRoomRef.current = false;
      if (roomMeta) activeRoomRef.current = roomMeta;

      ws.onopen = () => {
        setWsStatus('CONNECTED');
        ws.send(JSON.stringify(onOpenPayload));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'STATE_SYNC' && msg.payload) {
            const synced = msg.payload as ClientGameView;
            hasSyncedRoomRef.current = true;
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
            setError(msg.payload.message);
            if (!hasSyncedRoomRef.current) {
              activeRoomRef.current = null;
            }
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onerror = () => {
        setError('Connessione al server persa. Puoi riprovare o giocare in Modalità Offline.');
      };

      ws.onclose = () => {
        if (!activeRoomRef.current) {
          setWsStatus('IDLE');
          return;
        }
        setWsStatus('RECONNECTING');
        const rejoin = activeRoomRef.current;
        reconnectTimerRef.current = window.setTimeout(() => {
          openWebSocket(
            {
              type: 'JOIN_ROOM',
              roomCode: rejoin.roomCode,
              playerId,
              playerName: rejoin.name,
              avatarId: playerAvatarId,
            },
            rejoin
          );
        }, 2500);
      };
    },
    [closeSocket, onPushNotify, playerAvatarId, playerId, playerName]
  );

  // Create online multiplayer room
  const createMultiplayerRoom = useCallback(
    (name: string, tactics?: MatchTactics) => {
      const cleanName = name.trim() || 'Capitano';
      setPlayerName(cleanName);
      soloStateRef.current = null;
      openWebSocket({
        type: 'CREATE_ROOM',
        playerId,
        playerName: cleanName,
        avatarId: playerAvatarId,
        tactics,
      });
    },
    [openWebSocket, playerAvatarId, playerId, setPlayerName]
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
    [openWebSocket, playerAvatarId, playerId, setPlayerName]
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
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({type: 'UPDATE_AVATAR', avatarId: nextAvatarId}));
      }
    },
    [persistSoloState, playerId]
  );

  const reshuffleBotAvatars = useCallback(() => {
    if (soloStateRef.current) {
      updatePlayerAvatar(soloStateRef.current, playerId, 'RESHUFFLE_BOTS');
      persistSoloState(soloStateRef.current);
      setView(projectStateForPlayer(soloStateRef.current, playerId));
      return;
    }
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({type: 'UPDATE_AVATAR', avatarId: 'RESHUFFLE_BOTS'}));
    }
  }, [persistSoloState, playerId]);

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
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({type: 'LEAVE_ROOM'}));
    }
    closeSocket();
    soloStateRef.current = null;
    setView(null);
    setError(null);
  }, [closeSocket]);

  const updateTactics = useCallback(
    (patch: Partial<MatchTactics>) => {
      if (soloStateRef.current) {
        updateRoomTactics(soloStateRef.current, patch);
        persistSoloState(soloStateRef.current);
        setView(projectStateForPlayer(soloStateRef.current, playerId));
        return;
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({type: 'UPDATE_TACTICS', tactics: patch}));
      }
    },
    [persistSoloState, playerId]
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
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({type: 'START_MATCH'}));
      }
    },
    [onPushNotify, persistSoloState, playerId]
  );

  const restartToLobby = useCallback(() => {
    if (soloStateRef.current) {
      resetRoomToLobby(soloStateRef.current);
      persistSoloState(soloStateRef.current);
      setView(projectStateForPlayer(soloStateRef.current, playerId));
      return;
    }
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({type: 'RESTART_TO_LOBBY'}));
    }
  }, [persistSoloState, playerId]);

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
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({type: 'PLAYER_ACTION', action}));
      }
    },
    [onPushNotify, persistSoloState, playerId]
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
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({type: 'SEND_WHISPER', receiverId, text: cleanText}));
      }
    },
    [onPushNotify, persistSoloState, playerId]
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
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({type: 'CHAT_MESSAGE', text, channel, tactical})
        );
      }
    },
    [persistSoloState, playerId]
  );

  // Cleanup socket on unmount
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
