import {ARCHETYPES} from './personalities.ts';
import type {
  ChallengeMalus,
  ChallengeReward,
  EavesdroppedFragment,
  MiniGameChallenge,
  Player,
  RoomGameState,
} from './types.ts';

const CIPHER_WORDS: Array<{word: string; hint: string}> = [
  {word: 'TRADITORE', hint: 'Chi trama nell’ombra alle spalle del gruppo'},
  {word: 'CONCLAVE', hint: 'La riunione segreta dei Traditori nella torre'},
  {word: 'SOSPETTO', hint: 'Il veleno che divide la Tavola Rotonda'},
  {word: 'BOTTINO', hint: 'L’oro accumulato durante le prove'},
  {word: 'ALLEANZA', hint: 'Il patto di reciproca difesa tra due giocatori'},
  {word: 'VERITA', hint: 'Ciò che emerge solo al Fuoco finale'},
  {word: 'INGANNO', hint: 'L’arma più letale per confondere i Leali'},
  {word: 'SCUDO', hint: 'L’unica difesa dall’assassinio notturno'},
  {word: 'ESILIO', hint: 'Il verdetto inesorabile della votazione'},
  {word: 'DEDUZIONE', hint: 'Il metodo degli Analisti per incrociare i voti'},
];

function scrambleWord(word: string, state: RoomGameState): string {
  const letters = word.split('');
  // Deterministic shuffle
  for (let i = letters.length - 1; i > 0; i--) {
    state.rngStep += 1;
    const j = Math.floor((((state.seed + state.rngStep * 997) % 1000) / 1000) * (i + 1));
    const tmp = letters[i];
    letters[i] = letters[j];
    letters[j] = tmp;
  }
  const res = letters.join('');
  return res === word ? letters.reverse().join('') : res;
}

export function generateProceduralChallenge(state: RoomGameState): MiniGameChallenge {
  state.rngStep += 1;
  const cycle = (state.round + state.rngStep) % 3;

  const rewards: Array<{type: ChallengeReward; label: string}> = [
    {type: 'SHIELD', label: 'Scudo Protettivo (Immunità notturna)'},
    {type: 'BONUS_POT', label: 'Bonus Montepremi (+€2.500)'},
    {type: 'SECRET_DOSSIER', label: 'Dossier Segreto (Indizio verificato)'},
    {type: 'SPY_PERK', label: 'Origliamento Garantito (Spia i corridoi)'},
  ];

  const maluses: Array<{type: ChallengeMalus; label: string}> = [
    {type: 'HEAT_SPIKE', label: 'Marchio del Sospetto (+20% sospetto PNG)'},
    {type: 'POT_LOSS', label: 'Penalità Tesoro (-€1.500 dal montepremi)'},
    {type: 'PUBLIC_ACCUSATION', label: 'Esposizione al Tavolo (Accusa pubblica dei PNG)'},
  ];

  const rIdx = (state.round - 1) % rewards.length;
  const mIdx = (state.round - 1) % maluses.length;
  const selectedReward = rewards[rIdx];
  const selectedMalus = maluses[mIdx];

  if (cycle === 0) {
    // CIPHER
    const wordEntry = CIPHER_WORDS[(state.round * 3 + state.rngStep) % CIPHER_WORDS.length];
    const scrambled = scrambleWord(wordEntry.word, state);
    return {
      id: `chal_${state.round}_cipher`,
      round: state.round,
      type: 'CIPHER',
      title: 'Il Cifrario del Castello',
      description:
        'Decifra l’anagramma medievale prima che scada la clessidra per conquistare il premio o subire il malus.',
      rewardType: selectedReward.type,
      rewardLabel: selectedReward.label,
      malusType: selectedMalus.type,
      malusLabel: selectedMalus.label,
      timeLimitSec: 35,
      scrambledWord: scrambled,
      cipherHint: wordEntry.hint,
      cipherSolution: wordEntry.word,
    };
  }

  if (cycle === 1) {
    // GOBLET_MEMORY
    const gobletNames = ["Calice d'Oro", 'Calice di Rubino', 'Calice di Smeraldo', "Calice d'Ossidiana"];
    const length = Math.min(6, 4 + Math.floor(state.round / 2));
    const sequence: number[] = [];
    for (let i = 0; i < length; i++) {
      state.rngStep += 1;
      sequence.push((state.seed + state.rngStep * 31) % 4);
    }
    return {
      id: `chal_${state.round}_goblet`,
      round: state.round,
      type: 'GOBLET_MEMORY',
      title: 'La Sequenza dei Calici',
      description:
        'Memorizza la sequenza di luce dei quattro calici del banchetto e riproducila senza errori.',
      rewardType: selectedReward.type,
      rewardLabel: selectedReward.label,
      malusType: selectedMalus.type,
      malusLabel: selectedMalus.label,
      timeLimitSec: 30,
      gobletSequence: sequence,
      gobletNames,
    };
  }

  // GOLD_SCALE / TACTICAL DEDUCTION
  const options = [
    {
      id: 'chest_a',
      label: 'Cassa del Falco',
      clue: 'Pesa 14 once. Il sigillo recita: "Chi vola alto vede l’oro prima degli altri".',
      isCorrect: (state.round % 3) === 0,
    },
    {
      id: 'chest_b',
      label: 'Cassa della Vipera',
      clue: 'Pesa 22 once. Il sigillo recita: "Il veleno e il tesoro giacciono nella stessa tana".',
      isCorrect: (state.round % 3) === 1,
    },
    {
      id: 'chest_c',
      label: 'Cassa del Lupo',
      clue: 'Pesa 18 once. Il sigillo recita: "Il branco protegge l’oro, chi è solo perde tutto".',
      isCorrect: (state.round % 3) === 2,
    },
  ];

  return {
    id: `chal_${state.round}_scale`,
    round: state.round,
    type: 'GOLD_SCALE',
    title: 'La Bilancia dei Segreti',
    description:
      'Tre forzieri sigillati celano il tesoro autentico: esamina gli indizi e pesa il rischio della tua scelta.',
    rewardType: selectedReward.type,
    rewardLabel: selectedReward.label,
    malusType: selectedMalus.type,
    malusLabel: selectedMalus.label,
    timeLimitSec: 25,
    scaleQuestion: 'Quale forziere racchiude il premio autentico senza far scattare la trappola?',
    scaleOptions: options,
  };
}

