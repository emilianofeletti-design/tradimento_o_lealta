import {ARCHETYPES} from './personalities.ts';
import type {NpcArchetypeId, Player, RoomGameState} from './types.ts';
import {
  EXTRA_ARCHETYPE_CLOSINGS,
  EXTRA_ARCHETYPE_OPENERS,
  EXTRA_CLOSING_HOOKS,
  EXTRA_CONNECTORS,
  EXTRA_CORE_STANCES,
  EXTRA_EVIDENCE_CLAUSES,
  EXTRA_GM_NARRATIVES,
  EXTRA_GROUP_OPENERS,
  EXTRA_TRAITOR_TOWER_OPENERS,
} from './nlgLexiconExtra.ts';
import {getCharacterVoice} from './nlgCharacterVoices.ts';

/**
 * Deterministic Combinatorial Natural Language Generation (NLG) Corpus Engine.
 *
 * Generates 500,000+ logically coherent, archetype-voiced, state-aware Italian sentences
 * per character and 50,000+ Game Master narrations with zero external AI/LLM dependency,
 * <1ms execution, 100% offline compatibility, and anti-repetition clause memory.
 */

// Anti-repetition memory per match instance (non-serializable runtime WeakMap keeps RoomGameState clean)
const usedClauseMemory = new WeakMap<RoomGameState, Set<string>>();

function getMemory(state: RoomGameState): Set<string> {
  let mem = usedClauseMemory.get(state);
  if (!mem) {
    mem = new Set<string>();
    usedClauseMemory.set(state, mem);
  }
  if (mem.size > 1400) {
    // Keep memory bounded while preventing recent repeats across long matches
    const recent = Array.from(mem).slice(-900);
    mem = new Set<string>(recent);
    usedClauseMemory.set(state, mem);
  }
  return mem;
}

/**
 * Deterministic fast hash for reproducible, non-repeating combinatorial selection.
 */
function deterministicHash(seed: number, salt: string): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < salt.length; i++) {
    h ^= salt.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}

/**
 * Picks an unused clause from a pool deterministically, cycling cleanly without back-to-back repeats
 * even across very long 40+ turn conversations.
 */
export function pickFreshClause(
  state: RoomGameState,
  bucketKey: string,
  options: readonly string[]
): string {
  if (options.length === 0) return '';
  if (options.length === 1) return options[0];
  const mem = getMemory(state);
  state.rngStep += 1;
  const startIdx = deterministicHash(state.seed + state.rngStep * 31, bucketKey) % options.length;

  for (let offset = 0; offset < options.length; offset++) {
    const idx = (startIdx + offset) % options.length;
    const candidate = options[idx];
    const sig = `${bucketKey}:${deterministicHash(17, candidate)}`;
    if (!mem.has(sig)) {
      mem.add(sig);
      return candidate;
    }
  }

  // Bucket exhausted: reset only this bucket (keeping the most recently picked clause blocked) so cycling stays fresh!
  const prefix = `${bucketKey}:`;
  const bucketSigs = Array.from(mem).filter((k) => k.startsWith(prefix));
  const lastUsedSig = bucketSigs[bucketSigs.length - 1];
  for (const k of bucketSigs) {
    if (k !== lastUsedSig) mem.delete(k);
  }

  for (let offset = 0; offset < options.length; offset++) {
    const idx = (startIdx + offset) % options.length;
    const candidate = options[idx];
    const sig = `${bucketKey}:${deterministicHash(17, candidate)}`;
    if (!mem.has(sig)) {
      mem.add(sig);
      return candidate;
    }
  }

  return options[startIdx];
}

export interface ItalianPronouns {
  subj: string; // lui / lei
  obj: string; // lo / la
  loSuffix: string; // lo / la (enclitic: difenderlo / difenderla)
  gliSuffix: string; // gli / le (enclitic: salvargli / salvarle)
  diObj: string; // di lui / di lei
  aObj: string; // a lui / a lei
  eSospetto: string; // sospetto / sospetta
  eLeale: string; // un Leale / una Leale
  eLealeCap: string; // un LEALE / una LEALE
  altroLeale: string; // Un altro Leale / Un’altra Leale
  eTraditore: string; // un Traditore / una Traditrice
  eTraditoreCap: string; // un TRADITORE / una TRADITRICE
  traditoreNome: string; // Traditore / Traditrice
  traditoreCap: string; // TRADITORE / TRADITRICE
  esiliato: string; // esiliato / esiliata
  pronto: string; // pronto / pronta
  silenzioso: string; // silenzioso / silenziosa
  convinto: string; // convinto / convinta
  stato: string; // stato / stata
  eliminato: string; // eliminato / eliminata
  colpito: string; // colpito / colpita
  fatto: string; // fatto / fatta
  mosso: string; // mosso / mossa
  interessato: string; // interessato / interessata
  seStesso: string; // se stesso / se stessa
  schierato: string; // schierato / schierata
  coperto: string; // coperto / coperta
  scoperto: string; // scoperto / scoperta
  decisivo: string; // decisivo / decisiva
  quello: string; // quello / quella
  parso: string; // parso / parsa
  sincero: string; // sincero / sincera
  fermato: string; // fermato / fermata
  solo: string; // solo / sola
  vivo: string; // vivo / viva
  costretto: string; // costretto / costretta
  candidato: string; // un serio candidato / una seria candidata
  unAlleato: string; // un alleato prezioso / un’alleata preziosa
  probabileLeale: string; // un probabile Leale / una probabile Leale
  lealePrudente: string; // un Leale prudente o un Traditore abilissimo / una Leale prudente o una Traditrice abilissima
}

const FEMININE_KNOWN = new Set([
  'elena', 'sofia', 'chiara', 'beatrice', 'giulia', 'sara', 'anna', 'laura',
  'martina', 'alessia', 'francesca', 'federica', 'valentina', 'giorgia',
  'camilla', 'alice', 'greta', 'ilaria', 'silvia', 'paola', 'elisa', 'marta',
  'claudia', 'monica', 'roberta', 'cristina', 'veronica', 'noemi', 'aurora',
  'matilde', 'adele', 'rachele', 'irene', 'ester', 'miriam', 'zoe', 'chloe',
  'ines', 'beatriz', 'carmen', 'raquel',
]);

const MASCULINE_ENDING_A = new Set([
  'luca', 'andrea', 'mattia', 'nicola', 'elia', 'enea', 'sasha', 'gianluca',
]);

export function getPronouns(name: string): ItalianPronouns {
  const clean = name.trim().toLowerCase().split(/\s+/)[0] ?? '';
  const isFem =
    FEMININE_KNOWN.has(clean) ||
    (clean.endsWith('a') && !MASCULINE_ENDING_A.has(clean) && clean.length > 2);

  if (isFem) {
    return {
      subj: 'lei',
      obj: 'la',
      loSuffix: 'la',
      gliSuffix: 'le',
      diObj: 'di lei',
      aObj: 'a lei',
      eSospetto: 'sospetta',
      eLeale: 'una Leale',
      eLealeCap: 'una LEALE',
      altroLeale: 'Un’altra Leale',
      eTraditore: 'una Traditrice',
      eTraditoreCap: 'una TRADITRICE',
      traditoreNome: 'Traditrice',
      traditoreCap: 'TRADITRICE',
      esiliato: 'esiliata',
      pronto: 'pronta',
      silenzioso: 'silenziosa',
      convinto: 'convinta',
      stato: 'stata',
      eliminato: 'eliminata',
      colpito: 'colpita',
      fatto: 'fatta',
      mosso: 'mossa',
      interessato: 'interessata',
      seStesso: 'se stessa',
      schierato: 'schierata',
      coperto: 'coperta',
      scoperto: 'scoperta',
      decisivo: 'decisiva',
      quello: 'quella',
      parso: 'parsa',
      sincero: 'sincera',
      fermato: 'fermata',
      solo: 'sola',
      vivo: 'viva',
      costretto: 'costretta',
      candidato: 'una seria candidata',
      unAlleato: 'un’alleata preziosa',
      probabileLeale: 'una probabile Leale',
      lealePrudente: 'una Leale prudente o una Traditrice abilissima',
    };
  }
  return {
    subj: 'lui',
    obj: 'lo',
    loSuffix: 'lo',
    gliSuffix: 'gli',
    diObj: 'di lui',
    aObj: 'a lui',
    eSospetto: 'sospetto',
    eLeale: 'un Leale',
    eLealeCap: 'un LEALE',
    altroLeale: 'Un altro Leale',
    eTraditore: 'un Traditore',
    eTraditoreCap: 'un TRADITORE',
    traditoreNome: 'Traditore',
    traditoreCap: 'TRADITORE',
    esiliato: 'esiliato',
    pronto: 'pronto',
    silenzioso: 'silenzioso',
    convinto: 'convinto',
    stato: 'stato',
    eliminato: 'eliminato',
    colpito: 'colpito',
    fatto: 'fatto',
    mosso: 'mosso',
    interessato: 'interessato',
    seStesso: 'se stesso',
    schierato: 'schierato',
    coperto: 'coperto',
    scoperto: 'scoperto',
    decisivo: 'decisivo',
    quello: 'quello',
    parso: 'parso',
    sincero: 'sincero',
    fermato: 'fermato',
    solo: 'solo',
    vivo: 'vivo',
    costretto: 'costretto',
    candidato: 'un serio candidato',
    unAlleato: 'un alleato prezioso',
    probabileLeale: 'un probabile Leale',
    lealePrudente: 'un Leale prudente o un Traditore abilissimo',
  };
}

// ============================================================================
// LAYER 1: ARCHETYPE DISCOURSE OPENERS (12 variants × 6 archetypes = 72)
// ============================================================================
const ARCHETYPE_OPENERS: Record<NpcArchetypeId, readonly string[]> = {
  ANALYST: [
    '{speaker}, mettiamo in fila i fatti concreti:',
    'Guarda i numeri con freddezza, {speaker}:',
    'Se incrociamo lo storico senza farci guidare dalla pancia, {speaker},',
    'Ragioniamo per esclusione, {speaker}:',
    'Ho riletto tutta la cronaca del Castello e, {speaker},',
    'Dal punto di vista strettamente logico, {speaker},',
    'Fermiamoci un secondo sui dati reali, {speaker}:',
    '{speaker}, qui contano le incoerenze verificabili:',
    'Eliminando il rumore di fondo, {speaker},',
    'Se guardiamo la sequenza dei voti, {speaker},',
    'Non servono teorie fantasiose, {speaker}:',
    'Mettendo a confronto voti e prove, {speaker},',
  ],
  MANIPULATOR: [
    'Ascoltami bene, {speaker}, perché pochi al tavolo lo stanno vedendo:',
    '{speaker}, te lo dico con la massima trasparenza:',
    'Se vogliamo davvero ribaltare questa partita, {speaker},',
    'Fai caso a chi sta guidando il gruppo nell’ombra, {speaker}:',
    'Non lasciamoci incantare dalle belle parole, {speaker}:',
    '{speaker}, il tempismo qui dice tutto:',
    'Ti confido una lettura che gli altri stanno ignorando, {speaker}:',
    'Guarda chi trae vantaggio da questa confusione, {speaker}:',
    'Usiamo la testa prima che ci dividano uno alla volta, {speaker}:',
    '{speaker}, se leggiamo tra le righe di questo tavolo,',
    'Sii lucido con me, {speaker}:',
    'È esattamente quello che vogliono farci credere, {speaker}, ma',
  ],
  INSTINCTIVE: [
    'Senti {speaker}, io vado dritto al punto senza giri di parole:',
    '{speaker}, a pelle questa storia non mi torna per niente:',
    'Basta tatticismi inutili, {speaker}:',
    'Lo sento a naso da inizio giornata, {speaker}:',
    '{speaker}, qui qualcuno sta recitando e si vede lontano un miglio:',
    'Parliamoci chiaro in faccia, {speaker}:',
    'Non ho bisogno di cento grafici, {speaker}:',
    'Guardate le reazioni di pancia, {speaker}:',
    '{speaker}, non prendiamoci in giro:',
    'Il mio istinto raramente sbaglia, {speaker}:',
    'Tagliamo corto prima di sprecare un altro esilio, {speaker}:',
    '{speaker}, lo dico a voce alta senza paura:',
  ],
  FOLLOWER: [
    'Onestamente {speaker}, sto cercando di capire chi abbia davvero ragione:',
    '{speaker}, ho ascoltato tutti con attenzione e',
    'Non vorrei commettere un errore fatale, {speaker}, però',
    'Se devo dirla tutta, {speaker},',
    'Ho ancora qualche esitazione, {speaker}, ma',
    '{speaker}, guardando come si sta orientando il tavolo,',
    'Spero davvero che stiamo vedendo giusto, {speaker}, perché',
    'Cerco di restare pragmatico, {speaker}:',
    '{speaker}, tra tutte le ipotesi emerse finora,',
    'Preferisco muovermi dove c’è più consenso solido, {speaker}:',
    'Ti rispondo sinceramente, {speaker}:',
    'Non voglio disperdere il mio voto, {speaker}, quindi',
  ],
  OBSERVER: [
    'Sono rimasto in silenzio ad ascoltare finora, {speaker}, e',
    'Chi osserva i dettagli ai margini nota cose curiose, {speaker}:',
    '{speaker}, ho tenuto traccia di ogni esitazione al tavolo:',
    'Non parlo spesso, {speaker}, ma quando lo faccio è perché',
    'Osservando gli sguardi e i cambi di rotta, {speaker},',
    'C’è un dettaglio silenzioso che quasi tutti hanno saltato, {speaker}:',
    '{speaker}, basta riascoltare chi ha cambiato tono tra ieri e oggi:',
    'Ho annotato ogni incongruenza nel mio dossier, {speaker}:',
    'Nel silenzio dei corridoi emergono pattern chiarissimi, {speaker}:',
    '{speaker}, guarda chi entra in scena solo a votazione quasi chiusa:',
    'Da osservatore esterno, {speaker},',
    'Mentre gli altri alzano la voce, {speaker}, io ho notato che',
  ],
  PROTECTOR: [
    'Dobbiamo difendere chi sta tenendo unito il gruppo, {speaker}:',
    '{speaker}, non possiamo permetterci di colpire alla cieca:',
    'La nostra priorità è salvare i veri Leali, {speaker}, e',
    'Fermiamoci prima di fare il gioco dei Traditori, {speaker}:',
    '{speaker}, proteggere il montepremi e la squadra viene prima di tutto:',
    'Non lasciamo che la paranoia bruci le persone sbagliate, {speaker}:',
    '{speaker}, serve responsabilità stasera:',
    'Ragioniamo pensando a chi si è esposto per il bene comune, {speaker}:',
    'Se ci attacchiamo tra Leali è finita, {speaker}, perciò',
    '{speaker}, tengo d’occhio chi mina la fiducia del gruppo:',
    'Voglio essere giusto con tutti al tavolo, {speaker}:',
    'Prima di alzare la lavagna, {speaker}, ricordiamoci che',
  ],
};

// Dedicated secret openers exclusively for the Traitors Tower channel (never leak Faithful/Protector phrasing!)
const TRAITOR_TOWER_OPENERS: readonly string[] = [
  'Qui nella Torre senza maschere, {speaker}:',
  'Parlandoci chiaro tra complici, {speaker}:',
  'Restiamo lucidi qui in segreto, {speaker}:',
  '{speaker}, guardando la scacchiera dall’alto della Torre:',
  'Fuori dalla vista dei Leali, {speaker}:',
  'Sfruttiamo bene questo vantaggio notturno, {speaker}:',
  'Con freddezza assoluta, {speaker}:',
  '{speaker}, prima che scatti l’alba:',
  'Tra noi due nella Torre, {speaker}:',
  'Muoviamoci da veri strateghi stanotte, {speaker}:',
];

