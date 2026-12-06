import {
  applyBanishmentToDb,
  applyMissionToDb,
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
import {composeGmNarrative, composeNpcUtterance} from './nlgCorpus.ts';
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

export function createInitialRoomState(params: {
  roomCode: string;
  mode: 'MULTIPLAYER' | 'SOLO_OFFLINE';
  hostId: string;
  hostName: string;
  tactics?: MatchTactics;
}): RoomGameState {
  const seed = Math.floor(Math.random() * 1_000_000_000) + 1337;
  const host: Player = {
    id: params.hostId,
    name: params.hostName.trim() || 'Giocatore 1',
    initials: getInitials(params.hostName.trim() || 'G1'),
    accentHex: PLAYER_ACCENTS[0],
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
  }

  return state;
}

export function syncBotRoster(state: RoomGameState, desiredBotCount: number) {
  if (state.phase !== 'LOBBY') return;
  const humans = state.players.filter((p) => !p.isBot);
  const maxBots = Math.max(0, Math.min(11, 12 - humans.length));
  const targetBots = Math.min(maxBots, Math.max(0, desiredBotCount));

  const existingNames = new Set(humans.map((h) => h.name.toLowerCase()));
  const bots: Player[] = [];

  for (let i = 0; i < BOT_ROSTER.length && bots.length < targetBots; i++) {
    const profile = BOT_ROSTER[i];
    if (existingNames.has(profile.name.toLowerCase())) continue;
    bots.push({
      id: `bot_${i + 1}`,
      name: profile.name,
      initials: profile.initials,
      accentHex: profile.accentHex,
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
  state.updatedAt = Date.now();
}

export function addHumanPlayer(
  state: RoomGameState,
  playerId: string,
  name: string
): {ok: boolean; error?: string} {
  const existing = state.players.find((p) => p.id === playerId);
  if (existing) {
    existing.connected = true;
    if (name.trim()) {
      existing.name = name.trim().slice(0, 20);
      existing.initials = getInitials(existing.name);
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

  const cleanName = name.trim().slice(0, 20) || `Ospite ${humans.length + 1}`;
  const accentHex = PLAYER_ACCENTS[humans.length % PLAYER_ACCENTS.length];
  const newPlayer: Player = {
    id: playerId,
    name: cleanName,
    initials: getInitials(cleanName),
    accentHex,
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
  state.updatedAt = Date.now();
  return {ok: true};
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
  if (state.tactics.turnDurationSec === 0 || state.mode === 'SOLO_OFFLINE') {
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

  const pool: Array<() => GmEvent> = [
    () => ({
      id: makeId('evt'),
      round: state.round,
      title: 'Cassa Blindata delle Torri',
      description:
        'Il Game Master raddoppia il bottino della prova di oggi, ma ogni sabotaggio sottrarrà il doppio.',
      effectLabel: 'Montepremi prova ×2',
      effectType: 'DOUBLE_PRIZE',
    }),
    () => {
      // Deterministic anonymous dossier clue: picks 2 players, guaranteeing at least 1 Traitor if possible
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
    () => ({
      id: makeId('evt'),
      round: state.round,
      title: 'Armeria Aperta',
      description:
        'Due custodie contengono uno Scudo nella sala d’armi: chi cerca protezione oggi ha probabilità aumentate.',
      effectLabel: 'Scudo potenziato in prova',
      effectType: 'SHIELD_SURGE',
    }),
    () => {
      // Spikes paranoia mildly in relational DB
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
          'Le luci del castello saltano per tre minuti. I sussurri alimentano la diffidenza in tutto il gruppo.',
        effectLabel: 'Sospetto collettivo +6%',
        effectType: 'PARANOIA_SPIKE',
      };
    },
    () => ({
      id: makeId('evt'),
      round: state.round,
      title: 'Giuramento della Tavola',
      description:
        'Ogni difesa pubblica pronunciata oggi rafforza il legame di fiducia più velocemente, ma espone a rischi se l’alleato cade.',
      effectLabel: 'Alleanze accelerate',
      effectType: 'OATH_OF_TRUST',
    }),
    () => {
      // Psychological trait clue of one active traitor
      const sampleTraitor = aliveTraitors[Math.floor(nextRandom(state) * aliveTraitors.length)];
      const arch = sampleTraitor?.archetype ? ARCHETYPES[sampleTraitor.archetype] : null;
      const clue = arch
        ? `Nota psicologica: almeno uno dei Traditori nel Castello possiede un profilo '${arch.label}' (${arch.summary.toLowerCase()}).`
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
    () => ({
      id: makeId('evt'),
      round: state.round,
      title: 'Eco nei Corridoi di Pietra',
      description:
        'L’acustica delle volte amplifica i bisbigli: la sensibilità dell’origliamento sale per tutti i giocatori oggi.',
      effectLabel: 'Origliamenti potenziati',
      effectType: 'PARANOIA_SPIKE',
    }),
  ];

  const idx = (state.round + Math.floor(nextRandom(state) * pool.length)) % pool.length;
  return pool[idx]();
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
      ? total >= 9
        ? 3
        : total >= 6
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
    'Le porte del Castello si chiudono',
    `${total} ospiti siedono alla Tavola Rotonda. Nell'ombra si celano ${numTraitors} ${
      numTraitors === 1 ? 'Traditore' : 'Traditori'
    }. Controllate il vostro ruolo in segreto.`,
    'gold'
  );
  addSystemChat(
    state,
    `Benvenuti al Castello. ${numTraitors} ${
      numTraitors === 1 ? 'Traditore è stato scelto' : 'Traditori sono stati scelti'
    } in segreto. Confermate la lettura del vostro ruolo sul telefono.`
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
    const names = traitors.map((t) => t.name).join(' e ');
    state.winReason = `I Traditori (${names}) hanno raggiunto la parità numerica al Castello e conquistano l'intero montepremi di €${state.prizePot.toLocaleString('it-IT')}.`;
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
  const gmMiss = composeGmNarrative(state, {type: 'MISSION_OPEN', eventNote});
  addChronicle(state, `Giorno ${state.round} — Prova del Tesoro`, gmMiss.chronicle, 'gold');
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
  setPhaseTimer(state, 1);

  // Auto-submit deterministic challenge outcome for all living bots
  const aliveBots = state.players.filter((p) => p.alive && p.isBot);
  for (const bot of aliveBots) {
    const won = decideBotMiniGameResult(bot, state.activeChallenge, state);
    state.challengeSubmissions[bot.id] = {
      won,
      answer: won ? (state.activeChallenge.cipherSolution || 'CORRETTO') : 'ERRATO',
    };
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
      }
    } else {
      losers.push(p);
      if (challenge.malusType === 'HEAT_SPIKE') {
        state.relationalDb.heat[p.id] = (state.relationalDb.heat[p.id] ?? 0) + 18;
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

  // Handle tie according to customizable group tactics
  let banishedId: string | null = null;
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
    } else if (state.tactics.tieBreaker === 'HIGHEST_SUSPICION') {
      // Break tie deterministically via relational DB group suspicion
      const scored = topIds.map((id) => ({id, score: computeGroupSuspicionFor(state, id)}));
      scored.sort((a, b) => b.score - a.score);
      banishedId = scored[0].id;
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
        evidencePolarity: 'NEUTRAL',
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
    const names = remainingTraitors.map((t) => t.name).join(' e ');
    state.winReason = `Al Fuoco della Verità i finalisti hanno scelto di fermarsi, ma ${names} erano Traditori! Rubano l'intero montepremi di €${state.prizePot.toLocaleString('it-IT')}.`;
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
    (p) => !p.isBot && p.alive && (!onlyRole || p.role === onlyRole)
  );
  if (required.length === 0) return true;
  return required.every((p) => Boolean(map[p.id]));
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
    if (action.type === 'CONFIRM_READY' || action.type === 'FORCE_ADVANCE') {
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
      if (action.type === 'CONFIRM_READY' || action.type === 'MINI_GAME_SUBMIT') {
        const won = action.type === 'MINI_GAME_SUBMIT' ? Boolean(action.won) : true;
        const answer = action.type === 'MINI_GAME_SUBMIT' ? (action.answer || '') : '';
        state.challengeSubmissions[playerId] = {won, answer};
        if (allAliveHumansConfirmed(state, state.challengeSubmissions)) {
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
        myCurrentAction = state.challengeSubmissions[viewerId]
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