/**
 * Deterministic Bot Mini-Game Evaluation
 */
export function decideBotMiniGameResult(
  bot: Player,
  challenge: MiniGameChallenge,
  state: RoomGameState
): boolean {
  const traits = ARCHETYPES[bot.archetype ?? 'ANALYST'];
  state.rngStep += 1;
  const roll = (((state.seed + state.rngStep * 113) % 1000) / 1000) * 100;

  if (challenge.type === 'CIPHER') {
    const successThreshold = traits.analytical * 0.7 + (100 - traits.paranoia) * 0.2;
    return roll < successThreshold;
  }
  if (challenge.type === 'GOBLET_MEMORY') {
    const successThreshold = traits.analytical * 0.6 + traits.loyalty * 0.3;
    return roll < successThreshold;
  }
  // GOLD_SCALE
  const successThreshold = traits.deception * 0.4 + traits.analytical * 0.5;
  return roll < successThreshold;
}

/**
 * Creates realistic, evocative eavesdropped fragments (Sussurri intercettati)
 */
export function createEavesdroppedFragment(
  whisperText: string,
  sender: Player,
  receiver: Player,
  round: number,
  listenerId: string
): EavesdroppedFragment {
  const words = whisperText.split(' ');
  const importantKeywords = ['traditore', 'leale', 'voto', 'alleanza', 'sospetto', 'prova', 'scudo', 'eliminiamo'];

  // Replace approximately 45% of casual words with ellipses, but preserve target names / keywords partially
  const garbledWords = words.map((w, idx) => {
    const lower = w.toLowerCase().replace(/[^a-z]/g, '');
    const isKeyword = importantKeywords.some((k) => lower.includes(k));
    const isName = w.length >= 3 && (w[0] === w[0].toUpperCase() || idx === 0);

    if (isKeyword || isName) {
      // Partial reveal
      return `[${w}]`;
    }
    if (idx % 2 === 1) {
      return '...';
    }
    return w;
  });

  const garbled = garbledWords.join(' ').replace(/(\.\.\.\s*)+/g, '... ');

  return {
    id: `eaves_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    round,
    interceptedBy: listenerId,
    speakerName: sender.name,
    listenerName: receiver.name,
    garbledText: garbled,
    clarity: 'MEDIUM',
    timestamp: Date.now(),
  };
}