// ============================================================================
// LAYER 3: DYNAMIC GAME-STATE EVIDENCE BUILDER (reads real state!)
// ============================================================================
export function buildRealEvidenceClause(
  state: RoomGameState,
  bot: Player,
  target: Player | undefined,
  polarity: 'SUSPICIOUS' | 'TRUSTWORTHY' | 'NEUTRAL' | 'SPEAKER_SUSPICIOUS' | 'TRAITOR_TOWER'
): string {
  const db = state.relationalDb;
  const round = state.round;
  const lastRes = state.lastResolution;
  const name = target?.name ?? 'qualcuno al tavolo';
  const p = getPronouns(name);
  const eliminatedFaithfulCount = state.players.filter(
    (pl) => !pl.alive && pl.roleRevealedPublicly && pl.role === 'FAITHFUL'
  ).length;
  const revealedTraitorCount = state.players.filter(
    (pl) => !pl.alive && pl.roleRevealedPublicly && pl.role === 'TRAITOR'
  ).length;
  const activeClue = state.activeEvent?.revealedClueText ?? '';
  const isPositiveOath = state.activeEvent?.effectType === 'OATH_OF_TRUST';

  const pool: string[] = [];

  if (polarity === 'SPEAKER_SUSPICIOUS') {
    const heat = target ? db.heat[target.id] ?? 0 : 0;
    const sabotages = lastRes?.missionSabotagedCount ?? 0;
    if (heat >= 16) {
      pool.push(
        'la pressione del tavolo nei tuoi confronti sta salendo per motivi concreti',
        'non sono l’unico a notare delle contraddizioni nelle tue risposte di oggi',
        'più di un giocatore ha già acceso un faro sulle tue ultime mosse'
      );
    }
    if (sabotages > 0) {
      const sabPhrase =
        sabotages === 1
          ? 'dopo il sabotaggio nella prova di oggi'
          : `dopo i ${sabotages} sabotaggi nella prova di oggi`;
      pool.push(
        `${sabPhrase} nessuno può sottrarsi a domande dirette`,
        'il calo del montepremi nella prova impone di verificare anche chi alza di più la voce'
      );
    }
    if (round >= 2) {
      pool.push(
        'confrontando il tuo atteggiamento del turno scorso con quello di oggi qualcosa non combacia',
        'nei voti precedenti le tue scelte non hanno aiutato a stringere il cerchio sui Traditori'
      );
    }
    pool.push(
      'il tuo tono difensivo ogni volta che qualcuno fa domande dirette lascia troppi dubbi',
      'finora ti sei esposto poco sui nomi concreti e questo fa suonare un campanello d’allarme',
      'le tue risposte restano troppo vaghe proprio quando servirebbero posizioni nette',
      'al momento la tua linea al tavolo sembra più orientata a prendere tempo che a cercare colpevoli'
    );
    return pickFreshClause(state, `ev_spk_susp_${bot.id}`, pool);
  }

  if (polarity === 'SUSPICIOUS' && target) {
    const heat = db.heat[target.id] ?? 0;
    const cred = db.credibility[target.id] ?? 0;
    const susp = db.suspicion[bot.id]?.[target.id] ?? 30;
    const votedFaithful = db.voteHistory.some((v) => {
      if (v.voterId !== target.id) return false;
      const votedTarget = state.players.find((pl) => pl.id === v.targetId);
      return Boolean(votedTarget?.roleRevealedPublicly && votedTarget.role === 'FAITHFUL');
    });
    const sabotages = lastRes?.missionSabotagedCount ?? 0;

    if (activeClue && !isPositiveOath && activeClue.includes(name)) {
      pool.push(
        `persino l’indizio del Game Master punta i riflettori sul profilo di ${name}`,
        `l’indizio apparso oggi chiama in causa proprio ${name} e non possiamo far finta di nulla`,
        `incrociando l’indizio del Castello con il comportamento di ${name}, il sospetto è fortissimo`
      );
    }
    if (votedFaithful && round >= 2) {
      pool.push(
        `${name} ha già contribuito a mandare in esilio un Leale nei turni scorsi`,
        `nei voti precedenti ${name} ha spinto verso l’uscita di un innocente`,
        `lo storico delle lavagne mostra ${name} ${p.schierato} contro un Leale accertato`
      );
    }
    if (sabotages > 0) {
      const sabExist =
        sabotages === 1 ? 'c’è stato 1 sabotaggio' : `ci sono stati ${sabotages} sabotaggi`;
      const sabManovre =
        sabotages === 1 ? '1 manovra di sabotaggio' : `${sabotages} manovre di sabotaggio`;
      pool.push(
        `nella prova di oggi ${sabExist} e il profilo di ${name} coincide perfettamente`,
        `con ${sabManovre} sul montepremi, il silenzio di ${name} pesa come un macigno`,
        `il calo del bottino dopo la prova non è un caso e ${name} non ha chiarito la sua condotta`
      );
    }
    if (heat >= 20) {
      pool.push(
        `la pressione del tavolo su ${name} sta salendo per motivi concreti`,
        `non sono l’unico a notare le contraddizioni di ${name}, l’intero gruppo inizia a dubitarne`,
        `troppe piste diverse convergono ormai sul nome di ${name}`
      );
    }
    if (cred < 0) {
      pool.push(
        `la credibilità di ${name} è scesa dopo le ultime dichiarazioni contraddittorie`,
        `${name} promette collaborazione ma nei momenti decisivi si smarca sempre`,
        round >= 2
          ? `il dossier di ${name} accumula anomalie fin dal giorno ${Math.max(1, round - 1)}`
          : `già in questo primo giorno il comportamento di ${name} presenta troppe anomalie`
      );
    }
    if (susp >= 55) {
      pool.push(
        `ogni volta che si avvicina la votazione ${name} prova a spostare l’attenzione altrove`,
        `osservando il giorno ${round}, ${name} è la persona che rischia meno di tutti quando parla`,
        `${name} dosa ogni parola come chi sa già cosa succederà nella Torre stanotte`
      );
    }
    if (eliminatedFaithfulCount > 0 && revealedTraitorCount === 0) {
      pool.push(
        `c’è troppa calma apparente attorno a ${name} mentre finora sono caduti solo Leali`
      );
    }

    // Universal state-coherent suspicious evidence clauses (valid on Day 1 and later)
    pool.push(
      `il tono di ${name} cambia appena qualcuno fa il suo nome alla Tavola Rotonda`,
      `${name} lascia che siano gli altri a bruciarsi mentre osserva da posizione comoda`,
      `tra la prova del giorno ${round} e questo dibattito, ${name} non ha mai offerto un’analisi trasparente`,
      `il tempismo con cui ${name} si accoda ai sospetti altrui è tipico di chi vuole mimetizzarsi`,
      `con il montepremi a €${state.prizePot.toLocaleString('it-IT')}, ${name} sembra più ${p.interessato} a creare divisioni che chiarezza`,
      `non c’è un solo momento in cui ${name} abbia davvero messo a rischio la propria posizione per scovare un Traditore`,
      `se riguardi come si è ${p.mosso} ${name} finora, ogni sua scelta protegge prima ${p.seStesso} del gruppo`
    );
  } else if (polarity === 'TRUSTWORTHY' && target) {
    const cred = db.credibility[target.id] ?? 0;
    const votedTraitor = db.voteHistory.some((v) => {
      if (v.voterId !== target.id) return false;
      const votedTarget = state.players.find((pl) => pl.id === v.targetId);
      return Boolean(votedTarget?.roleRevealedPublicly && votedTarget.role === 'TRAITOR');
    });

    if (activeClue && isPositiveOath && activeClue.includes(name)) {
      pool.push(
        `persino lo Specchio delle Alleanze di oggi conferma che ${name} ha collaborato pienamente nella prova`,
        `l’alibi emerso oggi nella prova scagiona apertamente la condotta di ${name}`
      );
    }
    if (votedTraitor) {
      pool.push(
        `${name} ha avuto il coraggio di votare un vero Traditore quando contava`,
        `il voto decisivo di ${name} contro un Traditore accertato parla da solo`,
        `difficile pensare male di chi ha contribuito a smascherare un Traditore`
      );
    }
    if (cred > 0) {
      pool.push(
        `la condotta di ${name} fino al giorno ${round} è tra le più lineari del Castello`,
        `${name} ha sempre mantenuto una posizione coerente tra parole e atteggiamento al tavolo`,
        `finora ${name} ha costruito credibilità reale senza giochi d’ombra`
      );
    }

    pool.push(
      `${name} si espone troppo apertamente per avere la coda di paglia di ${p.eTraditore}`,
      `non ho mai visto ${name} deviare la discussione nei momenti caldi della Tavola`,
      `nel giorno ${round} abbiamo bisogno di teste lucide come ${name}, non di processi sommari`,
      `colpire ${name} adesso significherebbe quasi certamente regalare un turno ai Traditori`,
      `le reazioni di ${name} sono spontanee, non calcolate come quelle di chi trama nella Torre`,
      `ho verificato le mosse di ${name} finora e non ci sono crepe serie nel suo comportamento`,
      `sprecare l’esilio su ${name} lascerebbe campo libero ai veri sabotatori`,
      `al momento ci sono profili ben più ambigui di ${name} intorno a questo tavolo`
    );
  } else if (polarity === 'TRAITOR_TOWER') {
    const aliveFaithfulCount = state.players.filter((pl) => pl.alive && pl.role === 'FAITHFUL').length;
    pool.push(
      `con ${aliveFaithfulCount} Leali ancora al tavolo, la nostra forza è farli sospettare tra loro senza esporci`,
      `la nostra copertura regge benissimo finché non difendiamo mai lo stesso nome alla Tavola`,
      `se teniamo alto il caos tra i Leali, il bottino da €${state.prizePot.toLocaleString('it-IT')} finirà nelle nostre mani`,
      `ogni notte pulita avvicina il momento in cui i numeri saranno completamente dalla nostra parte`,
      `domani mattina ci basterà accodarci al sospetto più rumoroso del gruppo`
    );
  } else {
    if (activeClue) {
      pool.push(
        `abbiamo anche un indizio concreto sul tavolo oggi e conviene rileggerlo bene prima della lavagna`
      );
    }
    pool.push(
      `siamo al giorno ${round} con €${state.prizePot.toLocaleString('it-IT')} in palio e ogni voto pesa il doppio`,
      `con ${state.players.filter((pl) => pl.alive).length} giocatori ancora in gara, basta una spaccatura per perdere il controllo`,
      `i Traditori sperano esattamente che i Leali disperdano i voti su quattro nomi diversi`,
      `dopo quello che abbiamo visto finora, nessuno può più permettersi mosse superficiali`,
      `ogni alleanza di facciata sta per venire allo scoperto sulla lavagna di stasera`,
      `chi ha sabotato o mentito nei corridoi prima o poi lascia una traccia evidente`,
      `questa è la fase in cui le maschere iniziano a pesare davvero`,
      `se non coordiniamo bene il ragionamento prima della votazione, stanotte ne pagheremo il prezzo`
    );
  }

  // Merge rich extra evidence pool (16–18 additional natural Italian variants per polarity)
  const extraEvTemplates = EXTRA_EVIDENCE_CLAUSES[polarity];
  if (extraEvTemplates && extraEvTemplates.length > 0) {
    const aliveCount = state.players.filter((pl) => pl.alive).length;
    const potStr = state.prizePot.toLocaleString('it-IT');
    const targetName = target?.name ?? 'qualcuno';
    for (const tmpl of extraEvTemplates) {
      if ((polarity === 'SUSPICIOUS' || polarity === 'TRUSTWORTHY') && !target) continue;
      const filled = applyGenderTokens(
        tmpl
          .replaceAll('{target}', targetName)
          .replaceAll('{round}', String(round))
          .replaceAll('{aliveCount}', String(aliveCount))
          .replaceAll('{pot}', potStr),
        targetName
      );
      pool.push(filled);
    }
  }

  // Prioritize bespoke character-exclusive evidence (~75% when available) so each NPC speaks with their own metaphors
  const charVoice = getCharacterVoice(bot.name);
  const charEvTemplates =
    polarity === 'SUSPICIOUS'
      ? charVoice?.evidenceSuspect
      : polarity === 'TRUSTWORTHY'
        ? charVoice?.evidenceTrust
        : undefined;
  if (charEvTemplates && charEvTemplates.length > 0 && target) {
    const useCharEv =
      deterministicHash(state.seed + state.rngStep * 17, `char_ev_${bot.id}_${polarity}`) % 10 < 7;
    if (useCharEv) {
      const chosen = pickFreshClause(state, `char_ev_${bot.id}_${polarity}`, charEvTemplates);
      const aliveCount = state.players.filter((pl) => pl.alive).length;
      return applyGenderTokens(
        chosen
          .replaceAll('{target}', target.name)
          .replaceAll('{round}', String(round))
          .replaceAll('{aliveCount}', String(aliveCount))
          .replaceAll('{pot}', state.prizePot.toLocaleString('it-IT')),
        target.name
      );
    }
  }

  return pickFreshClause(state, `ev_${polarity}_${target?.id ?? 'none'}`, pool);
}

// ============================================================================
// LAYER 4: TACTICAL CLOSINGS & INTERACTIVE HOOKS (14 variants per tone)
// ============================================================================
const CLOSING_HOOKS: Record<
  'PUSH_VOTE' | 'ASK_PLAYER' | 'DEFEND_CALM' | 'ALLY_BOND' | 'CONFRONT' | 'WHISPER_SECRET' | 'TRAITOR_PLAN',
  readonly string[]
> = {
  PUSH_VOTE: [
    'Se convergiamo compatti stasera, non sprechiamo l’esilio.',
    'Il mio nome sulla lavagna oggi è già deciso.',
    'Tu sei pronto a seguirmi su questa pista o hai un nome più forte?',
    'Restiamo compatti prima che i Traditori dirottino il voto.',
    'Stasera serve un segnale netto alla Tavola Rotonda.',
    'Non facciamoci fregare all’ultimo minuto cambiando bersaglio.',
    'Chi è davvero Leale stasera non può tirarsi indietro.',
    'Se dividiamo i voti adesso, stanotte ci colpiranno uno per uno.',
    'Aspetto di vedere chi avrà il coraggio di scrivere lo stesso nome.',
    'Per me il cerchio si chiude qui, dimmi cosa ne pensi.',
    'Portiamo questo nome al voto e scopriamo finalmente la verità.',
    'È l’unica mossa razionale rimasta prima che cali la notte.',
    'Se mi sbaglio me ne assumo il peso, ma ogni indizio porta lì.',
    'Chi si oppone senza prove stasera finisce subito nel mio dossier.',
  ],
  ASK_PLAYER: [
    'Tu invece chi hai nel mirino per l’esilio di stasera?',
    'C’è un nome che ti ha insospettito più degli altri oggi?',
    'Dimmi apertamente: su chi scriveresti il voto adesso?',
    'Hai notato qualche contraddizione che a me è sfuggita?',
    'Qual è la tua lettura reale prima di chiudere la discussione?',
    'Se dovessi scommettere su un solo nome, chi indicheresti?',
    'Vuoi confrontare il tuo dossier con il mio prima del voto?',
    'Chi credi stia recitando meglio la parte del Leale al tavolo?',
    'Secondo te chi ha il profilo più compatibile con la Torre?',
    'Ti convince questa direzione o preferisci un altro bersaglio?',
    'Sbilanciati anche tu: il silenzio aiuta solo i Traditori.',
    'Dimmi chi difenderesti senza esitazione e chi invece manderesti fuori.',
  ],
  DEFEND_CALM: [
    'Guardiamo altrove prima di commettere un errore irreversibile.',
    'Non regaliamo un Leale ai Traditori solo per la fretta di decidere.',
    'Io al momento non spreco il mio voto su una pista così debole.',
    'Serve molta più cautela prima di bruciare un potenziale alleato.',
    'Se sbagliamo questo esilio, domani sapremo chi ha spinto questa trappola.',
    'Preferisco cercare il vero sabotatore piuttosto che seguire l’onda.',
    'Riflettiamoci bene: a chi conviene davvero spingere proprio questo voto?',
    'Io tengo la schiena dritta e non mi accodo a questo sospetto.',
    'Prima di votare chiediamoci chi ha acceso questa miccia.',
    'Resto convinto che il vero Traditore stia sorridendo in silenzio.',
    'Freniamo l’impulso e controlliamo chi non si è ancora esposto.',
    'Per quanto mi riguarda, questa accusa non regge alla prova dei fatti.',
  ],
  ALLY_BOND: [
    'Se ci copriamo le spalle e votiamo allineati, possiamo guidare il tavolo.',
    'Teniamoci sincronizzati prima che la votazione si chiuda.',
    'In due con idee chiare pesiamo molto più di un gruppo diviso.',
    'Dimmi su chi vuoi convergere e vediamo di far quadrare i numeri.',
    'Finché resti coerente con me, alla Tavola Rotonda non ti lascerò solo.',
    'Lavoriamo insieme senza dare troppo nell’occhio agli altri.',
    'Un patto trasparente tra Leali è l’unica vera arma contro la Torre.',
    'Fammi sapere se cambi idea prima della lavagna, così restiamo compatti.',
    'Conto sulla tua lealtà come tu puoi contare sulla mia.',
    'Se regge questa intesa, arriviamo fino al Fuoco della Verità.',
    'Coordiniamo i sospetti e isoliamo chi gioca sporco.',
    'Intesa confermata: teniamo gli occhi aperti su chi ci attacca.',
  ],
  CONFRONT: [
    'Se hai prove vere tirale fuori adesso, altrimenti stai solo depistando.',
    'Facile lanciare accuse senza assumersi alcuna responsabilità.',
    'Io non ho nulla da nascondere: il mio voto sarà limpido anche stasera.',
    'Attaccare me così è esattamente la mossa di chi vuole salvarsi la pelle.',
    'Vedremo alla lavagna chi sta giocando per il Castello e chi per la Torre.',
    'Non mi lascio intimidire da un’accusa costruita sul nulla.',
    'Se stasera mi mandate fuori, domani mattina rileggete chi ha guidato l’attacco.',
    'Spostare il fuoco su di me ti rende immediatamente il mio primo sospettato.',
    'Chiediti piuttosto perché stai evitando di guardare i veri silenziosi del tavolo.',
    'Rispondi nel merito invece di puntare il dito a vuoto.',
    'Ricordatevi tutti queste parole quando si scopriranno i ruoli.',
    'Stai costruendo un capro espiatorio e il tavolo se ne accorgerà presto.',
  ],
  WHISPER_SECRET: [
    'Teniamo la voce bassa: nei corridoi c’è sempre qualcuno che origlia.',
    'Non ripetere questo nome ad alta voce prima del momento giusto.',
    'Se qualcuno ci vede parlare troppo insieme, potremmo diventare bersagli.',
    'Fammi un cenno alla Tavola Rotonda quando vuoi far partire il voto.',
    'Muoviamoci con discrezione, ogni parola qui può filtrare fuori.',
    'Resta tutto tra noi due fino all’apertura delle lavagne.',
    'Tu lancia l’amo con calma e io intervengo al momento opportuno.',
    'Dimmi solo se sei allineato, poi separiamoci prima che ci notino.',
    'In privato possiamo dirci la verità senza dare vantaggi alla Torre.',
    'Se ti fidi della mia lettura, stasera chiudiamo la pratica insieme.',
    'Occhio a chi passa nel corridoio: parliamo solo dell’essenziale.',
    'Tieni questo piano riservato fino al voto decisivo.',
  ],
  TRAITOR_PLAN: [
    'Domani alla Tavola teniamoci distanti così nessuno ci collega.',
    'Non difendiamoci a vicenda in modo troppo plateale: sembrerebbe sospetto.',
    'Eliminiamo chi ragiona troppo lucidamente prima che unisca i puntini.',
    'Lasciamo che i Leali si divorino tra loro mentre noi guidiamo l’onda.',
    'Controlla bene chi potrebbe avere lo Scudo prima di confermare il bersaglio.',
    'Se restiamo freddi e coordinati, arriviamo al Fuoco della Verità intatti.',
    'Domani mattina faremo finta di essere sorpresi quanto gli altri.',
    'Accodiamoci al sospetto più popolare del tavolo senza forzare la mano.',
    'Basta un’altra notte pulita e i numeri saranno completamente dalla nostra.',
    'Tieni sempre pronto un capro espiatorio credibile per la Tavola di domani.',
    'Se qualcuno ci punta, reagiamo con calma senza alzare il panico.',
    'Colpiamo chi tiene unito il gruppo: senza guida i Leali si spaccano subito.',
  ],
};

// ============================================================================
// LAYER 2: INTENT-SPECIFIC CORE STANCE CLAUSES (12–16 variants each)
// ============================================================================
export type NpcDialogueScenario =
  | 'ACCUSE_TARGET'
  | 'DEFEND_TARGET'
  | 'COUNTER_ACCUSED_SELF'
  | 'THANK_DEFENDED_SELF'
  | 'COMPARE_TWO'
  | 'OPINION_SUSPICIOUS'
  | 'OPINION_TRUSTED'
  | 'OPINION_MIXED'
  | 'TRUST_YES'
  | 'TRUST_CAUTIOUS'
  | 'TRUST_NO'
  | 'TRAITOR_LIE_LOYAL'
  | 'INTERROGATE_DEFEND_LOYAL'
  | 'ALLIANCE_ACCEPT'
  | 'ALLIANCE_CONDITIONAL'
  | 'SHIELD_REACTION_FRIENDLY'
  | 'SHIELD_REACTION_TRAITOR'
  | 'ASK_SHIELD_INFO'
  | 'MISSION_ANALYSIS'
  | 'MISSION_ANALYSIS_CLEAN'
  | 'EAVESDROP_REACTION'
  | 'EXPLAIN_WHY_SUSPECT'
  | 'EXPLAIN_WHY_SUSPECT_SPEAKER'
  | 'EXPLAIN_WHY_TRUST'
  | 'AGREE_WITH_PLAYER'
  | 'DISAGREE_WITH_PLAYER'
  | 'GUIDE_UNCERTAIN'
  | 'CLAIM_INNOCENCE_BELIEVE'
  | 'CLAIM_INNOCENCE_SKEPTIC'
  | 'COMMENT_DEAD_FAITHFUL'
  | 'COMMENT_DEAD_TRAITOR'
  | 'GAME_STATUS_SUMMARY'
  | 'CHANGED_MIND'
  | 'GREETING_ENGAGE'
  | 'GENERAL_ENGAGE'
  | 'CLARIFY_UNCLEAR'
  | 'ASK_RULES_EXPLAIN'
  | 'FIRE_OF_TRUTH_STANCE'
  | 'SOCIAL_THANKS_OR_APOLOGY'
  | 'ACCUSE_PAIR_COMPLICI'
  | 'TENSION_REACTION'
  | 'FEAR_REASSURE'
  | 'RECONSIDER_TARGET'
  | 'TRAITOR_SUGGEST_KILL'
  | 'TRAITOR_AGREE_KILL'
  | 'TRAITOR_ASSESS_TARGET'
  | 'TRAITOR_RECRUIT_DISCUSS'
  | 'TRAITOR_THREAT_REPORT'
  | 'TRAITOR_COVER_AGREE'
  | 'TRAITOR_CLARIFY_UNCLEAR'
  | 'TRAITOR_SHIELD_WARN'
  | 'TRAITOR_GENERAL';

