import {
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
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
  GamePhase,
  MatchTactics,
  MissionStance,
  RoomGameState,
  TacticalIntent,
} from '../engine/types.ts';
import {OperationType, auth, db, handleFirestoreError} from '../firebase.ts';

const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

interface FirestoreRoomDoc {
  roomCode: string;
  originalHostUid: string;
  hostUid: string;
  phase: GamePhase;
  status: 'OPEN' | 'IN_PROGRESS' | 'CLOSED';
  memberUids: string[];
  maxMembers: number;
  state: RoomGameState;
  stateVersion: number;
  lastActorUid: string;
}

export type CloudCommand =
  | {type: 'UPDATE_AVATAR'; avatarId: string}
  | {type: 'UPDATE_TACTICS'; tactics: Partial<MatchTactics>}
  | {type: 'START_MATCH'}
  | {type: 'RESTART_TO_LOBBY'}
  | {
      type: 'PLAYER_ACTION';
      action:
        | {type: 'CONFIRM_READY'}
        | {type: 'MISSION_STANCE'; stance: MissionStance}
        | {type: 'MINI_GAME_SUBMIT'; won: boolean; answer?: string}
        | {type: 'BANISHMENT_VOTE'; targetId: string}
        | {type: 'NIGHT_ACTION'; targetId: string; mode?: 'MURDER' | 'RECRUIT'}
        | {type: 'FIRE_CHOICE'; choice: FireChoice}
        | {type: 'FORCE_ADVANCE'};
    }
  | {type: 'SEND_WHISPER'; receiverId: string; text: string}
  | {
      type: 'CHAT_MESSAGE';
      text: string;
      channel: 'PUBLIC' | 'TRAITORS';
      tactical?: {intent: TacticalIntent; targetId: string};
    }
  | {type: 'LEAVE_ROOM'}
  | {type: 'CHECK_TIMER'};

function sanitizeDisplayName(name: string, fallback: string): string {
  const cleaned = name.trim().slice(0, 24);
  return cleaned.length >= 1 ? cleaned : fallback;
}

function sanitizeAvatarId(avatarId?: string): string {
  const cleaned = (avatarId || 'av_01').trim().slice(0, 32);
  return SAFE_ID_REGEX.test(cleaned) ? cleaned : 'av_01';
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      return 0 as unknown as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    out[k] = stripUndefinedDeep(v);
  }
  return out as T;
}

function prepareStateForFirestore(state: RoomGameState): RoomGameState {
  const bounded: RoomGameState = {
    ...state,
    chat: state.chat.slice(-120),
    chronicle: state.chronicle.slice(-80),
    whispers: (state.whispers ?? []).slice(-100),
    eavesdrops: (state.eavesdrops ?? []).slice(-40),
    usedEventTitles: (state.usedEventTitles ?? []).slice(-40),
    usedMiniGameKeys: (state.usedMiniGameKeys ?? []).slice(-40),
  };
  return stripUndefinedDeep(bounded);
}

function hydrateStateFromFirestore(raw: RoomGameState): RoomGameState {
  const clone = structuredClone(raw);
  clone.usedEventTitles = clone.usedEventTitles ?? [];
  clone.usedMiniGameKeys = clone.usedMiniGameKeys ?? [];
  clone.whispers = clone.whispers ?? [];
  clone.eavesdrops = clone.eavesdrops ?? [];
  clone.chat = clone.chat ?? [];
  clone.chronicle = clone.chronicle ?? [];
  clone.challengeSubmissions = clone.challengeSubmissions ?? {};
  clone.readyConfirmations = clone.readyConfirmations ?? {};
  clone.missionActions = clone.missionActions ?? {};
  clone.banishmentVotes = clone.banishmentVotes ?? {};
  clone.nightTraitorTargets = clone.nightTraitorTargets ?? {};
  clone.nightFaithfulNotes = clone.nightFaithfulNotes ?? {};
  clone.fireChoices = clone.fireChoices ?? {};
  clone.relationalDb = clone.relationalDb ?? {
    trust: {},
    suspicion: {},
    credibility: {},
    heat: {},
    alliances: [],
    voteHistory: [],
    statements: [],
  };
  return clone;
}

function isPermissionDeniedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as {code?: unknown}).code)
      : '';
  return (
    code.includes('permission-denied') ||
    msg.toLowerCase().includes('missing or insufficient permissions')
  );
}

export async function createCloudRoom(params: {
  playerName: string;
  avatarId?: string;
  tactics?: MatchTactics;
}): Promise<{roomCode: string; view: ClientGameView}> {
  if (!db || !auth) {
    throw new Error('Configurazione Firebase Cloud mancante.');
  }
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Devi accedere con Google per creare una stanza cloud.');
  }

  const displayName = sanitizeDisplayName(params.playerName, 'Capitano');
  const avatarId = sanitizeAvatarId(params.avatarId);

  for (let attempt = 0; attempt < 8; attempt++) {
    const roomCode = generateRoomCode();
    if (!ROOM_CODE_REGEX.test(roomCode)) continue;

    const roomPath = `rooms/${roomCode}`;
    const roomRef = doc(db, 'rooms', roomCode);
    const memberRef = doc(db, 'rooms', roomCode, 'members', uid);

    const state = createInitialRoomState({
      roomCode,
      mode: 'MULTIPLAYER',
      hostId: uid,
      hostName: displayName,
      hostAvatarId: avatarId,
      tactics: params.tactics,
    });
    const cleanState = prepareStateForFirestore(state);

    try {
      const created = await runTransaction(db, async (tx) => {
        const existing = await tx.get(roomRef);
        if (existing.exists()) {
          return false;
        }
        tx.set(roomRef, {
          roomCode,
          originalHostUid: uid,
          hostUid: uid,
          phase: cleanState.phase,
          status: 'OPEN',
          memberUids: [uid],
          maxMembers: 12,
          state: cleanState,
          stateVersion: 1,
          lastActorUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(memberRef, {
          uid,
          roomCode,
          displayName,
          avatarId,
          role: 'HOST',
          status: 'ACTIVE',
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      });

      if (created) {
        return {roomCode, view: projectStateForPlayer(cleanState, uid)};
      }
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        handleFirestoreError(err, OperationType.CREATE, roomPath);
      }
      throw err;
    }
  }

  throw new Error('Impossibile generare un codice stanza univoco. Riprova.');
}

export async function joinCloudRoom(params: {
  roomCode: string;
  playerName: string;
  avatarId?: string;
}): Promise<{ok: true; roomCode: string; view: ClientGameView} | {ok: false; error: string}> {
  if (!db || !auth) {
    return {ok: false, error: 'Configurazione Firebase Cloud mancante.'};
  }
  const uid = auth.currentUser?.uid;
  if (!uid) {
    return {ok: false, error: 'Devi accedere con Google per entrare in una stanza cloud.'};
  }

  const roomCode = params.roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (!ROOM_CODE_REGEX.test(roomCode)) {
    return {ok: false, error: 'Inserisci un codice stanza valido (6 caratteri).'};
  }

  const displayName = sanitizeDisplayName(params.playerName, 'Ospite');
  const avatarId = sanitizeAvatarId(params.avatarId);
  const roomPath = `rooms/${roomCode}`;
  const roomRef = doc(db, 'rooms', roomCode);
  const memberRef = doc(db, 'rooms', roomCode, 'members', uid);

  try {
    const result = await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) {
        return {
          ok: false as const,
          error: `Stanza ${roomCode} non trovata. Verifica il codice condiviso.`,
        };
      }

      const roomData = roomSnap.data() as FirestoreRoomDoc;
      if (roomData.status === 'CLOSED') {
        return {ok: false as const, error: 'Questa stanza è stata chiusa.'};
      }

      const memberSnap = await tx.get(memberRef);
      const state = hydrateStateFromFirestore(roomData.state);
      const alreadyMember = roomData.memberUids.includes(uid);

      const joinRes = addHumanPlayer(state, uid, displayName, avatarId);
      if (!joinRes.ok) {
        return {ok: false as const, error: joinRes.error || 'Accesso negato alla stanza.'};
      }

      const cleanState = prepareStateForFirestore(state);

      if (!alreadyMember) {
        if (roomData.status !== 'OPEN' || roomData.phase !== 'LOBBY') {
          return {ok: false as const, error: 'La partita è già iniziata.'};
        }
        if (roomData.memberUids.length >= roomData.maxMembers) {
          return {ok: false as const, error: 'La stanza è al completo (massimo 12 giocatori).'};
        }

        tx.update(roomRef, {
          memberUids: [...roomData.memberUids, uid],
          state: cleanState,
          stateVersion: roomData.stateVersion + 1,
          lastActorUid: uid,
          updatedAt: serverTimestamp(),
        });

        if (memberSnap.exists()) {
          tx.update(memberRef, {
            displayName,
            avatarId,
            role: 'PLAYER',
            status: 'ACTIVE',
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(memberRef, {
            uid,
            roomCode,
            displayName,
            avatarId,
            role: 'PLAYER',
            status: 'ACTIVE',
            joinedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        tx.update(roomRef, {
          phase: cleanState.phase,
          status: roomData.status,
          state: cleanState,
          stateVersion: roomData.stateVersion + 1,
          lastActorUid: uid,
          updatedAt: serverTimestamp(),
        });
        if (memberSnap.exists() && memberSnap.data()?.status === 'ACTIVE') {
          tx.update(memberRef, {
            displayName,
            avatarId,
            updatedAt: serverTimestamp(),
          });
        }
      }

      return {ok: true as const, roomCode, view: projectStateForPlayer(cleanState, uid)};
    });

    return result;
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return {
        ok: false,
        error: `Impossibile accedere alla stanza ${roomCode}: potrebbe essere già iniziata o chiusa.`,
      };
    }
    throw err;
  }
}

export async function mutateCloudRoom(params: {
  roomCode: string;
  command: CloudCommand;
}): Promise<{
  ok: boolean;
  view?: ClientGameView;
  left?: boolean;
  error?: string;
  eavesdropNotif?: boolean;
}> {
  if (!db || !auth) {
    return {ok: false, error: 'Configurazione Firebase Cloud mancante.'};
  }
  const uid = auth.currentUser?.uid;
  if (!uid) {
    return {ok: false, error: 'Sessione cloud non attiva.'};
  }

  const roomCode = params.roomCode.toUpperCase().trim();
  const roomPath = `rooms/${roomCode}`;
  const roomRef = doc(db, 'rooms', roomCode);
  const memberRef = doc(db, 'rooms', roomCode, 'members', uid);

  try {
    return await runTransaction(db, async (tx) => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) {
        return {ok: false, error: 'La stanza non esiste più.'};
      }

      const roomData = roomSnap.data() as FirestoreRoomDoc;
      if (roomData.status === 'CLOSED') {
        return {ok: false, error: 'La stanza è stata chiusa.'};
      }
      if (!roomData.memberUids.includes(uid)) {
        return {ok: false, error: 'Non fai più parte di questa stanza.'};
      }

      const needMemberSnap =
        params.command.type === 'LEAVE_ROOM' || params.command.type === 'UPDATE_AVATAR';
      const memberSnap = needMemberSnap ? await tx.get(memberRef) : null;

      const state = hydrateStateFromFirestore(roomData.state);
      const actor = state.players.find((p) => p.id === uid);
      if (!actor) {
        return {ok: false, error: 'Giocatore non presente nella stanza.'};
      }
      actor.connected = true;

      let eavesdropNotif = false;

      if (params.command.type === 'LEAVE_ROOM') {
        leaveRoomPlayer(state, uid);
        const cleanState = prepareStateForFirestore(state);
        const remainingHumans = cleanState.players.filter((p) => !p.isBot && !p.hasLeft);

        if (remainingHumans.length === 0) {
          tx.update(roomRef, {
            phase: cleanState.phase,
            status: 'CLOSED',
            hostUid: roomData.hostUid,
            memberUids: roomData.memberUids,
            state: cleanState,
            stateVersion: roomData.stateVersion + 1,
            lastActorUid: uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          const nextMemberUids = remainingHumans.map((p) => p.id);
          const nextHost =
            remainingHumans.find((p) => p.isHost)?.id || remainingHumans[0].id;
          tx.update(roomRef, {
            phase: cleanState.phase,
            status: cleanState.phase === 'LOBBY' ? 'OPEN' : 'IN_PROGRESS',
            hostUid: nextHost,
            memberUids: nextMemberUids,
            state: cleanState,
            stateVersion: roomData.stateVersion + 1,
            lastActorUid: uid,
            updatedAt: serverTimestamp(),
          });
        }

        if (memberSnap?.exists() && memberSnap.data()?.status === 'ACTIVE') {
          tx.update(memberRef, {
            status: 'LEFT',
            updatedAt: serverTimestamp(),
          });
        }
        return {ok: true, left: true};
      }

      if (params.command.type === 'UPDATE_AVATAR') {
        const nextAvatar = params.command.avatarId;
        if (nextAvatar === 'RESHUFFLE_BOTS') {
          if (roomData.hostUid !== uid) return {ok: true, view: projectStateForPlayer(state, uid)};
          updatePlayerAvatar(state, uid, 'RESHUFFLE_BOTS');
        } else {
          const safeAvatar = sanitizeAvatarId(nextAvatar);
          updatePlayerAvatar(state, uid, safeAvatar);
          if (memberSnap?.exists() && memberSnap.data()?.status === 'ACTIVE') {
            tx.update(memberRef, {
              avatarId: safeAvatar,
              updatedAt: serverTimestamp(),
            });
          }
        }
        const cleanState = prepareStateForFirestore(state);
        tx.update(roomRef, {
          phase: cleanState.phase,
          status: roomData.status,
          state: cleanState,
          stateVersion: roomData.stateVersion + 1,
          lastActorUid: uid,
          updatedAt: serverTimestamp(),
        });
        return {ok: true, view: projectStateForPlayer(cleanState, uid)};
      }

      if (params.command.type === 'UPDATE_TACTICS') {
        if (roomData.hostUid !== uid) return {ok: true, view: projectStateForPlayer(state, uid)};
        updateRoomTactics(state, params.command.tactics);
        const cleanState = prepareStateForFirestore(state);
        tx.update(roomRef, {
          phase: cleanState.phase,
          status: roomData.status,
          maxMembers: 12,
          state: cleanState,
          stateVersion: roomData.stateVersion + 1,
          lastActorUid: uid,
          updatedAt: serverTimestamp(),
        });
        return {ok: true, view: projectStateForPlayer(cleanState, uid)};
      }

      if (params.command.type === 'START_MATCH') {
        if (roomData.hostUid !== uid) {
          return {ok: false, error: 'Solo l’host può avviare la partita.'};
        }
        const res = startMatch(state);
        if (!res.ok) {
          return {ok: false, error: res.error || 'Impossibile avviare la partita.'};
        }
        const cleanState = prepareStateForFirestore(state);
        tx.update(roomRef, {
          phase: cleanState.phase,
          status: 'IN_PROGRESS',
          maxMembers: 12,
          state: cleanState,
          stateVersion: roomData.stateVersion + 1,
          lastActorUid: uid,
          updatedAt: serverTimestamp(),
        });
        return {ok: true, view: projectStateForPlayer(cleanState, uid)};
      }

      if (params.command.type === 'RESTART_TO_LOBBY') {
        if (roomData.hostUid !== uid) return {ok: true, view: projectStateForPlayer(state, uid)};
        resetRoomToLobby(state);
        const cleanState = prepareStateForFirestore(state);
        tx.update(roomRef, {
          phase: 'LOBBY',
          status: 'OPEN',
          maxMembers: 12,
          state: cleanState,
          stateVersion: roomData.stateVersion + 1,
          lastActorUid: uid,
          updatedAt: serverTimestamp(),
        });
        return {ok: true, view: projectStateForPlayer(cleanState, uid)};
      }

      if (params.command.type === 'CHECK_TIMER') {
        if (
          !state.phaseEndsAt ||
          Date.now() < state.phaseEndsAt ||
          state.phase === 'LOBBY' ||
          state.phase === 'GAME_OVER'
        ) {
          return {ok: true, view: projectStateForPlayer(state, uid)};
        }
        const prevPhase = state.phase;
        forceAdvancePhase(state);
        if (state.phase === prevPhase) {
          return {ok: true, view: projectStateForPlayer(state, uid)};
        }
        const cleanState = prepareStateForFirestore(state);
        tx.update(roomRef, {
          phase: cleanState.phase,
          status: 'IN_PROGRESS',
          state: cleanState,
          stateVersion: roomData.stateVersion + 1,
          lastActorUid: uid,
          updatedAt: serverTimestamp(),
        });
        return {ok: true, view: projectStateForPlayer(cleanState, uid)};
      }

      if (params.command.type === 'PLAYER_ACTION') {
        submitPlayerAction(state, uid, params.command.action);
      } else if (params.command.type === 'SEND_WHISPER') {
        const res = handleWhisperSubmission(
          state,
          uid,
          params.command.receiverId,
          params.command.text
        );
        if (res && res.eavesdrops.some((e) => e.interceptedBy === uid)) {
          eavesdropNotif = true;
        }
      } else if (params.command.type === 'CHAT_MESSAGE') {
        const created = handleChatSubmission(
          state,
          uid,
          params.command.text,
          params.command.channel,
          params.command.tactical
        );
        if (!created) {
          return {ok: true, view: projectStateForPlayer(state, uid)};
        }
      }

      const cleanState = prepareStateForFirestore(state);
      tx.update(roomRef, {
        phase: cleanState.phase,
        status: roomData.status,
        state: cleanState,
        stateVersion: roomData.stateVersion + 1,
        lastActorUid: uid,
        updatedAt: serverTimestamp(),
      });

      return {ok: true, view: projectStateForPlayer(cleanState, uid), eavesdropNotif};
    });
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.UPDATE, roomPath);
    }
    throw err;
  }
}

export function subscribeCloudRoom(
  roomCode: string,
  uid: string,
  callbacks: {
    onSync: (view: ClientGameView, meta: {phase: GamePhase; isHost: boolean}) => void;
    onClosed: (reason: string) => void;
    onError: (err: unknown) => void;
  }
): Unsubscribe {
  if (!db) {
    callbacks.onClosed('Configurazione Firebase Cloud mancante.');
    return () => {};
  }
  const roomPath = `rooms/${roomCode}`;
  const roomRef = doc(db, 'rooms', roomCode);

  return onSnapshot(
    roomRef,
    (snap) => {
      if (!snap.exists()) {
        callbacks.onClosed('La stanza non esiste più.');
        return;
      }
      const data = snap.data() as FirestoreRoomDoc;
      if (data.status === 'CLOSED') {
        callbacks.onClosed('La stanza è stata chiusa.');
        return;
      }
      const state = hydrateStateFromFirestore(data.state);
      const view = projectStateForPlayer(state, uid);
      callbacks.onSync(view, {
        phase: state.phase,
        isHost: data.hostUid === uid,
      });
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.GET, roomPath);
        } catch (wrapped) {
          callbacks.onError(wrapped);
          return;
        }
      }
      callbacks.onError(error);
    }
  );
}
