import {ARCHETYPES} from './personalities.ts';
import type {Player, RoomGameState, TacticalIntent} from './types.ts';
import {adjustPair, decideBotBanishmentVote} from './decisionTree.ts';
import {composeNpcUtterance, type NpcDialogueScenario} from './nlgCorpus.ts';

export type DialogIntentType =
  | 'COMPARE_TWO' // "Meglio votare X o Y?", "Tra X e Y chi è traditore?"
  | 'ASK_OPINION_ON_PLAYER' // "Cosa pensi di X?", "Ti fidi di X?", "E di X?"
  | 'ASK_TARGET' // "Chi votiamo?", "Chi è il traditore?", "Cosa facciamo?"
  | 'ASK_TRUST_ME' // "Ti fidi di me?", "Sospetti di me?"
  | 'ASK_ROLE_INTERROGATE' // "Sei un traditore?", "Sei leale?", "Stai mentendo?"
  | 'CLAIM_INNOCENCE' // "Io sono leale", "Non sono un traditore"
  | 'ACCUSE_MENTIONED' // "Secondo me è X", "X è traditore", "Non mi fido di X"
  | 'DEFEND_MENTIONED' // "X è innocente", "Mi fido di X", "Non votate X"
  | 'PROPOSE_ALLIANCE' // "Alleiamoci", "Votiamo insieme", "Facciamo un patto"
  | 'DISCUSS_SHIELD' // "Ho lo scudo", "Chi ha lo scudo?"
  | 'DISCUSS_MISSION' // "La prova", "Chi ha sabotato?", "Montepremi"
  | 'DISCUSS_EAVESDROP' // "Ho sentito", "Sussurri", "Origliato"
  | 'ASK_WHY_REASON' // "Perché?", "Spiegati", "Che prove hai?"
  | 'AGREE' // "Sono d'accordo", "Hai ragione", "Ci sto", "Esatto"
  | 'DISAGREE' // "Non sono d'accordo", "Ti sbagli", "Non è vero"
  | 'UNCERTAINTY' // "Non so chi votare", "Sono confuso", "Troppi dubbi"
  | 'GREETING' // "Ciao", "Ehi", "Salve"
  | 'GENERAL';

export interface ParsedDialogIntent {
  type: DialogIntentType;
  /** Living player directly addressed (e.g. "Lorenzo, cosa pensi di Sofia?" -> Lorenzo) */
  addressedPlayer?: Player;
  /** Primary subject player being discussed/accused/defended (e.g. Sofia) */
  mentionedPlayer?: Player;
  /** Secondary player for 2-way comparisons ("Tra X e Y") */
  secondaryPlayer?: Player;
  /** All living players mentioned in order of appearance */
  allMentioned: Player[];
  isDirectQuestion: boolean;
  hasNegation: boolean;
  rawText: string;
  normalized: string;
}

/**
 * Strips diacritics and normalizes apostrophes/punctuation for robust Italian matching.
 */
function normalizeItalian(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts all mentioned living players in exact order of appearance in the user's message.
 */
function extractMentionedPlayers(normalized: string, state: RoomGameState): Player[] {
  const alivePlayers = state.players.filter((p) => p.alive);
  const found: Array<{player: Player; index: number}> = [];

  for (const p of alivePlayers) {
    const pNorm = normalizeItalian(p.name);
    if (!pNorm) continue;
    // Match whole word or first name token so short names don't falsely match inside words
    const firstToken = pNorm.split(' ')[0];
    const reFull = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(pNorm)}(?:$|[^a-z0-9])`);
    const matchFull = reFull.exec(normalized);
    if (matchFull) {
      found.push({player: p, index: matchFull.index});
      continue;
    }
    if (firstToken.length >= 3) {
      const reFirst = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(firstToken)}(?:$|[^a-z0-9])`);
      const matchFirst = reFirst.exec(normalized);
      if (matchFirst) {
        found.push({player: p, index: matchFirst.index});
      }
    }
  }

  found.sort((a, b) => a.index - b.index);
  return found.map((f) => f.player);
}

function matchesAny(norm: string, patterns: readonly string[]): boolean {
  return patterns.some((p) => norm.includes(p));
}

/**
 * Checks whether a negation word appears shortly before a given phrase.
 */
function isNegatedNear(norm: string, keyword: string): boolean {
  const idx = norm.indexOf(keyword);
  if (idx === -1) return false;
  const windowBefore = norm.slice(Math.max(0, idx - 22), idx);
  return /\b(non|mai|mica|neanche|nemmeno|nessun|niente)\b/.test(windowBefore);
}

/**
 * Deep Deterministic Italian NLU Parser.
 * Distinguishes vocatives, dual comparisons, negation scope, follow-up questions,
 * accusations, defenses, alliances, shield claims, and interrogation.
 */