const ARCHETYPE_SIGNATURE_CLOSINGS: Record<NpcArchetypeId, readonly string[]> = {
  ANALYST: [
    'I numeri non mentono: incrociamo i voti prima di scrivere sulla lavagna.',
    'Segno tutto sul mio dossier: alla prossima contraddizione non ci saranno scuse.',
    'Restiamo sui fatti misurabili e lasciamo perdere il rumore di fondo.',
    'Se qualcuno ha un’ipotesi più solida con dati reali, la ascolto volentieri.',
    'Ogni incoerenza lascia una traccia precisa: basta leggerla con freddezza.',
    'Non voto mai per simpatia, ma solo quando le prove reggono.',
    'Mettiamo a confronto fatti e alibi prima che si chiuda la discussione.',
    'La logica batte sempre il panico alla Tavola Rotonda.',
  ],
  MANIPULATOR: [
    'Ma pensateci bene: chi ci guadagna davvero se il tavolo si spacca adesso?',
    'Io lancio solo lo spunto, poi lascio che ognuno tragga le proprie conclusioni.',
    'Curioso come nessuno stia guardando chi rimane sempre al riparo dalle accuse.',
    'Chissà cosa ne pensa il resto del tavolo… io osservo con molto interesse.',
    'Le verità più scomode sono sempre quelle che nessuno vuole pronunciare per primo.',
    'Fate caso a chi cambia subito discorso appena si tocca questo tasto.',
    'Non fatevi guidare da chi urla più forte: guardate chi tira i fili in silenzio.',
    'A volte basta una domanda ben piazzata per far cadere la maschera giusta.',
  ],
  INSTINCTIVE: [
    'Basta girarci intorno: tiriamo fuori il coraggio e votiamo!',
    'A pelle so già chi sta recitando, non ho voglia di perdere altro tempo.',
    'Fuori i nomi adesso, chi tentenna ha qualcosa da nascondere!',
    'Non sopporto chi fa finta di niente mentre i Traditori ridono sotto i baffi.',
    'Io ci metto la faccia subito, vediamo chi ha lo stesso fegato!',
    'Meno chiacchiere diplomatiche e più scelte nette sulla lavagna!',
    'Quando una faccia non mi convince, raramente il mio istinto sbaglia.',
    'Scegliamo un bersaglio e andiamoci dritti senza tremare!',
  ],
  FOLLOWER: [
    'Se il gruppo è d’accordo su questa linea, io sono pronto a fare blocco unico.',
    'Ditemi se vi convince: preferisco muovermi compatto col tavolo che sprecare il voto.',
    'Voi che ne dite? Se troviamo un nome condiviso, io ci sto.',
    'Basta che non disperdiamo i voti, altrimenti stanotte ci fanno fuori uno a uno.',
    'Voglio sentire anche gli altri prima di incidere il nome definitivo.',
    'Se costruiamo una maggioranza solida adesso, non regaliamo il turno alla Torre.',
    'Preferisco un fronte unito e imperfetto a cinque voti sparsi nel vuoto.',
    'Fatemi capire verso dove si orienta il tavolo e mi allineo volentieri.',
  ],
  OBSERVER: [
    'Tenete d’occhio chi adesso cambia espressione o non risponde.',
    'Io parlo poco, ma mi ricordo ogni singola parola detta dal primo giorno.',
    'Chi è rimasto in silenzio finora dovrà pur scoprirsi alla lavagna.',
    'I dettagli piccoli tradiscono sempre chi si sente al sicuro.',
    'Guardo più le pause e gli sguardi che i grandi discorsi preparati.',
    'Annoto chi difende chi: domani queste alleanze parleranno da sole.',
    'Nel silenzio del salone emergono sempre i segnali più sinceri.',
    'Nessuno riesce a recitare perfettamente per tutta la partita senza un passo falso.',
  ],
  PROTECTOR: [
    'Non sacrifichiamo un Leale per pura paranoia: proteggiamo chi si è dimostrato coerente.',
    'Finché possiamo difendere chi gioca pulito, io non mi tiro indietro.',
    'Restiamo uniti come squadra: la Torre vince solo quando ci mette l’uno contro l’altro.',
    'Prima di condannare qualcuno, assicuriamoci di non colpire un nostro alleato.',
    'Difendere il montepremi significa anche difendere chi lavora per il gruppo.',
    'Non lasciamo che la fretta ci faccia commettere un esilio ingiusto.',
    'Chi costruisce fiducia va sostenuto, chi semina caos va fermato subito.',
    'Giochiamo da squadra vera: uniti possiamo ancora ribaltare la partita.',
  ],
};

