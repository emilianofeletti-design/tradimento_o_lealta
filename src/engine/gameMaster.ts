import {
  applyBanishmentToDb,
  applyMissionToDb,
  applyNightMurderToDb,
  applyStatementToDb,
  clamp,
  createRelationalDb,
  decideBotBanishmentVote,
  decideBotFireChoice,
  decideBotMissionStance,
  decideBotNightTarget,
  decideBotSpontaneousWhisper,
  generateDeterministicBotStatements,
  nextRandom,
} from './decisionTree.ts';
import {
  createEavesdroppedFragment,
  decideBotMiniGameResult,
  generateProceduralChallenge,
} from './miniGames.ts';
import {
  generateContextualBotChatReplies,
  generateContextualBotWhisper,
  generateContextualTraitorChatReplies,
} from './nlpDialog.ts';
import {
  composeGmNarrative,
  composeNpcUtterance,
  getPronouns,
  getThemedMissionTitle,
  selectStoryArc,
} from './nlgCorpus.ts';
import {AVATAR_CATALOG, getAvatarById, getRandomAvatarId} from './avatars.ts';
import {ARCHETYPES, BOT_ROSTER, PLAYER_ACCENTS, getInitials} from './personalities.ts';
import type {
  ChatMessage,
  ChronicleEntry,
  ClientGameView,
  EavesdroppedFragment,
  FireChoice,
  GmEvent,
  MatchTactics,
  MissionStance,
  Player,
  ProjectedPlayer,
  Role,
  RoomGameState,
  TacticalIntent,
  WhisperMessage,
} from './types.ts';
import {TACTICS_PRESETS} from './types.ts';