export function parsePlayerIntent(
  text: string,
  state: RoomGameState,
  speakerId?: string
): ParsedDialogIntent {
  const clean = text.trim();
  const norm = normalizeItalian(clean);
  const isQuestion = norm.includes('?') || /^(chi|cosa|che|perche|come|dove|quando|quale|quali|sei|ti|mi|hai|avete|siete|vuoi|vogliamo|possiamo|meglio)\b/.test(norm);
  const hasNegation = /\b(non|mai|mica|nessun|neanche|nemmeno|niente)\b/.test(norm);

  // Exclude speaker's own name from target mentions unless needed
  const rawMentions = extractMentionedPlayers(norm, state);
  const otherMentions = speakerId
    ? rawMentions.filter((p) => p.id !== speakerId)
    : rawMentions;

  // Detect vocative address: e.g. "Lorenzo, cosa pensi di Sofia?" or "Ehi Lorenzo ti fidi di me?"
  let addressedPlayer: Player | undefined;
  let mentionedPlayer: Player | undefined;
  let secondaryPlayer: Player | undefined;

  if (otherMentions.length >= 2) {
    const first = otherMentions[0];
    const firstNorm = normalizeItalian(first.name.split(' ')[0]);
    const startsWithFirst =
      norm.startsWith(firstNorm) ||
      norm.startsWith(`ehi ${firstNorm}`) ||
      norm.startsWith(`ciao ${firstNorm}`) ||
      norm.startsWith(`senti ${firstNorm}`) ||
      norm.startsWith(`scusa ${firstNorm}`);

    const isComparisonText =
      matchesAny(norm, [' o ', ' oppure ', ' tra ', ' fra ', ' meglio ', ' rispetto ', ' invece ']) &&
      !norm.startsWith(`${firstNorm},`);

    if (startsWithFirst && !isComparisonText) {
      addressedPlayer = first;
      mentionedPlayer = otherMentions[1];
      secondaryPlayer = otherMentions[2];
    } else {
      mentionedPlayer = otherMentions[0];
      secondaryPlayer = otherMentions[1];
    }
  } else if (otherMentions.length === 1) {
    mentionedPlayer = otherMentions[0];
    const pNorm = normalizeItalian(mentionedPlayer.name.split(' ')[0]);
    if (
      norm.startsWith(`${pNorm},`) ||
      norm.startsWith(`${pNorm} `) ||
      norm.endsWith(` ${pNorm}?`) ||
      norm.endsWith(` ${pNorm}`)
    ) {
      addressedPlayer = mentionedPlayer;
    }
  }

  const base = {
    addressedPlayer,
    mentionedPlayer,
    secondaryPlayer,
    allMentioned: otherMentions,
    isDirectQuestion: isQuestion,
    hasNegation,
    rawText: clean,
    normalized: norm,
  };

  // 1. Compare Two Players ("Tra Lorenzo e Elena chi votiamo?", "Meglio Sofia o Matteo?")
  if (
    mentionedPlayer &&
    secondaryPlayer &&
    (matchesAny(norm, ['tra ', 'fra ', ' o ', 'oppure', 'meglio', 'chi vot', 'chi e', 'chi ti sembra', 'chi scegl']) ||
      isQuestion)
  ) {
    return {...base, type: 'COMPARE_TWO'};
  }

  // 2. Ask Why / Follow-up Reason ("Perché?", "Spiegati", "Che prove hai?", "Su che basi?")
  if (
    matchesAny(norm, [
      'perche',
      'spiegati',
      'spiegami',
      'che prove',
      'quali prove',
      'su che basi',
      'su quali basi',
      'su quali dati',
      'dammi un motivo',
      'in che senso',
      'come fai a dirlo',
      'come mai',
      'dimostralo',
      'motiva',
    ]) &&
    norm.length < 90
  ) {
    return {...base, type: 'ASK_WHY_REASON', isDirectQuestion: true};
  }

  // 3. Explicit Disagreement ("Non sono d'accordo", "Ti sbagli", "Sbagli", "Bugia", "Non è vero")
  if (
    (matchesAny(norm, ["d'accordo", 'accordo']) && isNegatedNear(norm, 'accordo')) ||
    matchesAny(norm, [
      'ti sbagli',
      'vi sbagliate',
      'sbagli',
      'non e vero',
      'stai dicendo una bugia',
      'bugia',
      'assolutamente no',
      'non ci sto',
      'non ti credo',
      'non mi convinci',
      'stai mentendo',
      'falso',
      'assurdo',
      'non ha senso',
    ])
  ) {
    // If accusing a specific named player of lying, route to ACCUSE_MENTIONED
    if (mentionedPlayer && (!addressedPlayer || mentionedPlayer.id !== addressedPlayer.id)) {
      return {...base, type: 'ACCUSE_MENTIONED'};
    }
    return {...base, type: 'DISAGREE'};
  }

  // 4. Explicit Agreement ("Sono d'accordo", "Hai ragione", "Concordo", "Ci sto", "Esatto", "Ok votiamo lui")
  if (
    !hasNegation &&
    matchesAny(norm, [
      "sono d'accordo",
      'd accordo',
      'concordo',
      'hai ragione',
      'avete ragione',
      'esatto',
      'giusto',
      'perfetto',
      'ci sto',
      'voto con te',
      'ti seguo',
      'approvo',
      'condivido',
      'ok facciamolo',
      'va bene',
      'anche secondo me',
    ]) &&
    !isQuestion
  ) {
    // If they also named a player to vote ("Ok votiamo Elena"), treat as ACCUSE_MENTIONED if vote/accuse cue exists
    if (mentionedPlayer && matchesAny(norm, ['vot', 'esili', 'mand', 'fuori', 'tradit', 'sospett'])) {
      return {...base, type: 'ACCUSE_MENTIONED'};
    }
    return {...base, type: 'AGREE'};
  }

  // 5. Uncertainty ("Non so chi votare", "Sono confuso", "Troppi dubbi")
  if (
    matchesAny(norm, [
      'non so',
      'confus',
      'difficile',
      'non capisco',
      'paura di sbagliare',
      'non ci capisco',
      'troppi dubbi',
      'non ho idea',
      'buio totale',
      'sono indeciso',
      'sono indecisa',
      'aiutami',
      'aiutatemi',
      'che casino',
    ])
  ) {
    return {...base, type: 'UNCERTAINTY'};
  }

  // 6. Claim Innocence ("Io sono leale", "Non sono un traditore", "Credetemi", "Non ho sabotato")
  if (
    matchesAny(norm, [
      'io sono leale',
      'sono leale',
      'sono innocente',
      'sono pulito',
      'sono pulita',
      'non sono un tradit',
      'non sono tradit',
      'non sono io',
      'non ho sabotato',
      'ho contribuito',
      'credetemi',
      'credimi',
      'state sbagliando su di me',
      'stai sbagliando su di me',
      'giuro che sono leale',
    ]) &&
    !isQuestion
  ) {
    return {...base, type: 'CLAIM_INNOCENCE'};
  }

  // 7. Ask Opinion about a SPECIFIC Player ("Cosa pensi di X?", "Ti fidi di X?", "X ti sembra traditore?", "E X?")
  if (
    mentionedPlayer &&
    (isQuestion ||
      matchesAny(norm, [
        'cosa pensi di',
        'che ne pensi di',
        'cosa ne pensi',
        'che pensi di',
        'ti fidi di',
        'ti sembra',
        'secondo te',
        'su di lui',
        'su di lei',
        'parlami di',
        'come vedi',
      ]))
  ) {
    // Distinguish "Lorenzo, ti fidi di me?" (ASK_TRUST_ME) vs "Lorenzo, ti fidi di Sofia?" (ASK_OPINION_ON_PLAYER)
    const askingAboutSelf = matchesAny(norm, ['di me', 'su di me', 'con me']);
    const askingIfBotIsTraitor = matchesAny(norm, [
      'sei un tradit',
      'sei tradit',
      'sei leale',
      'sei innocente',
      'dici la verita',
      'stai mentend',
      'sei nella torre',
    ]);

    if (askingAboutSelf) {
      return {...base, type: 'ASK_TRUST_ME', isDirectQuestion: true};
    }
    if (askingIfBotIsTraitor) {
      return {...base, type: 'ASK_ROLE_INTERROGATE', isDirectQuestion: true};
    }

    // If user asks "Lorenzo, chi voti?" -> ASK_TARGET directed to Lorenzo!
    if (
      addressedPlayer &&
      mentionedPlayer.id === addressedPlayer.id &&
      matchesAny(norm, ['chi vot', 'chi mand', 'chi esili', 'chi sospett', 'chi e', 'chi pensi', 'chi punti', 'chi hai'])
    ) {
      return {...base, mentionedPlayer: undefined, type: 'ASK_TARGET', isDirectQuestion: true};
    }

    // If user specifically asks about a third party ("Cosa pensi di Sofia?", "Ti fidi di Vittorio?")
    if (!addressedPlayer || mentionedPlayer.id !== addressedPlayer.id || matchesAny(norm, ['pensi di', 'fidi di', 'sembra', 'di lui', 'di lei', 'e '])) {
      // Wait: if someone writes "Sofia è traditrice?" that's asking opinion on Sofia!
      if (isQuestion) {
        return {...base, type: 'ASK_OPINION_ON_PLAYER', isDirectQuestion: true};
      }
    }
  }

  // 8. Ask Role / Interrogate ("Sei un traditore?", "Sei leale?", "Stai mentendo?")
  if (
    matchesAny(norm, [
      'sei un tradit',
      'sei tradit',
      'sei una tradit',
      'sei leale',
      'sei innocente',
      'stai mentend',
      'dici la verita',
      'sei con noi',
      'giura',
      'sei nella torre',
      'hai sabotato tu',
      'sei stato tu',
    ])
  ) {
    return {...base, type: 'ASK_ROLE_INTERROGATE', isDirectQuestion: true};
  }

  // 9. Ask Trust in Me ("Ti fidi di me?", "Sospetti di me?", "Mi credi?", "Posso fidarmi?")
  if (
    matchesAny(norm, [
      'ti fidi',
      'vi fidate',
      'fiducia',
      'posso fidarmi',
      'mi credi',
      'sospetti di me',
      'sospettate di me',
      'voti me',
      'votate me',
      'sei dalla mia parte',
      'posso contare',
      'ti posso credere',
      'cosa pensi di me',
    ])
  ) {
    return {...base, type: 'ASK_TRUST_ME', isDirectQuestion: true};
  }

  // 10. Propose Alliance ("Alleiamoci", "Votiamo insieme", "Facciamo un patto", "Copriamoci")
  if (
    matchesAny(norm, [
      'alleiam',
      'alleanza',
      'votiamo insieme',
      'patto',
      'uniamoci',
      'coalizione',
      'copriamoci',
      'stiamo insieme',
      'collaboriamo',
      'lavoriamo insieme',
      'facciamo squadra',
      'giochiamo insieme',
      'fronte comune',
    ])
  ) {
    return {...base, type: 'PROPOSE_ALLIANCE'};
  }

  // 11. Discuss Shield ("Ho lo scudo", "Chi ha lo scudo?", "Sono protetto")
  if (matchesAny(norm, ['scudo', 'protetto', 'protetta', 'protezione', 'immune', 'immunita'])) {
    return {...base, type: 'DISCUSS_SHIELD'};
  }

  // 12. Discuss Eavesdrop / Whispers ("Ho sentito", "Origliato", "Sussurri", "Corridoi")
  if (matchesAny(norm, ['origli', 'sussurr', 'bisbigli', 'ho sentito', 'corridoi', 'parlavate', 'complotto', 'in segreto'])) {
    return {...base, type: 'DISCUSS_EAVESDROP'};
  }

  // 13. Discuss Mission / Sabotage / Mini-game
  if (matchesAny(norm, ['sabot', 'prova', 'montepremi', 'bottino', 'sfida', 'minigioco', 'tesoro', 'soldi'])) {
    // If they accuse a specific player of sabotaging ("Lorenzo ha sabotato"), route to ACCUSE_MENTIONED!
    if (mentionedPlayer && matchesAny(norm, ['ha sabot', 'sabotat']) && !isQuestion) {
      return {...base, type: 'ACCUSE_MENTIONED'};
    }
    return {...base, type: 'DISCUSS_MISSION'};
  }

  // 14. Ask Target ("Chi votiamo?", "Chi è il traditore?", "Chi eliminiamo?", "Qual è il piano?")
  const isTargetInquiry =
    matchesAny(norm, [
      'chi vot',
      'chi mand',
      'chi esili',
      'chi sospett',
      'chi e il tradit',
      'chi sono i tradit',
      'chi e tradit',
      'chi ti sembra',
      'qualche idea',
      'su chi and',
      'chi elimini',
      'chi uccid',
      'chi facciamo fuori',
      'cosa facciamo',
      'qual e il piano',
      'chi hai in mente',
      'chi hai intenzione',
      'chi pensi',
      'chi colpiamo',
      'qual e il tuo bersaglio',
      'qual e il tuo sospettato',
      'dimmi un nome',
      'fai un nome',
      'chi butti fuori',
    ]) ||
    (norm.includes('chi') &&
      matchesAny(norm, ['voti', 'votare', 'voteresti', 'punti', 'puntiamo', 'scegli', 'indichi'])) ||
    (isQuestion && matchesAny(norm, ['tu chi', 'voi chi', 'un nome']));

  if (isTargetInquiry) {
    return {...base, type: 'ASK_TARGET', isDirectQuestion: true};
  }

  // 15. Mentioned Player with Accusation or Defense (with negation awareness!)
  if (mentionedPlayer) {
    const mentionsTrust = matchesAny(norm, ['mi fido', 'fidarsi', 'innocent', 'leale', 'pulit', 'buon', 'difend', 'salviamo', 'lasciate stare']);
    const trustIsNegated =
      isNegatedNear(norm, 'fido') ||
      isNegatedNear(norm, 'innocent') ||
      isNegatedNear(norm, 'leale') ||
      isNegatedNear(norm, 'pulit');

    const mentionsVoteOrAccuse = matchesAny(norm, [
      'tradit',
      'sospett',
      'voto',
      'votiamo',
      'votate',
      'esili',
      'fuori',
      'ment',
      'bugiard',
      'colpevol',
      'falso',
      'falsa',
      'stran',
      'ambigu',
      'nascond',
      'silenzios',
      'sabot',
      'bersaglio',
      'contro',
      'secondo me',
      'credo sia',
      'penso sia',
    ]);
    const accuseIsNegated =
      isNegatedNear(norm, 'vot') ||
      isNegatedNear(norm, 'tradit') ||
      isNegatedNear(norm, 'esili') ||
      isNegatedNear(norm, 'colpevol') ||
      norm.includes('non e ');

    if ((mentionsTrust && !trustIsNegated) || (mentionsVoteOrAccuse && accuseIsNegated)) {
      return {...base, type: 'DEFEND_MENTIONED'};
    }
    if ((mentionsVoteOrAccuse && !accuseIsNegated) || (mentionsTrust && trustIsNegated)) {
      return {...base, type: 'ACCUSE_MENTIONED'};
    }
    // Just naming a player with a question mark ("E Vittorio?" / "Sofia?")
    if (isQuestion) {
      return {...base, type: 'ASK_OPINION_ON_PLAYER'};
    }
  }

  // 16. Greeting ("Ciao", "Ehi", "Salve", "Buonasera")
  if (
    /^(ciao|ehi|hey|salve|buongiorno|buonasera|eccomi|pronti)\b/.test(norm) &&
    norm.length < 40
  ) {
    return {...base, type: 'GREETING'};
  }

  return {...base, type: 'GENERAL'};
}