const CORE_STANCES: Record<NpcDialogueScenario, readonly string[]> = {
  ACCUSE_TARGET: [
    'per me oggi il bersaglio più sensato resta {target}',
    'tutti i segnali principali puntano dritti su {target}',
    'il mio voto di stasera si sta orientando con decisione su {target}',
    'non riesco più a ignorare le ombre attorno a {target}',
    'credo che la priorità assoluta alla Tavola debba essere {target}',
    'se dobbiamo colpire un vero Traditore, io farei il nome di {target}',
    'tra tutti i presenti, chi mi convince meno è chiaramente {target}',
    'oggi la pista più solida che abbiamo in mano porta a {target}',
    'continuo a vedere troppe manovre ambigue proprio da parte di {target}',
    'il nome che torna con più insistenza nelle mie note è {target}',
    'penso sia arrivato il momento di mettere {target} davanti alla lavagna',
    'non mi fido affatto della maschera che sta indossando {target}',
    'se osservi l’andamento del match, {target} è il nodo che va sciolto ora',
    'stasera metterei seriamente sotto esame la posizione di {target}',
  ],
  DEFEND_TARGET: [
    'secondo me stiamo prendendo una cantonata puntando su {target}',
    'io non me la sento proprio di mandare in esilio {target} stasera',
    'ho la netta impressione che {target} sia dalla parte dei Leali',
    'attaccare {target} adesso rischia di essere un regalo enorme per i Traditori',
    'per quanto mi riguarda, {target} ha dimostrato abbastanza coerenza da meritare credito',
    'preferisco espormi per dirlo chiaramente: io mi fido ancora di {target}',
    'non vedo abbastanza elementi concreti per condannare {target}',
    'fermiamoci su {target}, perché i veri Traditori stanno approfittando di questo bersaglio facile',
    'a differenza di altri, il percorso di {target} finora mi sembra pulito',
    'io mi schiero contro l’esilio di {target}: rischiamo di colpire un alleato',
    'ho controllato bene e per me {target} non ha il profilo di chi trama nella Torre',
    'difendo la posizione di {target} finché non emergeranno fatti davvero solidi',
  ],
  COUNTER_ACCUSED_SELF: [
    'stai puntando il dito contro la persona sbagliata accusando me',
    'questa accusa nei miei confronti è completamente fuori bersaglio',
    'è curioso che tu scelga proprio me mentre i veri sabotatori restano nell’ombra',
    'puoi scrivere il mio nome quanto vuoi, ma io sono Leale dal primo minuto',
    'stai costruendo un sospetto su di me senza uno straccio di incoerenza reale',
    'colpire me stasera sarebbe l’errore perfetto per far vincere i Traditori',
    'mi attacchi proprio adesso che stavo mettendo insieme i pezzi del tavolo',
    'non ho alcun motivo per nascondermi: ogni mia mossa è verificabile nel dossier',
    'questa offensiva improvvisa contro di me dice molto più su di te che su di me',
    'ti sbagli di grosso sul mio conto e lo scopriresti nel modo peggiore dopo l’esilio',
    'rigetto in blocco la tua accusa: non ho mai lavorato contro il gruppo',
    'se davvero pensi che sia io il Traditore, stai guardando lo specchietto per le allodole',
  ],
  THANK_DEFENDED_SELF: [
    'ti ringrazio sinceramente per aver visto oltre le apparenze',
    'apprezzo molto che tu abbia preso posizione in mia difesa davanti a tutti',
    'fa piacere vedere qualcuno che giudica dai fatti e non dal panico collettivo',
    'grazie per la fiducia: te la ripagherò votando con lucidità accanto a te',
    'è raro trovare alleati che non cedono alla prima accusa al Castello',
    'prendo nota del tuo sostegno e non me lo dimenticherò alla Tavola Rotonda',
    'finalmente qualcuno che legge il tavolo con razionalità invece di inseguire fantasmi',
    'saper di avere il tuo appoggio mi conferma che possiamo ancora ribaltare il gioco',
    'grazie per avermi coperto le spalle, ora usiamo questa lucidità sul vero colpevole',
    'la tua difesa conta molto in un turno così teso, restiamo allineati',
    'sono sollevato che almeno tu abbia colto la coerenza del mio percorso',
    'con la tua fiducia possiamo finalmente concentrarci sui veri Traditori',
  ],
  COMPARE_TWO: [
    'mettendo a confronto {target} e {other}, i dubbi più pesanti ricadono su {target}',
    'tra {target} e {other} non ho quasi esitazioni: oggi voterei {target}',
    'se devo scegliere tra {target} e {other}, il profilo più rischioso è quello di {target}',
    '{other} ha qualche ombra, ma nel duello con {target} è {target} a preoccuparmi davvero',
    'guardando entrambi i dossier, {target} lascia molte più crepe rispetto a {other}',
    'tra i due nomi che hai fatto, salverei {other} e metterei sotto pressione {target}',
    'nel confronto diretto tra {target} e {other}, il mio voto andrebbe senza dubbio su {target}',
    'preferisco dare ancora margine a {other} e verificare subito l’identità di {target}',
    'se la scelta è tra {target} e {other}, punterei dritto su {target} stasera',
    'a livello di coerenza {other} regge meglio, mentre {target} continua a sfuggire',
    'non escludo nulla su {other}, ma oggi la minaccia più immediata tra i due è {target}',
    'tra {target} e {other} il bilancio pende nettamente contro {target}',
  ],
  OPINION_SUSPICIOUS: [
    'su {target} ho ormai un allarme rosso ben acceso',
    'se vuoi la mia opinione schietta su {target}, non mi fido affatto',
    '{target} è in cima alla mia lista di sospetti già da un po’',
    'ti dirò la verità su {target}: il suo comportamento mi puzza di depistaggio',
    'più osservo {target} e più mi convinco che stia recitando una parte',
    'su {target} la mia fiducia è vicina allo zero in questo momento',
    'credo che {target} stia nascondendo molto più di quanto ammetta alla Tavola',
    'per me {target} è {candidato} alla Torre dei Traditori',
    'non metterei mai la mano sul fuoco per {target}, anzi {lo} terrei come primo bersaglio',
    'su {target} ho troppi segnali negativi per chiudere un occhio',
    'a giudicare da come si muove, {target} gioca una partita doppia',
    'la mia lettura su {target} è chiaramente negativa: va {fermato} prima che sia tardi',
  ],
  OPINION_TRUSTED: [
    'su {target} ho sensazioni positive: finora mi è {parso} {sincero}',
    'per me {target} resta uno dei profili più affidabili al tavolo',
    'al momento considero {target} {probabileLeale} con cui si può lavorare',
    'non ho elementi seri contro {target}, anzi mi sembra tra i profili più coerenti',
    'tra tutti i presenti, {target} è tra le persone di cui dubito meno',
    'su {target} tendo a dare fiducia: non ha mai fatto mosse da sabotatore',
    'la mia opinione su {target} è favorevole, non {lo} metterei nella lista dell’esilio',
    'credo che {target} stia giocando pulito per proteggere il montepremi',
    'fino a prova contraria, considero {target} {unAlleato}',
    'su {target} oggi non vedo la freddezza calcolata di un Traditore',
    'ho osservato {target} da vicino e mi sembra autenticamente dalla parte dei Leali',
    'se dovessi salvare qualcuno dalla lavagna stasera, salverei proprio {target}',
  ],
  OPINION_MIXED: [
    'su {target} sono ancora in bilico: vedo luci e ombre',
    'non ho ancora inquadrato del tutto {target}, resta un punto interrogativo',
    'su {target} preferisco sospendere il giudizio finché non vedo il voto di stasera',
    '{target} alterna mosse da Leale ad attimi di silenzio che mi lasciano perplesso',
    'è difficile leggere {target}: potrebbe essere {lealePrudente}',
    'tengo {target} sotto osservazione stretta, ma senza saltare a conclusioni affrettate',
    'su {target} i dati sono a metà: non mi fido ciecamente ma non è il mio primo bersaglio',
    'voglio vedere come reagisce {target} sotto pressione prima di decidere',
    '{target} è un enigma interessante: non {lo} difendo a spada tratta ma nemmeno {lo} brucerei subito',
    'per adesso {target} è nella zona grigia del mio dossier',
    'su {target} aspetto una mossa più chiara alla Tavola prima di schierarmi',
    'non ho ancora abbastanza prove per assolvere o condannare {target}',
  ],
  TRUST_YES: [
    'sì, finora la tua linea mi convince e hai la mia fiducia',
    'per come ti sei mosso fino a oggi, sei tra i pochissimi di cui mi fido davvero',
    'sì, ti considero un Leale sincero e sono disposto a coordinarmi con te',
    'non ho motivi seri per dubitare di te: finora hai giocato a carte scoperte',
    'al momento sei in cima alla lista delle persone con cui voglio collaborare',
    'ti do credito pieno: la tua coerenza al tavolo spicca rispetto agli altri',
    'sì, mi fido della tua lettura e possiamo costruire un fronte comune',
    'tra tutta questa paranoia, tu sei uno dei pochi punti fermi per me',
    'ho verificato il tuo percorso e mi sento tranquillo a fidarmi di te',
    'sì, per me sei pulito e preferisco averti al fianco fino alla fine',
    'finora non mi hai dato alcun segnale da Traditore, quindi conto su di te',
    'ti credo, e se restiamo allineati possiamo smascherare i veri colpevoli',
  ],
  TRUST_CAUTIOUS: [
    'in questo Castello fidarsi al cento per cento è pericoloso, ma voglio darti credito',
    'ti osservo con attenzione: non ho prove contro di te, però aspetto di vedere il tuo voto',
    'diciamo che parto con una fiducia prudente, tutta da confermare stasera',
    'non sei tra i miei sospettati principali, ma tengo comunque gli occhi aperti su tutti',
    'voglio crederti, purché le tue scelte alla lavagna confermino le tue parole',
    'per ora sei nella fascia neutra: né fuori sospetto né nel mirino',
    'ti ascolto volentieri, ma qui la fiducia vera si guadagna turno dopo turno',
    'non ho motivi per attaccarti, anche se in questo gioco nessuno è al sicuro dai dubbi',
    'mi sembra che tu stia ragionando bene, però preferisco verificare i fatti stasera',
    'diciamo che hai il beneficio del dubbio da parte mia',
    'posso collaborare con te su un obiettivo comune, poi vedremo chi mantiene la parola',
    'ti considero affidabile a metà: dimostrami stasera che siamo dalla stessa parte',
  ],
  TRUST_NO: [
    'sarò sincero fino in fondo: al momento ho ancora forti riserve su di te',
    'non posso dirti che mi fido quando alcune tue scelte mi hanno fatto suonare un campanello',
    'in tutta onestà oggi sei tra i nomi che sto tenendo più sotto osservazione',
    'le parole non bastano più: finora il tuo comportamento mi lascia troppi dubbi',
    'preferisco dirtelo in faccia piuttosto che fingere: non mi fido ancora di te',
    'ho notato delle incongruenze nella tua linea che mi impediscono di darti fiducia',
    'al momento faccio molta fatica a credere che tu non stia nascondendo qualcosa',
    'prima di chiedermi fiducia dovresti spiegare meglio le tue mosse recenti',
    'non mi sento affatto sicuro a legare il mio voto al tuo stasera',
    'sarò diretto: finché non vedo un voto limpido da parte tua, resto molto diffidente',
    'troppi dettagli attorno a te non mi tornano ancora',
    'se vuoi toglierti i miei sospetti di dosso, stasera devi dimostrarlo con i fatti',
  ],
  TRAITOR_LIE_LOYAL: [
    'sono Leale al cento per cento e cerco solo alleati lucidi per non farci massacrare',
    'puoi giurarci che sono dalla parte dei Leali: sto facendo di tutto per salvare il montepremi',
    'mi fido di te più di quasi tutti gli altri qui dentro, e sono Leale quanto te',
    'se dubitiamo l’uno dell’altro facciamo solo il gioco di chi trama nella Torre: io sono pulito',
    'sono assolutamente Leale, e proprio perché voglio sopravvivere sto cercando un patto serio',
    'guarda come sto ragionando con te: un Traditore non si esporrebbe così per cercare verità',
    'io sono Leale fino al midollo e ho bisogno di qualcuno fidato per ribaltare la Tavola',
    'non ho nulla da nascondere: se lavoriamo insieme stasera becchiamo davvero uno di loro',
    'tra tutte le persone al Castello, con te posso parlare da Leale a Leale senza filtri',
    'sono dalla tua stessa parte e voglio arrivare al Fuoco della Verità con gente pulita',
    'so che qui tutti dubitano di tutti, ma su di me puoi stare sereno: sono Leale',
    'io gioco solo per i Leali, e insieme possiamo finalmente incastrare chi sabota',
  ],
  INTERROGATE_DEFEND_LOYAL: [
    'sono Leale e non ho alcuna paura che controlliate ogni mia votazione nel dossier',
    'ti rispondo guardandoti dritto: non ho mai messo piede nella Torre dei Traditori',
    'se mi chiedi se sono Traditore la risposta è un no secco, verificabile dai fatti',
    'ho lavorato per il montepremi e ho votato secondo coscienza: sono un vero Leale',
    'capisco la domanda diretta e la apprezzo: io sono Leale al cento per cento',
    'non ho bisogno di inventare alibi complicati perché la mia condotta è sempre stata lineare',
    'se fossi un Traditore giocherei molto più coperto invece di espormi così al tavolo',
    'posso giurarti sulla partita che sono Leale: il nemico vero è seduto altrove',
    'fai bene a mettermi alla prova, ma su di me non troverai mai un tradimento',
    'io sono Leale, e se perdete tempo su di me i veri colpevoli guadagnano una notte gratis',
    'controlla le mie scelte dalla prima prova: non c’è un solo gesto da Traditore',
    'sono pulito e pronto a dimostrarlo anche col voto di stasera',
  ],
  ALLIANCE_ACCEPT: [
    'patto accettato: restiamo uniti e coordiniamo i voti prima della lavagna',
    'ci sto senza esitazioni, da soli in questo Castello si dura pochissimo',
    'alleanza siglata: copriamoci le spalle a vicenda quando sale la pressione',
    'perfetto, uniamo le forze e dettiamo noi la linea della Tavola Rotonda',
    'accetto volentieri questo patto, purché restiamo leali fino alla chiusura',
    'ottima mossa: insieme possiamo spostare gli equilibri del voto stasera',
    'd’accordo, io ci sono: sincronizziamo i sospetti e proteggiamoci a vicenda',
    'è esattamente la coalizione che serviva per non farci dividere dai Traditori',
    'mano stretta: da questo momento giochiamo in tandem',
    'accetto l’intesa, così evitiamo di disperdere i voti su bersagli inutili',
    'puoi contare su di me per questa alleanza, coordiniamoci bene sul nome',
    'sì, facciamo fronte comune e isoliamo chi sta giocando nell’ombra',
  ],
  ALLIANCE_CONDITIONAL: [
    'l’idea di un patto mi interessa, ma prima voglio capire su chi vuoi puntare stasera',
    'possiamo coordinarci per questo turno, poi la fiducia vera si vedrà sulla lavagna',
    'non firmo assegni in bianco al Castello, ma se il bersaglio coincide possiamo votar insieme',
    'sono aperto a collaborare, a patto che non proteggiamo nessuno senza motivo',
    'facciamo una prova di intesa su questa votazione: se mantieni la parola, diventiamo alleati fissi',
    'valuto volentieri un accordo tattico, dimmi prima qual è il tuo nome principale',
    'allearsi ha senso solo se abbiamo la stessa lettura del tavolo: chi vuoi mandare fuori?',
    'posso fare strada insieme a te, ma voglio totale chiarezza sui sospetti',
    'prima di siglare un patto stabile, vediamo se stasera siamo davvero dalla stessa parte',
    'accetto un coordinamento operativo per oggi, il resto dipenderà dai risultati',
    'non mi lego a scatola chiusa, però l’idea di convergere sul voto è intelligente',
    'se troviamo un bersaglio che convince entrambi, hai il mio appoggio immediato',
  ],
  SHIELD_REACTION_FRIENDLY: [
    'sapere che lo Scudo è in mano a un possibile alleato è un’ottima notizia per il gruppo',
    'ottimo che ci sia una protezione attiva: usala con intelligenza per esporti senza paura',
    'lo Scudo cambia completamente gli equilibri di questa notte, ma non sbandierarlo troppo in giro',
    'bene così: con quella protezione i Traditori rischiano di sprecare un intero turno notturno',
    'tieni stretto quel vantaggio e sfruttalo per fare le domande scomode alla Tavola',
    'è una risorsa preziosissima: se i Traditori non sono certi di chi ce l’ha, vanno nel panico',
    'ottima mossa, ma ricorda che parlare troppo dello Scudo attira anche l’attenzione sbagliata',
    'se davvero sei coperto stanotte, puoi guidare il voto senza temere ritorsioni immediate',
    'perfetto, spero solo che questa informazione non finisca nelle orecchie sbagliate',
    'lo Scudo è l’unico vero argine contro la Torre: giocatelo con freddezza',
    'buona notizia, così almeno uno di noi può forzare il dibattito a viso aperto',
    'sfrutta questa sicurezza per smascherare chi oggi trema davanti alla lavagna',
  ],
  SHIELD_REACTION_TRAITOR: [
    'interessante sapere chi ha lo Scudo... ma fossi in te non lo griderei ai quattro venti',
    'buono a sapersi: almeno stanotte potrai dormire sonni tranquilli',
    'mossa furba cercare la protezione, però attento a non sembrare egoista davanti al gruppo',
    'capisco la scelta dello Scudo, anche se molti al tavolo potrebbero chiedersi perché hai avuto paura',
    'ottimo, così stanotte sei al sicuro... ora però concentriamoci su chi mandare in esilio',
    'teniamolo riservato: meno gente sa dove si trova lo Scudo e meglio è per tutti',
    'hai fatto bene a cautelarti, in questo Castello non si sa mai chi finisce nel mirino',
    'interessante dettaglio, me lo segno; nel frattempo non perdiamo di vista il voto di stasera',
    'se sei davvero protetto stanotte, approfittane per aiutarci a eliminare il vero sospettato',
    'saggia precauzione, anche se lo Scudo non protegge dalla Tavola Rotonda',
    'capito perfettamente: stanotte sei coperto, quindi stasera possiamo ragionare con calma',
    'meglio così per te, ma non abbassare la guardia sul fronte delle votazioni',
  ],
  ASK_SHIELD_INFO: [
    'se qualcuno ha trovato lo Scudo oggi fa bene a tenerselo stretto senza esporsi troppo',
    'non so chi abbia messo le mani sullo Scudo, ma stanotte potrebbe rovinare i piani della Torre',
    'difficile dirlo con certezza: chi ha davvero lo Scudo di solito evita di sbandierarlo al tavolo',
    'spero solo che lo Scudo sia in mano a un Leale e non a qualcuno che vuole proteggersi dal nulla',
    'lo Scudo resta una carta segreta decisiva per la notte, ma qui alla Tavola Rotonda non salva nessuno dal voto',
    'chi ha cercato lo Scudo nella prova ha corso un rischio calcolato: stanotte scopriremo se è servito',
    'al momento non ho certezze su chi sia protetto, ma meglio lasciare i Traditori nel dubbio',
    'se c’è uno Scudo in gioco oggi, teniamo l’attenzione sul voto di esilio invece di bruciarne il possessore',
  ],
  MISSION_ANALYSIS: [
    'l’esito della prova di oggi ha lasciato impronte di sabotaggio molto più chiare di quanto sembri',
    'chi ha sabotato nella prova va messo subito sotto lente alla Tavola Rotonda',
    'guardando il bottino frenato oggi, si capisce bene che qualcuno sta lavorando contro il gruppo',
    'le prove non servono solo a fare soldi: il sabotaggio di oggi è lo specchio di intenzioni ostili',
    'dopo la sfida sabotata di oggi ho ristretto parecchio la cerchia di chi potrebbe aver giocato sporco',
    'chi ha contribuito al montepremi merita rispetto, chi ha rallentato oggi deve rispondere al tavolo',
    'è impossibile che il calo nella prova di oggi sia solo sfortuna: qualcuno dentro il gruppo ha remato contro',
    'io incrocio sempre i sabotaggi della prova con chi poi sta zitto alla Tavola Rotonda',
    'oggi nella prova si è vista chiaramente la mano di chi sabota nell’ombra',
    'il bottino eroso oggi parla chiaro: c’è ancora almeno un Traditore che manovra indisturbato',
  ],
  MISSION_ANALYSIS_CLEAN: [
    'la prova di oggi è filata liscia senza sabotaggi, segno che i Traditori hanno preferito mimetizzarsi',
    'nessun sabotaggio rilevato oggi: i Traditori stanno giocando coperti per costruire credibilità',
    'ottimo bottino nella prova pulita di oggi, ma attenzione a non abbassare la guardia alla Tavola',
    'quando una prova finisce senza sabotaggi significa che i Traditori vogliono nascondersi nel mucchio',
    'bene il lavoro di squadra sul montepremi, ora però cerchiamo le incoerenze nei discorsi e non solo nella sfida',
    'nessuno ha osato sabotare oggi, quindi la pista migliore resta osservare chi parla poco o devia i voti',
    'la prova pulita protegge il tesoro, ma i Traditori restano seduti qui intorno con la maschera perfetta',
    'oggi nella sfida hanno collaborato tutti: proprio per questo stasera dovremo leggere bene ogni esitazione',
  ],
  EAVESDROP_REACTION: [
    'i corridoi del Castello hanno sempre orecchie: se hai captato un sussurro, usiamolo con cautela',
    'attenzione ai frammenti origliati: a volte rivelano un complotto vero, altre volte sono trappole',
    'chi bisbiglia troppo nei corridoi spesso sta costruendo una maggioranza parallela fuori dalla Tavola',
    'se qualcuno stava tramando in segreto, portiamo la questione alla luce davanti a tutti',
    'ottimo orecchio: confrontiamo quello che hai sentito con i voti reali di chi parlava',
    'i sussurri dicono tanto su chi si fida di chi, ma vanno verificati prima di lanciare un’accusa',
    'anch’io ho la sensazione che ci siano patti sotterranei che stanno orientando le lavagne',
    'se hai sentito un nome ricorrere in privato, potrebbe essere il bersaglio concordato dai Traditori',
    'non sottovalutare mai un dialogo intercettato: spesso le maschere cadono lontano dalla Tavola',
    'dimmi chi parlava in segreto e vediamo se le loro mosse in pubblico coincidono',
    'qui nessuno parla nei corridoi per caso: c’è sempre una regia dietro ogni sussurro',
    'un indizio rubato nei corridoi può valere più di dieci discorsi preparati alla Tavola',
  ],
  EXPLAIN_WHY_SUSPECT: [
    'te lo spiego subito perché punto su {target}, non è un capriccio del momento',
    'vuoi le mie ragioni concrete su {target}? Te le dico senza filtri',
    'il motivo per cui insisto su {target} è semplice e verificabile',
    'non accuso {target} a caso, ci sono segnali precisi che mi hanno convinto',
    'ti chiarisco esattamente cosa non mi torna di {target}',
    'se mi chiedi il perché su {target}, guarda l’insieme del suo percorso',
    'la mia logica su {target} si regge su elementi osservati passo dopo passo',
    'ecco perché ritengo {target} il voto più coerente oggi',
    'non vado a sensazione pura su {target}, ho incrociato comportamento e segnali al tavolo',
    'te lo motivo subito, il profilo di {target} combacia con tutte le anomalie viste finora',
    'il punto chiave su {target} è il contrasto tra ciò che dice e come agisce',
    'è una conclusione a cui sono arrivato osservando bene {target} fin dall’inizio',
  ],
  EXPLAIN_WHY_SUSPECT_SPEAKER: [
    'te lo dico guardandoti negli occhi: oggi alcune tue mosse mi hanno acceso più di un campanello',
    'non è nulla di personale, ma finora la tua linea al tavolo non mi ha ancora convinto',
    'se dubito di te non è per caso: troppi dettagli nel tuo atteggiamento restano ambigui',
    'voglio essere trasparente con te: prima di fidarmi ho bisogno di vedere coerenza sulla lavagna',
    'ti spiego subito perché ti tengo sotto osservazione, le tue parole non bastano a cancellare i dubbi',
    'al momento sembri più concentrato a difenderti che ad aiutarci a individuare chi sabota',
    'se vuoi smontare i miei sospetti su di te, dimostralo puntando un vero Traditore stasera',
    'ho ancora troppe riserve sul tuo conto per metterti nella lista dei Leali certi',
  ],
  EXPLAIN_WHY_TRUST: [
    'ti spiego subito perché non me la sento di attaccare {target}',
    'il motivo per cui difendo {target} è molto lineare',
    'ho buone ragioni per dare ancora credito a {target}',
    'non proteggo {target} per simpatia, ma perché i fatti parlano a suo favore',
    'te lo motivo chiaramente, finora {target} non ha mostrato nessuna crepa da Traditore',
    'se guardi con obiettività il comportamento di {target}, capisci perché {lo} salvo',
    'la mia fiducia verso {target} nasce dalla coerenza che ha tenuto fino al giorno {round}',
    'ecco perché per me esiliare {target} oggi sarebbe un autogol',
    'ti chiarisco il mio ragionamento su {target}, si è {mosso} in modo trasparente',
    'ho valutato anche {target}, ma i conti tornano molto più su altri nomi',
  ],
  AGREE_WITH_PLAYER: [
    'esattamente, la vediamo proprio allo stesso modo',
    'perfetto, finalmente qualcuno che arriva alla mia stessa conclusione',
    'condivido in pieno la tua lettura: è il ragionamento più solido emerso oggi',
    'd’accordo al cento per cento, muoviamoci compatti su questa linea',
    'hai centrato il punto esatto che stavo cercando di far notare al tavolo',
    'concordo con te, e se teniamo questa rotta stasera non sbagliamo',
    'benissimo, sapere che siamo allineati toglie spazio alle manovre dei Traditori',
    'hai ragione da vendere: è ora di passare dalle parole ai voti coerenti',
    'siamo sulla stessa lunghezza d’onda, restiamo fermi fino alla lavagna',
    'ottima sintonia: portiamo avanti questa pista senza farci distrarre',
    'approvo in pieno, meglio un fronte deciso che mille dubbi inconcludenti',
    'ti seguo convinto: questa analisi fila dall’inizio alla fine',
  ],
  DISAGREE_WITH_PLAYER: [
    'qui però devo fermarti, perché la vedo in modo completamente opposto',
    'rispetto la tua opinione ma secondo me stai seguendo una pista sbagliata',
    'non sono d’accordo con questa lettura e rischio di dirlo apertamente',
    'faccio fatica a seguirti su questo punto: i conti non mi tornano affatto',
    'qui ci dividiamo, perché per me stai guardando nella direzione che conviene ai Traditori',
    'no, stavolta non ti seguo: questa conclusione mi sembra troppo affrettata',
    'perdonami la franchezza ma questa teoria fa acqua da più parti',
    'io leggo la stessa situazione in modo diametralmente opposto al tuo',
    'non mi convinci affatto: rischi di portare il tavolo fuori strada',
    'devo dissentire chiaramente, perché i fatti osservati finora dicono altro',
    'non sono affatto d’accordo, e non voglio accodarmi a un errore evitabile',
    'qui prendo le distanze: la tua analisi trascura gli indizi più importanti',
  ],
  GUIDE_UNCERTAIN: [
    'è normale avere dubbi con questa tensione, ma possiamo restringere il campo partendo da {target}',
    'non farti bloccare dall’incertezza: se guardiamo i fatti con calma, il nome più solido è {target}',
    'capisco perfettamente la confusione, per questo conviene concentrarsi sulla pista più chiara: {target}',
    'quando il tavolo è caotico la scelta migliore è tornare ai dati, e quelli indicano {target}',
    'respira e guarda chi trae vantaggio da questo caos: per me la scelta più sensata è {target}',
    'se sei indeciso, segui un criterio semplice: chi ha dato meno garanzie finora è {target}',
    'non disperdere il voto per indecisione; io oggi mi sto orientando su {target}',
    'la nebbia serve proprio ai Traditori: per diradarla io inizierei verificando {target}',
    'ti aiuto a fare ordine: scartando i profili più coerenti, in cima resta {target}',
    'nessuno ha certezze assolute qui, ma l’ipotesi meno rischiosa stasera è {target}',
    'se vuoi un punto di riferimento concreto per il voto, guarda attentamente {target}',
    'meglio un voto ragionato su {target} che un voto casuale che regala la maggioranza alla Torre',
  ],
  CLAIM_INNOCENCE_BELIEVE: [
    'ti ascolto e al momento tendo a credere alla tua buona fede',
    'la tua difesa mi sembra spontanea e coerente con quello che ho visto finora',
    'non ho elementi per smentirti: finora non ti sei mosso come un Traditore',
    'apprezzo che tu ci metta la faccia così apertamente, per me resti tra i probabili Leali',
    'd’accordo, ti do credito: allora aiutaci a smascherare chi sta mentendo davvero',
    'se sei davvero pulito come sembri, oggi dobbiamo lavorare sullo stesso bersaglio',
    'le tue parole reggono il confronto con il tuo percorso, io non ti voto stasera',
    'per quanto mi riguarda non sei tu il problema di questo tavolo',
    'mi sembri sincero: spostiamo piuttosto l’attenzione su chi sta zitto da troppo tempo',
    'ti concedo la mia fiducia, ora dimostriamo insieme chi sono i veri sabotatori',
  ],
  CLAIM_INNOCENCE_SKEPTIC: [
    'qui dentro tutti giurano di essere Leali, ma almeno qualcuno sta mentendo guardandoci negli occhi',
    'capisco che tu voglia difenderti, però le dichiarazioni di innocenza da sole non bastano',
    'non bastano le parole per chiudere i dubbi: saranno le tue prossime scelte a parlare',
    'anche un Traditore direbbe esattamente la stessa frase al tuo posto',
    'prendo nota della tua difesa, ma resto vigile finché non vedo coerenza sulla lavagna',
    'se sei davvero Leale, invece di limitarti a dichiararlo aiutaci a trovare prove concrete',
    'troppa fretta nel dichiararsi innocenti a volte insospettisce più del silenzio',
    'voglio darti il beneficio del dubbio, ma non abbasso certo la guardia',
    'le belle parole al Castello costano zero: vediamo come voti quando conta',
    'non ti condanno a priori, però devi guadagnarti la credibilità sul campo',
  ],
  COMMENT_DEAD_FAITHFUL: [
    'l’uscita di {target} brucia ancora, perché perdere {eLeale} così ci indebolisce tutti',
    'su {target} abbiamo pagato un prezzo altissimo, e ora bisogna guardare chi ha beneficiato della sua uscita',
    'la caduta di {target} dimostra quanto siano spietati i Traditori quando lasciamo spaccare il gruppo',
    'non dimentichiamoci di {target}: rileggere chi {lo} attaccava potrebbe darci il nome del prossimo Traditore',
    'perdere {target} è stato un colpo duro per i Leali, ma non possiamo più permetterci altri errori',
    'dopo l’uscita di {target}, ogni voto alla Tavola Rotonda diventa ancora più decisivo',
  ],
  COMMENT_DEAD_TRAITOR: [
    'aver smascherato {target} come {traditoreNome} è stato un colpo eccezionale, ora cerchiamo chi {lo} copriva',
    'l’esilio di {target} ha aperto una crepa nella Torre, ma non dobbiamo rilassarci adesso',
    'con {target} fuori dai giochi abbiamo una traccia d’oro: basta guardare chi {lo} difendeva prima del voto',
    'togliere {target} dalla Tavola ci ha salvato la partita, ora restiamo lucidi per chiudere il cerchio',
    'sapevo che attorno a {target} c’era qualcosa che non tornava, ma temo non agisse da {solo}',
    'ottimo aver fermato {target}, adesso verifichiamo subito chi ha cercato di salvar{gliSuffix} la pelle',
  ],
  GAME_STATUS_SUMMARY: [
    'facciamo il punto con lucidità: siamo rimasti in {aliveCount} al giorno {round} e c’è ancora almeno un Traditore nascosto tra noi',
    'con {aliveCount} giocatori ancora in piedi e €{pot} sul piatto, ogni singolo errore ora può decidere la partita',
    'finora {revealedTraitorsStatus} e siamo in {aliveCount} al tavolo: il margine d’errore è quasi finito',
    'la situazione al giorno {round} è tesissima: {aliveCount} superstiti, €{pot} in palio e almeno un’ombra ancora seduta qui',
    'guardando i numeri del Castello, restiamo in {aliveCount} con €{pot} accumulati: tocca stringere su {target}',
    'al giorno {round} non c’è più tempo per tentativi a vuoto: in {aliveCount} basta una maggioranza compatta per cambiare tutto',
  ],
  CHANGED_MIND: [
    'ammetto che prima avevo dei dubbi su {other}, ma alla luce di quello che è successo cambio rotta su {target}',
    'ho rivisto le mie note dopo gli ultimi sviluppi: mollo la pista su {other} e adesso punto su {target}',
    'so che prima guardavo {other}, ma i fatti di oggi mi fanno cambiare idea: il vero rischio ora è {target}',
    'non mi vergogno di correggere il tiro: {other} passa in secondo piano, oggi il mio voto va verso {target}',
    'a mente fredda devo ricredermi rispetto a prima: lascia stare {other}, è su {target} che dobbiamo stringere',
    'con gli elementi emersi adesso il quadro si è ribaltato: non è più {other} il mio sospettato, è {target}',
    'mi avete fatto riflettere e ho incrociato i nuovi fatti: sposto la mia attenzione da {other} a {target}',
    'cambio posizione senza problemi davanti all’evidenza: oggi il bersaglio più logico è {target}, non più {other}',
  ],
  GREETING_ENGAGE: [
    'eccoci di nuovo faccia a faccia in una giornata decisiva al Castello',
    'ben ritrovato al tavolo: l’aria oggi è ancora più tesa del turno scorso',
    'ciao, meglio sfruttare bene questi minuti prima che si aprano le lavagne',
    'ti stavo proprio aspettando per confrontare le impressioni su questo turno',
    'salve, cerchiamo di mantenere sangue freddo perché oggi ogni parola pesa',
    'buon momento per fare il punto: il gruppo sembra pronto a spaccarsi',
    'ciao, spero che tu abbia raccolto qualche indizio utile dalla giornata di oggi',
    'eccoci qui: meno convenevoli e più occhi aperti, i Traditori non perdono tempo',
    'ciao, sono pronto ad ascoltare la tua pista prima di fissare il mio voto',
    'bentrovato: vediamo se oggi riusciamo finalmente a mettere all’angolo un Traditore',
  ],
  GENERAL_ENGAGE: [
    'ho seguito attentamente quello che hai appena detto e ci sto riflettendo',
    'spunto interessante: inseriamolo nel quadro generale prima della votazione',
    'ricevuto, sto incrociando il tuo punto di vista con quello che ho osservato oggi',
    'capisco dove vuoi arrivare e in parte torna con le tensioni che sento al tavolo',
    'prendo nota della tua osservazione: in questo turno nessun dettaglio va scartato',
    'è una lettura che merita attenzione, soprattutto vedendo come reagiscono gli altri',
    'sento che stiamo girando attorno a un nodo importante della partita',
    'buona osservazione, ora però traduciamola in una scelta concreta sulla lavagna',
    'ti seguo nel ragionamento, ma dobbiamo capire chi ne trae davvero vantaggio',
    'sto pesando ogni parola detta oggi, inclusa la tua: il quadro sta prendendo forma',
    'interessante, vediamo chi al tavolo avrà il coraggio di rispondere nel merito',
    'apprezzo che tu tenga vivo il dibattito: il silenzio aiuta solo chi trama stanotte',
  ],
  CLARIFY_UNCLEAR: [
    'non ho colto bene cosa intendi, {speaker}: dimmi un nome chiaro o su chi vuoi ragionare stasera',
    'aspetta {speaker}, questo messaggio mi è sfuggito: vuoi accusare qualcuno o confrontare un sospetto?',
    'capisco la tensione del tavolo, ma dimmi apertamente chi ti convince meno adesso',
    'non riesco a decifrare cosa vuoi dire, {speaker}: fai un nome concreto e ci ragioniamo subito',
    'se hai un dubbio o una pista in mente, buttala sul tavolo in modo chiaro prima del voto',
    'qui il tempo stringe prima delle lavagne: dimmi su chi punteresti o chi difenderesti oggi',
    'parlami chiaro, {speaker}: hai notato qualcosa di strano su qualcuno o sei ancora indeciso?',
    'meglio andare al sodo con nomi precisi, altrimenti la confusione favorisce solo la Torre',
  ],
  TRAITOR_CLARIFY_UNCLEAR: [
    'parla chiaro qui nella Torre, {speaker}: dimmi subito un nome o la mossa per stanotte',
    'non ho decifrato il segnale, {speaker}: chi vuoi silenziare o come ci copriamo domani?',
    'qui il tempo nella Torre corre: dimmi chiaramente chi colpiamo o se vuoi cambiare bersaglio',
    'messaggio poco chiaro, {speaker}: fai il nome di un Leale o dimmi che copertura vuoi preparare',
    'non capisco cosa intendi, {speaker}: andiamo al sodo con la vittima di stanotte prima dell’alba',
    'ripetimelo in modo diretto, {speaker}: dobbiamo decidere bersaglio e alibi senza sprecare secondi',
  ],
  ASK_RULES_EXPLAIN: [
    'in breve: di giorno affrontiamo la Prova per il montepremi e lo Scudo, poi alla Tavola Rotonda votiamo un esilio; di notte i Traditori eliminano un Leale nella Torre',
    'il meccanismo del Castello è spietato: i Leali vincono eliminando tutti i Traditori entro il Fuoco della Verità, mentre i Traditori vincono se raggiungono la parità o sopravvivono fino alla chiusura finale',
    'ricorda i punti chiave: lo Scudo protegge solo dall’omicidio notturno e mai dal voto alla Tavola Rotonda, mentre al Fuoco della Verità basta una sola polvere rossa per continuare gli esili',
    'ogni giornata ruota su tre momenti: Prova per accumulare il tesoro, Tavola Rotonda con chat e sussurri per decidere chi esiliare, e Notte nella Torre dove i Traditori colpiscono nell’ombra',
    'alla fine, davanti al Fuoco della Verità, decidiamo se fermarci o esiliare ancora: se resta anche un solo Traditore nascosto, si prende l’intero bottino',
    'usa la chat pubblica per testare le reazioni e i sussurri privati per stringere alleanze: chi vince la sfida bonus può persino origliare i corridoi',
  ],
  FIRE_OF_TRUTH_STANCE: [
    'al Fuoco della Verità non possiamo chiudere finché resta anche il minimo dubbio su un Traditore nascosto',
    'io terrei pronta la polvere rossa: meglio un esilio in più che regalare l’intero montepremi alla Torre',
    'chi spinge troppo in fretta per chiudere il gioco al Fuoco della Verità mi fa subito suonare un campanello',
    'se guardiamo i numeri dei Traditori smascherati finora, conviene fermarsi solo quando siamo sicuri al cento per cento',
    'al braciere finale decideranno nervi saldi e coerenza: se resta un’ombra come {target}, io voto per continuare gli esili',
    'prima di spegnere il fuoco e dividere il tesoro, assicuriamoci che nessuno seduto qui stia recitando fino all’ultimo secondo',
  ],
  SOCIAL_THANKS_OR_APOLOGY: [
    'nessun problema, {speaker}: in un Castello così teso è normale rivedere il tiro prima delle lavagne',
    'tranquillo, {speaker}, meglio chiarirsi subito che portarsi equivoci fino al voto',
    'figurati, {speaker}: l’importante è restare lucidi e concentrati sui veri Traditori',
    'apprezzo la schiettezza, {speaker}: prenditi un secondo e poi confrontiamo i nomi seri',
    'nessun rancore, {speaker}, qui la pressione è altissima ma dobbiamo tenere gli occhi sul bersaglio giusto',
    'va benissimo così, {speaker}: restiamo compatti e vediamo come si muove il resto del tavolo',
    'grazie a te per mantenere il confronto civile, {speaker}: ora stringiamo il cerchio su chi ci inganna',
    'tutto chiaro, {speaker}, nessun problema: quando sei pronto dimmi chi ti insospettisce di più oggi',
  ],
  ACCUSE_PAIR_COMPLICI: [
    'l’ipotesi che {target} e {other} si stiano coprendo a vicenda non è affatto campata in aria',
    'guarda come si muovono {target} e {other}: se sono davvero complici nella Torre, dobbiamo romperne la coppia subito partendo da {target}',
    'una coppia di complici come {target} e {other} spiegherebbe parecchie manovre strane al tavolo; io inizierei testando {target}',
    'non escludo affatto un asse segreto tra {target} e {other}: mandare fuori {target} stasera smaschererebbe subito anche l’altro',
    'se {target} e {other} giocano in tandem per la Torre, dividerli con il voto di stasera è la mossa più intelligente',
    'ho notato anch’io una strana sintonia tra {target} e {other}: mettere sotto pressione {target} adesso ci darà la risposta',
  ],
  TENSION_REACTION: [
    'sì, la tensione al tavolo è altissima: proprio per questo non possiamo farci prendere dal panico e dobbiamo pesare bene il voto',
    'hai ragione, un altro voto buttato via e i Traditori prendono il controllo del Castello',
    'calma un attimo: è esattamente questa confusione che sperano di creare, guardiamo chi sta spingendo troppo su un nome solo',
    'lo sento anch’io che qualcuno ci sta prendendo in giro, ma se ci dividiamo adesso facciamo solo un favore alla Torre',
    'capisco perfettamente l’ansia: siamo tutti sotto pressione, però se ragioniamo a freddo un nome coerente lo troviamo',
    'sì, l’aria qui dentro è pesantissima, ma proprio quando il gruppo trema i veri colpevoli si tradiscono con un dettaglio',
  ],
  FEAR_REASSURE: [
    'se temi di finire nel mirino stanotte, prova a non esporti da solo fino al voto e punta allo Scudo appena c’è occasione',
    'nella Torre di solito colpiscono chi è troppo sicuro o troppo lucido: restiamo compatti stasera così togliamo loro margine',
    'capisco la preoccupazione, la notte è il momento peggiore qui dentro: se oggi eliminiamo un Traditore dormiamo tutti più tranquilli',
    'nessuno è davvero al sicuro quando cala la notte, ma se ci copriamo le spalle alla Tavola i Traditori avranno molta meno libertà',
    'tieni i nervi saldi: chi si mostra troppo agitato rischia di attirare sia il voto serale sia il colpo notturno',
    'se sopravviviamo entrambi a questa notte, domattina a colazione incrociamo subito chi ha spinto sul bersaglio sbagliato',
  ],
  RECONSIDER_TARGET: [
    'è un dubbio legittimo su {target}: se sbagliamo e si rivela Leale regaliamo una notte alla Torre, ma finora resta tra i profili più opachi',
    'ci ho pensato anch’io: e se {target} fosse solo un Leale sotto pressione? Però al momento chi altro ti sembra davvero più sospetto?',
    'onestamente la possibilità che {target} sia innocente esiste sempre, ma prima di cambiare voto vorrei vedere un’alternativa più solida',
    'capisco la tua cautela su {target}: se hai una pista migliore su qualcun altro dilla subito prima che chiudano le lavagne',
    'non posso escludere al cento per cento che {target} sia Leale, però diversi dettagli continuano a non tornarmi',
    'se pensi davvero che stiamo prendendo un abbaglio su {target}, dimmi su chi sposteresti il voto e ci ragioniamo subito',
  ],
  TRAITOR_SUGGEST_KILL: [
    'secondo me il bersaglio più intelligente per questa notte è {target}',
    'stanotte dovremmo togliere di mezzo {target} prima che raduni troppo consenso',
    'la minaccia più lucida contro di noi adesso è chiaramente {target}',
    'se eliminiamo {target} stanotte, domani alla Tavola avremo il controllo totale',
    'io punterei dritto su {target}: è troppo credibile agli occhi dei Leali per lasciar{loSuffix} {vivo}',
    'colpire {target} ci toglie un avversario pericoloso senza attirare sospetti su di noi',
    'il nome migliore da far sparire entro l’alba è {target}',
    'togliamo {target} dal tavolo stanotte: sta iniziando a leggere troppo bene le dinamiche',
    'tra i Leali rimasti, {target} è {quello} che rischia di compattare il gruppo contro di noi',
    'propongo {target} per l’eliminazione notturna: mossa pulita e ad alto impatto',
  ],
  TRAITOR_AGREE_KILL: [
    'scelta eccellente su {target}: se cade stanotte domani guidiamo noi il dibattito',
    'concordo pienamente su {target}, è il colpo perfetto per spiazzare i Leali',
    'ottimo intuito su {target}: nessuno si aspetterà questa mossa a colazione',
    'approvo {target} senza esitazioni: ci libera campo aperto per la Tavola di domani',
    'perfetto, convergiamo su {target} e domani mattina lasciamo che gli altri si accusino a vicenda',
    'sì, {target} è il tassello giusto da rimuovere stanotte',
    'd’accordo su {target}: con la sua uscita il gruppo perde un punto di riferimento chiave',
    'mi trovi allineato su {target}, assicuriamoci solo che non sia {coperto} dallo Scudo',
  ],
  TRAITOR_ASSESS_TARGET: [
    '{target} ci torna utile finché tiene confuso il tavolo, ma se diventa troppo brillante dovremo far{loSuffix} sparire',
    'su {target} ti direi di sfruttar{loSuffix} domani alla Tavola prima di decidere se eliminar{loSuffix} di notte',
    'con {target} possiamo giocare d’astuzia: se i Leali già dubitano {diObj}, lasciamo che si brucino da soli',
    '{target} può essere un ottimo capro espiatorio domani, oppure una vittima pulita stanotte se ci sembra troppo a ridosso della verità',
    'non fidiamoci mai del tutto di {target}: osserviamo come vota domani e usiamo i suoi dubbi a nostro vantaggio',
    'se {target} attira sospetti alla Tavola, tener{loSuffix} in vita ci regala un altro esilio sprecato dai Leali',
  ],
  TRAITOR_RECRUIT_DISCUSS: [
    'il reclutamento è un’arma a doppio taglio: ha senso solo se restiamo in minoranza e possiamo convertire un profilo credibile come {target}',
    'se i numeri ci permettono un reclutamento, {target} sarebbe l’innesto perfetto per confondere completamente i Leali',
    'attenzione: reclutare lascia tutti vivi a colazione e fa insospettire il tavolo, quindi usiamolo solo se serve davvero rinforzare la Torre',
    'tra omicidio e reclutamento, finché siamo in vantaggio conviene eliminare {target} e togliere un voto ai Leali',
    'se decidiamo di sedurre un nuovo complice nella Torre, scegliamo qualcuno sopra ogni sospetto come {target}',
    'valutiamo bene: un omicidio pulito riduce subito i Leali, mentre un reclutamento ci copre le spalle se la pressione sale',
  ],
  TRAITOR_THREAT_REPORT: [
    'chi ci sta puntando di più in questo momento è {target}: sta iniziando a raccogliere troppo credito tra i Leali',
    'il profilo più pericoloso contro la nostra copertura adesso è {target}, conviene neutralizzar{loSuffix} o screditar{loSuffix} domani',
    'occhio soprattutto a {target}: è {quello} che sta leggendo meglio le dinamiche del tavolo',
    'se vogliamo dormire tranquilli, il nome che ci dà più fastidio alla Tavola è chiaramente {target}',
    'al momento {target} rischia di unire i sospetti contro di noi: possiamo toglier{loSuffix} stanotte o girargli contro il gruppo domani',
    'la spina nel fianco più seria per la Torre oggi è {target}',
  ],
  TRAITOR_COVER_AGREE: [
    'ricevuto, domani terrò un profilo bassissimo e non mi esporrò mai per difenderti in modo plateale',
    'ottimo piano: fingere un minimo di attrito alla Tavola ci rende insospettabili agli occhi dei Leali',
    'perfetto, restiamo separati in pubblico e accodiamoci con naturalezza all’onda del gruppo',
    'd’accordo al cento per cento: nessuna alleanza visibile tra noi due finché non abbiamo i numeri in tasca',
    'giusto, se ci punzecchiamo leggermente davanti agli altri nessuno ci collegherà mai nella stessa Torre',
    'messaggio ricevuto: massima freddezza domani, lasciamo che siano i Leali a scavarsi la fossa',
  ],
  TRAITOR_SHIELD_WARN: [
    'occhio allo Scudo: non possiamo sprecare una notte colpendo un bersaglio protetto, meglio puntare su {target}',
    'attento a chi ha cercato lo Scudo nella prova: per andare sul sicuro virerei su {target}',
    'se c’è il rischio Scudo dobbiamo essere chirurgici: {target} mi sembra {scoperto} e {decisivo}',
    'sprecare l’agguato notturno su uno Scudo sarebbe un disastro, preferisco colpire {target}',
    'calcoliamo bene chi potrebbe avere la protezione; al momento {target} è il bersaglio più pulito',
    'meglio evitare chi si è vantato o nascosto dietro lo Scudo e andare dritti su {target}',
  ],
  TRAITOR_GENERAL: [
    'muoviamoci in perfetta sincronia: una mossa pulita stanotte e domani comandiamo la Tavola',
    'restiamo freddi e compatti: i Leali sono già abbastanza confusi da farsi male da soli',
    'ricevuto, seguiamo una linea discreta e non attiriamo mai attenzione su entrambi insieme',
    'perfetto, decidiamo il bersaglio con lucidità e prepariamo già il capro espiatorio di domani',
    'siamo in una posizione ottima se giochiamo con pazienza e sangue freddo',
    'concordo: colpiamo chirurgicamente stanotte e domani lasciamo sfogare la paranoia del gruppo',
  ],
};