let msgCounter = 1;
function makeId(prefix: string): string {
  msgCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${msgCounter}`;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

/**
 * Ensures all bots draw random unique character photos from the residual pool
 * of 40 portraits not currently selected by any human player.
 */
export function assignResidualBotAvatars(state: RoomGameState, reshuffleAll = false) {
  const humans = state.players.filter((p) => !p.isBot);
  const bots = state.players.filter((p) => p.isBot);

  const takenIds = new Set<string>();
  for (const h of humans) {
    if (h.avatarId && getAvatarById(h.avatarId) && !takenIds.has(h.avatarId)) {
      takenIds.add(h.avatarId);
    } else {
      const picked = getRandomAvatarId(takenIds);
      h.avatarId = picked;
      takenIds.add(picked);
    }
  }

  // Keep existing valid non-colliding bot avatars unless reshuffleAll is requested
  if (!reshuffleAll) {
    for (const b of bots) {
      if (b.avatarId && getAvatarById(b.avatarId) && !takenIds.has(b.avatarId)) {
        takenIds.add(b.avatarId);
      } else {
        b.avatarId = undefined;
      }
    }
  } else {
    for (const b of bots) {
      b.avatarId = undefined;
    }
  }

  // Shuffle remaining catalog randomly so NPCs pick at random from the residual portraits
  const residual = AVATAR_CATALOG.filter((a) => !takenIds.has(a.id)).slice();
  for (let i = residual.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = residual[i];
    residual[i] = residual[j];
    residual[j] = tmp;
  }

  for (const b of bots) {
    if (b.avatarId) continue;
    const isFem = getPronouns(b.name).subj === 'lei';
    const desiredGender: 'M' | 'F' = isFem ? 'F' : 'M';
    const genderIdx = residual.findIndex((a) => a.gender === desiredGender && !takenIds.has(a.id));
    const anyIdx = residual.findIndex((a) => !takenIds.has(a.id));
    const pickIdx = genderIdx >= 0 ? genderIdx : anyIdx;
    if (pickIdx >= 0) {
      const chosen = residual[pickIdx];
      b.avatarId = chosen.id;
      takenIds.add(chosen.id);
    } else {
      b.avatarId = getRandomAvatarId(takenIds);
      takenIds.add(b.avatarId);
    }
  }
}

export function createInitialRoomState(params: {
  roomCode: string;
  mode: 'MULTIPLAYER' | 'SOLO_OFFLINE' | 'PASS_AND_PLAY';
  hostId: string;
  hostName: string;
  hostAvatarId?: string;
  tactics?: MatchTactics;
}): RoomGameState {
  const seed = Math.floor(Math.random() * 1_000_000_000) + 1337;
  const validHostAvatar = getAvatarById(params.hostAvatarId)?.id ?? getRandomAvatarId();
  const host: Player = {
    id: params.hostId,
    name: params.hostName.trim() || 'Giocatore 1',
    initials: getInitials(params.hostName.trim() || 'G1'),
    accentHex: PLAYER_ACCENTS[0],
    avatarId: validHostAvatar,
    isBot: false,
    isHost: true,
    connected: true,
    alive: true,
    eliminatedBy: null,
    eliminatedRound: null,
    role: 'FAITHFUL',
    roleRevealedPublicly: false,
    hasShield: false,
  };

  const state: RoomGameState = {
    roomCode: params.roomCode,
    mode: params.mode,
    seed,
    rngStep: 0,
    phase: 'LOBBY',
    round: 0,
    prizePot: 0,
    maxPrizePot: 50000,
    phaseEndsAt: null,
    tactics: params.tactics ? {...params.tactics} : {...TACTICS_PRESETS.CLASSIC_CASTLE},
    players: [host],
    relationalDb: {
      trust: {},
      suspicion: {},
      credibility: {},
      heat: {},
      alliances: [],
      voteHistory: [],
      statements: [],
    },
    chat: [],
    chronicle: [],
    activeEvent: null,
    activeChallenge: null,
    challengeSubmissions: {},
    whispers: [],
    eavesdrops: [],
    readyConfirmations: {},
    missionActions: {},
    banishmentVotes: {},
    runoffCandidates: null,
    nightTraitorTargets: {},
    nightTraitorMode: 'MURDER',
    nightFaithfulNotes: {},
    fireChoices: {},
    lastResolution: null,
    winner: null,
    winReason: null,
    updatedAt: Date.now(),
  };

  if (params.mode === 'SOLO_OFFLINE') {
    syncBotRoster(state, state.tactics.totalBotFill);
  } else {
    if (!params.tactics) {
      state.tactics.totalBotFill = params.mode === 'PASS_AND_PLAY' ? 2 : 0;
    }
    if (state.tactics.totalBotFill > 0) {
      syncBotRoster(state, state.tactics.totalBotFill);
    }
    assignResidualBotAvatars(state);
  }

  return state;
}

export function resetRoomToLobby(state: RoomGameState) {
  state.phase = 'LOBBY';
  state.round = 0;
  state.prizePot = 0;
  state.maxPrizePot = 50000;
  state.phaseEndsAt = null;
  state.storyArc = undefined;
  state.usedEventTitles = [];
  state.usedMiniGameKeys = [];
  state.relationalDb = {
    trust: {},
    suspicion: {},
    credibility: {},
    heat: {},
    alliances: [],
    voteHistory: [],
    statements: [],
  };
  state.chat = [];
  state.chronicle = [];
  state.activeEvent = null;
  state.activeChallenge = null;
  state.challengeSubmissions = {};
  state.whispers = [];
  state.eavesdrops = [];
  state.readyConfirmations = {};
  state.missionActions = {};
  state.banishmentVotes = {};
  state.runoffCandidates = null;
  state.nightTraitorTargets = {};
  state.nightTraitorMode = 'MURDER';
  state.nightFaithfulNotes = {};
  state.fireChoices = {};
  state.lastResolution = null;
  state.winner = null;
  state.winReason = null;

  state.players = state.players.filter((p) => p.isBot || !p.hasLeft);
  for (const p of state.players) {
    p.alive = true;
    p.hasLeft = false;
    p.eliminatedBy = null;
    p.eliminatedRound = null;
    p.role = 'FAITHFUL';
    p.roleRevealedPublicly = false;
    p.hasShield = false;
    p.hasSpyPerk = false;
    p.wasRecruited = false;
  }

  if (!state.players.some((p) => !p.isBot && p.isHost)) {
    const firstHuman = state.players.find((p) => !p.isBot);
    if (firstHuman) firstHuman.isHost = true;
  }

  assignResidualBotAvatars(state);
  state.updatedAt = Date.now();
}

export function syncBotRoster(state: RoomGameState, desiredBotCount: number) {
  if (state.phase !== 'LOBBY') return;
  const humans = state.players.filter((p) => !p.isBot);
  const existingBotsById = new Map(
    state.players.filter((p) => p.isBot).map((b) => [b.id, b])
  );
  const maxBots = Math.max(0, Math.min(11, 12 - humans.length));
  const targetBots = Math.min(maxBots, Math.max(0, desiredBotCount));

  const existingNames = new Set(humans.map((h) => h.name.toLowerCase()));
  const bots: Player[] = [];

  for (let i = 0; i < BOT_ROSTER.length && bots.length < targetBots; i++) {
    const profile = BOT_ROSTER[i];
    if (existingNames.has(profile.name.toLowerCase())) continue;
    const botId = `bot_${i + 1}`;
    const prevBot = existingBotsById.get(botId);
    bots.push({
      id: botId,
      name: profile.name,
      initials: profile.initials,
      accentHex: profile.accentHex,
      avatarId: prevBot?.avatarId,
      isBot: true,
      isHost: false,
      connected: true,
      alive: true,
      eliminatedBy: null,
      eliminatedRound: null,
      role: 'FAITHFUL',
      roleRevealedPublicly: false,
      archetype: profile.archetype,
      hasShield: false,
    });
  }

  state.players = [...humans, ...bots];
  state.tactics.totalBotFill = bots.length;
  assignResidualBotAvatars(state);
  state.updatedAt = Date.now();
}

export function addHumanPlayer(
  state: RoomGameState,
  playerId: string,
  name: string,
  avatarId?: string
): {ok: boolean; error?: string} {
  const existing = state.players.find((p) => p.id === playerId);
  if (existing) {
    existing.connected = true;
    existing.hasLeft = false;
    if (name.trim()) {
      existing.name = name.trim().slice(0, 20);
      existing.initials = getInitials(existing.name);
    }
    if (avatarId && getAvatarById(avatarId)) {
      existing.avatarId = avatarId;
      assignResidualBotAvatars(state);
    }
    state.updatedAt = Date.now();
    return {ok: true};
  }

  if (state.phase !== 'LOBBY') {
    return {ok: false, error: 'La partita è già iniziata. Puoi solo rientrare con il tuo profilo.'};
  }

  const humans = state.players.filter((p) => !p.isBot);
  if (humans.length >= 12) {
    return {ok: false, error: 'La stanza ha raggiunto il limite massimo di 12 giocatori.'};
  }

  const takenHumanAvatars = new Set(humans.map((h) => h.avatarId).filter(Boolean) as string[]);
  const chosenAvatar =
    avatarId && getAvatarById(avatarId) && !takenHumanAvatars.has(avatarId)
      ? avatarId
      : getRandomAvatarId(takenHumanAvatars);

  const cleanName = name.trim().slice(0, 20) || `Ospite ${humans.length + 1}`;
  const accentHex = PLAYER_ACCENTS[humans.length % PLAYER_ACCENTS.length];
  const newPlayer: Player = {
    id: playerId,
    name: cleanName,
    initials: getInitials(cleanName),
    accentHex,
    avatarId: chosenAvatar,
    isBot: false,
    isHost: false,
    connected: true,
    alive: true,
    eliminatedBy: null,
    eliminatedRound: null,
    role: 'FAITHFUL',
    roleRevealedPublicly: false,
    hasShield: false,
  };

  // Insert before bots so humans are listed first
  const bots = state.players.filter((p) => p.isBot);
  const keptBots = bots.slice(0, Math.max(0, 12 - (humans.length + 1)));
  state.players = [...humans, newPlayer, ...keptBots];
  state.tactics.totalBotFill = keptBots.length;
  assignResidualBotAvatars(state);
  state.updatedAt = Date.now();
  return {ok: true};
}

export function removeLocalHumanPlayer(state: RoomGameState, playerId: string) {
  if (state.phase !== 'LOBBY') return;
  const target = state.players.find((p) => p.id === playerId && !p.isBot);
  if (!target || target.isHost) return;
  state.players = state.players.filter((p) => p.id !== playerId);
  assignResidualBotAvatars(state);
  state.updatedAt = Date.now();
}

export function getNextPendingHumanId(
  state: RoomGameState,
  afterPlayerId?: string
): string | null {
  const isPending = (p: Player): boolean => {
    if (p.isBot || !p.alive || p.hasLeft) return false;
    switch (state.phase) {
      case 'ROLE_REVEAL':
      case 'ROUND_TABLE':
      case 'BANISHMENT_REVEAL':
      case 'BREAKFAST_REVEAL':
        return !state.readyConfirmations[p.id];
      case 'MISSION':
        return !state.missionActions[p.id];
      case 'MINI_GAME':
        return !state.readyConfirmations[p.id];
      case 'BANISHMENT_VOTE':
        return !state.banishmentVotes[p.id];
      case 'NIGHT_CONCLAVE':
        return !(state.nightTraitorTargets[p.id] || state.nightFaithfulNotes[p.id]);
      case 'FIRE_OF_TRUTH':
        return !state.fireChoices[p.id];
      default:
        return false;
    }
  };

  const humans = state.players.filter((p) => !p.isBot && p.alive && !p.hasLeft);
  if (humans.length === 0) return null;
  if (afterPlayerId) {
    const startIdx = humans.findIndex((h) => h.id === afterPlayerId);
    if (startIdx >= 0) {
      for (let offset = 1; offset <= humans.length; offset++) {
        const candidate = humans[(startIdx + offset) % humans.length];
        if (isPending(candidate)) return candidate.id;
      }
      return null;
    }
  }
  return humans.find(isPending)?.id ?? null;
}

export function updatePlayerAvatar(
  state: RoomGameState,
  playerId: string,
  avatarId: string,
  reshuffleBots = false
) {
  const player = state.players.find((p) => p.id === playerId && !p.isBot);
  if (!player) return;
  if (avatarId === 'RESHUFFLE_BOTS') {
    assignResidualBotAvatars(state, true);
    state.updatedAt = Date.now();
    return;
  }
  if (!getAvatarById(avatarId)) return;
  const previousAvatar = player.avatarId;
  for (const other of state.players) {
    if (other.id !== player.id && other.avatarId === avatarId) {
      other.avatarId = other.isBot ? undefined : previousAvatar;
    }
  }
  player.avatarId = avatarId;
  assignResidualBotAvatars(state, reshuffleBots);
  state.updatedAt = Date.now();
}

export function updateRoomTactics(state: RoomGameState, patch: Partial<MatchTactics>) {
  if (state.phase !== 'LOBBY') return;
  state.tactics = {...state.tactics, ...patch};
  if (patch.totalBotFill !== undefined) {
    syncBotRoster(state, patch.totalBotFill);
  }
  state.updatedAt = Date.now();
}

function addChronicle(
  state: RoomGameState,
  title: string,
  body: string,
  tone: ChronicleEntry['tone'] = 'neutral'
) {
  state.chronicle.unshift({
    id: makeId('chr'),
    round: state.round,
    phase: state.phase,
    title,
    body,
    tone,
    timestamp: Date.now(),
  });
  if (state.chronicle.length > 60) {
    state.chronicle.length = 60;
  }
}

function addSystemChat(state: RoomGameState, text: string, channel: 'PUBLIC' | 'TRAITORS' = 'PUBLIC') {
  state.chat.push({
    id: makeId('sys'),
    round: state.round,
    phase: state.phase,
    channel: channel === 'TRAITORS' ? 'TRAITORS' : 'SYSTEM',
    senderId: null,
    senderName: 'Game Master',
    text,
    timestamp: Date.now(),
  });
  if (state.chat.length > 160) {
    state.chat = state.chat.slice(-160);
  }
}

function setPhaseTimer(state: RoomGameState, multiplier = 1) {
  if (
    state.tactics.turnDurationSec === 0 ||
    state.mode === 'SOLO_OFFLINE' ||
    state.mode === 'PASS_AND_PLAY'
  ) {
    state.phaseEndsAt = null;
  } else {
    state.phaseEndsAt = Date.now() + state.tactics.turnDurationSec * 1000 * multiplier;
  }
}

function selectProceduralEvent(state: RoomGameState): GmEvent | null {
  if (state.tactics.gmIntensity === 'CLASSIC' && state.round % 2 === 1) {
    return null;
  }

  const alive = state.players.filter((p) => p.alive);
  const aliveTraitors = alive.filter((p) => p.role === 'TRAITOR');
  const aliveFaithful = alive.filter((p) => p.role === 'FAITHFUL');
  const eliminated = state.players.filter((p) => !p.alive);
  const usedTitles = new Set(state.usedEventTitles ?? []);

  const pool: Array<{title: string; build: () => GmEvent}> = [
    {
      title: 'Cassa Blindata delle Torri',
      build: () => ({
        id: makeId('evt'),
        round: state.round,
        title: 'Cassa Blindata delle Torri',
        description:
          'Il Game Master raddoppia il bottino della prova di oggi, ma ogni sabotaggio sottrarrà il doppio.',
        effectLabel: 'Montepremi prova ×2',
        effectType: 'DOUBLE_PRIZE',
      }),
    },
    {
      title: 'Lettera Anonima sul Camino',
      build: () => {
        const traitor = aliveTraitors[Math.floor(nextRandom(state) * aliveTraitors.length)];
        const faithful = aliveFaithful[Math.floor(nextRandom(state) * aliveFaithful.length)];
        const pair =
          traitor && faithful
            ? nextRandom(state) > 0.5
              ? [traitor.name, faithful.name]
              : [faithful.name, traitor.name]
            : alive.slice(0, 2).map((p) => p.name);
        return {
          id: makeId('evt'),
          round: state.round,
          title: 'Lettera Anonima sul Camino',
          description:
            'Un sigillo di ceralacca lascia un indizio verificato alla Tavola Rotonda: osservate le loro reazioni.',
          effectLabel: `Indizio: almeno un Traditore tra ${pair[0]} e ${pair[1]}`,
          effectType: 'ANONYMOUS_DOSSIER',
          revealedClueText: `Dossier verificato: almeno uno tra ${pair[0]} e ${pair[1]} trama nell'ombra.`,
        };
      },
    },
    {
      title: 'Armeria Aperta',
      build: () => ({
        id: makeId('evt'),
        round: state.round,
        title: 'Armeria Aperta',
        description:
          'Due custodie contengono uno Scudo nella sala d’armi: chi cerca protezione oggi ha probabilità aumentate.',
        effectLabel: 'Scudo potenziato in prova',
        effectType: 'SHIELD_SURGE',
      }),
    },
    {
      title: 'Blackout nella Galleria',
      build: () => {
        for (const a of alive) {
          for (const b of alive) {
            if (a.id !== b.id && a.role !== 'TRAITOR') {
              state.relationalDb.suspicion[a.id][b.id] = clamp(
                (state.relationalDb.suspicion[a.id]?.[b.id] ?? 25) + 6,
                0,
                100
              );
            }
          }
        }
        return {
          id: makeId('evt'),
          round: state.round,
          title: 'Blackout nella Galleria',
          description:
            'Le luci si spengono per tre minuti. I sussurri alimentano la diffidenza in tutto il gruppo.',
          effectLabel: 'Sospetto collettivo +6%',
          effectType: 'PARANOIA_SPIKE',
        };
      },
    },
    {
      title: 'Giuramento della Tavola',
      build: () => ({
        id: makeId('evt'),
        round: state.round,
        title: 'Giuramento della Tavola',
        description:
          'Ogni difesa pubblica pronunciata oggi rafforza il legame di fiducia più velocemente, ma espone a rischi se l’alleato cade.',
        effectLabel: 'Alleanze accelerate',
        effectType: 'OATH_OF_TRUST',
      }),
    },
    {
      title: 'Profilo Psicologico dell’Ombra',
      build: () => {
        const sampleTraitor = aliveTraitors[Math.floor(nextRandom(state) * aliveTraitors.length)];
        const arch = sampleTraitor?.archetype ? ARCHETYPES[sampleTraitor.archetype] : null;
        const clue = arch
          ? `Nota psicologica: almeno uno dei Traditori possiede un profilo '${arch.label}' (${arch.summary.toLowerCase()}).`
          : 'Nota psicologica: almeno uno dei Traditori è noto per la sua fredda lucidità strategica.';
        return {
          id: makeId('evt'),
          round: state.round,
          title: 'Profilo Psicologico dell’Ombra',
          description:
            'Il Game Master rinviene un fascicolo riservato nella biblioteca: un ritratto caratteriale di chi agisce nell’ombra.',
          effectLabel: 'Indizio comportamentale svelato',
          effectType: 'ANONYMOUS_DOSSIER',
          revealedClueText: clue,
        };
      },
    },
    {
      title: 'Eco nei Corridoi di Pietra',
      build: () => ({
        id: makeId('evt'),
        round: state.round,
        title: 'Eco nei Corridoi di Pietra',
        description:
          'L’acustica delle volte amplifica i bisbigli: la sensibilità dell’origliamento sale per tutti i giocatori oggi.',
        effectLabel: 'Origliamenti potenziati',
        effectType: 'PARANOIA_SPIKE',
      }),
    },
    {
      title: 'Specchio delle Alleanze',
      build: () => {
        const sortedFaithful = [...aliveFaithful].sort(
          (a, b) => (state.relationalDb.credibility[b.id] ?? 0) - (state.relationalDb.credibility[a.id] ?? 0)
        );
        const honestSample = sortedFaithful[0];
        const clue = honestSample
          ? `Osservazione del Game Master: nei registri della prova precedente, la linea di ${honestSample.name} non mostra anomalie di sabotaggio.`
          : 'Osservazione del Game Master: due ospiti al tavolo stanno consolidando un patto silenzioso.';
        return {
          id: makeId('evt'),
          round: state.round,
          title: 'Specchio delle Alleanze',
          description:
            'Lo specchio del salone restituisce un frammento di verità: un alibi parziale agita le certezze della Tavola.',
          effectLabel: 'Alibi parziale emerso',
          effectType: 'OATH_OF_TRUST',
          revealedClueText: clue,
        };
      },
    },
    {
      title: 'Scommessa del Tesoriere',
      build: () => ({
        id: makeId('evt'),
        round: state.round,
        title: 'Scommessa del Tesoriere',
        description:
          'Il Tesoriere mette in palio il doppio dell’oro per la prova di oggi, ma chi tradisce farà saltare il banco.',
        effectLabel: 'Posta raddoppiata ×2',
        effectType: 'DOUBLE_PRIZE',
      }),
    },
    {
      title: 'Testamento del Caduto',
      build: () => {
        const fallen = eliminated[eliminated.length - 1];
        const t = aliveTraitors[0];
        const f = aliveFaithful[Math.floor(nextRandom(state) * aliveFaithful.length)];
        const suspectNames =
          t && f && t.id !== f.id
            ? nextRandom(state) > 0.5
              ? `${t.name} o ${f.name}`
              : `${f.name} o ${t.name}`
            : alive[0]?.name ?? 'un ospite silenzioso';
        const clue = fallen
          ? `Biglietto lasciato da ${fallen.name} prima di uscire: "Tenete d’occhio ${suspectNames}, qualcosa non torna."`
          : `Diario trovato in sala: "Uno tra ${suspectNames} evita sempre di esporsi per primo."`;
        return {
          id: makeId('evt'),
          round: state.round,
          title: 'Testamento del Caduto',
          description:
            'Il Game Master dissuggella una nota scritta in fretta e nascosta sotto un candelabro.',
          effectLabel: 'Indizio postumo sul tavolo',
          effectType: 'ANONYMOUS_DOSSIER',
          revealedClueText: clue,
        };
      },
    },
    {
      title: 'Campana della Mezzanotte',
      build: () => {
        const topHeat = [...alive].sort(
          (a, b) => (state.relationalDb.heat[b.id] ?? 0) - (state.relationalDb.heat[a.id] ?? 0)
        )[0];
        if (topHeat) {
          state.relationalDb.heat[topHeat.id] = clamp((state.relationalDb.heat[topHeat.id] ?? 0) + 8, 0, 100);
        }
        return {
          id: makeId('evt'),
          round: state.round,
          title: 'Campana della Mezzanotte',
          description:
            'Dodici rintocchi spezzano la quiete: i riflettori del gruppo si concentrano sui profili più esposti.',
          effectLabel: 'Pressione amplificata al tavolo',
          effectType: 'PARANOIA_SPIKE',
          revealedClueText: topHeat
            ? `Il clima al tavolo si infiamma: molti sguardi convergono su ${topHeat.name}.`
            : undefined,
        };
      },
    },
    {
      title: 'Chiave della Sala Segreta',
      build: () => ({
        id: makeId('evt'),
        round: state.round,
        title: 'Chiave della Sala Segreta',
        description:
          'Una chiave dimenticata apre l’accesso a uno Scudo nascosto: caccia aperta alla protezione notturna.',
        effectLabel: 'Scudo extra in gioco',
        effectType: 'SHIELD_SURGE',
      }),
    },
    {
      title: 'Registro delle Firme',
      build: () => {
        const sampleTraitor = aliveTraitors[0];
        const other = alive.find((p) => p.id !== sampleTraitor?.id && p.role === 'FAITHFUL');
        const third = alive.find((p) => p.id !== sampleTraitor?.id && p.id !== other?.id);
        const trio = [sampleTraitor?.name, other?.name, third?.name].filter(Boolean);
        // Shuffle trio deterministically
        if (trio.length === 3 && nextRandom(state) > 0.5) {
          const tmp = trio[0];
          trio[0] = trio[2];
          trio[2] = tmp;
        }
        return {
          id: makeId('evt'),
          round: state.round,
          title: 'Registro delle Firme',
          description:
            'Il registro della torre mostra tre firme recenti a inchiostro fresco: almeno una appartiene a un Traditore.',
          effectLabel: `Cerchio ristretto a ${trio.length} nomi`,
          effectType: 'ANONYMOUS_DOSSIER',
          revealedClueText:
            trio.length >= 2
              ? `Registro della Torre: almeno un Traditore si nasconde tra ${trio.join(', ')}.`
              : undefined,
        };
      },
    },
    {
      title: 'Tregua Apparente',
      build: () => {
        for (const a of alive) {
          for (const b of alive) {
            if (a.id !== b.id) {
              state.relationalDb.trust[a.id][b.id] = clamp(
                (state.relationalDb.trust[a.id]?.[b.id] ?? 0) + 4,
                -100,
                100
              );
            }
          }
        }
        return {
          id: makeId('evt'),
          round: state.round,
          title: 'Tregua Apparente',
          description:
            'Un brindisi distende gli animi prima della tempesta: la fiducia cresce, rendendo i tradimenti futuri più letali.',
          effectLabel: 'Fiducia +4% · Colpi di scena imminenti',
          effectType: 'OATH_OF_TRUST',
        };
      },
    },
  ];

  const freshPool = pool.filter((item) => !usedTitles.has(item.title));
  const activePool = freshPool.length > 0 ? freshPool : pool;
  const idx = (state.round + Math.floor(nextRandom(state) * activePool.length)) % activePool.length;
  const chosen = activePool[idx];
  state.usedEventTitles = [...(state.usedEventTitles ?? []), chosen.title];
  return chosen.build();
}

