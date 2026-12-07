import {ARCHETYPES} from './personalities.ts';
import type {Player, RoomGameState, TacticalIntent} from './types.ts';
import {adjustPair, decideBotBanishmentVote} from './decisionTree.ts';
import {composeNpcUtterance, type NpcDialogueScenario} from './nlgCorpus.ts';

export type DialogIntentType =
  | 'CLARIFY_UNCLEAR' // "???", "asdfghj", emojis, garbled text
  | 'ASK_RULES' // "Come si gioca?", "Come funziona lo scudo?", "Che cos'è il fuoco della verità?"
  | 'DISCUSS_FIRE_OF_TRUTH' // "Chiudiamo al fuoco?", "Lanciamo polvere rossa"
  | 'SOCIAL_POLITE' // "Grazie Lorenzo", "Scusa ho sbagliato", "Aspetta un attimo", "Io passo"
  | 'ACCUSE_PAIR' // "Lorenzo e Giulia sono complici!"
  | 'TENSION_REACTION' // "No vabbè ci stanno fregando", "Se sbagliamo questo voto siamo nei guai", "Che ansia"
  | 'FEAR_NIGHT' // "Ho paura che stanotte mi uccidano"
  | 'RECONSIDER_TARGET' // "E se invece fosse innocente?" (anaphoric doubt on recent suspect)
  | 'COMPARE_TWO' // "Meglio votare X o Y?", "Tra X e Y chi è traditore?"
  | 'ASK_OPINION_ON_PLAYER' // "Cosa pensi di X?", "Ti fidi di X?", "E di X?"
  | 'ASK_WHO_TRUST' // "Di chi ti fidi?", "Chi ti sembra leale?"
  | 'ASK_TARGET' // "Chi votiamo?", "Chi è il traditore?", "Cosa facciamo?", "E tu?"
  | 'ASK_GAME_STATUS' // "Quanti traditori rimasti?", "A che punto siamo?"
  | 'ASK_TRUST_ME' // "Ti fidi di me?", "Sospetti di me?", "Perché dubitate di me?"
  | 'ASK_ROLE_INTERROGATE' // "Sei un traditore?", "Sei leale?", "Stai mentendo?"
  | 'CLAIM_INNOCENCE' // "Io sono leale", "Non sono un traditore", "Mi state accusando a caso!"
  | 'ACCUSE_MENTIONED' // "Secondo me è X", "X è traditore", "Non mi fido di X"
  | 'DEFEND_MENTIONED' // "X è innocente", "Mi fido di X", "Non votate X"
  | 'COMMENT_DEAD_PLAYER' // "Peccato per Elena", "Meno male che Matteo era traditore"
  | 'PROPOSE_ALLIANCE' // "Alleiamoci", "Votiamo insieme", "Facciamo un patto", "Vieni con me su X?"
  | 'ASK_CHANGED_MIND' // "Hai cambiato idea?", "Ti ho convinto?", "Cambieresti voto?"
  | 'CLAIM_SHIELD' // "Ho lo scudo", "Sono protetto"
  | 'ASK_SHIELD' // "Chi ha lo scudo?", "Secondo voi qualcuno ha lo scudo?"
  | 'DISCUSS_MISSION' // "La prova", "Chi ha sabotato?", "Montepremi", "Indizi dal dossier"
  | 'DISCUSS_EAVESDROP' // "Ho sentito", "Sussurri", "Origliato"
  | 'ASK_WHY_REASON' // "Perché?", "Spiegati", "Che prove hai?", "Davvero?"
  | 'AGREE' // "Sono d'accordo", "Hai ragione", "Ci sto", "Esatto", "Sì", "Ok"
  | 'DISAGREE' // "Non sono d'accordo", "Ti sbagli", "Non è vero", "No"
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
  /** Eliminated player mentioned in conversation */
  mentionedDeadPlayer?: Player;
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
    .replace(/\b(nn|n)\b/g, 'non')
    .replace(/\bsn\b/g, 'sono')
    .replace(/\bki\b/g, 'chi')
    .replace(/\bke\b/g, 'che')
    .replace(/\b(xke|xche|pk|pke)\b/g, 'perche')
    .replace(/\bxo\b/g, 'pero')
    .replace(/\bx\b/g, 'per')
    .replace(/\bcmq\b/g, 'comunque')
    .replace(/\bmika\b/g, 'mica')
    .replace(/\b(bho|boooh|booh)\b/g, 'boh')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts all mentioned living players in exact order of appearance in the user's message.
 */