function applyGenderTokens(template: string, targetName: string): string {
  const p = getPronouns(targetName);
  return template
    .replaceAll('{lo}', p.obj)
    .replaceAll('{loSuffix}', p.loSuffix)
    .replaceAll('{gliSuffix}', p.gliSuffix)
    .replaceAll('{diObj}', p.diObj)
    .replaceAll('{aObj}', p.aObj)
    .replaceAll('{eSospetto}', p.eSospetto)
    .replaceAll('{eLeale}', p.eLeale)
    .replaceAll('{eLealeCap}', p.eLealeCap)
    .replaceAll('{altroLeale}', p.altroLeale)
    .replaceAll('{eTraditore}', p.eTraditore)
    .replaceAll('{eTraditoreCap}', p.eTraditoreCap)
    .replaceAll('{traditoreNome}', p.traditoreNome)
    .replaceAll('{traditoreCap}', p.traditoreCap)
    .replaceAll('{esiliato}', p.esiliato)
    .replaceAll('{pronto}', p.pronto)
    .replaceAll('{silenzioso}', p.silenzioso)
    .replaceAll('{convinto}', p.convinto)
    .replaceAll('{stato}', p.stato)
    .replaceAll('{eliminato}', p.eliminato)
    .replaceAll('{colpito}', p.colpito)
    .replaceAll('{fatto}', p.fatto)
    .replaceAll('{mosso}', p.mosso)
    .replaceAll('{interessato}', p.interessato)
    .replaceAll('{seStesso}', p.seStesso)
    .replaceAll('{schierato}', p.schierato)
    .replaceAll('{coperto}', p.coperto)
    .replaceAll('{scoperto}', p.scoperto)
    .replaceAll('{decisivo}', p.decisivo)
    .replaceAll('{quello}', p.quello)
    .replaceAll('{parso}', p.parso)
    .replaceAll('{sincero}', p.sincero)
    .replaceAll('{fermato}', p.fermato)
    .replaceAll('{solo}', p.solo)
    .replaceAll('{vivo}', p.vivo)
    .replaceAll('{costretto}', p.costretto)
    .replaceAll('{candidato}', p.candidato)
    .replaceAll('{unAlleato}', p.unAlleato)
    .replaceAll('{probabileLeale}', p.probabileLeale)
    .replaceAll('{lealePrudente}', p.lealePrudente);
}

function interpolate(
  template: string,
  vars: {
    speaker: string;
    target?: string;
    other?: string;
    round: number;
    aliveCount: number;
    revealedTraitors: number;
    pot: string;
  }
): string {
  const revealedTraitorsStatus =
    vars.revealedTraitors === 0
      ? 'non abbiamo ancora smascherato nessun Traditore'
      : vars.revealedTraitors === 1
        ? 'abbiamo smascherato 1 Traditore'
        : `abbiamo smascherato ${vars.revealedTraitors} Traditori`;
  const base = template
    .replaceAll('{speaker}', vars.speaker)
    .replaceAll('{target}', vars.target ?? 'qualcuno')
    .replaceAll('{other}', vars.other ?? 'un altro')
    .replaceAll('{round}', String(vars.round))
    .replaceAll('{aliveCount}', String(vars.aliveCount))
    .replaceAll('{revealedTraitors}', String(vars.revealedTraitors))
    .replaceAll('{revealedTraitorsStatus}', revealedTraitorsStatus)
    .replaceAll('{pot}', vars.pot);
  return applyGenderTokens(base, vars.target ?? '');
}