export function startMatch(
  state: RoomGameState,
  forcedUserRole?: Role
): {ok: boolean; error?: string} {
  if (state.players.length < 4) {
    return {ok: false, error: 'Servono almeno 4 giocatori (inclusi eventuali bot) per iniziare.'};
  }

  // Reset player status
  for (const p of state.players) {
    p.alive = true;
    p.eliminatedBy = null;
    p.eliminatedRound = null;
    p.role = 'FAITHFUL';
    p.roleRevealedPublicly = false;
    p.hasShield = false;
    p.wasRecruited = false;
  }

  const total = state.players.length;
  const numTraitors =
    state.tactics.traitorCount === 'AUTO'
      ? total >= 11
        ? 3
        : total >= 7
          ? 2
          : 1
      : Math.min(Math.max(1, Math.floor(total / 3)), state.tactics.traitorCount);

  // Deterministic Fisher-Yates shuffle for role assignment
  const indices = state.players.map((_, idx) => idx);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }

  let assigned = 0;
  if (forcedUserRole && state.mode === 'SOLO_OFFLINE') {
    const humanIdx = state.players.findIndex((p) => !p.isBot);
    if (humanIdx >= 0) {
      state.players[humanIdx].role = forcedUserRole;
      if (forcedUserRole === 'TRAITOR') assigned += 1;
      for (const idx of indices) {
        if (assigned >= numTraitors) break;
        if (idx === humanIdx) continue;
        state.players[idx].role = 'TRAITOR';
        assigned += 1;
      }
    }
  } else {
    for (let i = 0; i < numTraitors; i++) {
      state.players[indices[i]].role = 'TRAITOR';
    }
  }

  state.round = 1;
  state.prizePot = 0;
  state.maxPrizePot = total * 6000;
  const arcDef = selectStoryArc(state.seed + state.rngStep);
  state.storyArc = {
    id: arcDef.id,
    title: arcDef.title,
    subtitle: arcDef.subtitle,
    locationLabel: arcDef.locationLabel,
    openingHook: arcDef.openingHook,
  };
  state.usedEventTitles = [];
  state.usedMiniGameKeys = [];
  state.relationalDb = createRelationalDb(state.players, state);
  state.chat = [];
  state.chronicle = [];
  state.activeEvent = null;
  state.activeChallenge = null;
  state.challengeSubmissions = {};
  state.whispers = [];
  state.eavesdrops = [];
  state.readyConfirmations = {};
  state.missionActions = {};
  state.banishmentVotes = {};
  state.runoffCandidates = null;
  state.nightTraitorTargets = {};
  state.nightTraitorMode = 'MURDER';
  state.nightFaithfulNotes = {};
  state.fireChoices = {};
  state.lastResolution = null;
  state.winner = null;
  state.winReason = null;
  state.phase = 'ROLE_REVEAL';
  state.phaseEndsAt = null;

  // Auto-confirm bots on role reveal
  for (const p of state.players) {
    if (p.isBot) state.readyConfirmations[p.id] = true;
  }

  addChronicle(
    state,
    `Stagione: ${arcDef.title}`,
    `${arcDef.openingHook} ${total} ospiti siedono alla Tavola Rotonda di ${arcDef.locationLabel}: nell'ombra si celano ${numTraitors} ${
      numTraitors === 1 ? 'Traditore' : 'Traditori'
    }.`,
    'gold'
  );
  addSystemChat(
    state,
    `Benvenuti a "${arcDef.title}" (${arcDef.locationLabel}). ${arcDef.openingHook} ${numTraitors} ${
      numTraitors === 1 ? 'Traditore è stato scelto' : 'Traditori sono stati scelti'
    } in segreto. Confermate il vostro ruolo sul telefono.`
  );

  state.updatedAt = Date.now();
  return {ok: true};
}