function extractMentionedPlayers(
  normalized: string,
  state: RoomGameState,
  includeDead = false
): Player[] {
  const pool = includeDead ? state.players : state.players.filter((p) => p.alive);
  const found: Array<{player: Player; index: number}> = [];

  for (const p of pool) {
    const pNorm = normalizeItalian(p.name);
    if (!pNorm) continue;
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
  const windowBefore = norm.slice(Math.max(0, idx - 24), idx);
  return /\b(non|mai|mica|neanche|nemmeno|nessun|niente)\b/.test(windowBefore);
}

export interface DialogChannelContext {
  channel: 'PUBLIC' | 'WHISPER' | 'TRAITORS';
  partnerBotId?: string;
}

/**
 * Resolves the most recently discussed living player strictly within the active channel/thread
 * so private whispers with Character A never leak into Character B's whisper thread or public Round Table chat.
 */
function resolveRecentTopicTarget(
  state: RoomGameState,
  speakerId?: string,
  excludeId?: string,
  ctx?: DialogChannelContext
): Player | undefined {
  const recentTexts: string[] = [];

  if (ctx?.channel === 'WHISPER' && ctx.partnerBotId && speakerId) {
    recentTexts.push(
      ...state.whispers
        .filter(
          (w) =>
            (w.senderId === speakerId && w.receiverId === ctx.partnerBotId) ||
            (w.senderId === ctx.partnerBotId && w.receiverId === speakerId)
        )
        .slice(-4)
        .reverse()
        .map((w) => w.text)
    );
    // Gentle fallback to recent public table context only if this 1-on-1 thread hasn't named anyone yet
    recentTexts.push(
      ...state.chat
        .filter((m) => m.channel === 'PUBLIC')
        .slice(-4)
        .reverse()
        .map((m) => m.text)
    );
  } else if (ctx?.channel === 'TRAITORS') {
    recentTexts.push(
      ...state.chat
        .filter((m) => m.channel === 'TRAITORS')
        .slice(-4)
        .reverse()
        .map((m) => m.text),
      ...state.chat
        .filter((m) => m.channel === 'PUBLIC')
        .slice(-4)
        .reverse()
        .map((m) => m.text)
    );
  } else {
    // PUBLIC channel: strictly public chat only (never leak private whispers!)
    recentTexts.push(
      ...state.chat
        .filter((m) => m.channel === 'PUBLIC')
        .slice(-6)
        .reverse()
        .map((m) => m.text)
    );
  }

  for (const t of recentTexts) {
    const mentioned = extractMentionedPlayers(normalizeItalian(t), state, false).filter(
      (p) => p.id !== speakerId && p.id !== excludeId && p.id !== ctx?.partnerBotId
    );
    if (mentioned.length > 0) return mentioned[0];
  }
  return undefined;
}

/**
 * Deep Deterministic Italian NLU Parser.
 * Distinguishes vocatives, dual comparisons, negation scope, follow-up questions,
 * accusations, defenses, dead-player references, shield claims vs queries, and interrogation.
 */
export function parsePlayerIntent(
  text: string,
  state: RoomGameState,
  speakerId?: string,
  ctx?: DialogChannelContext
): ParsedDialogIntent {
  const clean = text.trim();
  const norm = normalizeItalian(clean);
  const isQuestion =
    norm.includes('?') ||
    /^(chi|cosa|che cosa|che ne|perche|come|dove|quando|quale|quali|quanti|quante|sei sicuro|sei sicura|sei un|sei una|sei leale|sei tradit|ti fidi|ti sembra|vi fidate|avete|siete|vuoi|vogliamo|possiamo|meglio)\b/.test(
      norm
    );
  const hasNegation = /\b(non|mai|mica|nessun|neanche|nemmeno|niente)\b/.test(norm);

  const rawMentions = extractMentionedPlayers(norm, state, false);
  const deadMentions = extractMentionedPlayers(norm, state, true).filter(
    (p) => !p.alive && p.id !== speakerId
  );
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
    const isPairText =
      norm.startsWith(`${firstNorm} e `) && !norm.startsWith(`${firstNorm},`);

    if (startsWithFirst && !isComparisonText && !isPairText) {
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
      norm.startsWith(`ehi ${pNorm}`) ||
      norm.startsWith(`ciao ${pNorm}`) ||
      norm.startsWith(`senti ${pNorm}`) ||
      norm.startsWith(`scusa ${pNorm}`) ||
      norm.startsWith(`dimmi ${pNorm}`) ||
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
    mentionedDeadPlayer: deadMentions[0],
    allMentioned: otherMentions,
    isDirectQuestion: isQuestion,
    hasNegation,
    rawText: clean,
    normalized: norm,
  };

  // -1. Unclear / Gibberish / Pure punctuation or emojis ("???", "😂😂😂", "asdfghjkl") -> ask cleanly for clarity
  const alphaOnly = norm.replace(/[^a-z]/g, '');
  const looksLikeKeyboardMash =
    alphaOnly.length >= 6 &&
    !norm.includes(' ') &&
    (!/[aeiou]/.test(alphaOnly) || /[bcdfghjklmnpqrstvwxyz]{5,}/.test(alphaOnly));
  if (alphaOnly.length === 0 || looksLikeKeyboardMash) {
    return {...base, type: 'CLARIFY_UNCLEAR'};
  }

  // -0.5. Rules & Game Mechanics Questions ("Come si gioca?", "Che cos'è il fuoco della verità?")
  if (
    matchesAny(norm, [
      'come si gioca',
      'come funziona il gioco',
      'quali sono le regole',
      'spiegami le regole',
      'regole del gioco',
      'come si vince',
      'quante fasi',
      'cos\'e il fuoco',
      'cosa e il fuoco',
      'che cos\'e il fuoco',
      'che cosa e il fuoco',
    ])
  ) {
    return {...base, type: 'ASK_RULES', isDirectQuestion: true};
  }

  // -0.4. Fire of Truth endgame discussion ("Chiudiamo al fuoco della verità?", "Lanciamo polvere rossa")
  if (
    matchesAny(norm, [
      'fuoco della verita',
      'polvere rossa',
      'polvere verde',
      'chiudiamo al fuoco',
      'fermiamoci al fuoco',
      'chiudiamo il gioco',
      'braciere finale',
    ])
  ) {
    return {...base, type: 'DISCUSS_FIRE_OF_TRUTH'};
  }

  // -0.3. Polite social cues / apologies / pauses ("Scusa ho sbagliato", "Grazie Lorenzo", "Aspetta un attimo", "Io passo")
  // Never let "aspetta Giulia, perché la difendi?" hijack real questions!
  if (
    matchesAny(norm, [
      'scusa ho sbagliato',
      'mi sono sbagliato',
      'mi sono sbagliata',
      'ho sbagliato',
      'scusate',
      'aspetta un attimo',
      'aspettate',
      'un attimo',
      'io passo',
      'passo il turno',
      'spero che vinciamo',
      'speriamo di vincere',
      'forza leali',
      'in bocca al lupo',
    ]) ||
    (!isQuestion && /^(grazie|scusa|prego|tranquillo|tranquilla|passo)\b/.test(norm) && norm.length < 48) ||
    (!isQuestion && !mentionedPlayer && /^aspetta\b/.test(norm) && norm.length < 36)
  ) {
    return {...base, type: 'SOCIAL_POLITE'};
  }

  // -0.25. Fear of Night Murder ("Ho paura che stanotte i traditori mi facciano fuori", "Stanotte mi uccidono")
  if (
    matchesAny(norm, [
      'paura che stanotte',
      'stanotte mi facciano fuori',
      'stanotte mi uccid',
      'stanotte mi elimin',
      'stanotte mi colpis',
      'mi facciano fuori stanotte',
      'mi uccidano stanotte',
      'mi uccidono stanotte',
      'mi fanno fuori stanotte',
      'paura di morire stanotte',
      'paura di uscire stanotte',
      'paura di uscire',
      'paura della notte',
      'paura per stanotte',
      'temo di uscire stanotte',
      'stanotte tocca a me',
      'stanotte mi elimin',
      'mi eliminano stanotte',
    ])
  ) {
    return {...base, type: 'FEAR_NIGHT'};
  }

  // -0.2. Short direct follow-ups ("E tu?", "Tu?", "Davvero?", "Sul serio?", "Sì", "Ok", "No")
  if (/^(e tu|tu|e voi|voi|tu invece|tu chi)\??$/.test(norm)) {
    return {...base, type: 'ASK_TARGET', isDirectQuestion: true};
  }
  if (/^(davvero|sul serio|sicuro|sicura|ma davvero|veramente|sei sicuro|sei sicura)\??$/.test(norm)) {
    return {...base, type: 'ASK_WHY_REASON', isDirectQuestion: true};
  }
  if (/^(si|ok|okay|certo|vero|gia|yep|fatto|giusto|esatto|concordo|d'accordo|d accordo)[!.]*$/.test(norm)) {
    return {...base, type: 'AGREE'};
  }
  if (/^(no|nah|macche|mai|nope)[!.]*$/.test(norm)) {
    return {...base, type: 'DISAGREE'};
  }

  // 0. Discuss Eavesdrop / Whispers FIRST ("Ho sentito Lorenzo e Sofia sussurrare nei corridoi")
  if (
    matchesAny(norm, [
      'origli',
      'sussurr',
      'bisbigli',
      'ho sentito',
      'corridoi',
      'parlavate',
      'parlavano piano',
      'parlava piano',
      'parlare piano',
      'confabul',
      'complotto',
      'in segreto',
      'di nascosto',
      'beccati',
      'beccato a parlare',
      'visti parlare',
    ])
  ) {
    return {...base, type: 'DISCUSS_EAVESDROP'};
  }

  // 0.5. Accuse Pair of Accomplices ("Lorenzo e Giulia sono complici!", "X e Y si coprono")
  if (
    mentionedPlayer &&
    secondaryPlayer &&
    matchesAny(norm, ['complic', 'si coprono', 'lavorano insieme', 'sono tradit', 'sono i tradit', 'd\'accordo tra loro', 'in combutta', 'giocano insieme per la torre'])
  ) {
    return {...base, type: 'ACCUSE_PAIR'};
  }

  // 1. Compare Two Players ("Tra Lorenzo e Elena chi votiamo?", "Meglio Sofia o Matteo?")
  if (
    mentionedPlayer &&
    secondaryPlayer &&
    (matchesAny(norm, ['tra ', 'fra ', ' o ', 'oppure', 'meglio', 'chi vot', 'chi e', 'chi ti sembra', 'chi scegl']) ||
      isQuestion)
  ) {
    return {...base, type: 'COMPARE_TWO'};
  }

  // 1b. Self-defense / "Perché dubitate di me?" / "Io sono leale, perché...?" BEFORE generic WHY!
  const selfInnocenceCue = matchesAny(norm, [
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
    'mi state accus',
    'mi accus',
    'ce l\'avete con me',
    'non ho fatto niente',
  ]);
  const askingWhySuspectMe = matchesAny(norm, [
    'perche dubit',
    'perche sospett',
    'perche votate me',
    'perche voti me',
    'perche ce l\'avete con me',
    'perche accusate me',
    'perche mi accus',
  ]);

  if (selfInnocenceCue && !askingWhySuspectMe) {
    return {...base, type: 'CLAIM_INNOCENCE'};
  }
  if (askingWhySuspectMe) {
    return {...base, type: 'ASK_TRUST_ME', isDirectQuestion: true};
  }

  // 2. Ask Why / Follow-up Reason ("Perché?", "Spiegati", "Che prove hai?", "Dai non ci credo, davvero la pensi così?")
  if (
    (matchesAny(norm, [
      'perche',
      'spiegati',
      'spiegami',
      'che prove',
      'quali prove',
      'su che basi',
      'su quali basi',
      'su quali dati',
      'su cosa basi',
      'in base a cosa',
      'da cosa deduci',
      'dammi un motivo',
      'in che senso',
      'come fai a dirlo',
      'come mai',
      'dimostralo',
      'motiva',
      'davvero la pensi',
      'non ci credo',
      'cosa ha fatto',
      'che ha fatto',
    ]) &&
      norm.length < 105)
  ) {
    // If asking "perché la difendi?" about a recently discussed player, resolve the anaphoric subject!
    const anaphoraTarget =
      !mentionedPlayer || (addressedPlayer && mentionedPlayer.id === addressedPlayer.id)
        ? resolveRecentTopicTarget(state, speakerId, addressedPlayer?.id, ctx)
        : mentionedPlayer;
    return {
      ...base,
      mentionedPlayer: anaphoraTarget ?? mentionedPlayer,
      type: 'ASK_WHY_REASON',
      isDirectQuestion: true,
    };
  }

  // 2b. Reconsider / Doubt about recent suspect ("E se invece fosse innocente?", "E se non fosse lui?")
  if (
    matchesAny(norm, [
      'e se invece fosse innocente',
      'se fosse innocente',
      'se fosse leale',
      'e se fosse leale',
      'magari e innocente',
      'magari e leale',
      'e se non fosse lui',
      'e se non fosse lei',
      'e se stessimo sbagliando su di lui',
      'e se stessimo sbagliando su di lei',
    ])
  ) {
    const recentTarget = mentionedPlayer ?? resolveRecentTopicTarget(state, speakerId, addressedPlayer?.id, ctx);
    if (recentTarget) {
      return {...base, mentionedPlayer: recentTarget, type: 'RECONSIDER_TARGET', isDirectQuestion: true};
    }
  }

  // 2c. Anaphoric pronoun accusation ("Allora votiamolo stasera!", "Votiamola!", "Mandiamolo fuori!", "Secondo me è lui")
  if (
    !mentionedPlayer &&
    matchesAny(norm, [
      'votiamolo',
      'votiamola',
      'mandiamolo',
      'mandiamola',
      'esiliamolo',
      'esiliamola',
      'buttiamolo',
      'buttiamola',
      'secondo me e lui',
      'secondo me e lei',
      'allora e lui',
      'allora e lei',
      'e lui il tradit',
      'e lei la tradit',
    ])
  ) {
    const recentTarget = resolveRecentTopicTarget(state, speakerId, addressedPlayer?.id, ctx);
    if (recentTarget) {
      return {...base, mentionedPlayer: recentTarget, type: 'ACCUSE_MENTIONED'};
    }
  }

  // 3. Explicit Disagreement ("Non sono d'accordo", "Ti sbagli", "Bugia", "Non è vero", "Macché", "Ma va")
  // Note: never match 1st-person plural "sbagliamo" ("se sbagliamo questo voto")!
  if (
    (matchesAny(norm, ["d'accordo", 'accordo']) && isNegatedNear(norm, 'accordo')) ||
    matchesAny(norm, [
      'ti sbagli',
      'vi sbagliate',
      'stai sbagliando',
      'state sbagliando',
      'sbagli di grosso',
      'hai sbagliato tutto',
      'non e vero',
      'stai dicendo una bugia',
      'bugia',
      'assolutamente no',
      'non ci sto',
      'non ti credo',
      'non mi convinci',
      'falso',
      'assurdo',
      'non ha senso',
      'macche',
      'ma va',
      'cavolate',
      'balle',
      'ma figurati',
      'ma quando mai',
      'non esiste',
    ]) ||
    (!isQuestion && norm.includes('stai mentendo'))
  ) {
    if (
      mentionedPlayer &&
      (!addressedPlayer || mentionedPlayer.id !== addressedPlayer.id) &&
      !matchesAny(norm, ['non e tradit', 'e leale', 'innocent', 'lascia stare', 'lasciate stare'])
    ) {
      return {...base, type: 'ACCUSE_MENTIONED'};
    }
    if (
      mentionedPlayer &&
      matchesAny(norm, ['non e tradit', 'e leale', 'innocent', 'lascia stare', 'lasciate stare'])
    ) {
      return {...base, type: 'DEFEND_MENTIONED'};
    }
    return {...base, type: 'DISAGREE'};
  }

  // 4. Explicit Agreement ("Sono d'accordo", "Hai ragione", "Concordo", "Ci sto", "Esatto", "Bravo")
  // Note: never match "ci sta fregando" as "ci sta"!
  if (
    !hasNegation &&
    (matchesAny(norm, [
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
      'bravo',
      'brava',
      'centrato',
      'quoto',
      'verissimo',
      'proprio cosi',
    ]) ||
      /\bci sta(?:\s*(?:$|[.,!?]|come|molto|davvero|tutto|benissimo|anche))/.test(norm)) &&
    !isQuestion
  ) {
    if (
      mentionedPlayer &&
      matchesAny(norm, ['vot', 'esili', 'mand', 'fuori', 'tradit', 'sospett', 'andiamo su', 'tutti su', 'puntiamo'])
    ) {
      return {...base, type: 'ACCUSE_MENTIONED'};
    }
    return {...base, type: 'AGREE'};
  }

  // 5. Uncertainty ("Non so chi votare", "Sono confuso", "Troppi dubbi", "Boh")
  if (
    matchesAny(norm, [
      'non so',
      'non saprei',
      'confus',
      'difficile',
      'non capisco',
      'paura di sbagliare',
      'non ci capisco',
      'troppi dubbi',
      'non ho idea',
      'nessuna idea',
      'zero idee',
      'buio totale',
      'sono indeciso',
      'sono indecisa',
      'nel pallone',
      'aiutami',
      'aiutatemi',
      'che casino',
      'brancolo',
    ]) ||
    /\b(boh|mah)\b/.test(norm)
  ) {
    return {...base, type: 'UNCERTAINTY'};
  }

  // 6. Ask Who Trusted ("Giulia, di chi ti fidi qui al tavolo?", "Chi ti sembra leale?") BEFORE interrogate/trust_me!
  if (
    matchesAny(norm, [
      'di chi ti fid',
      'di chi vi fidat',
      'chi ti fidi',
      'chi vi fidate',
      'chi ti sembra leale',
      'chi ti sembra pulit',
      'chi ti sembra innocent',
      'chi ti sembra sincer',
      'su chi puoi contare',
    ])
  ) {
    return {...base, mentionedPlayer: undefined, type: 'ASK_WHO_TRUST', isDirectQuestion: true};
  }

  // 6a. Ask Target priority when combined with "dimmi la verità: di chi sospetti davvero?"
  const hasExplicitWhoSuspect = matchesAny(norm, [
    'di chi sospett',
    'di chi dubit',
    'chi sospett',
    'chi vot',
    'chi mand',
    'chi esili',
    'chi e il tradit',
    'chi sono i tradit',
    'chi ti sembra sospett',
    'su chi punt',
  ]);
  if (hasExplicitWhoSuspect && (!mentionedPlayer || (addressedPlayer && mentionedPlayer.id === addressedPlayer.id))) {
    return {...base, mentionedPlayer: undefined, type: 'ASK_TARGET', isDirectQuestion: true};
  }

  // 6b. Ask Role / Interrogate ("Sei un traditore?", "Sei leale?", "Stai mentendo?", "Hai sabotato tu?")
  if (
    matchesAny(norm, [
      'sei un tradit',
      'sei tradit',
      'sei una tradit',
      'sei leale',
      'sei innocente',
      'stai mentend',
      'sei con noi',
      'sei nella torre',
      'hai sabotato tu',
      'sei stato tu',
    ]) ||
    (!hasExplicitWhoSuspect &&
      matchesAny(norm, ['dici la verita', 'dimmi la verita', 'giura']))
  ) {
    return {...base, type: 'ASK_ROLE_INTERROGATE', isDirectQuestion: true};
  }

  // 6c. Ask if bot changed their mind / persuasion check BEFORE generic ASK_OPINION ("Hai cambiato idea su X?", "Vieni con me su X?", "Ti ho convinto?")
  if (
    matchesAny(norm, [
      'cambiato idea',
      'cambi idea',
      'cambieresti',
      'ti ho convinto',
      'vi ho convinto',
      'sei convinto',
      'sei convinta',
      'vieni con me su',
      'mi segui su',
      'voti con me',
      'ti unisci su',
    ])
  ) {
    return {...base, type: 'ASK_CHANGED_MIND', isDirectQuestion: true};
  }

  // 7. Ask Opinion about a SPECIFIC Third-Party Player ("Cosa pensi di X?", "Ti fidi di X?", "Elena, cosa pensi di X?")
  // Never hijack direct vocative questions directed TO a bot about another topic ("Lorenzo, cosa ne pensi della prova?", "Vittorio, vuoi fare alleanza?")
  if (
    mentionedPlayer &&
    (!addressedPlayer || mentionedPlayer.id !== addressedPlayer.id) &&
    (isQuestion ||
      matchesAny(norm, [
        'cosa pensi di',
        'che ne pensi di',
        'cosa ne pensi',
        'che pensi di',
        'che ne dici di',
        'cosa ne dici di',
        'che dici di',
        'che mi dici di',
        'ti fidi di',
        'vi fidate di',
        'possiamo fidarci di',
        'parlami di',
        'come vedi',
        'che mi dite',
        'che ne dite',
      ]))
  ) {
    const askingAboutSelf = matchesAny(norm, ['di me', 'su di me', 'pensi di me', 'fidi di me']);
    if (askingAboutSelf) {
      return {...base, type: 'ASK_TRUST_ME', isDirectQuestion: true};
    }

    // "Vabbè io vado su Lorenzo, chi viene con me?" -> clear accusation/rallying call on Lorenzo!
    if (matchesAny(norm, ['vado su', 'punto su', 'voto ', 'votiamo ', 'chi viene con me'])) {
      return {...base, type: 'ACCUSE_MENTIONED'};
    }

    return {...base, type: 'ASK_OPINION_ON_PLAYER', isDirectQuestion: true};
  }

  // 7b. If the player addressed a single bot vocatively ("Lorenzo, cosa ne pensi della prova?"),
  // check if they are asking about the bot itself vs another topic (mission, alliance, target, trust).
  if (mentionedPlayer && addressedPlayer && mentionedPlayer.id === addressedPlayer.id) {
    const pNorm = normalizeItalian(addressedPlayer.name.split(' ')[0]);
    const askedExplicitlyAboutBot =
      matchesAny(norm, [
        `di ${pNorm}`,
        `su ${pNorm}`,
        `pensi di ${pNorm}`,
        `fidi di ${pNorm}`,
        `parlami di ${pNorm}`,
      ]) && !norm.startsWith(`${pNorm},`);
    if (askedExplicitlyAboutBot) {
      return {...base, addressedPlayer: undefined, type: 'ASK_OPINION_ON_PLAYER', isDirectQuestion: true};
    }
  }

  // 8. Ask Trust in Me ("Ti fidi di me?", "Sospetti di me?", "Ma dai, sul serio pensi che sia io?")
  if (
    matchesAny(norm, [
      'ti fidi di me',
      'vi fidate di me',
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
      'pensi che sia io',
      'credi che sia io',
      'davvero io',
      'sul serio io',
    ])
  ) {
    return {...base, mentionedPlayer: undefined, type: 'ASK_TRUST_ME', isDirectQuestion: true};
  }

  // 9. Propose Alliance ("Alleiamoci", "Votiamo insieme", "Facciamo un patto", "Ci copriamo a vicenda")
  if (
    matchesAny(norm, [
      'alleiam',
      'alleanza',
      'votiamo insieme',
      'votare insieme',
      'patto',
      'uniamoci',
      'coalizione',
      'copriamoci',
      'ci copriamo',
      'coprirci le spalle',
      'stiamo insieme',
      'stiamo uniti',
      'collaboriamo',
      'lavoriamo insieme',
      'facciamo squadra',
      'facciamo blocco',
      'giochiamo insieme',
      'fronte comune',
    ])
  ) {
    return {...base, type: 'PROPOSE_ALLIANCE'};
  }

  // 10. Shield: separate CLAIM_SHIELD ("Ho lo scudo" / "Ho io lo scudo") vs ASK_SHIELD ("Qualcuno ha lo scudo?")
  if (matchesAny(norm, ['scudo', 'protetto', 'protetta', 'protezione', 'immune', 'immunita'])) {
    const isClaim =
      !isQuestion &&
      matchesAny(norm, [
        'ho lo scudo',
        'ho io lo scudo',
        'lo scudo e mio',
        'lo scudo ce l\'ho',
        'lo scudo ce l ho',
        'ho preso lo scudo',
        'ce l\'ho io',
        'ce l ho io',
        'sono protett',
        'sono immune',
        'ho la protezione',
        'ho vinto lo scudo',
      ]);
    return {...base, type: isClaim ? 'CLAIM_SHIELD' : 'ASK_SHIELD'};
  }

  // 11. Ask Game Status BEFORE generic mission keywords ("Quanti traditori restano e quanto c'è nel montepremi?")
  if (
    matchesAny(norm, [
      'quanti tradit',
      'quanti siamo',
      'quanti rimast',
      'quanti leali',
      'a che punto',
      'chi e uscito',
      'chi e morto',
      'chi e stato eliminato',
    ])
  ) {
    return {...base, type: 'ASK_GAME_STATUS', isDirectQuestion: true};
  }

  // 11b. Dead player reference BEFORE generic mission keywords ("Giulia ci ha lasciato un indizio prima di morire")
  if (deadMentions.length > 0 && !mentionedPlayer) {
    return {...base, type: 'COMMENT_DEAD_PLAYER'};
  }

  // 12. Discuss Mission / Sabotage / Mini-game / Dossier clues
  if (
    matchesAny(norm, [
      'missione',
      'sabot',
      'prova',
      'montepremi',
      'bottino',
      'sfida',
      'minigioco',
      'tesoro',
      'soldi',
      'dossier',
      'indizi',
      'indizio',
      'lettera',
      'evento',
    ])
  ) {
    if (mentionedPlayer && matchesAny(norm, ['ha sabot', 'sabotat']) && !isQuestion) {
      return {...base, type: 'ACCUSE_MENTIONED'};
    }
    return {...base, type: 'DISCUSS_MISSION'};
  }

  // 13. Ask Target ("Chi votiamo?", "Chi è il traditore?", "Chi è rimasto in silenzio?")
  const hasWordChi = /\bchi\b/.test(norm);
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
      'chi e rimasto',
      'chi non parla',
      'chi sta zitt',
      'chi ha parlato',
      'chi parla meno',
      'chi non ha parlato',
      'chi e stato zitt',
      'qualche idea',
      'su chi and',
      'chi elimini',
      'chi uccid',
      'chi facciamo fuori',
      'cosa facciamo',
      'cosa faresti',
      'che faresti',
      'chi consigl',
      'cosa consigl',
      'chi dovrei',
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
    (hasWordChi &&
      matchesAny(norm, ['voti', 'votare', 'voteresti', 'punti', 'puntiamo', 'scegli', 'indichi', 'silenzio', 'parlato'])) ||
    (isQuestion && matchesAny(norm, ['tu chi', 'voi chi', 'un nome']));

  if (isTargetInquiry) {
    return {...base, type: 'ASK_TARGET', isDirectQuestion: true};
  }

  // 14. Mentioned Living Player with Accusation or Defense (negation-aware!)
  if (mentionedPlayer) {
    const mentionsTrust = matchesAny(norm, [
      'mi fido',
      'fidarsi',
      'innocent',
      'leale',
      'pulit',
      'buon',
      'lo difendo',
      'la difendo',
      'ti difendo',
      'difendo ',
      'difendiamo',
      'difendet',
      'a difesa di',
      'salvo',
      'salviamo',
      'sincer',
      'onest',
      'lascia stare',
      'lasciate stare',
      'lascio stare',
      'lasciamolo stare',
      'lasciamola stare',
      'non toccate',
      'mi convince',
    ]);
    const trustIsNegated =
      isNegatedNear(norm, 'fido') ||
      isNegatedNear(norm, 'innocent') ||
      isNegatedNear(norm, 'leale') ||
      isNegatedNear(norm, 'pulit') ||
      isNegatedNear(norm, 'sincer') ||
      isNegatedNear(norm, 'convince');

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
      'falsissim',
      'stran',
      'ambigu',
      'nascond',
      'silenzios',
      'stai zitt',
      'sta zitt',
      'stai mut',
      'parli poco',
      'parla poco',
      'non dici nulla',
      'non parla',
      'non dice',
      'sabot',
      'bersaglio',
      'contro',
      'andiamo su',
      'vado su',
      'andiamo tutti su',
      'tutti su',
      'puntiamo',
      'punto su',
      'manipol',
      'ingann',
      'depist',
      'recit',
      'finge',
      'puzza',
      'colpa di',
      'non mi convince',
      'non convince',
      'ti stai difendendo',
      'si sta difendendo',
      'ti difendi troppo',
      'si difende troppo',
      'sei tu il tradit',
      'sei tu la tradit',
      'secondo me',
      'per me e',
      'per me sono',
      'mi sa che e',
      'sicuro e',
      'credo sia',
      'penso sia',
    ]) || /\bsus\b/.test(norm);
    const accuseIsNegated =
      isNegatedNear(norm, 'vot') ||
      isNegatedNear(norm, 'tradit') ||
      isNegatedNear(norm, 'esili') ||
      isNegatedNear(norm, 'colpevol') ||
      norm.includes('non e ') ||
      norm.includes('non puo essere');

    // Explicit accusation ("sei tu il traditore, ti stai difendendo troppo") always beats passive trust stems
    if ((mentionsVoteOrAccuse && !accuseIsNegated) || (mentionsTrust && trustIsNegated)) {
      return {...base, type: 'ACCUSE_MENTIONED'};
    }
    if ((mentionsTrust && !trustIsNegated) || (mentionsVoteOrAccuse && accuseIsNegated)) {
      return {...base, type: 'DEFEND_MENTIONED'};
    }
    if (isQuestion && (!addressedPlayer || mentionedPlayer.id !== addressedPlayer.id)) {
      return {...base, type: 'ASK_OPINION_ON_PLAYER'};
    }
  }

  // 15. Mentioned Dead Player ("Peccato per Elena", "Meno male che Matteo era traditore")
  if (deadMentions.length > 0) {
    return {...base, type: 'COMMENT_DEAD_PLAYER'};
  }

  // 15b. Tension / Paranoia / Emotional Venting ("No vabbè ci stanno fregando", "Se sbagliamo questo voto siamo nei guai", "Che ansia")
  if (
    matchesAny(norm, [
      'ci stanno fregando',
      'ci sta fregando',
      'se sbagliamo questo voto',
      'siamo nei guai',
      'che ansia',
      'mamma mia',
      'no vabbe',
      'vabbe raga',
      'raga svegliamoci',
      'ragazzi svegliamoci',
      'colpo di scena',
      'siete tutti sospetti',
      'non mi fido di nessuno',
      'stiamo sbagliando tutto',
      'e finita se sbagliamo',
    ])
  ) {
    return {...base, type: 'TENSION_REACTION'};
  }

  // 16. Greeting ("Ciao", "Ehi", "Salve", "We raga", "Buonasera, pronti per la tavola rotonda?")
  if (
    /^(ciao|ehi|hey|we|ue|salve|buongiorno|buonasera|buondi|bella|hola|eccomi|pronti)\b/.test(norm) &&
    norm.length < 65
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
  partnerBotId?: string,
  speakerId?: string
): {bot?: Player; target?: Player; lastIntent?: TacticalIntent} {
  if (channel === 'WHISPER' && partnerBotId) {
    const bot = state.players.find((p) => p.id === partnerBotId && p.alive);
    const recentBotWhispers = state.whispers
      .filter(
        (w) =>
          w.senderId === partnerBotId &&
          (!speakerId || w.receiverId === speakerId)
      )
      .slice(-3)
      .reverse();
    for (const w of recentBotWhispers) {
      const mentioned = extractMentionedPlayers(normalizeItalian(w.text), state).find(
        (p) => p.id !== partnerBotId && p.id !== speakerId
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

function pickMostTrustedForBot(
  bot: Player,
  state: RoomGameState,
  excludeIds: string[]
): Player | undefined {
  const exclude = new Set([bot.id, ...excludeIds]);
  const candidates = state.players.filter((p) => p.alive && !exclude.has(p.id));
  if (candidates.length === 0) return undefined;
  const db = state.relationalDb;
  return [...candidates].sort((a, b) => {
    const scoreA = (db.trust[bot.id]?.[a.id] ?? 0) - (db.suspicion[bot.id]?.[a.id] ?? 25);
    const scoreB = (db.trust[bot.id]?.[b.id] ?? 0) - (db.suspicion[bot.id]?.[b.id] ?? 25);
    return scoreB - scoreA;
  })[0];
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

  const intent = parsePlayerIntent(incomingText, state, sender.id, {
    channel: 'WHISPER',
    partnerBotId: bot.id,
  });
  const topSuspect = pickTopSuspectForBot(bot, state, [sender.id]);
  const recentCtx = findRecentBotContext(state, 'WHISPER', bot.id, sender.id);

  // Private hallway contact nudges relationship slightly
  adjustPair(db, bot.id, sender.id, 6, -4);

  // Fellow Traitor whispering to Traitor!
  if (bot.role === 'TRAITOR' && sender.role === 'TRAITOR') {
    const faithfulTarget =
      intent.mentionedPlayer && intent.mentionedPlayer.role === 'FAITHFUL'
        ? intent.mentionedPlayer
        : pickTopSuspectForBot(bot, state, [sender.id]);

    if (intent.type === 'CLAIM_SHIELD' || intent.type === 'ASK_SHIELD') {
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

  // 2. Ask Why / Follow-up Reason ("Perché?", "Perché lo sospetti?", "Perché la difendi?")
  if (intent.type === 'ASK_WHY_REASON') {
    const subject = intent.mentionedPlayer ?? recentCtx.target ?? topSuspect;
    if (subject && subject.id === sender.id) {
      return composeNpcUtterance({
        state,
        bot,
        speakerName: sender.name,
        scenario: 'EXPLAIN_WHY_SUSPECT_SPEAKER',
        target: sender,
        evidencePolarity: 'SPEAKER_SUSPICIOUS',
        closingTone: 'WHISPER_SECRET',
        isWhisper: true,
      });
    }
    const asksWhySuspect = /\b(sospett|accus|vot|punti|contro|colpevol|tradit|ce l.?hai)\b/.test(
      intent.normalized
    );
    const asksWhyDefend = /\b(difend|fid|salvi|protegg|innocent|leale)\b/.test(intent.normalized);
    const susp = subject ? db.suspicion[bot.id]?.[subject.id] ?? 30 : 30;
    const trust = subject ? db.trust[bot.id]?.[subject.id] ?? 0 : 0;
    const isTop = Boolean(subject && topSuspect?.id === subject.id);
    const isSuspicious = asksWhySuspect
      ? true
      : asksWhyDefend
        ? false
        : isTop || susp >= 30 || trust < 15;
    const scenario: NpcDialogueScenario = isSuspicious ? 'EXPLAIN_WHY_SUSPECT' : 'EXPLAIN_WHY_TRUST';
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario,
      target: subject,
      evidencePolarity: isSuspicious ? 'SUSPICIOUS' : 'TRUSTWORTHY',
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
    const accusedThisRound = db.statements.some(
      (s) => s.round === state.round && s.speakerId === bot.id && s.targetId === target.id && s.intent === 'ACCUSE'
    );
    const defendedThisRound = db.statements.some(
      (s) => s.round === state.round && s.speakerId === bot.id && s.targetId === target.id && s.intent === 'DEFEND'
    );
    const isMyTopSuspect = topSuspect?.id === target.id;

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
      accusedThisRound || isMyTopSuspect || susp >= 40
        ? 'OPINION_SUSPICIOUS'
        : defendedThisRound || trust >= 18
          ? 'OPINION_TRUSTED'
          : 'OPINION_MIXED';
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario,
      target,
      evidencePolarity:
        scenario === 'OPINION_SUSPICIOUS'
          ? 'SUSPICIOUS'
          : scenario === 'OPINION_TRUSTED'
            ? 'TRUSTWORTHY'
            : 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  // 4. Ask Target ("Chi votiamo?") or Ask Who Trusted ("Di chi ti fidi?")
  if (intent.type === 'ASK_WHO_TRUST') {
    const trusted = pickMostTrustedForBot(bot, state, [sender.id]);
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'OPINION_TRUSTED',
      target: trusted,
      evidencePolarity: 'TRUSTWORTHY',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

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
        ? mySuspOfSender >= 55
          ? 'TRUST_NO'
          : myTrustInSender >= 6
            ? 'TRUST_YES'
            : 'TRUST_CAUTIOUS'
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

  // 11. Shield Claim vs Shield Query
  if (intent.type === 'CLAIM_SHIELD') {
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
  if (intent.type === 'ASK_SHIELD') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'ASK_SHIELD_INFO',
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }
  if (intent.type === 'ASK_GAME_STATUS') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'GAME_STATUS_SUMMARY',
      target: topSuspect,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }
  if (intent.type === 'COMMENT_DEAD_PLAYER' && intent.mentionedDeadPlayer) {
    const fallen = intent.mentionedDeadPlayer;
    const wasTraitor = fallen.roleRevealedPublicly && fallen.role === 'TRAITOR';
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: wasTraitor ? 'COMMENT_DEAD_TRAITOR' : 'COMMENT_DEAD_FAITHFUL',
      target: fallen,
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

  // 16. Unclear / Rules / Fire of Truth / Social Polite / Pair Accusation / Greeting
  if (intent.type === 'CLARIFY_UNCLEAR') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'CLARIFY_UNCLEAR',
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
      skipOpener: true,
    });
  }
  if (intent.type === 'ASK_RULES') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'ASK_RULES_EXPLAIN',
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
      skipOpener: true,
    });
  }
  if (intent.type === 'DISCUSS_FIRE_OF_TRUTH') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'FIRE_OF_TRUTH_STANCE',
      target: topSuspect,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }
  if (intent.type === 'SOCIAL_POLITE') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'SOCIAL_THANKS_OR_APOLOGY',
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
      skipOpener: true,
    });
  }
  if (intent.type === 'ACCUSE_PAIR' && intent.mentionedPlayer && intent.secondaryPlayer) {
    const a = intent.mentionedPlayer;
    const b = intent.secondaryPlayer;
    if (a.id === bot.id || b.id === bot.id) {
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
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'ACCUSE_PAIR_COMPLICI',
      target: a,
      otherTarget: b,
      evidencePolarity: 'SUSPICIOUS',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }
  if (intent.type === 'TENSION_REACTION') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'TENSION_REACTION',
      target: topSuspect,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }
  if (intent.type === 'FEAR_NIGHT') {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'FEAR_REASSURE',
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }
  if (intent.type === 'RECONSIDER_TARGET') {
    const subject = intent.mentionedPlayer && intent.mentionedPlayer.id !== bot.id
      ? intent.mentionedPlayer
      : topSuspect;
    return composeNpcUtterance({
      state,
      bot,
      speakerName: sender.name,
      scenario: 'RECONSIDER_TARGET',
      target: subject,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }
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
 * Understands 26 Italian conversational intents, tracks short-term topic memory,
 * rotates active bot voices naturally, updates the relational database, and prevents hallucinations.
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

  const intent = parsePlayerIntent(text, state, speakerId, {channel: 'PUBLIC'});
  const recentCtx = findRecentBotContext(state, 'PUBLIC', undefined, speakerId);
  const replies: Array<{botId: string; text: string; intent?: TacticalIntent; targetId?: string}> = [];
  const chosenBotIds = new Set<string>();

  // Track recent public bot speakers so one outspoken bot doesn't monopolize every single reply!
  const recentPublicBotIds = state.chat
    .filter((m) => m.channel === 'PUBLIC' && m.senderId && m.senderId !== speakerId)
    .slice(-3)
    .map((m) => m.senderId as string);
  const lastBotSpeakerId = recentPublicBotIds[recentPublicBotIds.length - 1];

  const pickBot = (predicate: (b: Player) => boolean): Player | undefined =>
    aliveBots.find((b) => !chosenBotIds.has(b.id) && b.id !== lastBotSpeakerId && predicate(b)) ??
    aliveBots.find((b) => !chosenBotIds.has(b.id) && predicate(b));

  const pickOutspokenBot = (): Player | undefined => {
    const pool = aliveBots
      .filter((b) => !chosenBotIds.has(b.id))
      .sort((a, b) => {
        const ta = ARCHETYPES[a.archetype ?? 'ANALYST'];
        const tb = ARCHETYPES[b.archetype ?? 'ANALYST'];
        const recentPenaltyA = recentPublicBotIds.filter((id) => id === a.id).length * 45 + (a.id === lastBotSpeakerId ? 60 : 0);
        const recentPenaltyB = recentPublicBotIds.filter((id) => id === b.id).length * 45 + (b.id === lastBotSpeakerId ? 60 : 0);
        const rotBiasA = ((state.seed + state.chat.length * 7 + a.name.charCodeAt(0)) % 23);
        const rotBiasB = ((state.seed + state.chat.length * 7 + b.name.charCodeAt(0)) % 23);
        return (
          tb.aggressiveness + tb.analytical * 0.4 + rotBiasB - recentPenaltyB -
          (ta.aggressiveness + ta.analytical * 0.4 + rotBiasA - recentPenaltyA)
        );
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
      const askingAboutSelf = /\b(mi |di me|su di me|me\b|accusi me|accusate me)\b/.test(intent.normalized);
      const lastWasAccuseSpeaker =
        recentCtx.lastIntent === 'ACCUSE' && recentCtx.target?.id === speakerId;
      const rawSubject =
        intent.mentionedPlayer && intent.mentionedPlayer.id !== responder.id
          ? intent.mentionedPlayer
          : recentCtx.target && (recentCtx.target.id !== speakerId || askingAboutSelf || lastWasAccuseSpeaker)
            ? recentCtx.target
            : pickTopSuspectForBot(responder, state, [speakerId]);
      const subject = rawSubject;

      if (subject && subject.id === speakerId && (askingAboutSelf || lastWasAccuseSpeaker)) {
        const botSuspOnSpeaker = db.suspicion[responder.id]?.[speakerId] ?? 25;
        const botTrustOnSpeaker = db.trust[responder.id]?.[speakerId] ?? 0;
        const actuallyTrustsSpeaker =
          recentCtx.lastIntent === 'DEFEND' || (botTrustOnSpeaker >= 10 && botSuspOnSpeaker < 45);
        replies.push({
          botId: responder.id,
          text: composeNpcUtterance({
            state,
            bot: responder,
            speakerName,
            scenario: actuallyTrustsSpeaker ? 'TRUST_YES' : 'EXPLAIN_WHY_SUSPECT_SPEAKER',
            target: speaker,
            evidencePolarity: actuallyTrustsSpeaker ? 'NEUTRAL' : 'SPEAKER_SUSPICIOUS',
            closingTone: actuallyTrustsSpeaker ? 'ALLY_BOND' : 'CONFRONT',
          }),
          targetId: speakerId,
        });
      } else {
        const finalSubject =
          subject && subject.id !== speakerId
            ? subject
            : pickTopSuspectForBot(responder, state, [speakerId]);
        const isSuspicious = recentCtx.lastIntent !== 'DEFEND';
        replies.push({
          botId: responder.id,
          text: composeNpcUtterance({
            state,
            bot: responder,
            speakerName,
            scenario: isSuspicious ? 'EXPLAIN_WHY_SUSPECT' : 'EXPLAIN_WHY_TRUST',
            target: finalSubject,
            evidencePolarity: isSuspicious ? 'SUSPICIOUS' : 'TRUSTWORTHY',
            closingTone: isSuspicious ? 'PUSH_VOTE' : 'DEFEND_CALM',
          }),
          targetId: finalSubject?.id,
        });
      }
    }
    return replies;
  }

  // ------------------------------------------------------------------
  // CASE 2b: Ask Who Bot Trusts ("Giulia, di chi ti fidi qui al tavolo?")
  // ------------------------------------------------------------------
  if (intent.type === 'ASK_WHO_TRUST') {
    const responder = addressedBot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      const trusted = pickMostTrustedForBot(responder, state, [speakerId]);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'OPINION_TRUSTED',
          target: trusted,
          evidencePolarity: 'TRUSTWORTHY',
          closingTone: 'DEFEND_CALM',
        }),
        intent: trusted ? 'DEFEND' : undefined,
        targetId: trusted?.id,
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
      const accusedThisRound = db.statements.some(
        (s) =>
          s.round === state.round &&
          s.speakerId === responder.id &&
          s.targetId === subject.id &&
          s.intent === 'ACCUSE'
      );
      const defendedThisRound = db.statements.some(
        (s) =>
          s.round === state.round &&
          s.speakerId === responder.id &&
          s.targetId === subject.id &&
          s.intent === 'DEFEND'
      );
      const myTopSuspect = pickTopSuspectForBot(responder, state, [speakerId]);
      const isMyTopSuspect = myTopSuspect?.id === subject.id;

      let scenario: NpcDialogueScenario;
      let polarity: 'SUSPICIOUS' | 'TRUSTWORTHY' | 'NEUTRAL';
      let closing: 'PUSH_VOTE' | 'DEFEND_CALM' | 'ASK_PLAYER';
      let outIntent: TacticalIntent | undefined;

      if (responder.role === 'TRAITOR' && subject.role === 'TRAITOR' && susp < 60) {
        scenario = 'OPINION_TRUSTED';
        polarity = 'TRUSTWORTHY';
        closing = 'DEFEND_CALM';
        outIntent = 'DEFEND';
      } else if (accusedThisRound || isMyTopSuspect || susp >= 40) {
        scenario = 'OPINION_SUSPICIOUS';
        polarity = 'SUSPICIOUS';
        closing = 'PUSH_VOTE';
        outIntent = 'ACCUSE';
      } else if (defendedThisRound || trust >= 16) {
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
          skipOpener: true,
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
          ? susp >= 55
            ? 'TRUST_NO'
            : trust >= 6
              ? 'TRUST_YES'
              : 'TRUST_CAUTIOUS'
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
            scenario: 'EXPLAIN_WHY_SUSPECT_SPEAKER',
            target: speaker,
            evidencePolarity: 'SPEAKER_SUSPICIOUS',
            closingTone: 'CONFRONT',
          }),
          intent: 'ACCUSE',
          targetId: speakerId,
        });
      } else {
        const suspect = pickTopSuspectForBot(leadBot, state, [speakerId]);
        const priorAccusedStmt = suspect
          ? [...db.statements]
              .reverse()
              .find(
                (s) =>
                  s.speakerId === leadBot.id &&
                  s.intent === 'ACCUSE' &&
                  s.targetId &&
                  s.targetId !== suspect.id
              )
          : undefined;
        const priorTarget = priorAccusedStmt
          ? state.players.find((pl) => pl.id === priorAccusedStmt.targetId && pl.alive)
          : undefined;
        replies.push({
          botId: leadBot.id,
          text: composeNpcUtterance({
            state,
            bot: leadBot,
            speakerName,
            scenario: priorTarget ? 'CHANGED_MIND' : 'ACCUSE_TARGET',
            target: suspect,
            otherTarget: priorTarget,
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
  // CASE 9b: Ask Changed Mind / Persuasion ("Hai cambiato idea?", "Vieni con me su X?")
  // ------------------------------------------------------------------
  if (intent.type === 'ASK_CHANGED_MIND') {
    const responder = addressedBot ?? recentCtx.bot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      const traits = ARCHETYPES[responder.archetype ?? 'ANALYST'];
      const target =
        intent.mentionedPlayer && intent.mentionedPlayer.id !== responder.id
          ? intent.mentionedPlayer
          : recentCtx.target && recentCtx.target.id !== responder.id
            ? recentCtx.target
            : pickTopSuspectForBot(responder, state, [speakerId]);
      const trustInSpeaker = db.trust[responder.id]?.[speakerId] ?? 0;
      const targetSusp = target ? db.suspicion[responder.id]?.[target.id] ?? 30 : 30;
      const targetIsTraitorBuddy =
        responder.role === 'TRAITOR' && target?.role === 'TRAITOR';

      // Persuasion threshold varies cleanly by archetype!
      // FOLLOWER & high-trust allies flip easily; ANALYST needs high suspicion; PROTECTOR won't flip on trusted friends.
      const persuasionPower =
        trustInSpeaker * 0.6 +
        (100 - traits.analytical) * 0.25 +
        (responder.archetype === 'FOLLOWER' ? 22 : 0) +
        (responder.archetype === 'PROTECTOR' && targetSusp < 35 ? -20 : 0);
      const flipsMind =
        Boolean(target) && !targetIsTraitorBuddy && targetSusp + persuasionPower >= 52;

      if (flipsMind && target) {
        // Actually update relational DB so their vote really shifts!
        adjustPair(db, responder.id, target.id, -10, 18);
        adjustPair(db, responder.id, speakerId, 8, -4);
        const prior = pickTopSuspectForBot(responder, state, [speakerId, target.id]);
        replies.push({
          botId: responder.id,
          text: composeNpcUtterance({
            state,
            bot: responder,
            speakerName,
            scenario: prior && prior.id !== target.id ? 'CHANGED_MIND' : 'AGREE_WITH_PLAYER',
            target,
            otherTarget: prior,
            evidencePolarity: 'SUSPICIOUS',
            closingTone: 'PUSH_VOTE',
          }),
          intent: 'ACCUSE',
          targetId: target.id,
        });
      } else {
        const ownPick = pickTopSuspectForBot(responder, state, [speakerId]);
        replies.push({
          botId: responder.id,
          text: composeNpcUtterance({
            state,
            bot: responder,
            speakerName,
            scenario: 'DISAGREE_WITH_PLAYER',
            target: target ?? ownPick,
            evidencePolarity: target ? 'TRUSTWORTHY' : 'NEUTRAL',
            closingTone: 'DEFEND_CALM',
          }),
          intent: target ? 'DEFEND' : undefined,
          targetId: target?.id,
        });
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
  // CASE 11: Shield Claim vs Shield Query + Game Status + Dead Player
  // ------------------------------------------------------------------
  if (intent.type === 'CLAIM_SHIELD') {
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

  if (intent.type === 'ASK_SHIELD') {
    const responder = addressedBot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'ASK_SHIELD_INFO',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  if (intent.type === 'ASK_GAME_STATUS') {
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
          scenario: 'GAME_STATUS_SUMMARY',
          target: suspect,
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  if (intent.type === 'COMMENT_DEAD_PLAYER' && intent.mentionedDeadPlayer) {
    const fallen = intent.mentionedDeadPlayer;
    const responder = addressedBot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      const wasTraitor = fallen.roleRevealedPublicly && fallen.role === 'TRAITOR';
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: wasTraitor ? 'COMMENT_DEAD_TRAITOR' : 'COMMENT_DEAD_FAITHFUL',
          target: fallen,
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
  // CASE 16: Unclear / Rules / Fire of Truth / Social Polite / Pair Accusation / Greeting
  // ------------------------------------------------------------------
  if (intent.type === 'CLARIFY_UNCLEAR') {
    const responder = addressedBot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'CLARIFY_UNCLEAR',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
          skipOpener: true,
        }),
      });
    }
    return replies;
  }

  if (intent.type === 'ASK_RULES') {
    const responder =
      addressedBot ??
      pickBot((b) => b.archetype === 'ANALYST' || b.archetype === 'PROTECTOR') ??
      pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'ASK_RULES_EXPLAIN',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
          skipOpener: true,
        }),
      });
    }
    return replies;
  }

  if (intent.type === 'DISCUSS_FIRE_OF_TRUTH') {
    const responder = addressedBot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      const suspect = pickTopSuspectForBot(responder, state, [speakerId]);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'FIRE_OF_TRUTH_STANCE',
          target: suspect,
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
        targetId: suspect?.id,
      });
    }
    return replies;
  }

  if (intent.type === 'SOCIAL_POLITE') {
    const responder = addressedBot ?? recentCtx.bot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'SOCIAL_THANKS_OR_APOLOGY',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
          skipOpener: true,
        }),
      });
    }
    return replies;
  }

  if (intent.type === 'ACCUSE_PAIR' && intent.mentionedPlayer && intent.secondaryPlayer) {
    const a = intent.mentionedPlayer;
    const b = intent.secondaryPlayer;
    // One of the accused bots reacts defensively, and a third-party bot evaluates the pair!
    const accusedBot = a.isBot && a.alive ? a : b.isBot && b.alive ? b : undefined;
    if (accusedBot) {
      chosenBotIds.add(accusedBot.id);
      adjustPair(db, accusedBot.id, speakerId, -18, 22);
      replies.push({
        botId: accusedBot.id,
        text: composeNpcUtterance({
          state,
          bot: accusedBot,
          speakerName,
          scenario: 'COUNTER_ACCUSED_SELF',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'CONFRONT',
        }),
      });
    }
    const thirdParty =
      pickBot((bot) => bot.id !== a.id && bot.id !== b.id && ARCHETYPES[bot.archetype ?? 'ANALYST'].analytical >= 60) ??
      pickBot((bot) => bot.id !== a.id && bot.id !== b.id);
    if (thirdParty) {
      chosenBotIds.add(thirdParty.id);
      adjustPair(db, thirdParty.id, a.id, -8, 10);
      adjustPair(db, thirdParty.id, b.id, -8, 10);
      replies.push({
        botId: thirdParty.id,
        text: composeNpcUtterance({
          state,
          bot: thirdParty,
          speakerName,
          scenario: 'ACCUSE_PAIR_COMPLICI',
          target: a,
          otherTarget: b,
          evidencePolarity: 'SUSPICIOUS',
          closingTone: 'PUSH_VOTE',
        }),
        intent: 'ACCUSE',
        targetId: a.id,
      });
    }
    return replies;
  }

  if (intent.type === 'TENSION_REACTION') {
    const responder = addressedBot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'TENSION_REACTION',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

  if (intent.type === 'FEAR_NIGHT') {
    const responder = addressedBot ?? pickBot((b) => b.archetype === 'PROTECTOR' || b.archetype === 'OBSERVER') ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'FEAR_REASSURE',
          evidencePolarity: 'NEUTRAL',
          closingTone: 'DEFEND_CALM',
        }),
      });
    }
    return replies;
  }

  if (intent.type === 'RECONSIDER_TARGET') {
    const responder = addressedBot ?? pickOutspokenBot();
    if (responder) {
      chosenBotIds.add(responder.id);
      const subject =
        intent.mentionedPlayer && intent.mentionedPlayer.id !== responder.id
          ? intent.mentionedPlayer
          : pickTopSuspectForBot(responder, state, [speakerId]);
      replies.push({
        botId: responder.id,
        text: composeNpcUtterance({
          state,
          bot: responder,
          speakerName,
          scenario: 'RECONSIDER_TARGET',
          target: subject,
          evidencePolarity: 'NEUTRAL',
          closingTone: 'ASK_PLAYER',
        }),
      });
    }
    return replies;
  }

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
  const intent = parsePlayerIntent(text, state, speakerId, {channel: 'TRAITORS'});
  const norm = intent.normalized;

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

  // Highest real suspicion against the Traitors team (who is actually onto us!)
  const topAccuser = aliveFaithfuls.slice().sort((a, b) => {
    const suspA =
      (state.relationalDb.suspicion[a.id]?.[bot.id] ?? 25) +
      (state.relationalDb.suspicion[a.id]?.[speakerId] ?? 25);
    const suspB =
      (state.relationalDb.suspicion[b.id]?.[bot.id] ?? 25) +
      (state.relationalDb.suspicion[b.id]?.[speakerId] ?? 25);
    return suspB - suspA;
  })[0];

  // 1. Unclear gibberish inside Tower chat -> ask cleanly in Tower conspirator voice!
  if (intent.type === 'CLARIFY_UNCLEAR') {
    return [
      {
        botId: bot.id,
        text: composeNpcUtterance({
          state,
          bot,
          speakerName,
          scenario: 'TRAITOR_CLARIFY_UNCLEAR',
          evidencePolarity: 'TRAITOR_TOWER',
          closingTone: 'TRAITOR_PLAN',
          skipOpener: true,
        }),
      },
    ];
  }

  // 2. Recruitment strategy discussion ("Reclutiamo qualcuno stanotte?")
  if (matchesAny(norm, ['reclut', 'convert', 'sedurr', 'nuovo tradit', 'portare nella torre'])) {
    const target =
      intent.mentionedPlayer && intent.mentionedPlayer.role === 'FAITHFUL'
        ? intent.mentionedPlayer
        : topThreat;
    return [
      {
        botId: bot.id,
        text: composeNpcUtterance({
          state,
          bot,
          speakerName,
          scenario: 'TRAITOR_RECRUIT_DISCUSS',
          target,
          evidencePolarity: 'TRAITOR_TOWER',
          closingTone: 'TRAITOR_PLAN',
        }),
        targetId: target.id,
      },
    ];
  }

  // 3. Threat / Heat report ("Chi ci sta accusando alla tavola?", "Chi è il più pericoloso?")
  if (
    matchesAny(norm, [
      'chi ci accusa',
      'chi ci sta accus',
      'chi sospetta di noi',
      'chi ci punta',
      'pericolos',
      'incastr',
      'minaccia',
      'chi ha capito',
      'ci ha scopert',
      'chi sospettano',
    ])
  ) {
    return [
      {
        botId: bot.id,
        text: composeNpcUtterance({
          state,
          bot,
          speakerName,
          scenario: 'TRAITOR_THREAT_REPORT',
          target: topAccuser,
          evidencePolarity: 'TRAITOR_TOWER',
          closingTone: 'TRAITOR_PLAN',
        }),
        targetId: topAccuser.id,
      },
    ];
  }

  // 4. Cover / Stealth / Fake-argument tactics ("Fingiamo di litigare", "Stai coperto domani", addressing fellow Traitor)
  if (
    matchesAny(norm, [
      'stai copert',
      'profilo basso',
      'non esporti',
      'non esporsi',
      'fingiam',
      'litig',
      'separat',
      'distanti',
      'non difender',
      'copertura',
      'nascond',
    ]) ||
    (intent.mentionedPlayer && intent.mentionedPlayer.role === 'TRAITOR')
  ) {
    return [
      {
        botId: bot.id,
        text: composeNpcUtterance({
          state,
          bot,
          speakerName,
          scenario: 'TRAITOR_COVER_AGREE',
          evidencePolarity: 'TRAITOR_TOWER',
          closingTone: 'TRAITOR_PLAN',
        }),
      },
    ];
  }

  if (intent.type === 'COMPARE_TWO' && intent.mentionedPlayer && intent.secondaryPlayer) {
    const candidates = [intent.mentionedPlayer, intent.secondaryPlayer].filter(
      (p) => p.role === 'FAITHFUL'
    );
    if (candidates.length > 0) {
      const best = candidates.slice().sort((a, b) => {
        const credA = state.relationalDb.credibility[a.id] ?? 0;
        const credB = state.relationalDb.credibility[b.id] ?? 0;
        return credB - credA;
      })[0];
      return [
        {
          botId: bot.id,
          text: composeNpcUtterance({
            state,
            bot,
            speakerName,
            scenario: 'TRAITOR_SUGGEST_KILL',
            target: best,
            evidencePolarity: 'TRAITOR_TOWER',
            closingTone: 'TRAITOR_PLAN',
          }),
          targetId: best.id,
        },
      ];
    }
  }

  if (intent.mentionedPlayer && intent.mentionedPlayer.role === 'FAITHFUL') {
    const target = intent.mentionedPlayer;
    const explicitKillCue = matchesAny(norm, [
      'uccid',
      'elimin',
      'colpi',
      'ammazz',
      'fuori',
      'stanotte',
      'togliamo',
      'facciamo fuori',
      'bersaglio',
      'vittima',
      'secc',
      'mandiamo a casa',
    ]);
    const isAssessmentQuery =
      !explicitKillCue &&
      (intent.type === 'ASK_OPINION_ON_PLAYER' ||
        intent.type === 'DEFEND_MENTIONED' ||
        intent.isDirectQuestion);

    return [
      {
        botId: bot.id,
        text: composeNpcUtterance({
          state,
          bot,
          speakerName,
          scenario: isAssessmentQuery ? 'TRAITOR_ASSESS_TARGET' : 'TRAITOR_AGREE_KILL',
          target,
          evidencePolarity: 'TRAITOR_TOWER',
          closingTone: 'TRAITOR_PLAN',
        }),
        targetId: target.id,
      },
    ];
  }

  if (intent.type === 'CLAIM_SHIELD' || intent.type === 'ASK_SHIELD') {
    return [
      {
        botId: bot.id,
        text: composeNpcUtterance({
          state,
          bot,
          speakerName,
          scenario: 'TRAITOR_SHIELD_WARN',
          target: topThreat,
          evidencePolarity: 'TRAITOR_TOWER',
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
          evidencePolarity: 'TRAITOR_TOWER',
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
        evidencePolarity: 'TRAITOR_TOWER',
        closingTone: 'TRAITOR_PLAN',
      }),
    },
  ];
}