function capitalizeFirst(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export interface ComposeNpcReplyOptions {
  state: RoomGameState;
  bot: Player;
  speakerName: string;
  scenario: NpcDialogueScenario;
  target?: Player;
  otherTarget?: Player;
  evidencePolarity?: 'SUSPICIOUS' | 'TRUSTWORTHY' | 'NEUTRAL' | 'SPEAKER_SUSPICIOUS' | 'TRAITOR_TOWER';
  closingTone: keyof typeof CLOSING_HOOKS;
  isWhisper?: boolean;
  skipOpener?: boolean;
}

/**
 * Composes a complete, natural, archetype-voiced Italian utterance from 4 orthogonal layers.
 * Combinatorial space: 12 openers × 12+ stances × 12+ evidence clauses × 12+ closings
 * = >20,000 unique sentences per single scenario × 45 scenarios × 6 archetypes!
 */
export function composeNpcUtterance(opts: ComposeNpcReplyOptions): string {
  const {
    state,
    bot,
    speakerName,
    scenario: rawScenario,
    target: rawTarget,
    otherTarget: rawOtherTarget,
    evidencePolarity = 'NEUTRAL',
    closingTone,
    isWhisper = false,
    skipOpener = false,
  } = opts;

  // Anti-hallucination guard 1: Never report sabotage on a clean mission
  const scenario: NpcDialogueScenario =
    rawScenario === 'MISSION_ANALYSIS' && (state.lastResolution?.missionSabotagedCount ?? 0) === 0
      ? 'MISSION_ANALYSIS_CLEAN'
      : rawScenario;

  // Anti-hallucination guard 2: A bot must NEVER refer to itself in 3rd person as a target/otherTarget
  const target = rawTarget && rawTarget.id === bot.id ? undefined : rawTarget;
  const otherTarget = rawOtherTarget && rawOtherTarget.id === bot.id ? undefined : rawOtherTarget;

  const archId: NpcArchetypeId = bot.archetype ?? 'ANALYST';
  const aliveCount = state.players.filter((pl) => pl.alive).length;
  const revealedTraitors = state.players.filter(
    (pl) => !pl.alive && pl.roleRevealedPublicly && pl.role === 'TRAITOR'
  ).length;
  const vars = {
    speaker: speakerName,
    target: target?.name,
    other: otherTarget?.name,
    round: state.round,
    aliveCount,
    revealedTraitors,
    pot: state.prizePot.toLocaleString('it-IT'),
  };

  // Layer 2 FIRST so Layer 1 opener matches grammar cleanly (zero "ricordiamoci che perfetto," collisions!)
  // Strongly prioritize character-exclusive voice lines (~78%) so every NPC has an unmistakable personality & idioms!
  const charVoice = getCharacterVoice(bot.name);
  const charStances = charVoice?.stances[scenario];
  const useCharStance =
    Boolean(charStances && charStances.length > 0) &&
    deterministicHash(state.seed + state.rngStep * 29, `char_st_${bot.id}_${scenario}`) % 10 < 8;
  const combinedStances = [
    ...CORE_STANCES[scenario],
    ...(EXTRA_CORE_STANCES[scenario] ?? []),
  ];
  const rawStance = useCharStance && charStances
    ? pickFreshClause(state, `char_stance_${scenario}_${bot.id}`, charStances)
    : pickFreshClause(state, `stance_${scenario}_${bot.id}`, combinedStances);
  const stance = interpolate(rawStance, vars);

  const stanceStartsWithInterjection =
    /^(sì|no|ok|ehi|eh|oh|boh|beh|ah|uff|uh|mmm|macché|perfetto|benissimo|esattamente|ricevuto|d’accordo|ottimo|scelta|interessante|buona|spunto|capisco|grazie|ciao|salve|eccoci|eccomi|nessun|tranquillo|figurati|aspetta|parlami|in breve|attenzione|valutiamo|concordo|approvo|ammetto|sarò|vuoi|ben ritrovato|bentrovato|ben trovato|benvenuto|calma|onestamente|hai ragione|lo sento|tieni|guarda|fermi|fermo|ferma|scusa|scusami|ma |ovvio|bravo|bravi|finalmente|parole sante|respira|coraggio|su col morale|ci sto|affare fatto|patto stretto|patto |va bene|grande|fantastico|meno male|splendido|di nulla|tutto a posto|ci mancherebbe|tutto chiarito|scuse accettate|chapeau|tesoro|caro mio|pane al pane|cartellino rosso|palla al centro|copione|alibi|fascicolo|parola mia|stringiamo|delizioso|negativo|gol |cosa\?)\b/i.test(
      stance
    ) ||
    stance.includes(':') ||
    stance.includes('?');

  // Natural human pacing: avoid theatrical preambles on every back-and-forth reply & stop parroting the player's name every turn
  const quickConversationalScenario =
    scenario === 'AGREE_WITH_PLAYER' ||
    scenario === 'DISAGREE_WITH_PLAYER' ||
    scenario === 'TENSION_REACTION' ||
    scenario === 'FEAR_REASSURE' ||
    scenario === 'RECONSIDER_TARGET' ||
    scenario === 'CLAIM_INNOCENCE_BELIEVE' ||
    scenario === 'ALLIANCE_ACCEPT' ||
    scenario === 'ALLIANCE_CONDITIONAL' ||
    scenario === 'TRUST_YES' ||
    scenario === 'TRUST_CAUTIOUS' ||
    scenario === 'TRUST_NO' ||
    scenario === 'GENERAL_ENGAGE';

  const pacingRoll = deterministicHash(
    state.seed + state.rngStep * 31 + state.chat.length + state.whispers.length,
    `${bot.id}_pace_${scenario}`
  ) % 10;

  const naturalSkipOpener =
    (isWhisper && closingTone !== 'TRAITOR_PLAN' && (quickConversationalScenario ? pacingRoll < 7 : pacingRoll < 5)) ||
    (!isWhisper && quickConversationalScenario && pacingRoll < 5);

  // Layer 1: Opener (Prioritize character-exclusive idioms ~75%; Traitor Tower uses conspirator openers)
  let opener = '';
  const shouldSkipOpener =
    skipOpener ||
    naturalSkipOpener ||
    scenario === 'CLARIFY_UNCLEAR' ||
    scenario === 'TRAITOR_CLARIFY_UNCLEAR' ||
    scenario === 'SOCIAL_THANKS_OR_APOLOGY' ||
    scenario === 'ASK_RULES_EXPLAIN' ||
    scenario === 'GREETING_ENGAGE';
  if (!shouldSkipOpener) {
    const useCharOpener =
      closingTone !== 'TRAITOR_PLAN' &&
      Boolean(charVoice && charVoice.openers.length > 0) &&
      deterministicHash(state.seed + state.rngStep * 19, `char_open_${bot.id}`) % 10 < 8;
    const basePool =
      closingTone === 'TRAITOR_PLAN'
        ? [...TRAITOR_TOWER_OPENERS, ...EXTRA_TRAITOR_TOWER_OPENERS]
        : useCharOpener && charVoice
          ? charVoice.openers
          : [...ARCHETYPE_OPENERS[archId], ...EXTRA_ARCHETYPE_OPENERS[archId]];
    let validOpeners =
      state.round <= 1
        ? basePool.filter(
            (o) => !o.includes('ieri') && !o.includes('sequenza dei voti') && !o.includes('voti e prove')
          )
        : basePool;
    // Prevent subordinating conjunctions ("ricordiamoci che", "perciò", "perché", "ma", "quindi", "e") before interjections!
    if (stanceStartsWithInterjection) {
      const colonOpeners = validOpeners.filter((o) => o.endsWith(':') || o.endsWith('?'));
      if (colonOpeners.length > 0) validOpeners = colonOpeners;
    }
    const rawOpener = pickFreshClause(
      state,
      `open_${closingTone === 'TRAITOR_PLAN' ? 'TOWER' : useCharOpener ? 'CHAR' : archId}_${bot.id}`,
      validOpeners.length > 0 ? validOpeners : basePool
    );
    opener = interpolate(rawOpener, vars);

    // Anti-name-parroting: strip redundant vocative from opener if recently named OR if stance already addresses speakerName
    const recentBotMsgs = isWhisper
      ? state.whispers.slice(-2).map((w) => w.text)
      : state.chat.filter((m) => m.channel === 'PUBLIC' && m.senderId !== null).slice(-2).map((m) => m.text);
    const recentlyNamedSpeaker =
      speakerName.length >= 3 &&
      (recentBotMsgs.some((t) => t.includes(speakerName)) || stance.includes(speakerName));
    if (recentlyNamedSpeaker) {
      const escName = speakerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      opener = opener
        .replace(new RegExp(`^${escName},\\s*`, 'i'), '')
        .replace(new RegExp(`,\\s*${escName}(?=[,:.!?]|$)`, 'i'), '')
        .replace(new RegExp(`\\s+${escName}(?=[,:.!?]|$)`, 'i'), '')
        .trim();
      if (opener.length > 0) opener = capitalizeFirst(opener);
    }
  }

  // Layer 3: State-grounded evidence (never emit 3rd-person "i Traditori sperano..." inside Traitor Tower chat,
  // and skip evidence for clarification / rules / social apologies / emotional reactions so bots stay laser-focused!)
  const resolvedPolarity =
    closingTone === 'TRAITOR_PLAN' ? 'TRAITOR_TOWER' : evidencePolarity;
  const skipEvidence =
    scenario === 'CLARIFY_UNCLEAR' ||
    scenario === 'TRAITOR_CLARIFY_UNCLEAR' ||
    scenario === 'ASK_RULES_EXPLAIN' ||
    scenario === 'SOCIAL_THANKS_OR_APOLOGY' ||
    scenario === 'GREETING_ENGAGE' ||
    scenario === 'TENSION_REACTION' ||
    scenario === 'FEAR_REASSURE' ||
    scenario === 'RECONSIDER_TARGET' ||
    scenario === 'TRAITOR_COVER_AGREE' ||
    (isWhisper && (scenario === 'AGREE_WITH_PLAYER' || scenario === 'DISAGREE_WITH_PLAYER'));
  const needsEvidence =
    !skipEvidence &&
    (scenario.includes('ACCUSE') ||
      scenario.includes('DEFEND') ||
      scenario.includes('EXPLAIN') ||
      scenario.includes('OPINION') ||
      scenario === 'COMPARE_TWO' ||
      scenario === 'MISSION_ANALYSIS' ||
      scenario === 'GUIDE_UNCERTAIN' ||
      deterministicHash(state.seed + state.rngStep, `${bot.id}_ev_toggle`) % 10 < 5);

  const evidence = needsEvidence
    ? buildRealEvidenceClause(state, bot, target, resolvedPolarity)
    : '';

  // Layer 4: Closing Hook (Prioritize character-exclusive signature closings & skip formulaic closings on greetings!)
  const effectiveClosing = isWhisper && closingTone !== 'TRAITOR_PLAN' ? 'WHISPER_SECRET' : closingTone;
  const naturalSkipClosing =
    (quickConversationalScenario && (Boolean(opener) || Boolean(evidence) || pacingRoll % 2 === 0)) ||
    (isWhisper && closingTone !== 'TRAITOR_PLAN' && Boolean(evidence) && pacingRoll < 5);
  const skipClosing =
    naturalSkipClosing ||
    scenario === 'GREETING_ENGAGE' ||
    scenario === 'CLARIFY_UNCLEAR' ||
    scenario === 'TRAITOR_CLARIFY_UNCLEAR' ||
    scenario === 'ASK_RULES_EXPLAIN' ||
    scenario === 'TENSION_REACTION' ||
    scenario === 'FEAR_REASSURE' ||
    scenario === 'RECONSIDER_TARGET' ||
    (scenario === 'SOCIAL_THANKS_OR_APOLOGY' && stance.endsWith('?'));
  const useCharClosing =
    !skipClosing &&
    effectiveClosing !== 'TRAITOR_PLAN' &&
    Boolean(charVoice) &&
    deterministicHash(state.seed + state.rngStep * 23, `char_close_${bot.id}`) % 10 < 7;
  const useArchetypeVoice =
    !skipClosing &&
    !useCharClosing &&
    !isWhisper &&
    effectiveClosing !== 'TRAITOR_PLAN' &&
    effectiveClosing !== 'WHISPER_SECRET' &&
    deterministicHash(state.seed + state.rngStep, `${bot.id}_arch_close`) % 2 === 0;
  const fullArchClosings = [
    ...ARCHETYPE_SIGNATURE_CLOSINGS[archId],
    ...EXTRA_ARCHETYPE_CLOSINGS[archId],
  ];
  const archClosingPool =
    state.round <= 1
      ? fullArchClosings.filter((c) => !c.includes('incrociamo i voti'))
      : fullArchClosings;
  const isSupportiveOrDefensive =
    evidencePolarity === 'TRUSTWORTHY' ||
    scenario === 'DEFEND_TARGET' ||
    scenario === 'OPINION_TRUSTED' ||
    scenario === 'EXPLAIN_WHY_TRUST' ||
    scenario === 'TRUST_YES' ||
    scenario === 'ALLIANCE_ACCEPT' ||
    scenario === 'ALLIANCE_CONDITIONAL' ||
    scenario === 'CLAIM_INNOCENCE_BELIEVE' ||
    scenario === 'SOCIAL_THANKS_OR_APOLOGY' ||
    scenario === 'THANK_DEFENDED_SELF';
  const filterTargetRefs = (pool: readonly string[]) => {
    let filtered = pool;
    if (!target) {
      filtered = filtered.filter(
        (c) => !/questo nome|questo piano|stesso nome|su questo nome|quel nome/i.test(c)
      );
    }
    if (isSupportiveOrDefensive) {
      filtered = filtered.filter(
        (c) =>
          !/faccio quel nome|metto quel nome|voto quel nome|quel nome al tavolo|fuori stasera|butto fuori|cartellino rosso|smascher|cade la maschera|cadere la maschera|sentenza|sotto processo|puzza di bugia/i.test(
            c
          )
      );
    }
    return filtered.length > 0 ? filtered : pool;
  };
  const fullToneClosings = filterTargetRefs([
    ...CLOSING_HOOKS[effectiveClosing],
    ...EXTRA_CLOSING_HOOKS[effectiveClosing],
  ]);
  const rawClosing = skipClosing
    ? ''
    : useCharClosing && charVoice
      ? pickFreshClause(
          state,
          `char_close_${isWhisper ? 'W' : 'P'}_${bot.id}`,
          filterTargetRefs(isWhisper ? charVoice.whisperClosings : charVoice.closings)
        )
      : useArchetypeVoice
        ? pickFreshClause(state, `arch_close_${archId}`, filterTargetRefs(archClosingPool))
        : pickFreshClause(
            state,
            `close_${effectiveClosing}_${bot.id}`,
            fullToneClosings
          );
  let closing = rawClosing ? interpolate(rawClosing, vars) : '';
  if (closing && speakerName.length >= 3 && (opener.includes(speakerName) || stance.includes(speakerName))) {
    const escName = speakerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    closing = closing
      .replace(new RegExp(`^${escName},\\s*`, 'i'), '')
      .replace(new RegExp(`,\\s*${escName}(?=[,:.!?]|$)`, 'i'), '')
      .replace(new RegExp(`\\s+${escName}(?=[,:.!?]|$)`, 'i'), '')
      .trim();
    if (closing.length > 0) closing = capitalizeFirst(closing);
  }

  const ensureEnd = (s: string) => (/[.?!…]$/.test(s) ? s : `${s}.`);

  // Assemble with clean Italian punctuation & rhythm (prevent double colons or ?. collisions!)
  const parts: string[] = [];
  if (opener) {
    const openerEndsColon = opener.endsWith(':');
    const openerEndsSentence = /[.?!]$/.test(opener);
    const stanceHasColon = stance.includes(':');
    if (openerEndsSentence) {
      parts.push(`${opener} ${ensureEnd(capitalizeFirst(stance))}`);
    } else if (openerEndsColon && stanceHasColon) {
      const cleanOpener = `${opener.slice(0, -1)}.`;
      parts.push(`${cleanOpener} ${ensureEnd(capitalizeFirst(stance))}`);
    } else {
      parts.push(`${opener} ${ensureEnd(stance)}`);
    }
  } else {
    parts.push(ensureEnd(capitalizeFirst(stance)));
  }

  if (evidence) {
    const connector = pickFreshClause(state, `conn_${bot.id}`, [
      'Del resto,',
      'Infatti,',
      'Basta notare che',
      'Non è un dettaglio da poco:',
      'Guardando bene,',
      'Considera che',
      'D’altra parte,',
      'Il punto è che',
      ...EXTRA_CONNECTORS,
    ]);
    if (!connector) {
      parts.push(ensureEnd(capitalizeFirst(evidence)));
    } else {
      parts.push(`${connector} ${ensureEnd(evidence)}`);
    }
  }

  // Keep whispers and chat messages punchy (1–3 sentences, never walls of text on mobile)
  if (closing && parts.join(' ').length < 220) {
    parts.push(closing);
  }

  return adaptBotSelfGender(parts.join(' '), bot);
}

/**
 * Ensures female NPCs (Beatrice, Sofia, Giulia, Elena, Chiara, etc.) speak in feminine 1st-person Italian.
 */
function adaptBotSelfGender(text: string, bot: Player): string {
  if (getPronouns(bot.name).subj !== 'lei') return text;
  const preserveCase = (m: string, femLower: string) =>
    m[0] === m[0].toUpperCase() ? femLower.charAt(0).toUpperCase() + femLower.slice(1) : femLower;

  return text
    .replace(/\bSono rimasto\b/g, 'Sono rimasta')
    .replace(/\bsono rimasto\b/g, 'sono rimasta')
    .replace(/\bnon sono l[’']unico\b/gi, (m) => preserveCase(m, 'non sono l’unica'))
    .replace(/\bDa osservatore esterno\b/g, 'Da osservatrice esterna')
    .replace(/\bda osservatore esterno\b/g, 'da osservatrice esterna')
    .replace(/\bResto convinto\b/g, 'Resto convinta')
    .replace(/\bresto convinto\b/g, 'resto convinta')
    .replace(/\bti seguo convinto\b/gi, 'ti seguo convinta')
    .replace(/\bio sono pronto\b/gi, (m) => preserveCase(m, 'io sono pronta'))
    .replace(/\bsono pronto\b/gi, (m) => preserveCase(m, 'sono pronta'))
    .replace(/\bsono sollevato\b/gi, (m) => preserveCase(m, 'sono sollevata'))
    .replace(/\bsono disposto\b/gi, (m) => preserveCase(m, 'sono disposta'))
    .replace(/\bmi sento tranquillo\b/gi, (m) => preserveCase(m, 'mi sento tranquilla'))
    .replace(/\bsarò sincero\b/gi, (m) => preserveCase(m, 'sarò sincera'))
    .replace(/\bnon mi sento affatto sicuro\b/gi, (m) => preserveCase(m, 'non mi sento affatto sicura'))
    .replace(/\bsarò diretto\b/gi, (m) => preserveCase(m, 'sarò diretta'))
    .replace(/\bio sono pulito\b/gi, (m) => preserveCase(m, 'io sono pulita'))
    .replace(/\bsono pulito\b/gi, (m) => preserveCase(m, 'sono pulita'))
    .replace(/\bsono aperto\b/gi, (m) => preserveCase(m, 'sono aperta'))
    .replace(/\bsono arrivato\b/gi, (m) => preserveCase(m, 'sono arrivata'))
    .replace(/\bmi trovi allineato\b/gi, (m) => preserveCase(m, 'mi trovi allineata'))
    .replace(/\bpiù coperto\b/gi, 'più coperta')
    .replace(/\bsono un vero Leale\b/gi, (m) => preserveCase(m, 'sono una vera Leale'))
    .replace(/\bsono un Leale\b/gi, (m) => preserveCase(m, 'sono una Leale'))
    .replace(/\bsono davvero contento\b/gi, (m) => preserveCase(m, 'sono davvero contenta'))
    .replace(/\bsono contento\b/gi, (m) => preserveCase(m, 'sono contenta'))
    .replace(/\bsono davvero grato\b/gi, (m) => preserveCase(m, 'sono davvero grata'))
    .replace(/\bsono grato\b/gi, (m) => preserveCase(m, 'sono grata'))
    .replace(/\bsono cauto\b/gi, (m) => preserveCase(m, 'sono cauta'))
    .replace(/\bsono ancora spaccato\b/gi, (m) => preserveCase(m, 'sono ancora spaccata'))
    .replace(/\bsono stato\b/gi, (m) => preserveCase(m, 'sono stata'))
    .replace(/\bmi sono perso\b/gi, (m) => preserveCase(m, 'mi sono persa'))
    .replace(/\bresto quieto\b/gi, (m) => preserveCase(m, 'resto quieta'))
    .replace(/\bresto fermo\b/gi, (m) => preserveCase(m, 'resto ferma'))
    .replace(/\bresto sereno\b/gi, (m) => preserveCase(m, 'resto serena'))
    .replace(/\bnon sono affatto sereno\b/gi, (m) => preserveCase(m, 'non sono affatto serena'))
    .replace(/\bresto pronto\b/gi, (m) => preserveCase(m, 'resto pronta'))
    .replace(/\bpreferisco essere schietto\b/gi, (m) => preserveCase(m, 'preferisco essere schietta'))
    .replace(/\bci tengo a essere giusto\b/gi, (m) => preserveCase(m, 'ci tengo a essere giusta'))
    .replace(/\bsono d[’']accordissimo\b/gi, (m) => preserveCase(m, 'sono d’accordissima'))
    .replace(/\bmi trovi d[’']accordissimo\b/gi, (m) => preserveCase(m, 'mi trovi d’accordissima'))
    .replace(/\bstare zitto\b/gi, 'stare zitta')
    .replace(/\bnon resto zitto\b/gi, (m) => preserveCase(m, 'non resto zitta'))
    .replace(/\bvado dritto\b/gi, (m) => preserveCase(m, 'vado dritta'))
    .replace(/\bsono davvero uno dei buoni\b/gi, (m) => preserveCase(m, 'sono davvero una dei buoni'))
    .replace(/\bdi stare fermo\b/gi, 'di stare ferma')
    .replace(/\bnon resto fermo\b/gi, (m) => preserveCase(m, 'non resto ferma'))
    .replace(/\barrivo vivo\b/gi, (m) => preserveCase(m, 'arrivo viva'))
    .replace(/\barrivare vivo\b/gi, 'arrivare viva')
    .replace(/\bmuovermi compatto\b/gi, 'muovermi compatta')
    .replace(/\bse sono un Traditore\b/gi, (m) => preserveCase(m, 'se sono una Traditrice'))
    .replace(/\bti sono vicino\b/gi, (m) => preserveCase(m, 'ti sono vicina'))
    .replace(/\bfare il capro espiatorio\b/gi, 'fare da capro espiatorio');
}

/**
 * Generates varied opening Round Table statements for a bot (zero canned repetition across turns).
 */
export function composeBotOpeningStatement(
  state: RoomGameState,
  bot: Player,
  target: Player,
  mode: 'ACCUSE' | 'DEFEND'
): string {
  const archId: NpcArchetypeId = bot.archetype ?? 'ANALYST';
  const groupOpeners: Record<NpcArchetypeId, readonly string[]> = {
    ANALYST: [
      'Prima di votare, guardiamo i dati del turno {round}:',
      'Ho appena incrociato i movimenti del gruppo:',
      'Mettiamo ordine tra le ipotesi sul tavolo:',
      'Ragionando con metodo sulla giornata appena trascorsa,',
      'Se analizziamo lo storico delle ultime mosse,',
      'Dal mio dossier emerge un segnale molto chiaro:',
      'Eliminando le impressioni a caldo e guardando i fatti,',
      'C’è una coerenza statistica che non possiamo ignorare:',
    ],
    MANIPULATOR: [
      'Mi stupisce che nessuno stia ancora dicendo l’ovvio:',
      'Guardate chi sta guidando la narrazione senza mai esporsi:',
      'Voglio mettere sul tavolo una lettura scomoda ma necessaria:',
      'Attenzione a non cadere nella trappola preparata stamattina:',
      'Mentre discutiamo di dettagli minori, succede questo:',
      'Fidatevi di una lettura fredda del tavolo:',
      'C’è una regia precisa dietro la confusione di oggi:',
      'Chi tace al momento giusto spesso ha molto da guadagnare:',
    ],
    INSTINCTIVE: [
      'Io non riesco più a tenermelo dentro:',
      'Diciamoci le cose in faccia senza diplomazia:',
      'A pelle questa Tavola Rotonda mi sta mandando un segnale fortissimo:',
      'Basta girarci intorno: parliamo chiaro!',
      'Non servono mille calcoli per accorgersi di una cosa:',
      'Lo dico subito così vediamo chi trema:',
      'Io vado dritto al sodo prima di sprecare il voto:',
      'Sentitemi bene, perché oggi non resto fermo a guardare:',
    ],
    FOLLOWER: [
      'Sto cercando di capire la direzione più sensata del gruppo:',
      'Ho ascoltato tutto finora e voglio condividere il mio dubbio:',
      'Non vorrei sbagliare voto stasera, per questo lo dico subito:',
      'Guardando gli umori del tavolo, una cosa mi colpisce:',
      'Preferisco confrontarmi apertamente prima di decidere:',
      'Cerco una pista solida su cui possiamo convergere in molti:',
      'Tra tutto quello che è successo nel giorno {round},',
      'Spero di leggere bene la situazione, ma',
    ],
    OBSERVER: [
      'Ho osservato in silenzio ogni dettaglio fin dalla colazione:',
      'Chi resta ai margini della discussione nota cose interessanti:',
      'Non intervengo spesso, ma oggi c’è un segnale troppo evidente:',
      'Ho tenuto nota dei cambi di tono avvenuti tra la prova e ora:',
      'Un piccolo dettaglio di oggi mi ha fatto accendere un campanello:',
      'Ascoltando bene chi accusa e chi si defila,',
      'Nel mio taccuino c’è un pattern che torna dal turno scorso:',
      'Mentre tutti guardano da una parte, io ho osservato altro:',
    ],
    PROTECTOR: [
      'Prima di iniziare il processo, ricordiamoci di difendere i Leali:',
      'Non possiamo permetterci un altro passo falso stasera:',
      'Pensiamo al bene del gruppo e del montepremi:',
      'Cerchiamo di essere giusti ma fermi davanti alla lavagna:',
      'Dobbiamo separare chi aiuta il Castello da chi semina zizzania:',
      'Mi espongo volentieri se serve a proteggere il gruppo:',
      'Non seguiamo la paura, ma nemmeno chiudiamo gli occhi:',
      'Oggi serve responsabilità da parte di tutti i Leali:',
    ],
  };

  const charVoice = getCharacterVoice(bot.name);
  const useCharOpening =
    Boolean(charVoice) &&
    deterministicHash(state.seed + state.rngStep * 23, `rt_char_${bot.id}`) % 10 < 8;

  const allGroupOpeners = [
    ...groupOpeners[archId],
    ...EXTRA_GROUP_OPENERS[archId],
  ];
  const rawOpenersPool =
    useCharOpening && charVoice && charVoice.openers.length > 0
      ? charVoice.openers.filter((o) => !o.includes('{speaker}'))
      : allGroupOpeners;
  const candidateOpeners = rawOpenersPool.length > 0 ? rawOpenersPool : allGroupOpeners;
  const validGroupOpeners =
    state.round <= 1
      ? candidateOpeners.filter((o) => !o.includes('turno scorso') && !o.includes('colazione') && !o.includes('ieri'))
      : candidateOpeners;
  const opener = pickFreshClause(
    state,
    `rt_open_${useCharOpening ? 'char' : archId}_${bot.id}`,
    validGroupOpeners.length > 0 ? validGroupOpeners : candidateOpeners
  ).replaceAll('{round}', String(state.round));
  const scenario: NpcDialogueScenario = mode === 'ACCUSE' ? 'ACCUSE_TARGET' : 'DEFEND_TARGET';
  const aliveCount = state.players.filter((pl) => pl.alive).length;
  const revealedTraitors = state.players.filter(
    (pl) => !pl.alive && pl.roleRevealedPublicly && pl.role === 'TRAITOR'
  ).length;
  const charStances = charVoice?.stances[scenario];
  const stancePool =
    useCharOpening && charStances && charStances.length > 0
      ? charStances
      : [...CORE_STANCES[scenario], ...(EXTRA_CORE_STANCES[scenario] ?? [])];
  const stance = interpolate(
    pickFreshClause(state, `rt_stance_${useCharOpening ? 'char_' : ''}${scenario}_${bot.id}`, stancePool),
    {
      speaker: 'tutti',
      target: target.name,
      round: state.round,
      aliveCount,
      revealedTraitors,
      pot: state.prizePot.toLocaleString('it-IT'),
    }
  );
  const evidence = buildRealEvidenceClause(
    state,
    bot,
    target,
    mode === 'ACCUSE' ? 'SUSPICIOUS' : 'TRUSTWORTHY'
  );
  const closingToneKey = mode === 'ACCUSE' ? 'PUSH_VOTE' : 'DEFEND_CALM';
  const closingPool =
    useCharOpening && charVoice && charVoice.closings.length > 0
      ? charVoice.closings.filter((c) => !c.includes('{speaker}'))
      : [...CLOSING_HOOKS[closingToneKey], ...EXTRA_CLOSING_HOOKS[closingToneKey]];
  const closing = pickFreshClause(
    state,
    `rt_close_${useCharOpening ? 'char_' : ''}${mode}_${bot.id}`,
    closingPool.length > 0
      ? closingPool
      : [...CLOSING_HOOKS[closingToneKey], ...EXTRA_CLOSING_HOOKS[closingToneKey]]
  );

  const openerEndsSentence = /[.?!]$/.test(opener);
  const openerClean =
    opener.endsWith(':') && stance.includes(':')
      ? `${opener.slice(0, -1)}.`
      : opener;
  const stanceText = openerEndsSentence || openerClean.endsWith('.') ? capitalizeFirst(stance) : stance;
  const ensureEnd = (s: string) => (/[.?!…]$/.test(s) ? s : `${s}.`);

  return adaptBotSelfGender(
    `${openerClean} ${ensureEnd(stanceText)} ${ensureEnd(capitalizeFirst(evidence))} ${closing}`,
    bot
  );
}

/**
 * Generates varied spontaneous private hallway whispers initiated by bots.
 */
export function composeSpontaneousWhisper(
  state: RoomGameState,
  bot: Player,
  receiver: Player,
  suspect: Player | undefined
): string {
  const isBothTraitors = bot.role === 'TRAITOR' && receiver.role === 'TRAITOR';
  if (isBothTraitors) {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: receiver.name,
      scenario: 'TRAITOR_SUGGEST_KILL',
      target: suspect,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'TRAITOR_PLAN',
      isWhisper: true,
    });
  }

  const traits = ARCHETYPES[bot.archetype ?? 'ANALYST'];
  if (traits.id === 'PROTECTOR' && (state.relationalDb.trust[bot.id]?.[receiver.id] ?? 0) >= 12) {
    return composeNpcUtterance({
      state,
      bot,
      speakerName: receiver.name,
      scenario: 'ALLIANCE_ACCEPT',
      target: suspect,
      evidencePolarity: 'NEUTRAL',
      closingTone: 'WHISPER_SECRET',
      isWhisper: true,
    });
  }

  return composeNpcUtterance({
    state,
    bot,
    speakerName: receiver.name,
    scenario: 'ACCUSE_TARGET',
    target: suspect,
    evidencePolarity: 'SUSPICIOUS',
    closingTone: 'WHISPER_SECRET',
    isWhisper: true,
  });
}

// ============================================================================
// GAME MASTER PROCEDURAL COMBINATORIAL NARRATOR (>25,000+ atmospheric lines)
// ============================================================================
export type GmNarrationEvent =
  | {type: 'MISSION_OPEN'; eventNote: string}
  | {type: 'MISSION_RESULT'; potDelta: number; sabotagers: number; shieldText: string}
  | {type: 'ROUND_TABLE_OPEN'}
  | {type: 'BANISHMENT_OPEN'; runoffNames?: string}
  | {type: 'BANISHMENT_TIE'; names: string; votes: number; isRunoff: boolean}
  | {type: 'BANISHMENT_REVEAL'; name: string; votes: number; revealedRole: 'TRAITOR' | 'FAITHFUL' | 'HIDDEN'}
  | {type: 'NIGHT_OPEN'}
  | {type: 'BREAKFAST_MURDER'; victimName: string}
  | {type: 'BREAKFAST_SHIELD'}
  | {type: 'BREAKFAST_RECRUIT'}
  | {type: 'FIRE_OF_TRUTH_OPEN'; aliveCount: number};

const GM_ATMOSPHERE = [
  'La nebbia delle Highlands avvolge le torri di pietra mentre',
  'Le torce del salone gettano ombre lunghe sui muri mentre',
  'Un silenzio carico di sospetto cala tra gli archi del Castello mentre',
  'Il vento batte contro le vetrate gotiche mentre',
  'Sotto lo sguardo severo dei ritratti antichi,',
  'I rintocchi dell’orologio della torre risuonano nei corridoi mentre',
  'La tensione tra gli ospiti si taglia col coltello mentre',
  'Ogni sguardo cerca una crepa nel volto altrui mentre',
  'Tra le mura antiche del maniero si avverte il peso delle scelte mentre',
  'Le candele tremolano sul lungo tavolo di quercia mentre',
  'Nessun sorriso sembra più davvero sincero mentre',
  'Un brivido di diffidenza attraversa il salone principale mentre',
];

const GM_MISSION_STAKES = [
  'si apre la Prova del Tesoro del Giorno {round}: decidete in segreto se far crescere il bottino, cercare lo Scudo o sabotare dall’interno.',
  'ha inizio la sfida del Giorno {round}: ogni ospite sceglie sul proprio schermo tra lealtà al montepremi, ricerca dello Scudo o depistaggio.',
  'il Castello mette alla prova la vostra coesione nel Giorno {round}: contribuire al tesoro, blindarsi con lo Scudo o seminare sabotaggio?',
  'scatta l’ora della Prova del Giorno {round}: il montepremi attende chi lavora per il gruppo, ma l’ombra del sabotaggio è sempre in agguato.',
  'siete chiamati alla Prova del Tesoro del Giorno {round}: le scelte restano rigorosamente segrete fino al conteggio finale.',
  'inizia la Prova tattica del Giorno {round}: collaborare per il bottino, inseguire la protezione dello Scudo o tradire nell’ombra?',
  'la campana richiama tutti alla Prova del Giorno {round}: ogni decisione privata lascerà tracce nella fiducia del gruppo.',
  'si aprono le manovre del Giorno {round}: tesoro comune, Scudo segreto o sabotaggio calcolato — la scelta è solo vostra.',
];

const GM_ROUND_TABLE_OPEN = [
  'Le sedie attorno alla Tavola Rotonda scricchiolano: è tempo di confrontarsi, lanciare accuse e difendere la propria innocenza prima del voto.',
  'La Tavola Rotonda è aperta. Osservate chi parla troppo, chi si nasconde e chi cambia pista all’improvviso.',
  'Il dibattito ha inizio nel salone: ogni parola detta ora può saldare un’alleanza o firmare un esilio.',
  'Siete tutti faccia a faccia alla Tavola Rotonda. Usate chat pubblica e sussurri segreti per smascherare chi trama nella Torre.',
  'Le maschere sono chiamate alla prova della Tavola Rotonda: mettete sul tavolo indizi, sospetti e alleanze.',
  'Si accende il confronto del Giorno {round}: chi difenderete e su chi farete convergere le lavagne?',
  'È il momento della verità parziale alla Tavola Rotonda: ascoltate con attenzione ogni risposta prima di decidere il vostro voto.',
  'La sala si fa silenziosa per il primo intervento: il destino dell’esilio di oggi si decide in questi minuti.',
];

const GM_NIGHT_OPEN = [
  'le porte delle camere si chiudono a chiave. Nella Torre i Traditori tramano la prossima mossa, mentre i Leali aggiornano il proprio dossier segreto.',
  'cala il buio sul Castello. I Traditori si riuniscono in segreto nella Torre per scegliere il bersaglio; i Leali registrano i propri sospetti in privato.',
  'la notte avvolge il maniero. Nella Torre prende forma il piano dei Traditori, mentre nelle stanze i Leali affinano la strategia per l’alba.',
  'tutti si ritirano dai corridoi. I Traditori decidono in segreto chi colpire o reclutare, mentre i Leali mettono al sicuro le loro deduzioni.',
  'si spengono le luci nel salone. È l’ora della Torre dei Traditori: ogni giocatore completa in segreto la propria azione notturna sul telefono.',
  'il Castello entra nel silenzio della Notte {round}. Tra omicidi mirati, possibili reclutamenti e dossier privati, nessuno dorme davvero tranquillo.',
  'le ombre prendono il sopravvento sui corridoi. I Traditori incidono in segreto la loro sentenza nella Torre; i Leali fissano il sospettato numero uno.',
  'scende la Notte {round} sulle Highlands. Sul proprio schermo, ciascuno compie in segreto la mossa che cambierà la colazione di domani.',
];

const GM_BREAKFAST_MURDER = [
  'La porta della sala colazione si apre un’ultima volta, ma una sedia resta drammaticamente vuota: {name} è {stato} {eliminato} dai Traditori nella notte.',
  'Silenzio gelato a colazione: tutti si voltano verso la porta, ma {name} non varcherà più la soglia. I Traditori hanno colpito nel buio.',
  'Sulla sedia vuota giace solo la busta sigillata della Torre: {name} ha lasciato il Castello durante la notte. Era {eLeale}.',
  'All’alba il verdetto della Torre è spietato: {name} non si presenta a colazione. {altroLeale} cade sotto i colpi nascosti dei Traditori.',
  'Gli sguardi si incrociano tesi davanti al posto vacante: {name} è la vittima scelta dai Traditori stanotte.',
  'Il respiro si ferma quando la porta si richiude definitivamente: manca {name}. I Traditori hanno eliminato un ostacolo scomodo.',
  'Colpo pesante per il gruppo al risveglio: {name} è {stato} {colpito} nella notte e lascia il Castello prima della nuova prova.',
  'La mattina del Giorno {round} inizia con un’assenza che pesa: {name} è {stato} {fatto} fuori dai Traditori. Chi aveva interesse a zittir{loSuffix}?',
];

const GM_BREAKFAST_SHIELD = [
  'Colpo di scena a colazione: varcano tutti la soglia! Lo Scudo segreto ha respinto l’agguato notturno della Torre.',
  'I Traditori hanno bussato alla porta sbagliata nel cuore della notte: lo Scudo ha retto e nessun ospite è caduto all’alba!',
  'Stupore visibile tra i presenti: tutte le sedie sono occupate! Una protezione segreta ha vanificato l’omicidio notturno.',
  'Nessuna busta nera sul tavolo stamattina: lo Scudo ha salvato il bersaglio dei Traditori, lasciando la Torre a mani vuote.',
  'Il piano notturno dei Traditori si infrange contro lo Scudo! Tutti vivi a colazione, e la tensione sale alle stelle.',
  'Alba trionfale per i Leali: lo Scudo segreto ha bloccato il colpo della Torre. Nessuna vittima questa notte!',
];

const GM_BREAKFAST_RECRUIT = [
  'Tutti gli ospiti si siedono a colazione sani e salvi… ma l’aria è pesante: nessun sangue stanotte significa che la Torre potrebbe aver reclutato un nuovo Traditore.',
  'Ogni sedia è occupata all’alba, eppure nessuno esulta davvero: senza una vittima, aleggia il sospetto concreto di un patto segreto nella Torre.',
  'Colazione al completo nel Castello: nessuna eliminazione notturna, ma qualcuno potrebbe aver cambiato bandiera nel cuore della notte.',
  'Nessuno manca all’appello stamattina, ma gli sguardi sono più freddi che mai: i Traditori potrebbero aver appena accolto un nuovo complice.',
  'Silenzio carico di sospetto davanti alle tazze: tutti presenti, nessuna vittima… e il forte timore che un Leale sia stato sedotto dalla Torre.',
  'Un’alba senza caduti al Castello raramente è un regalo: qualcuno seduto a questo tavolo potrebbe aver appena giurato fedeltà ai Traditori.',
];

const GM_BANISH_TRAITOR = [
  'Un boato di sollievo scuote il salone: {name} era davvero {eTraditoreCap}! Colpo magistrale dei Leali.',
  'La maschera cade definitivamente: {name} confessa di essere {eTraditoreCap}! La Torre perde un pilastro fondamentale.',
  'Scelta chirurgica alla Tavola Rotonda: {name} era {eTraditoreCap}. I Leali riconquistano terreno prezioso.',
  'Il verdetto della lavagna colpisce nel segno: {name} apparteneva alla Torre dei Traditori! Grande vittoria tattica per i Leali.',
  'Con un ultimo sorriso gelido, {name} rivela la sua vera natura: {traditoreCap}! Un pericolo in meno tra le mura del Castello.',
  'Giustizia fatta alla Tavola Rotonda: {name} era {eTraditoreCap}! Controllate bene chi ha provato a difender{loSuffix} poco fa.',
];

const GM_BANISH_FAITHFUL = [
  'Gelo improvviso nel salone: {name} rivela di essere {eLealeCap}. I Traditori hanno appena superato indenni un’altra Tavola Rotonda.',
  'Un errore che brucia: {name} era {eLealeCap} {sincero}. Tra gli applausi spenti, i veri Traditori sorridono nell’ombra.',
  'Amara scoperta davanti alle lavagne: {name} lascia il Castello da LEALE. La caccia ai sabotatori si fa ancora più dura.',
  'Il gruppo ha colpito uno dei propri: {name} era {eLealeCap}! Domani dovrete rileggere bene chi ha guidato questo voto.',
  'Sospiri di rimpianto attorno al tavolo: {name} era {eLealeCap} fino in fondo. I Traditori ringraziano per l’assist involontario.',
  'Verdetto impietoso: {name} esce dal gioco da LEALE. Le ombre della Torre restano ancora tutte intatte.',
];

const GM_BANISH_HIDDEN = [
  'Come previsto dalle regole del finale, {name} lascia la Tavola Rotonda senza svelare il proprio ruolo: il segreto resta sigillato fino al Fuoco della Verità.',
  'Nessuna confessione sull’uscio: {name} esce nell’incertezza totale. Traditore o Leale? Lo scoprirete solo alla fine.',
  'L’identità di {name} resta celata dietro il sigillo finale: dovrete fidarvi solo del vostro istinto fino all’ultimo voto.',
  '{name} abbandona il salone in silenzio, portando con sé la propria verità. L’incertezza ora domina il tavolo.',
];

export interface StoryArcDefinition {
  id: string;
  title: string;
  subtitle: string;
  locationLabel: string;
  openingHook: string;
  atmospheres: readonly string[];
  missionTitles: readonly string[];
}

export const STORY_ARCS: readonly StoryArcDefinition[] = [
  {
    id: 'HIGHLAND_FOG',
    title: 'Le Nebbie di Dunmore',
    subtitle: 'Un maniero scozzese isolato dalla tempesta, tra ponti sospesi e cripte antiche.',
    locationLabel: 'Castello di Dunmore',
    openingHook:
      'La tempesta taglia ogni ponte verso la valle: il Castello di Dunmore resta isolato finché la verità non emergerà dal fuoco.',
    atmospheres: [
      'La nebbia delle Highlands avvolge le torri di pietra mentre',
      'Il vento del nord sferza le vetrate gotiche di Dunmore mentre',
      'Le torce del salone di pietra gettano ombre lunghe sui muri mentre',
      'Il rombo del tuono oltre la brughiera fa tremare i calici mentre',
    ],
    missionTitles: [
      'Il Ponte sulla Brughiera',
      'La Cripta dei Clan',
      'Le Campane della Scogliera',
      'Il Forziere del Mastio',
      'La Lanterna del Faro',
    ],
  },
  {
    id: 'CRIMSON_BANQUET',
    title: 'Il Banchetto Scarlatto',
    subtitle: 'Un ricevimento aristocratico a porte chiuse, tra calici d’oro, arazzi e passaggi segreti.',
    locationLabel: 'Salone Scarlatto',
    openingHook:
      'I grandi portoni del Salone Scarlatto si sigillano dietro gli invitati: sotto gli arazzi di velluto, l’ospitalità nasconde il tradimento.',
    atmospheres: [
      'I candelabri d’argento tremolano sopra le tovaglie di velluto cremisi mentre',
      'Tra gli arazzi dorati e le porte segrete della cantina cala un silenzio teso mentre',
      'Il tintinnio dei cristalli nel Salone Scarlatto si spegne di colpo mentre',
      'Nessun brindisi sembra più davvero sincero sotto i lampadari della festa mentre',
    ],
    missionTitles: [
      'Le Cantine del Velluto',
      'Il Calice del Marchese',
      'Il Corridoio degli Arazzi',
      'La Dispensa Sigillata',
      'Il Valzer delle Ombre',
    ],
  },
  {
    id: 'CLOCKWORK_TOWER',
    title: 'La Torre degli Orologi',
    subtitle: 'Un osservatorio meccanico dove ingranaggi, meridiane e diari cifrati scandiscono il destino.',
    locationLabel: 'Torre degli Ingranaggi',
    openingHook:
      'Il grande pendolo della Torre riprende a battere: ogni ora scandita dagli ingranaggi avvicina la resa dei conti finale.',
    atmospheres: [
      'I rintocchi metallici dell’orologio astronomico risuonano nei corridoi mentre',
      'Gli ingranaggi di ottone scricchiolano dietro le pareti della biblioteca mentre',
      'La luce della luna filtra attraverso la cupola dell’osservatorio mentre',
      'Ogni ticchettio del pendolo pesa come una sentenza nel salone mentre',
    ],
    missionTitles: [
      'Il Quadrante d’Ottone',
      'La Cupola delle Stelle',
      'Il Contrappeso del Pendolo',
      'L’Officina dei Cifrari',
      'La Meridiana Spezzata',
    ],
  },
  {
    id: 'FROZEN_LOCH',
    title: 'Il Lago Ghiacciato',
    subtitle: 'Una fortezza invernale affacciata sul ghiaccio: impronte nella neve e traghetti bloccati.',
    locationLabel: 'Forte del Lago Nero',
    openingHook:
      'Il ghiaccio ha imprigionato l’ultimo traghetto sul Lago Nero: nella neve fresca ogni passo lasciato di notte può tradire chi l’ha mosso.',
    atmospheres: [
      'La neve cade fitta contro le finestre del Forte del Lago Nero mentre',
      'Il crepitio del camino contrasta con il gelo che avvolge la banchina mentre',
      'Sulla superficie ghiacciata del lago si riflettono solo le luci della torre mentre',
      'Un brivido di gelo e diffidenza attraversa il rifugio isolato mentre',
    ],
    missionTitles: [
      'La Banchina Ghiacciata',
      'Le Impronte nel Cortile',
      'Il Magazzino delle Slitte',
      'Il Camino della Guardia',
      'La Campana della Nebbia',
    ],
  },
  {
    id: 'VENETIAN_MANOR',
    title: 'La Villa delle Maschere',
    subtitle: 'Un palazzo sulla laguna illuminato da lanterne, corridoi di specchi e biglietti cifrati.',
    locationLabel: 'Villa degli Specchi',
    openingHook:
      'Le lanterne della laguna si spengono una a una attorno a Villa degli Specchi: dietro ogni sorriso cortese si cela una doppia identità.',
    atmospheres: [
      'Il riflesso dell’acqua danza sulle pareti della Galleria degli Specchi mentre',
      'Le lanterne della laguna oscillano nella brezza notturna mentre',
      'Dietro le maschere di porcellana e i broccati del salone cresce il sospetto mentre',
      'L’eco dei passi sul marmo lucido tradisce l’inquietudine degli ospiti mentre',
    ],
    missionTitles: [
      'Il Molo delle Lanterne',
      'La Galleria degli Specchi',
      'Il Teatro Privato',
      'Lo Scrigno del Doge',
      'La Loggia dei Sussurri',
    ],
  },
  {
    id: 'ABBOT_ARCHIVE',
    title: 'L’Archivio delle Ombre',
    subtitle: 'Un’antica fortezza-biblioteca di pergamene sigillate, chiostri sonori e segreti sepolti.',
    locationLabel: 'Archivio della Rocca',
    openingHook:
      'Le chiavi dell’Archivio della Rocca sono state consegnate agli ospiti: tra scaffali secolari e chiostri echeggianti, nessuno è al sicuro.',
    atmospheres: [
      'Le candele illuminano le alte scaffalature dell’Archivio della Rocca mentre',
      'L’eco del chiostro di pietra amplifica ogni sospiro sospetto mentre',
      'La polvere delle pergamene antiche danza nella luce fioca del salone mentre',
      'Sotto lo sguardo severo dei busti di marmo la tensione si taglia col coltello mentre',
    ],
    missionTitles: [
      'Lo Scriptorium Sigillato',
      'Il Chiostro dell’Eco',
      'La Volta dei Manoscritti',
      'La Bilancia dell’Archivista',
      'Il Sigillo di Ceralacca',
    ],
  },
];

export function selectStoryArc(seed: number): StoryArcDefinition {
  const idx = Math.abs(seed) % STORY_ARCS.length;
  return STORY_ARCS[idx];
}

export function getThemedMissionTitle(state: RoomGameState): string {
  const arc = STORY_ARCS.find((a) => a.id === state.storyArc?.id) ?? STORY_ARCS[0];
  const idx = (Math.max(1, state.round) - 1 + (state.seed % arc.missionTitles.length)) % arc.missionTitles.length;
  return arc.missionTitles[idx];
}

export function composeGmNarrative(
  state: RoomGameState,
  event: GmNarrationEvent
): {chronicle: string; chat: string} {
  const arc = STORY_ARCS.find((a) => a.id === state.storyArc?.id);
  const atmoPool = arc
    ? [...arc.atmospheres, ...GM_ATMOSPHERE, ...EXTRA_GM_NARRATIVES.ATMOSPHERE]
    : [...GM_ATMOSPHERE, ...EXTRA_GM_NARRATIVES.ATMOSPHERE];
  const atmo = pickFreshClause(state, `gm_atmo_${event.type}`, atmoPool);
  const round = state.round;

  switch (event.type) {
    case 'MISSION_OPEN': {
      const missionTitle = getThemedMissionTitle(state);
      const stake = pickFreshClause(state, 'gm_miss_open', [
        ...GM_MISSION_STAKES,
        ...EXTRA_GM_NARRATIVES.MISSION_STAKES,
      ]).replaceAll('{round}', String(round));
      return {
        chronicle: `${atmo} ${stake}${event.eventNote}`,
        chat: `Giorno ${round} — "${missionTitle}": ${capitalizeFirst(stake)}`,
      };
    }
    case 'MISSION_RESULT': {
      const potStr = `+€${event.potDelta.toLocaleString('it-IT')}`;
      const sabLine =
        event.sabotagers > 0
          ? pickFreshClause(state, 'gm_sab_yes', [
              event.sabotagers === 1
                ? 'Rilevata 1 manovra di sabotaggio che ha frenato il bottino.'
                : `Rilevate ${event.sabotagers} manovre di sabotaggio che hanno frenato il bottino.`,
              event.sabotagers === 1
                ? 'Qualcuno ha remato contro: 1 sabotaggio ha eroso il montepremi della prova.'
                : `Qualcuno ha remato contro: ${event.sabotagers} sabotaggi hanno eroso il montepremi della prova.`,
              event.sabotagers === 1
                ? 'Impronta di tradimento nella prova: 1 sabotaggio confermato sul conteggio finale.'
                : `Impronte di tradimento nella prova: ${event.sabotagers} sabotaggi confermati sul conteggio finale.`,
              event.sabotagers === 1
                ? 'La prova lascia un’ombra pesante: 1 azione di sabotaggio ha ridotto l’incasso.'
                : `La prova lascia ombre pesanti: ben ${event.sabotagers} azioni di sabotaggio hanno ridotto l’incasso.`,
            ])
          : pickFreshClause(state, 'gm_sab_no', [
              'Nessun sabotaggio rilevato: il gruppo ha lavorato compatto.',
              'Prova pulita senza alcun sabotaggio rilevato sul montepremi.',
              'Almeno durante la sfida nessuno ha osato sabotare il tesoro comune.',
              'Zero sabotaggi registrati: i Traditori hanno scelto di mimetizzarsi.',
            ]);
      const full = `La prova del Giorno ${round} aggiunge ${potStr} al tesoro (totale €${state.prizePot.toLocaleString('it-IT')}). ${sabLine}${event.shieldText}`;
      return {chronicle: full, chat: full};
    }
    case 'ROUND_TABLE_OPEN': {
      const line = pickFreshClause(state, 'gm_rt_open', [
        ...GM_ROUND_TABLE_OPEN,
        ...EXTRA_GM_NARRATIVES.ROUND_TABLE_OPEN,
      ]).replaceAll('{round}', String(round));
      return {chronicle: `${atmo} ${line.charAt(0).toLowerCase()}${line.slice(1)}`, chat: line};
    }
    case 'BANISHMENT_OPEN': {
      const line = event.runoffNames
        ? `Ballottaggio decisivo tra ${event.runoffNames}: incidete il verdetto definitivo sulla vostra lavagna.`
        : pickFreshClause(state, 'gm_ban_open', [
            'Le discussioni si fermano: scrivete in segreto sulla vostra lavagna il nome da esiliare.',
            'È l’ora del verdetto: ogni giocatore incide in segreto il nome del proprio sospettato.',
            'Votazione di esilio aperta: la scelta resta invisibile agli altri schermi fino allo spoglio.',
            'Le lavagne sono pronte: decidete in segreto chi deve lasciare la Tavola Rotonda stasera.',
          ]);
      return {chronicle: line, chat: `Votazione aperta. ${line}`};
    }
    case 'BANISHMENT_TIE': {
      const line = event.isRunoff
        ? `Parità assoluta alla Tavola (${event.votes} voti ciascuno) tra ${event.names}. Si apre subito il ballottaggio decisivo!`
        : `La votazione si chiude in perfetta parità tra ${event.names}: nessun esilio in questo turno.`;
      return {chronicle: line, chat: line};
    }
    case 'BANISHMENT_REVEAL': {
      const pool =
        event.revealedRole === 'TRAITOR'
          ? [...GM_BANISH_TRAITOR, ...EXTRA_GM_NARRATIVES.BANISH_TRAITOR]
          : event.revealedRole === 'FAITHFUL'
            ? [...GM_BANISH_FAITHFUL, ...EXTRA_GM_NARRATIVES.BANISH_FAITHFUL]
            : [...GM_BANISH_HIDDEN, ...EXTRA_GM_NARRATIVES.BANISH_HIDDEN];
      const verdict = applyGenderTokens(
        pickFreshClause(state, `gm_ban_${event.revealedRole}`, pool).replaceAll('{name}', event.name),
        event.name
      );
      return {
        chronicle: `${event.name} riceve ${event.votes} voti e lascia la Tavola Rotonda. ${verdict}`,
        chat: `Esilio (${event.votes} voti): ${verdict}`,
      };
    }
    case 'NIGHT_OPEN': {
      const body = pickFreshClause(state, 'gm_night_open', [
        ...GM_NIGHT_OPEN,
        ...EXTRA_GM_NARRATIVES.NIGHT_OPEN,
      ]).replaceAll('{round}', String(round));
      return {
        chronicle: `${atmo} ${body}`,
        chat: `Notte ${round} sul Castello: ogni giocatore completa in segreto la propria scelta sul telefono.`,
      };
    }
    case 'BREAKFAST_MURDER': {
      const line = applyGenderTokens(
        pickFreshClause(state, 'gm_b_murder', [
          ...GM_BREAKFAST_MURDER,
          ...EXTRA_GM_NARRATIVES.BREAKFAST_MURDER,
        ])
          .replaceAll('{name}', event.victimName)
          .replaceAll('{round}', String(round + 1)),
        event.victimName
      );
      return {chronicle: line, chat: line};
    }
    case 'BREAKFAST_SHIELD': {
      const line = pickFreshClause(state, 'gm_b_shield', [
        ...GM_BREAKFAST_SHIELD,
        ...EXTRA_GM_NARRATIVES.BREAKFAST_SHIELD,
      ]);
      return {chronicle: line, chat: line};
    }
    case 'BREAKFAST_RECRUIT': {
      const line = pickFreshClause(state, 'gm_b_recruit', [
        ...GM_BREAKFAST_RECRUIT,
        ...EXTRA_GM_NARRATIVES.BREAKFAST_RECRUIT,
      ]);
      return {chronicle: line, chat: line};
    }
    case 'FIRE_OF_TRUTH_OPEN': {
      const line = pickFreshClause(state, 'gm_fire_open', [
        `Le fiamme del Fuoco della Verità illuminano i ${event.aliveCount} finalisti: chiudere subito la partita o esiliare ancora? Se resta anche un solo Traditore, l’intero montepremi sarà suo.`,
        `Atto finale attorno al braciere con ${event.aliveCount} superstiti: scegliete in segreto se terminare il gioco o continuare gli esili. Basta un Traditore nascosto per rubare tutto il bottino.`,
        `I ${event.aliveCount} finalisti si guardano davanti al Fuoco della Verità: fiducia totale per dividere il tesoro o un ultimo esilio per smascherare l’ombra finale?`,
      ]);
      return {chronicle: `${atmo} ${line.charAt(0).toLowerCase()}${line.slice(1)}`, chat: line};
    }
  }
}