function checkWinCondition(state: RoomGameState): boolean {
  const alive = state.players.filter((p) => p.alive);
  const traitors = alive.filter((p) => p.role === 'TRAITOR');
  const faithful = alive.filter((p) => p.role === 'FAITHFUL');

  if (traitors.length === 0) {
    state.winner = 'FAITHFUL';
    state.winReason = `Tutti i Traditori sono stati esiliati. I ${faithful.length} Leali sopravvissuti dividono il montepremi di €${state.prizePot.toLocaleString('it-IT')}.`;
    state.phase = 'GAME_OVER';
    state.phaseEndsAt = null;
    for (const p of state.players) p.roleRevealedPublicly = true;
    addChronicle(state, 'Vittoria dei Leali', state.winReason, 'emerald');
    addSystemChat(state, state.winReason);
    return true;
  }

  if (traitors.length >= faithful.length) {
    state.winner = 'TRAITOR';
    const potText = `€${state.prizePot.toLocaleString('it-IT')}`;
    if (traitors.length === 1) {
      const t = traitors[0];
      const p = getPronouns(t.name);
      const art = p.subj === 'lei' ? 'La Traditrice' : 'Il Traditore';
      state.winReason = `${art} (${t.name}) ha raggiunto la parità numerica al Castello e conquista l'intero montepremi di ${potText}.`;
    } else {
      const names = traitors.map((t) => t.name).join(' e ');
      state.winReason = `I Traditori (${names}) hanno raggiunto la parità numerica al Castello e conquistano l'intero montepremi di ${potText}.`;
    }
    state.phase = 'GAME_OVER';
    state.phaseEndsAt = null;
    for (const p of state.players) p.roleRevealedPublicly = true;
    addChronicle(state, 'Vittoria dei Traditori', state.winReason, 'danger');
    addSystemChat(state, state.winReason);
    return true;
  }

  return false;
}

function enterMissionPhase(state: RoomGameState) {
  state.phase = 'MISSION';
  state.missionActions = {};
  state.readyConfirmations = {};
  state.runoffCandidates = null;
  state.activeEvent = selectProceduralEvent(state);
  setPhaseTimer(state, 1);

  const eventNote = state.activeEvent
    ? ` Evento attivo: ${state.activeEvent.title} (${state.activeEvent.effectLabel}).`
    : '';
  const missionTitle = getThemedMissionTitle(state);
  const gmMiss = composeGmNarrative(state, {type: 'MISSION_OPEN', eventNote});
  addChronicle(state, `Giorno ${state.round} — ${missionTitle}`, gmMiss.chronicle, 'gold');
  addSystemChat(state, gmMiss.chat);
  if (state.activeEvent?.revealedClueText) {
    addSystemChat(state, state.activeEvent.revealedClueText);
  }
}

function resolveMissionPhase(state: RoomGameState) {
  const alive = state.players.filter((p) => p.alive);
  for (const p of alive) {
    if (!state.missionActions[p.id]) {
      state.missionActions[p.id] = p.isBot ? decideBotMissionStance(p, state) : 'CONTRIBUTE';
    }
    p.hasShield = false;
  }

  const mult = state.activeEvent?.effectType === 'DOUBLE_PRIZE' ? 2 : 1;
  let contributors = 0;
  let sabotagers = 0;
  const shieldSeekers: Player[] = [];

  for (const p of alive) {
    const stance = state.missionActions[p.id];
    if (stance === 'CONTRIBUTE') contributors += 1;
    else if (stance === 'SABOTAGE') sabotagers += 1;
    else if (stance === 'SEEK_SHIELD') shieldSeekers.push(p);
  }

  const rawDelta = Math.max(0, (contributors * 1250 - sabotagers * 1800) * mult);
  const potDelta = Math.min(state.maxPrizePot - state.prizePot, rawDelta);
  state.prizePot += potDelta;

  let shieldWinner: Player | null = null;
  if (state.tactics.shieldMode !== 'DISABLED' && shieldSeekers.length > 0) {
    const winnerIdx = Math.floor(nextRandom(state) * shieldSeekers.length);
    shieldWinner = shieldSeekers[winnerIdx];
    shieldWinner.hasShield = true;
  }

  applyMissionToDb(state, state.missionActions, sabotagers);

  state.lastResolution = {
    round: state.round,
    missionPotDelta: potDelta,
    missionSabotagedCount: sabotagers,
    shieldAwardedPubliclyTo:
      shieldWinner && state.tactics.shieldMode === 'PUBLIC' ? shieldWinner.id : null,
  };

  const shieldText =
    shieldWinner && state.tactics.shieldMode === 'PUBLIC'
      ? ` ${shieldWinner.name} conquista pubblicamente lo Scudo.`
      : shieldWinner && state.tactics.shieldMode === 'SECRET'
        ? ' Uno Scudo è stato assegnato in gran segreto.'
        : '';

  const gmRes = composeGmNarrative(state, {
    type: 'MISSION_RESULT',
    potDelta,
    sabotagers,
    shieldText,
  });
  addChronicle(
    state,
    `Esito Prova: +€${potDelta.toLocaleString('it-IT')}`,
    gmRes.chronicle,
    sabotagers > 0 ? 'danger' : 'emerald'
  );
  addSystemChat(
    state,
    `${gmRes.chat} Ora vi attende la Sfida d'abilità del Castello prima della Tavola Rotonda.`
  );

  enterMiniGamePhase(state);
}

function enterMiniGamePhase(state: RoomGameState) {
  state.phase = 'MINI_GAME';
  state.activeChallenge = generateProceduralChallenge(state);
  state.challengeSubmissions = {};
  state.readyConfirmations = {};
  setPhaseTimer(state, 1);

  // Auto-submit deterministic challenge outcome for all living bots
  const aliveBots = state.players.filter((p) => p.alive && p.isBot);
  for (const bot of aliveBots) {
    const won = decideBotMiniGameResult(bot, state.activeChallenge, state);
    state.challengeSubmissions[bot.id] = {
      won,
      answer: won ? (state.activeChallenge.cipherSolution || 'CORRETTO') : 'ERRATO',
    };
    state.readyConfirmations[bot.id] = true;
  }

  addChronicle(
    state,
    `Sfida: ${state.activeChallenge.title}`,
    `${state.activeChallenge.description} Premio: ${state.activeChallenge.rewardLabel}. Malus: ${state.activeChallenge.malusLabel}.`,
    'gold'
  );
  addSystemChat(
    state,
    `Nuova sfida al Castello: "${state.activeChallenge.title}". Risolvi il rompicapo per ottenere ${state.activeChallenge.rewardLabel} o subire ${state.activeChallenge.malusLabel}!`
  );
}

function resolveMiniGamePhase(state: RoomGameState) {
  const challenge = state.activeChallenge;
  if (!challenge) {
    enterRoundTablePhase(state);
    return;
  }

  const alive = state.players.filter((p) => p.alive);
  const winners: Player[] = [];
  const losers: Player[] = [];

  for (const p of alive) {
    const sub = state.challengeSubmissions[p.id];
    if (sub?.won) {
      winners.push(p);
      if (challenge.rewardType === 'SHIELD') {
        p.hasShield = true;
      } else if (challenge.rewardType === 'SPY_PERK') {
        p.hasSpyPerk = true;
      } else if (challenge.rewardType === 'SECRET_DOSSIER') {
        state.relationalDb.credibility[p.id] = clamp(
          (state.relationalDb.credibility[p.id] ?? 0) + 10,
          -100,
          100
        );
        if (!p.isBot && !sub.privateClue) {
          addChronicle(
            state,
            'Premio Dossier Segreto',
            `${p.name} ha ottenuto un frammento d'archivio riservato superando la sfida.`,
            'gold'
          );
        } else if (!p.isBot && sub.privateClue) {
          addChronicle(
            state,
            'Premio Dossier Segreto',
            `${p.name} ha ricevuto un indizio privato riservato nel proprio dossier.`,
            'gold'
          );
        }
      }
    } else {
      losers.push(p);
      if (challenge.malusType === 'HEAT_SPIKE') {
        state.relationalDb.heat[p.id] = (state.relationalDb.heat[p.id] ?? 0) + 18;
      } else if (challenge.malusType === 'PUBLIC_ACCUSATION') {
        state.relationalDb.heat[p.id] = (state.relationalDb.heat[p.id] ?? 0) + 14;
        for (const obs of alive) {
          if (obs.id !== p.id && obs.isBot) {
            state.relationalDb.suspicion[obs.id][p.id] = clamp(
              (state.relationalDb.suspicion[obs.id]?.[p.id] ?? 25) + 10,
              0,
              100
            );
          }
        }
      }
    }
  }

  if (challenge.rewardType === 'BONUS_POT' && winners.length > 0) {
    state.prizePot = Math.min(state.maxPrizePot, state.prizePot + 2500);
  }
  if (challenge.malusType === 'POT_LOSS' && losers.length > 0) {
    state.prizePot = Math.max(0, state.prizePot - 1500);
  }

  const winnerNames = winners.map((w) => w.name).join(', ') || 'Nessuno';
  const summary = `Sfida completata: ${winners.length} vincitori (${winnerNames}) su ${alive.length} finalisti.`;

  addChronicle(
    state,
    `Esito Sfida: ${challenge.title}`,
    summary,
    winners.length > 0 ? 'emerald' : 'danger'
  );
  addSystemChat(state, summary);

  enterRoundTablePhase(state);
}