/**
 * Retrieves recent conversational context (last bot who spoke and the target they referenced)
 * so follow-up messages like "Perché?", "Ok ci sto", or "Ti sbagli" feel continuous.
 */
function findRecentBotContext(
  state: RoomGameState,
  channel: 'PUBLIC' | 'TRAITORS' | 'WHISPER',
  partnerBotId?: string
): {bot?: Player; target?: Player; lastIntent?: TacticalIntent} {
  if (channel === 'WHISPER' && partnerBotId) {
    const bot = state.players.find((p) => p.id === partnerBotId && p.alive);
    const recentBotWhispers = state.whispers
      .filter((w) => w.senderId === partnerBotId)
      .slice(-3)
      .reverse();
    for (const w of recentBotWhispers) {
      const mentioned = extractMentionedPlayers(normalizeItalian(w.text), state).find(
        (p) => p.id !== partnerBotId
      );
      if (mentioned) return {bot, target: mentioned};
    }
    return {bot};
  }

  const recentMsgs = state.chat
    .filter((m) => m.channel === channel && m.senderId && m.round === state.round)
    .slice(-6)
    .reverse();

  for (const m of recentMsgs) {
    const bot = state.players.find((p) => p.id === m.senderId && p.isBot && p.alive);
    if (!bot) continue;
    const target = m.targetId
      ? state.players.find((p) => p.id === m.targetId && p.alive)
      : extractMentionedPlayers(normalizeItalian(m.text), state).find((p) => p.id !== bot.id);
    return {bot, target, lastIntent: m.intent};
  }
  return {};
}