function enterRoundTablePhase(state: RoomGameState) {
  const alive = state.players.filter((p) => p.alive);
  state.phase = 'ROUND_TABLE';
  state.readyConfirmations = {};
  for (const p of alive) {
    if (p.isBot) state.readyConfirmations[p.id] = true;
  }
  setPhaseTimer(state, 1.3);

  const gmRt = composeGmNarrative(state, {type: 'ROUND_TABLE_OPEN'});
  addSystemChat(state, gmRt.chat);

  // Deterministic bots immediately open the Round Table discussion
  const openingStatements = generateDeterministicBotStatements(state, {type: 'PHASE_OPEN'}, 3);
  for (const stmt of openingStatements) {
    const bot = state.players.find((p) => p.id === stmt.botId);
    if (!bot) continue;
    if (stmt.intent && stmt.targetId) {
      applyStatementToDb(state, bot.id, stmt.targetId, stmt.intent);
    }
    state.chat.push({
      id: makeId('msg'),
      round: state.round,
      phase: state.phase,
      channel: 'PUBLIC',
      senderId: bot.id,
      senderName: bot.name,
      text: stmt.text,
      intent: stmt.intent,
      targetId: stmt.targetId,
      timestamp: Date.now(),
    });
  }

  // Deterministic spontaneous bot whisper: bots proactively initiate secret hallway pacts
  const spontaneous = decideBotSpontaneousWhisper(state);
  if (spontaneous) {
    handleWhisperSubmission(
      state,
      spontaneous.senderBotId,
      spontaneous.receiverPlayerId,
      spontaneous.text
    );
  }
}

function enterBanishmentVotePhase(state: RoomGameState, runoffIds: string[] | null = null) {
  state.phase = 'BANISHMENT_VOTE';
  state.banishmentVotes = {};
  state.runoffCandidates = runoffIds;
  setPhaseTimer(state, 1);

  const runoffNames = runoffIds
    ? runoffIds
        .map((id) => state.players.find((p) => p.id === id)?.name)
        .filter(Boolean)
        .join(' e ')
    : undefined;
  const gmBanOpen = composeGmNarrative(state, {type: 'BANISHMENT_OPEN', runoffNames});
  addSystemChat(state, gmBanOpen.chat);
}

function resolveBanishmentVotePhase(state: RoomGameState) {
  const alive = state.players.filter((p) => p.alive);
  const candidates =
    state.runoffCandidates && state.runoffCandidates.length > 0
      ? state.runoffCandidates
      : alive.map((p) => p.id);

  // Bots cast deterministic votes; AFK humans default to highest group suspicion
  for (const p of alive) {
    if (!state.banishmentVotes[p.id]) {
      if (p.isBot) {
        const decision = decideBotBanishmentVote(p, state, candidates);
        state.banishmentVotes[p.id] = decision.targetId;
      } else {
        const fallback = candidates.find((id) => id !== p.id) ?? candidates[0];
        state.banishmentVotes[p.id] = fallback;
      }
    }
  }

  // Tally votes
  const tally: Record<string, string[]> = {};
  for (const [voterId, targetId] of Object.entries(state.banishmentVotes)) {
    if (!tally[targetId]) tally[targetId] = [];
    tally[targetId].push(voterId);
  }

  let maxVotes = 0;
  let topIds: string[] = [];
  for (const [targetId, voters] of Object.entries(tally)) {
    if (voters.length > maxVotes) {
      maxVotes = voters.length;
      topIds = [targetId];
    } else if (voters.length === maxVotes) {
      topIds.push(targetId);
    }
  }

  // Handle tie according to customizable group tactics (in endgame, repeated ties resolve via suspicion to prevent infinite Fire-of-Truth loops)
  let banishedId: string | null = null;
  const inEndgame = alive.length <= state.tactics.endgameThreshold;
  if (topIds.length > 1) {
    if (state.tactics.tieBreaker === 'RUNOFF' && !state.runoffCandidates) {
      const names = topIds
        .map((id) => state.players.find((p) => p.id === id)?.name)
        .filter(Boolean)
        .join(' e ');
      addChronicle(
        state,
        'Parità alla Tavola Rotonda',
        `Voto in parità (${maxVotes} voti ciascuno) tra ${names}. Si procede al ballottaggio immediato.`,
        'gold'
      );
      enterBanishmentVotePhase(state, topIds);
      return;
    } else if (state.tactics.tieBreaker === 'HIGHEST_SUSPICION' || inEndgame) {
      // Break tie deterministically via relational DB group suspicion
      const scored = topIds.map((id) => ({id, score: computeGroupSuspicionFor(state, id)}));
      scored.sort((a, b) => b.score - a.score);
      banishedId = scored[0].id;
      if (inEndgame && state.tactics.tieBreaker !== 'HIGHEST_SUSPICION') {
        const chosenName = state.players.find((p) => p.id === banishedId)?.name ?? 'un finalista';
        addChronicle(
          state,
          'Spareggio del Fuoco Finale',
          `In fase finale la parità non consente rinvii: l’indice di sospetto accumulato dal tavolo rompe lo stallo e indica ${chosenName}.`,
          'gold'
        );
      }
    } else {
      banishedId = null;
    }
  } else if (topIds.length === 1) {
    banishedId = topIds[0];
  }

  let revealedRole: Role | 'HIDDEN' | null = null;
  if (banishedId) {
    const banished = state.players.find((p) => p.id === banishedId);
    if (banished) {
      banished.alive = false;
      banished.eliminatedBy = 'BANISHED';
      banished.eliminatedRound = state.round;
      const remainingAfter = state.players.filter((p) => p.alive).length;
      const shouldHide =
        state.tactics.hideFinalRoles && remainingAfter <= state.tactics.endgameThreshold;
      if (shouldHide) {
        revealedRole = 'HIDDEN';
      } else {
        banished.roleRevealedPublicly = true;
        revealedRole = banished.role;
      }

      const gmBanRev = composeGmNarrative(state, {
        type: 'BANISHMENT_REVEAL',
        name: banished.name,
        votes: maxVotes,
        revealedRole,
      });

      addChronicle(
        state,
        `Esilio: ${banished.name}`,
        gmBanRev.chronicle,
        revealedRole === 'TRAITOR' ? 'emerald' : revealedRole === 'FAITHFUL' ? 'danger' : 'gold'
      );
      addSystemChat(state, gmBanRev.chat);
    }
  } else {
    const names = topIds
      .map((id) => state.players.find((p) => p.id === id)?.name)
      .filter(Boolean)
      .join(' e ');
    const gmTie = composeGmNarrative(state, {
      type: 'BANISHMENT_TIE',
      names: names || 'i candidati',
      votes: maxVotes,
      isRunoff: false,
    });
    addChronicle(state, 'Nessun Esilio', gmTie.chronicle, 'neutral');
    addSystemChat(state, gmTie.chat);
  }

  applyBanishmentToDb(state, state.banishmentVotes, banishedId, revealedRole);

  state.lastResolution = {
    round: state.round,
    banishedPlayerId: banishedId,
    banishedRole: revealedRole,
    voteTally: tally,
  };
  state.runoffCandidates = null;

  if (checkWinCondition(state)) return;

  state.phase = 'BANISHMENT_REVEAL';
  state.readyConfirmations = {};
  for (const p of state.players) {
    if (p.isBot || !p.alive) state.readyConfirmations[p.id] = true;
  }
  state.phaseEndsAt = null;
}

function enterNightConclavePhase(state: RoomGameState) {
  const alive = state.players.filter((p) => p.alive);
  if (alive.length <= state.tactics.endgameThreshold) {
    enterFireOfTruthPhase(state);
    return;
  }

  state.phase = 'NIGHT_CONCLAVE';
  state.nightTraitorTargets = {};
  state.nightFaithfulNotes = {};
  state.nightTraitorMode = 'MURDER';
  setPhaseTimer(state, 1);

  const aliveTraitors = alive.filter((p) => p.role === 'TRAITOR');
  const gmNight = composeGmNarrative(state, {type: 'NIGHT_OPEN'});
  addChronicle(state, `Notte ${state.round} — Torre dei Traditori`, gmNight.chronicle, 'neutral');
  addSystemChat(state, gmNight.chat);

  // Deterministic fellow traitor bot suggestion inside the private Traitor channel
  const botTraitor = aliveTraitors.find((t) => t.isBot);
  if (botTraitor) {
    const suggestedId = decideBotNightTarget(botTraitor, state);
    const targetPlayer = state.players.find((p) => p.id === suggestedId);
    const humanTraitor = aliveTraitors.find((t) => !t.isBot);
    state.chat.push({
      id: makeId('tmsg'),
      round: state.round,
      phase: state.phase,
      channel: 'TRAITORS',
      senderId: botTraitor.id,
      senderName: botTraitor.name,
      text: composeNpcUtterance({
        state,
        bot: botTraitor,
        speakerName: humanTraitor?.name ?? 'compagni',
        scenario: 'TRAITOR_SUGGEST_KILL',
        target: targetPlayer,
        evidencePolarity: 'TRAITOR_TOWER',
        closingTone: 'TRAITOR_PLAN',
      }),
      targetId: targetPlayer?.id,
      timestamp: Date.now(),
    });
  }
}

function resolveNightConclavePhase(state: RoomGameState) {
  const alive = state.players.filter((p) => p.alive);
  const aliveTraitors = alive.filter((p) => p.role === 'TRAITOR');
  const aliveFaithful = alive.filter((p) => p.role === 'FAITHFUL');

  const canRecruit =
    state.tactics.recruitmentEnabled && aliveTraitors.length === 1 && aliveFaithful.length >= 2;

  // If the sole surviving Traitor is a bot, let them strategically recruit at most once per match
  const soleTraitor = aliveTraitors.length === 1 ? aliveTraitors[0] : null;
  if (canRecruit && soleTraitor?.isBot) {
    const alreadyRecruited = state.players.some((p) => p.wasRecruited);
    const soleTraits = ARCHETYPES[soleTraitor.archetype ?? 'ANALYST'];
    const recruitChance = soleTraits.deception >= 75 ? 0.42 : 0.26;
    const wantsRecruit = !alreadyRecruited && alive.length >= 5 && nextRandom(state) < recruitChance;
    state.nightTraitorMode = wantsRecruit ? 'RECRUIT' : 'MURDER';
  }

  const effectiveMode = canRecruit && state.nightTraitorMode === 'RECRUIT' ? 'RECRUIT' : 'MURDER';

  // Bots choose night targets
  for (const t of aliveTraitors) {
    if (!state.nightTraitorTargets[t.id]) {
      state.nightTraitorTargets[t.id] = t.isBot
        ? decideBotNightTarget(t, state)
        : aliveFaithful[0]?.id ?? t.id;
    }
  }

  // Tally traitor votes
  const counts: Record<string, number> = {};
  for (const targetId of Object.values(state.nightTraitorTargets)) {
    counts[targetId] = (counts[targetId] ?? 0) + 1;
  }
  const chosenId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? aliveFaithful[0]?.id;
  const target = state.players.find((p) => p.id === chosenId);

  // Record faithful private notes into their own suspicion map
  for (const [fId, suspectId] of Object.entries(state.nightFaithfulNotes)) {
    if (state.relationalDb.suspicion[fId]) {
      state.relationalDb.suspicion[fId][suspectId] = clamp(
        (state.relationalDb.suspicion[fId][suspectId] ?? 30) + 15,
        0,
        100
      );
    }
  }

  let murderedId: string | null = null;
  let shieldBlocked = false;
  let recruited = false;

  if (target && target.role === 'FAITHFUL') {
    if (effectiveMode === 'RECRUIT') {
      target.role = 'TRAITOR';
      target.wasRecruited = true;
      recruited = true;
      const gmRec = composeGmNarrative(state, {type: 'BREAKFAST_RECRUIT'});
      addChronicle(state, `Alba ${state.round + 1} — Colazione al Castello`, gmRec.chronicle, 'gold');
      addSystemChat(state, gmRec.chat);
    } else if (target.hasShield) {
      shieldBlocked = true;
      target.hasShield = false;
      const gmSh = composeGmNarrative(state, {type: 'BREAKFAST_SHIELD'});
      addChronicle(state, `Alba ${state.round + 1} — Lo Scudo ha retto`, gmSh.chronicle, 'emerald');
      addSystemChat(state, gmSh.chat);
    } else {
      target.alive = false;
      target.eliminatedBy = 'MURDERED';
      target.eliminatedRound = state.round;
      target.roleRevealedPublicly = true;
      murderedId = target.id;
      applyNightMurderToDb(state, target.id);
      const gmMur = composeGmNarrative(state, {type: 'BREAKFAST_MURDER', victimName: target.name});
      addChronicle(
        state,
        `Alba ${state.round + 1} — ${target.name} non è a colazione`,
        gmMur.chronicle,
        'danger'
      );
      addSystemChat(state, gmMur.chat);
    }
  }

  // Clear all shields after night resolution
  for (const p of state.players) p.hasShield = false;

  state.lastResolution = {
    round: state.round,
    murderedPlayerId: murderedId,
    shieldBlockedMurder: shieldBlocked,
    recruitmentOccurred: recruited,
  };

  if (checkWinCondition(state)) return;

  state.phase = 'BREAKFAST_REVEAL';
  state.readyConfirmations = {};
  for (const p of state.players) {
    if (p.isBot || !p.alive) state.readyConfirmations[p.id] = true;
  }
  state.phaseEndsAt = null;
}

function enterFireOfTruthPhase(state: RoomGameState) {
  state.phase = 'FIRE_OF_TRUTH';
  state.fireChoices = {};
  setPhaseTimer(state, 1);

  const aliveCount = state.players.filter((p) => p.alive).length;
  const gmFire = composeGmNarrative(state, {type: 'FIRE_OF_TRUTH_OPEN', aliveCount});
  addChronicle(state, 'Fuoco della Verità — Finale', gmFire.chronicle, 'gold');
  addSystemChat(state, gmFire.chat);
}

function resolveFireOfTruthPhase(state: RoomGameState) {
  const alive = state.players.filter((p) => p.alive);
  for (const p of alive) {
    if (!state.fireChoices[p.id]) {
      state.fireChoices[p.id] = p.isBot ? decideBotFireChoice(p, state) : 'END_GAME';
    }
  }

  const wantsContinue = alive.some((p) => state.fireChoices[p.id] === 'BANISH_AGAIN');
  if (wantsContinue && alive.length > 2) {
    addChronicle(
      state,
      'Il Fuoco resta acceso',
      'Almeno un finalista sospetta ancora la presenza di un Traditore. Si torna alla Tavola Rotonda per un altro esilio!',
      'danger'
    );
    addSystemChat(
      state,
      'Qualcuno ha lanciato la polvere rossa nel fuoco: la partita continua con un nuovo esilio!'
    );
    state.round += 1;
    state.phase = 'ROUND_TABLE';
    state.readyConfirmations = {};
    for (const p of alive) {
      if (p.isBot) state.readyConfirmations[p.id] = true;
    }
    setPhaseTimer(state, 1);
    return;
  }

  // Game ends at Fire of Truth!
  const remainingTraitors = alive.filter((p) => p.role === 'TRAITOR');
  for (const p of state.players) p.roleRevealedPublicly = true;
  state.phase = 'GAME_OVER';
  state.phaseEndsAt = null;

  if (remainingTraitors.length > 0) {
    state.winner = 'TRAITOR';
    const potText = `€${state.prizePot.toLocaleString('it-IT')}`;
    if (remainingTraitors.length === 1) {
      const t = remainingTraitors[0];
      const p = getPronouns(t.name);
      state.winReason = `Al Fuoco della Verità i finalisti hanno scelto di fermarsi, ma ${t.name} era ${p.eTraditore}! Ruba l'intero montepremi di ${potText}.`;
    } else {
      const names = remainingTraitors.map((t) => t.name).join(' e ');
      state.winReason = `Al Fuoco della Verità i finalisti hanno scelto di fermarsi, ma ${names} erano Traditori! Rubano l'intero montepremi di ${potText}.`;
    }
    addChronicle(state, 'Inganno Finale — Vincono i Traditori', state.winReason, 'danger');
  } else {
    state.winner = 'FAITHFUL';
    const share = Math.round(state.prizePot / Math.max(1, alive.length));
    state.winReason = `Nessun Traditore rimasto al Fuoco della Verità! I ${alive.length} Leali si dividono €${state.prizePot.toLocaleString('it-IT')} (€${share.toLocaleString('it-IT')} a testa).`;
    addChronicle(state, 'Verità Svelata — Vincono i Leali', state.winReason, 'emerald');
  }
  addSystemChat(state, state.winReason);
}

function allAliveHumansConfirmed(
  state: RoomGameState,
  map: Record<string, unknown>,
  onlyRole?: Role
): boolean {
  const required = state.players.filter(
    (p) => !p.isBot && p.alive && !p.hasLeft && (!onlyRole || p.role === onlyRole)
  );
  if (required.length === 0) return true;
  return required.every((p) => Boolean(map[p.id]));
}

export function leaveRoomPlayer(
  state: RoomGameState,
  playerId: string
): {removed: boolean; advanced: boolean; phaseChangedTo?: string} {
  const idx = state.players.findIndex((p) => p.id === playerId && !p.isBot);
  if (idx < 0) return {removed: false, advanced: false};
  const leaving = state.players[idx];
  const prevPhase = state.phase;

  if (state.phase === 'LOBBY') {
    const wasHost = leaving.isHost;
    state.players.splice(idx, 1);
    if (wasHost) {
      const nextHost =
        state.players.find((p) => !p.isBot && !p.hasLeft && p.connected) ||
        state.players.find((p) => !p.isBot && !p.hasLeft);
      if (nextHost) nextHost.isHost = true;
    }
    assignResidualBotAvatars(state);
    state.updatedAt = Date.now();
    return {removed: true, advanced: false};
  }

  leaving.connected = false;
  leaving.hasLeft = true;
  if (leaving.isHost) {
    leaving.isHost = false;
    const nextHost =
      state.players.find((p) => !p.isBot && !p.hasLeft && p.connected) ||
      state.players.find((p) => !p.isBot && !p.hasLeft);
    if (nextHost) nextHost.isHost = true;
  }

  // If remaining active humans already submitted their actions for this phase, advance smoothly
  const hasRemainingHuman = state.players.some((p) => !p.isBot && !p.hasLeft);
  if (hasRemainingHuman && state.phase !== 'GAME_OVER') {
    const nightCombined: Record<string, boolean> = {};
    for (const id of Object.keys(state.nightTraitorTargets)) nightCombined[id] = true;
    for (const id of Object.keys(state.nightFaithfulNotes)) nightCombined[id] = true;

    const ready =
      (state.phase === 'ROLE_REVEAL' && allAliveHumansConfirmed(state, state.readyConfirmations)) ||
      (state.phase === 'MISSION' && allAliveHumansConfirmed(state, state.missionActions)) ||
      (state.phase === 'MINI_GAME' && allAliveHumansConfirmed(state, state.readyConfirmations)) ||
      (state.phase === 'ROUND_TABLE' && allAliveHumansConfirmed(state, state.readyConfirmations)) ||
      (state.phase === 'BANISHMENT_VOTE' && allAliveHumansConfirmed(state, state.banishmentVotes)) ||
      (state.phase === 'BANISHMENT_REVEAL' && allAliveHumansConfirmed(state, state.readyConfirmations)) ||
      (state.phase === 'NIGHT_CONCLAVE' && allAliveHumansConfirmed(state, nightCombined)) ||
      (state.phase === 'BREAKFAST_REVEAL' && allAliveHumansConfirmed(state, state.readyConfirmations)) ||
      (state.phase === 'FIRE_OF_TRUTH' && allAliveHumansConfirmed(state, state.fireChoices));

    if (ready) {
      forceAdvancePhase(state);
    }
  }

  state.updatedAt = Date.now();
  return {
    removed: true,
    advanced: state.phase !== prevPhase,
    phaseChangedTo: state.phase,
  };
}