function pickTopSuspectForBot(
  bot: Player,
  state: RoomGameState,
  excludeIds: string[]
): Player | undefined {
  const exclude = new Set([bot.id, ...excludeIds]);
  const candidates = state.players.filter((p) => p.alive && !exclude.has(p.id));
  if (candidates.length === 0) return undefined;

  // Traitor bots frame a Faithful scapegoat when talking to Faithfuls
  if (bot.role === 'TRAITOR') {
    const faithfuls = candidates.filter((p) => p.role === 'FAITHFUL');
    if (faithfuls.length > 0) {
      const dec = decideBotBanishmentVote(
        bot,
        state,
        faithfuls.map((p) => p.id)
      );
      return state.players.find((p) => p.id === dec.targetId) ?? faithfuls[0];
    }
  }

  const dec = decideBotBanishmentVote(
    bot,
    state,
    candidates.map((p) => p.id)
  );
  return state.players.find((p) => p.id === dec.targetId) ?? candidates[0];
}

/**
 * Generates an intelligent, context-aware, non-repeating whisper response from a bot to a player.
 */
export function generateContextualBotWhisper(
  bot: Player,
  sender: Player,
  incomingText: string,
  state: RoomGameState
): string {
  const db = state.relationalDb;
  const traits = ARCHETYPES[bot.archetype ?? 'ANALYST'];
  const myTrustInSender = db.trust[bot.id]?.[sender.id] ?? 0;
  const mySuspOfSender = db.suspicion[bot.id]?.[sender.id] ?? 25;

  const intent = parsePlayerIntent(incomingText, state, sender.id);
  const topSuspect = pickTopSuspectForBot(bot, state, [sender.id]);
  const recentCtx = findRecentBotContext(state, 'WHISPER', bot.id);

  // Private hallway contact nudges relationship slightly
  adjustPair(db, bot.id, sender.id, 6, -4);

  // Fellow Traitor whispering to Traitor!
  if (bot.role === 'TRAITOR' && sender.role === 'TRAITOR') {
    const faithfulTarget =
      intent.mentionedPlayer && intent.mentionedPlayer.role === 'FAITHFUL'
        ? intent.mentionedPlayer
        : pickTopSuspectForBot(bot, state, [sender.id]);

    if (intent.type === 'DISCUSS_SHIELD') {
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'TRAITOR_SHIELD_WARN',
        target: faithfulTarget,
        evidencePolarity: 'NEUTRAL',
        closingTone: 'TRAITOR_PLAN',
        isWhisper: true,
      });
    }
    if (intent.mentionedPlayer && intent.mentionedPlayer.role === 'FAITHFUL') {
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'TRAITOR_AGREE_KILL',
        target: faithfulTarget,
        evidencePolarity: 'NEUTRAL',
        closingTone: 'TRAITOR_PLAN',
        isWhisper: true,
      });
    }
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'TRAITOR_SUGGEST_KILL',
      target: faithfulTarget,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'TRAITOR_PLAN',
      isWhisper: true,
    });
  }

  // 1. Compare Two Players ("Tra X e Y chi voti?")
  if (intent.type === 'COMPARE_TWO' && intent.mentionedPlayer && intent.secondaryPlayer) {
    const a = intent.mentionedPlayer;
    const b = intent.secondaryPlayer;
    const sA = db.suspicion[bot.id]?.[a.id] ?? 25;
    const sB = db.suspicion[bot.id]?.[b.id] ?? 25;
    const worse = sA >= sB ? a : b;
    const better = worse.id === a.id ? b : a;
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'COMPARE_TWO',
      target: worse,
      otherTarget: better,
      evidencePolarity: 'SUSPICIOUS',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 2. Ask Why / Follow-up Reason ("Perché?")
  if (intent.type === 'ASK_WHY_REASON') {
    const subject = intent.mentionedPlayer ?? recentCtx.target ?? topSuspect;
    const susp = subject ? db.suspicion[bot.id]?.[subject.id] ?? 30 : 30;
    const scenario: NpcDialogueScenario =
      susp >= 35 ? 'EXPLAIN_WHY_SUSPECT' : 'EXPLAIN_WHY_TRUST';
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario,
      target: subject,
      evidencePolarity: susp >= 35 ? 'SUSPICIOUS' : 'TRUSTWORTHY',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 3. Ask Opinion on Specific Player ("Cosa pensi di X?", "Ti fidi di X?")
  if (intent.type === 'ASK_OPINION_ON_PLAYER' && intent.mentionedPlayer) {
    const target = intent.mentionedPlayer;
    if (target.id === bot.id) {
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: bot.role === 'TRAITOR' ? 'TRAITOR_LIE_LOYAL' : 'INTERROGATE_DEFEND_LOYAL',
        evidencePolarity: 'NEUTRAL',
        closingTone: 'WHISPER_SECRET',
        isWhisper: true,
      });
    }
    const susp = db.suspicion[bot.id]?.[target.id] ?? 25;
    const trust = db.trust[bot.id]?.[target.id] ?? 0;
    // Traitor deflects from fellow traitor unless heat is huge
    if (bot.role === 'TRAITOR' && target.role === 'TRAITOR' && susp < 60) {
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'OPINION_TRUSTED',
        target,
        evidencePolarity: 'TRUSTWORTHY',
        closingTone: 'WHISPER_SECRET',
        isWhisper: true,
      });
    }
    const scenario: NpcDialogueScenario =
      susp >= 42 ? 'OPINION_SUSPICIOUS' : trust >= 18 ? 'OPINION_TRUSTED' : 'OPINION_MIXED';
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario,
      target,
      evidencePolarity: susp >= 42 ? 'SUSPICIOUS' : trust >= 18 ? 'TRUSTWORTHY' : 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 4. Ask Target ("Chi votiamo?")
  if (intent.type === 'ASK_TARGET') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'ACCUSE_TARGET',
      target: topSuspect,
      evidencePolarity: 'SUSPICIOUS',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 5. Ask Role / Interrogate ("Sei un traditore?", "Sei leale?")
  if (intent.type === 'ASK_ROLE_INTERROGATE') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: bot.role === 'TRAITOR' ? 'TRAITOR_LIE_LOYAL' : 'INTERROGATE_DEFEND_LOYAL',
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 6. Ask Trust in Me ("Ti fidi di me?")
  if (intent.type === 'ASK_TRUST_ME') {
    const scenario: NpcDialogueScenario =
      bot.role === 'TRAITOR'
        ? 'TRAITOR_LIE_LOYAL'
        : myTrustInSender >= 16
          ? 'TRUST_YES'
          : mySuspOfSender >= 48
            ? 'TRUST_NO'
            : 'TRUST_CAUTIOUS';
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 7. Claim Innocence ("Io sono leale")
  if (intent.type === 'CLAIM_INNOCENCE') {
    const believes = bot.role === 'TRAITOR' || myTrustInSender >= 10 || mySuspOfSender < 42;
    if (believes) adjustPair(db, bot.id, sender.id, 6, -5);
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: believes ? 'CLAIM_INNOCENCE_BELIEVE' : 'CLAIM_INNOCENCE_SKEPTIC',
      target: topSuspect,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 8. Propose Alliance ("Alleiamoci", "Patto")
  if (intent.type === 'PROPOSE_ALLIANCE') {
    const accept = bot.role === 'TRAITOR' || traits.loyalty >= 55 || myTrustInSender >= 8;
    adjustPair(db, bot.id, sender.id, accept ? 18 : 8, accept ? -12 : -4);
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: accept ? 'ALLIANCE_ACCEPT' : 'ALLIANCE_CONDITIONAL',
      target: topSuspect,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'ALLY_BOND',
      isWhisper: true,
    });
  }

  // 9. Accuse Specific Player in Whisper ("Votiamo X", "Non mi fido di X")
  if (intent.type === 'ACCUSE_MENTIONED' && intent.mentionedPlayer) {
    const target = intent.mentionedPlayer;
    if (target.id === bot.id) {
      adjustPair(db, bot.id, sender.id, -20, 20);
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'COUNTER_ACCUSED_SELF',
        evidencePolarity: 'NEUTRAL',
        closingTone: 'CONFRONT',
        isWhisper: true,
      });
    }
    const suspOnTarget = db.suspicion[bot.id]?.[target.id] ?? 25;
    const trustInTarget = db.trust[bot.id]?.[target.id] ?? 0;

    if (bot.role === 'TRAITOR' && target.role === 'TRAITOR' && suspOnTarget < 58) {
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'DEFEND_TARGET',
        target,
        evidencePolarity: 'TRUSTWORTHY',
        closingTone: 'WHISPER_SECRET',
        isWhisper: true,
      });
    }

    if (suspOnTarget >= 34 || bot.role === 'TRAITOR') {
      adjustPair(db, bot.id, sender.id, 12, -8);
      adjustPair(db, bot.id, target.id, -8, 12);
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'AGREE_WITH_PLAYER',
        target,
        evidencePolarity: 'SUSPICIOUS',
        closingTone: 'WHISPER_SECRET',
        isWhisper: true,
      });
    }
    if (trustInTarget >= 20) {
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'DEFEND_TARGET',
        target,
        evidencePolarity: 'TRUSTWORTHY',
        closingTone: 'WHISPER_SECRET',
        isWhisper: true,
      });
    }
    // Persuaded slightly
    adjustPair(db, bot.id, target.id, -4, 8);
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'OPINION_MIXED',
      target,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'ASK_PLAYER',
      isWhisper: true,
    });
  }

  // 10. Defend Specific Player in Whisper ("X è innocente")
  if (intent.type === 'DEFEND_MENTIONED' && intent.mentionedPlayer) {
    const target = intent.mentionedPlayer;
    if (target.id === bot.id) {
      adjustPair(db, bot.id, sender.id, 18, -12);
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'THANK_DEFENDED_SELF',
        evidencePolarity: 'NEUTRAL',
        closingTone: 'ALLY_BOND',
        isWhisper: true,
      });
    }
    const suspOnTarget = db.suspicion[bot.id]?.[target.id] ?? 25;
    if (suspOnTarget >= 48) {
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'DISAGREE_WITH_PLAYER',
        target,
        evidencePolarity: 'SUSPICIOUS',
        closingTone: 'WHISPER_SECRET',
        isWhisper: true,
      });
    }
    adjustPair(db, bot.id, target.id, 6, -6);
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'AGREE_WITH_PLAYER',
      target,
      evidencePolarity: 'TRUSTWORTHY',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 11. Shield Discussion
  if (intent.type === 'DISCUSS_SHIELD') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: bot.role === 'TRAITOR' ? 'SHIELD_REACTION_TRAITOR' : 'SHIELD_REACTION_FRIENDLY',
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 12. Mission / Sabotage Discussion
  if (intent.type === 'DISCUSS_MISSION') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'MISSION_ANALYSIS',
      target: topSuspect,
      evidencePolarity: 'SUSPICIOUS',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 13. Eavesdrop / Whispers Discussion
  if (intent.type === 'DISCUSS_EAVESDROP') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'EAVESDROP_REACTION',
      target: topSuspect,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 14. Agree / Disagree with bot's previous whisper
  if (intent.type === 'AGREE') {
    adjustPair(db, bot.id, sender.id, 14, -10);
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'AGREE_WITH_PLAYER',
      target: recentCtx.target ?? topSuspect,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'ALLY_BOND',
      isWhisper: true,
    });
  }

  if (intent.type === 'DISAGREE') {
    adjustPair(db, bot.id, sender.id, -8, 8);
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'DISAGREE_WITH_PLAYER',
      target: recentCtx.target ?? topSuspect,
      evidencePolarity: 'SUSPICIOUS',
      closingTone: 'ASK_PLAYER',
      isWhisper: true,
    });
  }

  // 15. Uncertainty
  if (intent.type === 'UNCERTAINTY') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'GUIDE_UNCERTAIN',
      target: topSuspect,
      evidencePolarity: 'SUSPICIOUS',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 16. Greeting
  if (intent.type === 'GREETING') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'GREETING_ENGAGE',
      evidencePolarity: 'NEUTRAL',
      closingTone: 'ASK_PLAYER',
      isWhisper: true,
      skipOpener: true,
    });
  }

  // 17. General Contextual Engagement
  return composeNpcUtterance({
    state,
    bot,
    speakerName: sender.name,
    scenario: 'GENERAL_ENGAGE',
    target: topSuspect,
    evidencePolarity: 'NEUTRAL',
    closingTone: 'ASK_PLAYER',
    isWhisper: true,
  });
}

/**
 * Handles free-text messages in the public Round Table channel.
 * Understands 18 Italian conversational intents, tracks short-term topic memory,
 * updates the relational database, and generates rich, non-repeating replies from 1-2 relevant bots.
 */
export function generateContextualBotChatReplies(
  state: RoomGameState,
  speakerId: string,
  text: string
): Array<{botId: string; text: string; intent?: TacticalIntent; targetId?: string}> {
  const db = state.relationalDb;
  const speaker = state.players.find((p) => p.id === speakerId);
  const speakerName = speaker?.name ?? 'Giocatore';
  const aliveBots = state.players.filter((p) => p.alive && p.isBot && p.id !== speakerId);
  if (aliveBots.length === 0) return [];

  const intent = parsePlayerIntent(text, state, speakerId);
  const recentCtx = findRecentBotContext(state, 'PUBLIC');
  const replies: Array<{botId: string; text: string; intent?: TacticalIntent; targetId?: string}> = [];
  const chosenBotIds = new Set<string>();

  const pickBot = (predicate: (b: Player) => boolean): Player | undefined =>
    aliveBots.find((b) => !chosenBotIds.has(b.id) && predicate(b));

  const pickOutspokenBot = (): Player | undefined => {
    const pool = aliveBots
      .filter((b) => !chosenBotIds.has(b.id))
      .sort((a, b) => {
        const ta = ARCHETYPES[a.archetype ?? 'ANALYST'];
        const tb = ARCHETYPES[b.archetype ?? 'ANALYST'];
        return tb.aggressiveness + tb.analytical * 0.5 - (ta.aggressiveness + ta.analytical * 0.5);
      });
    return pool[0];
  };

  // Pick preferred primary responder (addressed bot > recent conversation bot > archetype match)
  const addressedBot =
    intent.addressedPlayer && intent.addressedPlayer.isBot && intent.addressedPlayer.alive
      ? intent.addressedPlayer
      : undefined;

  // ------------------------------------------------------------------
  // CASE 1: Compare two players ("Tra Lorenzo e Sofia chi votiamo?")
  // ------------------------------------------------------------------
  if (intent.type === 'COMPARE_TWO' && intent.mentionedPlayer && intent.secondaryPlayer) {
    const a = intent.mentionedPlayer;
    const b = intent.secondaryPlayer;
    const responder =
      (addressedBot && addressedBot.id !== a.id && addressedBot.id !== b.id ? addressedBot : undefined) ??
      pickBot((bot) => bot.id !== a.id && bot.id !== b.id && ARCHETYPES[bot.archetype ?? 'ANALYST'].analytical >= 65) ??
      pickBot((bot) => bot.id !== a.id && bot.id !== b.id) ??
      aliveBots[0];

    if (responder) {
      chosenBotIds.add(responder.id);
      const sA = db.suspicion[responder.id]?.[a.id] ?? 25;
      const sB = db.suspicion[responder.id]?.[b.id] ?? 25;
      const worse = sA >= sB ? a : b;
      const better = worse.id === a.id ? b : a;
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'COMPARE_TWO',
          target: worse,
          otherTarget: better,
          evidencePolarity: 'SUSPICIOUS',
          closingTone: 'PUSH_VOTE',
        }),
        intent: 'ACCUSE',
        targetId: worse.id,
      });

      // If `worse` is a bot, let them immediately defend themselves!
      if (worse.isBot && !chosenBotIds.has(worse.id)) {
        chosenBotIds.add(worse.id);
        replies.push({
          botId: worse.id,
          text: composeNpcUtterance({
            state,
            bot: worse,
            speakerName: responder.name,
            scenario: 'COUNTER_ACCUSED_SELF',
            evidencePolarity: 'NEUTRAL',
            closingTone: 'CONFRONT',
          }),
        });
      }
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 2: Follow-up "Perché?" / "Spiegati" / "Che prove hai?"
  // ------------------------------------------------------------------
  if (intent.type === 'ASK_WHY_REASON') {
    const responder = addressedBot ?? recentCtx.bot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      const subject =
        intent.mentionedPlayer && intent.mentionedPlayer.id !== responder.id
          ? intent.mentionedPlayer
          : recentCtx.target ?? pickTopSuspectForBot(responder, state, [speakerId]);
      const isSuspicious = recentCtx.lastIntent !== 'DEFEND';
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: isSuspicious ? 'EXPLAIN_WHY_SUSPECT' : 'EXPLAIN_WHY_TRUST',
          target: subject,
          evidencePolarity: isSuspicious ? 'SUSPICIOUS' : 'TRUSTWORTHY',
          closingTone: isSuspicious ? 'PUSH_VOTE' : 'DEFEND_CALM',
        }),
        targetId: subject?.id,
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 3: Ask Opinion on a Specific Player ("Cosa pensi di Sofia?", "Ti fidi di Vittorio?")
  // ------------------------------------------------------------------
  if (intent.type === 'ASK_OPINION_ON_PLAYER' && intent.mentionedPlayer) {
    const subject = intent.mentionedPlayer;
    const responder =
      (addressedBot && addressedBot.id !== subject.id ? addressedBot : undefined) ??
      pickBot((b) => b.id !== subject.id && ARCHETYPES[b.archetype ?? 'ANALYST'].analytical >= 60) ??
      pickBot((b) => b.id !== subject.id) ??
      aliveBots[0];

    if (responder) {
      chosenBotIds.add(responder.id);
      const susp = db.suspicion[responder.id]?.[subject.id] ?? 25;
      const trust = db.trust[responder.id]?.[subject.id] ?? 0;

      let scenario: NpcDialogueScenario;
      let polarity: 'SUSPICIOUS' | 'TRUSTWORTHY' | 'NEUTRAL';
      let closing: 'PUSH_VOTE' | 'DEFEND_CALM' | 'ASK_PLAYER';
      let outIntent: TacticalIntent | undefined;

      if (responder.role === 'TRAITOR' && subject.role === 'TRAITOR' && susp < 60) {
        scenario = 'OPINION_TRUSTED';
        polarity = 'TRUSTWORTHY';
        closing = 'DEFEND_CALM';
        outIntent = 'DEFEND';
      } else if (susp >= 40) {
        scenario = 'OPINION_SUSPICIOUS';
        polarity = 'SUSPICIOUS';
        closing = 'PUSH_VOTE';
        outIntent = 'ACCUSE';
      } else if (trust >= 16) {
        scenario = 'OPINION_TRUSTED';
        polarity = 'TRUSTWORTHY';
        closing = 'DEFEND_CALM';
        outIntent = 'DEFEND';
      } else {
        scenario = 'OPINION_MIXED';
        polarity = 'NEUTRAL';
        closing = 'ASK_PLAYER';
      }

      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario,
          target: subject,
          evidencePolarity: polarity,
          closingTone: closing,
        }),
        intent: outIntent,
        targetId: subject.id,
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 4: Accuse a Specific Player ("Votiamo Lorenzo", "Non mi fido di Elena")
  // ------------------------------------------------------------------
  if (intent.type === 'ACCUSE_MENTIONED' && intent.mentionedPlayer) {
    const accused = intent.mentionedPlayer;

    // 4a. Accused bot responds directly!
    if (accused.isBot) {
      chosenBotIds.add(accused.id);
      adjustPair(db, accused.id, speakerId, -22, 22);
      db.heat[accused.id] = Math.min(100, (db.heat[accused.id] ?? 0) + 12);

      const traits = ARCHETYPES[accused.archetype ?? 'ANALYST'];
      replies.push({
        botId: accused.id,
        text: composeNpcUtterance({
          state,
          bot: accused,
          speakerName,
          scenario: 'COUNTER_ACCUSED_SELF',
          evidencePolarity: 'NEUTRAL',
          closingTone: traits.aggressiveness >= 60 ? 'CONFRONT' : 'DEFEND_CALM',
        }),
        intent: traits.aggressiveness >= 65 ? 'ACCUSE' : undefined,
        targetId: traits.aggressiveness >= 65 ? speakerId : undefined,
      });
    }

    // 4b. Another bot backs up or challenges the player's accusation based on relational DB!
    const agreeingBot = pickBot(
      (b) => b.id !== accused.id && (db.suspicion[b.id]?.[accused.id] ?? 25) >= 34
    );
    const defendingBot = pickBot(
      (b) => b.id !== accused.id && (db.trust[b.id]?.[accused.id] ?? 0) >= 18
    );

    if (agreeingBot) {
      chosenBotIds.add(agreeingBot.id);
      adjustPair(db, agreeingBot.id, speakerId, 12, -8);
      adjustPair(db, agreeingBot.id, accused.id, -6, 10);
      replies.push({
        botId: agreeingBot.id,
        text: composeNpcUtterance({
          state,
          bot: agreeingBot,
          speakerName,
          scenario: 'AGREE_WITH_PLAYER',
          target: accused,
          evidencePolarity: 'SUSPICIOUS',
          closingTone: 'PUSH_VOTE',
        }),
        intent: 'ACCUSE',
        targetId: accused.id,
      });
    } else if (defendingBot) {
      chosenBotIds.add(defendingBot.id);
      replies.push({
        botId: defendingBot.id,
        text: composeNpcUtterance({
          state,
          bot: defendingBot,
          speakerName,
          scenario: 'DEFEND_TARGET',
          target: accused,
          evidencePolarity: 'TRUSTWORTHY',
          closingTone: 'DEFEND_CALM',
        }),
        intent: 'DEFEND',
        targetId: accused.id,
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 5: Defend a Specific Player ("Elena è innocente", "Mi fido di Matteo")
  // ------------------------------------------------------------------
  if (intent.type === 'DEFEND_MENTIONED' && intent.mentionedPlayer) {
    const defended = intent.mentionedPlayer;
    if (defended.isBot) {
      chosenBotIds.add(defended.id);
      adjustPair(db, defended.id, speakerId, 20, -14);
      replies.push({
        botId: defended.id,
        text: composeNpcUtterance({
          state,
          bot: defended,
          speakerName,
          scenario: 'THANK_DEFENDED_SELF',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ALLY_BOND',
        }),
        intent: 'DEFEND',
        targetId: speakerId,
      });
    } else {
      const skepticBot = pickBot(
        (b) => b.id !== defended.id && (db.suspicion[b.id]?.[defended.id] ?? 25) >= 40
      ) ?? pickOutspokenBot();
      if (skepticBot) {
        chosenBotIds.add(skepticBot.id);
        const isSkeptic = (db.suspicion[skepticBot.id]?.[defended.id] ?? 25) >= 40;
        replies.push({
          botId: skepticBot.id,
          text: composeNpcUtterance({
            state,
            bot: skepticBot,
            speakerName,
            scenario: isSkeptic ? 'DISAGREE_WITH_PLAYER' : 'AGREE_WITH_PLAYER',
            target: defended,
            evidencePolarity: isSkeptic ? 'SUSPICIOUS' : 'TRUSTWORTHY',
            closingTone: isSkeptic ? 'PUSH_VOTE' : 'ASK_PLAYER',
          }),
        });
      }
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 6: Interrogate ("Sei un traditore?", "Sei leale?", "Stai mentendo?")
  // ------------------------------------------------------------------
  if (intent.type === 'ASK_ROLE_INTERROGATE') {
    const responder = addressedBot ?? recentCtx.bot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: responder.role === 'TRAITOR' ? 'TRAITOR_LIE_LOYAL' : 'INTERROGATE_DEFEND_LOYAL',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 7: Ask Trust ("Ti fidi di me?", "Sospetti di me?")
  // ------------------------------------------------------------------
  if (intent.type === 'ASK_TRUST_ME') {
    const responder = addressedBot ?? recentCtx.bot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      const trust = db.trust[responder.id]?.[speakerId] ?? 0;
      const susp = db.suspicion[responder.id]?.[speakerId] ?? 25;
      const scenario: NpcDialogueScenario =
        responder.role === 'TRAITOR'
          ? 'TRAITOR_LIE_LOYAL'
          : trust >= 16
            ? 'TRUST_YES'
            : susp >= 46
              ? 'TRUST_NO'
              : 'TRUST_CAUTIOUS';
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario,
          evidencePolarity: 'NEUTRAL',
          closingTone: scenario === 'TRUST_NO' ? 'CONFRONT' : 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 8: Claim Innocence ("Io sono leale", "Non sono un traditore")
  // ------------------------------------------------------------------
  if (intent.type === 'CLAIM_INNOCENCE') {
    const responder = addressedBot ?? recentCtx.bot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      const susp = db.suspicion[responder.id]?.[speakerId] ?? 25;
      const trust = db.trust[responder.id]?.[speakerId] ?? 0;
      const believes = trust >= 10 || susp < 40;
      if (believes) adjustPair(db, responder.id, speakerId, 6, -5);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: believes ? 'CLAIM_INNOCENCE_BELIEVE' : 'CLAIM_INNOCENCE_SKEPTIC',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 9: Ask Target ("Chi votiamo?", "Chi è il traditore?", "Qual è il piano?")
  // ------------------------------------------------------------------
  if (intent.type === 'ASK_TARGET') {
    const leadBot = addressedBot ?? pickOutspokenBot();
    if (leadBot) {
      chosenBotIds.add(leadBot.id);
      const suspOnSpeaker = db.suspicion[leadBot.id]?.[speakerId] ?? 25;

      if (suspOnSpeaker >= 62 && leadBot.role !== 'TRAITOR') {
        replies.push({
          botId: leadBot.id,
          text: composeNpcUtterance({
            state,
            bot: leadBot,
            speakerName,
            scenario: 'TRUST_NO',
            target: speaker,
            evidencePolarity: 'SUSPICIOUS',
            closingTone: 'CONFRONT',
          }),
          intent: 'ACCUSE',
          targetId: speakerId,
        });
      } else {
        const suspect = pickTopSuspectForBot(leadBot, state, [speakerId]);
        replies.push({
          botId: leadBot.id,
          text: composeNpcUtterance({
            state,
            bot: leadBot,
            speakerName,
            scenario: 'ACCUSE_TARGET',
            target: suspect,
            evidencePolarity: 'SUSPICIOUS',
            closingTone: 'PUSH_VOTE',
          }),
          intent: 'ACCUSE',
          targetId: suspect?.id,
        });

        // Second bot chimes in with agreement or an alternative angle
        const secondBot = pickBot((b) => b.id !== leadBot.id && b.id !== suspect?.id);
        if (secondBot && suspect) {
          chosenBotIds.add(secondBot.id);
          const secondSuspect = pickTopSuspectForBot(secondBot, state, [speakerId]);
          const agrees = secondSuspect?.id === suspect.id;
          replies.push({
            botId: secondBot.id,
            text: composeNpcUtterance({
              state,
              bot: secondBot,
              speakerName: leadBot.name,
              scenario: agrees ? 'AGREE_WITH_PLAYER' : 'ACCUSE_TARGET',
              target: agrees ? suspect : secondSuspect,
              evidencePolarity: 'SUSPICIOUS',
              closingTone: agrees ? 'PUSH_VOTE' : 'ASK_PLAYER',
            }),
            intent: 'ACCUSE',
            targetId: (agrees ? suspect : secondSuspect)?.id,
          });
        }
      }
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 10: Propose Alliance ("Alleiamoci", "Votiamo insieme")
  // ------------------------------------------------------------------
  if (intent.type === 'PROPOSE_ALLIANCE') {
    const allyBot =
      addressedBot ??
      pickBot((b) => (db.trust[b.id]?.[speakerId] ?? 0) >= 0) ??
      aliveBots[0];
    if (allyBot) {
      chosenBotIds.add(allyBot.id);
      const traits = ARCHETYPES[allyBot.archetype ?? 'ANALYST'];
      const accept = allyBot.role === 'TRAITOR' || traits.loyalty >= 55 || (db.trust[allyBot.id]?.[speakerId] ?? 0) >= 8;
      adjustPair(db, allyBot.id, speakerId, accept ? 18 : 8, accept ? -12 : -4);
      replies.push({
        botId: allyBot.id,
        text: composeNpcUtterance({
          state,
          bot: allyBot,
          speakerName,
          scenario: accept ? 'ALLIANCE_ACCEPT' : 'ALLIANCE_CONDITIONAL',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ALLY_BOND',
        }),
        intent: accept ? 'ALLY' : undefined,
        targetId: accept ? speakerId : undefined,
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 11: Shield Discussion
  // ------------------------------------------------------------------
  if (intent.type === 'DISCUSS_SHIELD') {
    const responder = addressedBot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: responder.role === 'TRAITOR' ? 'SHIELD_REACTION_TRAITOR' : 'SHIELD_REACTION_FRIENDLY',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 12: Mission / Sabotage / Mini-game Discussion
  // ------------------------------------------------------------------
  if (intent.type === 'DISCUSS_MISSION') {
    const responder =
      addressedBot ??
      pickBot((b) => ARCHETYPES[b.archetype ?? 'ANALYST'].analytical >= 70) ??
      pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      const suspect = pickTopSuspectForBot(responder, state, [speakerId]);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'MISSION_ANALYSIS',
          target: suspect,
          evidencePolarity: 'SUSPICIOUS',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 13: Eavesdrop / Whispers Discussion
  // ------------------------------------------------------------------
  if (intent.type === 'DISCUSS_EAVESDROP') {
    const responder =
      addressedBot ??
      pickBot((b) => b.archetype === 'OBSERVER' || b.archetype === 'MANIPULATOR') ??
      pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'EAVESDROP_REACTION',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 14: Agree / Disagree with recent bot statement
  // ------------------------------------------------------------------
  if (intent.type === 'AGREE') {
    const responder = addressedBot ?? recentCtx.bot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      adjustPair(db, responder.id, speakerId, 14, -10);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'AGREE_WITH_PLAYER',
          target: recentCtx.target,
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ALLY_BOND',
        }),
      });
    }
    return replies;
  }

  if (intent.type === 'DISAGREE') {
    const responder = addressedBot ?? recentCtx.bot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      adjustPair(db, responder.id, speakerId, -8, 8);
      const thirdPartyTarget =
        recentCtx.target && recentCtx.target.id !== speakerId
          ? recentCtx.target
          : undefined;
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'DISAGREE_WITH_PLAYER',
          target: thirdPartyTarget,
          evidencePolarity: thirdPartyTarget ? 'SUSPICIOUS' : 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 15: Uncertainty ("Non so chi votare", "Troppi dubbi")
  // ------------------------------------------------------------------
  if (intent.type === 'UNCERTAINTY') {
    const guideBot =
      addressedBot ??
      pickBot((b) => ARCHETYPES[b.archetype ?? 'ANALYST'].analytical >= 70) ??
      aliveBots[0];
    if (guideBot) {
      chosenBotIds.add(guideBot.id);
      const suspect = pickTopSuspectForBot(guideBot, state, [speakerId]);
      replies.push({
        botId: guideBot.id,
        text: composeNpcUtterance({
          state,
          bot: guideBot,
          speakerName,
          scenario: 'GUIDE_UNCERTAIN',
          target: suspect,
          evidencePolarity: 'SUSPICIOUS',
          closingTone: 'ASK_PLAYER',
        }),
        targetId: suspect?.id,
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 16: Greeting
  // ------------------------------------------------------------------
  if (intent.type === 'GREETING') {
    const responder = addressedBot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'GREETING_ENGAGE',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
          skipOpener: true,
        }),
      });
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 17: General statement (still responds directly & naturally)
  // ------------------------------------------------------------------
  const responder = addressedBot ?? pickOutspokenBot();
  if (responder) {
    chosenBotIds.add(responder.id);
    const suspect = intent.mentionedPlayer && intent.mentionedPlayer.id !== responder.id
      ? intent.mentionedPlayer
      : pickTopSuspectForBot(responder, state, [speakerId]);
    replies.push({
      botId: responder.id,
      text: composeNpcUtterance({
        state,
        bot: responder,
        speakerName,
        scenario: 'GENERAL_ENGAGE',
        target: suspect,
        evidencePolarity: 'NEUTRAL',
        closingTone: 'ASK_PLAYER',
      }),
    });
  }

  return replies;
}

/**
 * Contextual replies for Traitors Tower secret chat (channel === 'TRAITORS')
 */
export function generateContextualTraitorChatReplies(
  state: RoomGameState,
  speakerId: string,
  text: string
): Array<{botId: string; text: string; targetId?: string}> {
  const fellowTraitorBots = state.players.filter(
    (p) => p.alive && p.isBot && p.role === 'TRAITOR' && p.id !== speakerId
  );
  if (fellowTraitorBots.length === 0) return [];

  const speaker = state.players.find((p) => p.id === speakerId);
  const speakerName = speaker?.name ?? 'Compagno';
  const intent = parsePlayerIntent(text, state, speakerId);

  const bot =
    (intent.addressedPlayer &&
    intent.addressedPlayer.isBot &&
    intent.addressedPlayer.role === 'TRAITOR'
      ? intent.addressedPlayer
      : undefined) ?? fellowTraitorBots[0];

  const aliveFaithfuls = state.players.filter((p) => p.alive && p.role === 'FAITHFUL');
  if (aliveFaithfuls.length === 0) return [];

  const topThreat = aliveFaithfuls.slice().sort((a, b) => {
    const credA = state.relationalDb.credibility[a.id] ?? 0;
    const credB = state.relationalDb.credibility[b.id] ?? 0;
    return credB - credA;
  })[0];

  if (intent.mentionedPlayer && intent.mentionedPlayer.role === 'FAITHFUL') {
    const target = intent.mentionedPlayer;
    return [
      {
        botId: bot.id,
        text: composeNpcUtterance({
          state,
          bot,
          speakerName,
          scenario: 'TRAITOR_AGREE_KILL',
          target,
          evidencePolarity: 'NEUTRAL',
          closingTone: 'TRAITOR_PLAN',
        }),
        targetId: target.id,
      },
    ];
  }

  if (intent.type === 'DISCUSS_SHIELD') {
    return [
      {
        botId: bot.id,
        text: composeNpcUtterance({
          state,
          bot,
          speakerName,
          scenario: 'TRAITOR_SHIELD_WARN',
          target: topThreat,
          evidencePolarity: 'NEUTRAL',
          closingTone: 'TRAITOR_PLAN',
        }),
        targetId: topThreat.id,
      },
    ];
  }

  if (intent.type === 'ASK_TARGET' || intent.type === 'UNCERTAINTY') {
    return [
      {
        botId: bot.id,
        text: composeNpcUtterance({
          state,
          bot,
          speakerName,
          scenario: 'TRAITOR_SUGGEST_KILL',
          target: topThreat,
          evidencePolarity: 'NEUTRAL',
          closingTone: 'TRAITOR_PLAN',
        }),
        targetId: topThreat.id,
      },
    ];
  }

  return [
    {
      botId: bot.id,
      text: composeNpcUtterance({
        state,
        bot,
        speakerName,
        scenario: 'TRAITOR_GENERAL',
        target: topThreat,
        evidencePolarity: 'NEUTRAL',
        closingTone: 'TRAITOR_PLAN',
      }),
    },
  ];
}