export function submitPlayerAction(
  state: RoomGameState,
  playerId: string,
  action:
    | {type: 'CONFIRM_READY'}
    | {type: 'MISSION_STANCE'; stance: MissionStance}
    | {type: 'MINI_GAME_SUBMIT'; won: boolean; answer?: string}
    | {type: 'BANISHMENT_VOTE'; targetId: string}
    | {type: 'NIGHT_ACTION'; targetId: string; mode?: 'MURDER' | 'RECRUIT'}
    | {type: 'FIRE_CHOICE'; choice: FireChoice}
    | {type: 'FORCE_ADVANCE'}
): {advanced: boolean; phaseChangedTo?: string} {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return {advanced: false};
  const prevPhase = state.phase;

  if (action.type === 'FORCE_ADVANCE' && player.isHost) {
    forceAdvancePhase(state);
    state.updatedAt = Date.now();
    return {advanced: state.phase !== prevPhase, phaseChangedTo: state.phase};
  }

  if (!player.alive && state.phase !== 'ROLE_REVEAL') {
    if (
      state.mode === 'SOLO_OFFLINE' ||
      ((action.type === 'FORCE_ADVANCE' || action.type === 'CONFIRM_READY') && player.isHost)
    ) {
      forceAdvancePhase(state);
      state.updatedAt = Date.now();
      return {advanced: state.phase !== prevPhase, phaseChangedTo: state.phase};
    }
    return {advanced: false};
  }

  switch (state.phase) {
    case 'ROLE_REVEAL': {
      if (action.type === 'CONFIRM_READY') {
        state.readyConfirmations[playerId] = true;
        if (allAliveHumansConfirmed(state, state.readyConfirmations)) {
          enterMissionPhase(state);
        }
      }
      break;
    }
    case 'MISSION': {
      if (action.type === 'MISSION_STANCE') {
        state.missionActions[playerId] = action.stance;
        if (allAliveHumansConfirmed(state, state.missionActions)) {
          resolveMissionPhase(state);
        }
      }
      break;
    }
    case 'MINI_GAME': {
      if (action.type === 'MINI_GAME_SUBMIT') {
        if (!state.challengeSubmissions[playerId]) {
          let privateClue: string | undefined;
          if (action.won && state.activeChallenge?.rewardType === 'SECRET_DOSSIER') {
            const aliveOthers = state.players.filter((p) => p.alive && p.id !== playerId);
            const aliveTraitors = aliveOthers.filter((t) => t.role === 'TRAITOR');
            const aliveFaithfuls = aliveOthers.filter((f) => f.role === 'FAITHFUL');
            if (aliveTraitors.length > 0 && aliveFaithfuls.length > 0) {
              const tSample = aliveTraitors[Math.floor(nextRandom(state) * aliveTraitors.length)];
              const fSample = aliveFaithfuls[Math.floor(nextRandom(state) * aliveFaithfuls.length)];
              const ordered =
                nextRandom(state) > 0.5
                  ? [tSample.name, fSample.name]
                  : [fSample.name, tSample.name];
              privateClue = `Dossier Riservato: almeno uno tra ${ordered[0]} e ${ordered[1]} appartiene alla Torre dei Traditori.`;
            }
          }
          state.challengeSubmissions[playerId] = {
            won: Boolean(action.won),
            answer: action.answer || '',
            privateClue,
          };
        }
      } else if (action.type === 'CONFIRM_READY') {
        if (!state.challengeSubmissions[playerId]) {
          state.challengeSubmissions[playerId] = {won: false, answer: 'SALTATO'};
        }
        state.readyConfirmations[playerId] = true;
        if (allAliveHumansConfirmed(state, state.readyConfirmations)) {
          resolveMiniGamePhase(state);
        }
      }
      break;
    }
    case 'ROUND_TABLE': {
      if (action.type === 'CONFIRM_READY') {
        state.readyConfirmations[playerId] = true;
        if (allAliveHumansConfirmed(state, state.readyConfirmations)) {
          enterBanishmentVotePhase(state, null);
        }
      }
      break;
    }
    case 'BANISHMENT_VOTE': {
      if (action.type === 'BANISHMENT_VOTE' && action.targetId !== playerId) {
        state.banishmentVotes[playerId] = action.targetId;
        if (allAliveHumansConfirmed(state, state.banishmentVotes)) {
          resolveBanishmentVotePhase(state);
        }
      }
      break;
    }
    case 'BANISHMENT_REVEAL': {
      if (action.type === 'CONFIRM_READY') {
        state.readyConfirmations[playerId] = true;
        if (allAliveHumansConfirmed(state, state.readyConfirmations)) {
          enterNightConclavePhase(state);
        }
      }
      break;
    }
    case 'NIGHT_CONCLAVE': {
      if (action.type === 'NIGHT_ACTION') {
        if (player.role === 'TRAITOR') {
          state.nightTraitorTargets[playerId] = action.targetId;
          if (action.mode) state.nightTraitorMode = action.mode;
        } else {
          state.nightFaithfulNotes[playerId] = action.targetId;
        }
        const combined: Record<string, boolean> = {};
        for (const id of Object.keys(state.nightTraitorTargets)) combined[id] = true;
        for (const id of Object.keys(state.nightFaithfulNotes)) combined[id] = true;
        if (allAliveHumansConfirmed(state, combined)) {
          resolveNightConclavePhase(state);
        }
      }
      break;
    }
    case 'BREAKFAST_REVEAL': {
      if (action.type === 'CONFIRM_READY') {
        state.readyConfirmations[playerId] = true;
        if (allAliveHumansConfirmed(state, state.readyConfirmations)) {
          state.round += 1;
          const aliveCount = state.players.filter((p) => p.alive).length;
          if (aliveCount <= state.tactics.endgameThreshold) {
            enterFireOfTruthPhase(state);
          } else {
            enterMissionPhase(state);
          }
        }
      }
      break;
    }
    case 'FIRE_OF_TRUTH': {
      if (action.type === 'FIRE_CHOICE') {
        state.fireChoices[playerId] = action.choice;
        if (allAliveHumansConfirmed(state, state.fireChoices)) {
          resolveFireOfTruthPhase(state);
        }
      }
      break;
    }
    default:
      break;
  }

  state.updatedAt = Date.now();
  return {advanced: state.phase !== prevPhase, phaseChangedTo: state.phase};
}

export function forceAdvancePhase(state: RoomGameState) {
  switch (state.phase) {
    case 'ROLE_REVEAL':
      enterMissionPhase(state);
      break;
    case 'MISSION':
      resolveMissionPhase(state);
      break;
    case 'MINI_GAME':
      resolveMiniGamePhase(state);
      break;
    case 'ROUND_TABLE':
      enterBanishmentVotePhase(state, null);
      break;
    case 'BANISHMENT_VOTE':
      resolveBanishmentVotePhase(state);
      break;
    case 'BANISHMENT_REVEAL':
      enterNightConclavePhase(state);
      break;
    case 'NIGHT_CONCLAVE':
      resolveNightConclavePhase(state);
      break;
    case 'BREAKFAST_REVEAL': {
      state.round += 1;
      const aliveCount = state.players.filter((p) => p.alive).length;
      if (aliveCount <= state.tactics.endgameThreshold) {
        enterFireOfTruthPhase(state);
      } else {
        enterMissionPhase(state);
      }
      break;
    }
    case 'FIRE_OF_TRUTH':
      resolveFireOfTruthPhase(state);
      break;
    default:
      break;
  }
  state.updatedAt = Date.now();
}

export function handleChatSubmission(
  state: RoomGameState,
  senderId: string,
  text: string,
  channel: 'PUBLIC' | 'TRAITORS',
  tactical?: {intent: TacticalIntent; targetId: string}
): ChatMessage | null {
  const sender = state.players.find((p) => p.id === senderId);
  if (!sender || !sender.alive) return null;
  if (channel === 'TRAITORS' && sender.role !== 'TRAITOR') return null;

  const trimmed = text.trim().slice(0, 280);
  if (!trimmed) return null;

  const msg: ChatMessage = {
    id: makeId('msg'),
    round: state.round,
    phase: state.phase,
    channel,
    senderId: sender.id,
    senderName: sender.name,
    text: trimmed,
    intent: tactical?.intent,
    targetId: tactical?.targetId,
    timestamp: Date.now(),
  };
  state.chat.push(msg);

  if (channel === 'PUBLIC') {
    if (tactical) {
      applyStatementToDb(state, sender.id, tactical.targetId, tactical.intent);
      const botReplies = generateDeterministicBotStatements(
        state,
        {
          type: 'PLAYER_STATEMENT',
          speakerId: sender.id,
          targetId: tactical.targetId,
          intent: tactical.intent,
        },
        2
      );
      for (const reply of botReplies) {
        const bot = state.players.find((p) => p.id === reply.botId);
        if (!bot) continue;
        if (reply.intent && reply.targetId) {
          applyStatementToDb(state, bot.id, reply.targetId, reply.intent);
        }
        state.chat.push({
          id: makeId('bmsg'),
          round: state.round,
          phase: state.phase,
          channel: 'PUBLIC',
          senderId: bot.id,
          senderName: bot.name,
          text: reply.text,
          intent: reply.intent,
          targetId: reply.targetId,
          timestamp: Date.now() + 10,
        });
      }
    } else if (
      state.phase !== 'LOBBY' &&
      state.phase !== 'GAME_OVER' &&
      state.phase !== 'NIGHT_CONCLAVE'
    ) {
      const botReplies = generateContextualBotChatReplies(state, sender.id, trimmed);
      for (const reply of botReplies) {
        const bot = state.players.find((p) => p.id === reply.botId);
        if (!bot) continue;
        if (reply.intent && reply.targetId) {
          applyStatementToDb(state, bot.id, reply.targetId, reply.intent);
        }
        state.chat.push({
          id: makeId('bmsg'),
          round: state.round,
          phase: state.phase,
          channel: 'PUBLIC',
          senderId: bot.id,
          senderName: bot.name,
          text: reply.text,
          intent: reply.intent,
          targetId: reply.targetId,
          timestamp: Date.now() + 10,
        });
      }
    }
  } else if (channel === 'TRAITORS') {
    const traitorReplies = generateContextualTraitorChatReplies(state, sender.id, trimmed);
    for (const reply of traitorReplies) {
      const bot = state.players.find((p) => p.id === reply.botId);
      if (!bot) continue;
      state.chat.push({
        id: makeId('bmsg'),
        round: state.round,
        phase: state.phase,
        channel: 'TRAITORS',
        senderId: bot.id,
        senderName: bot.name,
        text: reply.text,
        targetId: reply.targetId,
        timestamp: Date.now() + 10,
      });
    }
  }

  if (state.chat.length > 160) {
    state.chat = state.chat.slice(-160);
  }
  state.updatedAt = Date.now();
  return msg;
}

export function handleWhisperSubmission(
  state: RoomGameState,
  senderId: string,
  receiverId: string,
  text: string
): {
  message: WhisperMessage;
  botReply?: WhisperMessage;
  eavesdrops: EavesdroppedFragment[];
} | null {
  const sender = state.players.find((p) => p.id === senderId);
  const receiver = state.players.find((p) => p.id === receiverId);
  if (!sender || !receiver || !sender.alive || !receiver.alive) return null;

  const cleanText = text.trim().slice(0, 240);
  if (!cleanText) return null;

  const sortedIds = [sender.id, receiver.id].sort();
  const threadId = `${sortedIds[0]}_${sortedIds[1]}`;

  const msg: WhisperMessage = {
    id: makeId('whs'),
    threadId,
    round: state.round,
    senderId: sender.id,
    senderName: sender.name,
    receiverId: receiver.id,
    receiverName: receiver.name,
    text: cleanText,
    timestamp: Date.now(),
  };
  state.whispers.push(msg);

  let botReplyMsg: WhisperMessage | undefined;
  if (receiver.isBot) {
    const replyText = generateContextualBotWhisper(receiver, sender, cleanText, state);
    botReplyMsg = {
      id: makeId('whs_bot'),
      threadId,
      round: state.round,
      senderId: receiver.id,
      senderName: receiver.name,
      receiverId: sender.id,
      receiverName: sender.name,
      text: replyText,
      timestamp: Date.now() + 20,
    };
    state.whispers.push(botReplyMsg);
  }

  // Eavesdropping check for other alive players in the room
  const otherAlive = state.players.filter(
    (p) => p.alive && p.id !== senderId && p.id !== receiverId
  );
  const eavesdropsGenerated: EavesdroppedFragment[] = [];

  for (const bystander of otherAlive) {
    const hasPerk = Boolean(bystander.hasSpyPerk);
    const isObserver = bystander.archetype === 'OBSERVER';
    const chance = hasPerk ? 1.0 : isObserver ? 0.45 : 0.22;
    if (nextRandom(state) < chance) {
      const fragment = createEavesdroppedFragment(
        cleanText,
        sender,
        receiver,
        state.round,
        bystander.id
      );
      state.eavesdrops.push(fragment);
      eavesdropsGenerated.push(fragment);
      if (bystander.isBot) {
        state.relationalDb.suspicion[bystander.id][sender.id] = clamp(
          (state.relationalDb.suspicion[bystander.id]?.[sender.id] ?? 25) + 12,
          0,
          100
        );
      }
    }
  }

  if (state.whispers.length > 200) state.whispers = state.whispers.slice(-200);
  if (state.eavesdrops.length > 100) state.eavesdrops = state.eavesdrops.slice(-100);
  state.updatedAt = Date.now();

  return {message: msg, botReply: botReplyMsg, eavesdrops: eavesdropsGenerated};
}

export function computeGroupSuspicionFor(state: RoomGameState, targetId: string): number {
  const alive = state.players.filter((p) => p.alive && p.id !== targetId);
  if (alive.length === 0) return 0;
  let sum = 0;
  for (const actor of alive) {
    sum += state.relationalDb.suspicion[actor.id]?.[targetId] ?? 25;
  }
  return Math.round(sum / alive.length);
}

/**
 * STRICT PRIVACY PROJECTION:
 * Scrubs all secret roles, secret votes, secret night actions, and Traitor Conclave chat
 * so each player's phone ONLY receives information they are legally allowed to know.
 */
export function projectStateForPlayer(state: RoomGameState, viewerId: string): ClientGameView {
  const viewer = state.players.find((p) => p.id === viewerId);
  const viewerIsTraitor = viewer?.role === 'TRAITOR';

  const hasActed = (p: Player): boolean => {
    switch (state.phase) {
      case 'ROLE_REVEAL':
      case 'ROUND_TABLE':
      case 'BANISHMENT_REVEAL':
      case 'BREAKFAST_REVEAL':
        return Boolean(state.readyConfirmations[p.id]);
      case 'MISSION':
        return Boolean(state.missionActions[p.id]);
      case 'MINI_GAME':
        return Boolean(state.challengeSubmissions[p.id]);
      case 'BANISHMENT_VOTE':
        return Boolean(state.banishmentVotes[p.id]);
      case 'NIGHT_CONCLAVE':
        return Boolean(state.nightTraitorTargets[p.id] || state.nightFaithfulNotes[p.id]);
      case 'FIRE_OF_TRUTH':
        return Boolean(state.fireChoices[p.id]);
      default:
        return false;
    }
  };

  let myCurrentAction: string | null = null;
  if (viewer) {
    switch (state.phase) {
      case 'ROLE_REVEAL':
      case 'ROUND_TABLE':
      case 'BANISHMENT_REVEAL':
      case 'BREAKFAST_REVEAL':
        myCurrentAction = state.readyConfirmations[viewerId] ? 'READY' : null;
        break;
      case 'MISSION':
        myCurrentAction = state.missionActions[viewerId] ?? null;
        break;
      case 'MINI_GAME':
        myCurrentAction = state.readyConfirmations[viewerId]
          ? 'READY'
          : state.challengeSubmissions[viewerId]
            ? state.challengeSubmissions[viewerId].won
              ? 'WON'
              : 'FAILED'
            : null;
        break;
      case 'BANISHMENT_VOTE':
        myCurrentAction = state.banishmentVotes[viewerId] ?? null;
        break;
      case 'NIGHT_CONCLAVE':
        myCurrentAction = viewerIsTraitor
          ? state.nightTraitorTargets[viewerId] ?? null
          : state.nightFaithfulNotes[viewerId] ?? null;
        break;
      case 'FIRE_OF_TRUTH':
        myCurrentAction = state.fireChoices[viewerId] ?? null;
        break;
      default:
        myCurrentAction = null;
    }
  }

  if (state.players.some((p) => !p.avatarId)) {
    assignResidualBotAvatars(state);
  }

  const players: ProjectedPlayer[] = state.players.map((p) => {
    const canSeeRole =
      state.phase === 'GAME_OVER' ||
      p.roleRevealedPublicly ||
      p.id === viewerId ||
      (viewerIsTraitor && p.role === 'TRAITOR');

    return {
      id: p.id,
      name: p.name,
      initials: p.initials,
      accentHex: p.accentHex,
      avatarId: p.avatarId,
      isBot: p.isBot,
      isHost: p.isHost,
      connected: p.connected,
      alive: p.alive,
      eliminatedBy: p.eliminatedBy,
      eliminatedRound: p.eliminatedRound,
      visibleRole: state.phase === 'LOBBY' ? null : canSeeRole ? p.role : null,
      archetype: p.archetype,
      hasActedThisPhase: hasActed(p),
      publicShieldVisible:
        p.hasShield && (state.tactics.shieldMode === 'PUBLIC' || p.id === viewerId),
      credibility: state.relationalDb.credibility[p.id] ?? 0,
      heat: state.relationalDb.heat[p.id] ?? 0,
      hasSpyPerk: Boolean(p.hasSpyPerk && (p.id === viewerId || state.phase === 'GAME_OVER')),
    };
  });

  const groupSuspicionIndex: Record<string, number> = {};
  for (const p of state.players) {
    groupSuspicionIndex[p.id] = computeGroupSuspicionFor(state, p.id);
  }

  const aliveTraitors = state.players.filter((p) => p.alive && p.role === 'TRAITOR');
  const aliveFaithful = state.players.filter((p) => p.alive && p.role === 'FAITHFUL');
  const canRecruitTonight =
    viewerIsTraitor &&
    state.tactics.recruitmentEnabled &&
    aliveTraitors.length === 1 &&
    aliveFaithful.length >= 2;

  const visibleChat = state.chat.filter(
    (m) => m.channel !== 'TRAITORS' || viewerIsTraitor || state.phase === 'GAME_OVER'
  );

  const visibleWhispers = state.whispers.filter(
    (w) => w.senderId === viewerId || w.receiverId === viewerId || state.phase === 'GAME_OVER'
  );

  const myEavesdrops = state.eavesdrops.filter(
    (e) => e.interceptedBy === viewerId || state.phase === 'GAME_OVER'
  );

  const myChallengeResult =
    state.activeChallenge && state.challengeSubmissions[viewerId]
      ? {
          playerId: viewerId,
          won: state.challengeSubmissions[viewerId].won,
          rewardOrMalusLabel: state.challengeSubmissions[viewerId].won
            ? state.activeChallenge.rewardLabel
            : state.activeChallenge.malusLabel,
          privateClue: state.challengeSubmissions[viewerId].privateClue,
        }
      : null;

  return {
    roomCode: state.roomCode,
    mode: state.mode,
    phase: state.phase,
    round: state.round,
    prizePot: state.prizePot,
    maxPrizePot: state.maxPrizePot,
    phaseEndsAt: state.phaseEndsAt,
    tactics: state.tactics,
    meId: viewerId,
    myRole: state.phase === 'LOBBY' ? null : viewer?.role ?? null,
    myHasShield: Boolean(viewer?.hasShield),
    myHasSpyPerk: Boolean(viewer?.hasSpyPerk),
    myCurrentAction,
    myFellowTraitors: viewerIsTraitor
      ? state.players.filter((p) => p.role === 'TRAITOR' && p.id !== viewerId).map((p) => p.id)
      : [],
    players,
    dossier: {
      mySuspicionMap: state.relationalDb.suspicion[viewerId] ?? {},
      groupSuspicionIndex,
      observedAlliances: state.relationalDb.alliances.slice(0, 10),
      voteHistory: state.relationalDb.voteHistory.slice(-40),
      recentStatements: state.relationalDb.statements.slice(-24),
      eavesdrops: myEavesdrops,
    },
    activeChallenge: state.activeChallenge,
    myChallengeResult,
    chat: visibleChat,
    whispers: visibleWhispers,
    chronicle: state.chronicle,
    storyArc: state.storyArc,
    activeEvent: state.activeEvent,
    runoffCandidates: state.runoffCandidates,
    canRecruitTonight,
    nightTraitorMode: state.nightTraitorMode,
    lastResolution: state.lastResolution,
    winner: state.winner,
    winReason: state.winReason,
    updatedAt: state.updatedAt,
  };
}
