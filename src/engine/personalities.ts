import type {ArchetypeTraits, NpcArchetypeId} from './types.ts';

export const ARCHETYPES: Record<NpcArchetypeId, ArchetypeTraits> = {
  ANALYST: {
    id: 'ANALYST',
    label: 'Analista',
    summary: 'Incrocia i voti passati e i sabotaggi delle prove con fredda logica matematica.',
    analytical: 92,
    aggressiveness: 48,
    loyalty: 62,
    deception: 55,
    paranoia: 42,
    conformity: 28,
  },
  MANIPULATOR: {
    id: 'MANIPULATOR',
    label: 'Manipolatore',
    summary: 'Costruisce alleanze di facciata e devia il sospetto sui bersagli più esposti.',
    analytical: 74,
    aggressiveness: 66,
    loyalty: 24,
    deception: 94,
    paranoia: 58,
    conformity: 46,
  },
  INSTINCTIVE: {
    id: 'INSTINCTIVE',
    label: 'Istintivo',
    summary: 'Reagisce di pancia alle accuse dirette e trascina la tavola in scontri frontali.',
    analytical: 34,
    aggressiveness: 88,
    loyalty: 54,
    deception: 40,
    paranoia: 82,
    conformity: 30,
  },
  FOLLOWER: {
    id: 'FOLLOWER',
    label: 'Gregario',
    summary: 'Osserva il consenso della maggioranza e consolida i voti dei leader.',
    analytical: 44,
    aggressiveness: 25,
    loyalty: 72,
    deception: 38,
    paranoia: 52,
    conformity: 88,
  },
  OBSERVER: {
    id: 'OBSERVER',
    label: 'Osservatore',
    summary: 'Parla poco nei primi turni, memorizza ogni incoerenza e colpisce a sorpresa.',
    analytical: 84,
    aggressiveness: 38,
    loyalty: 58,
    deception: 68,
    paranoia: 64,
    conformity: 35,
  },
  PROTECTOR: {
    id: 'PROTECTOR',
    label: 'Protettore',
    summary: 'Difende gli alleati sotto attacco e diffida di chi accusa senza prove solide.',
    analytical: 60,
    aggressiveness: 40,
    loyalty: 90,
    deception: 32,
    paranoia: 46,
    conformity: 50,
  },
};

export interface BotProfile {
  name: string;
  initials: string;
  accentHex: string;
  archetype: NpcArchetypeId;
}

export const BOT_ROSTER: BotProfile[] = [
  {name: 'Lorenzo', initials: 'LO', accentHex: '#7A93AC', archetype: 'ANALYST'},
  {name: 'Vittorio', initials: 'VI', accentHex: '#B68B5A', archetype: 'MANIPULATOR'},
  {name: 'Giulia', initials: 'GI', accentHex: '#B86B6B', archetype: 'INSTINCTIVE'},
  {name: 'Beatrice', initials: 'BE', accentHex: '#7E9E8C', archetype: 'OBSERVER'},
  {name: 'Sofia', initials: 'SO', accentHex: '#8E84AD', archetype: 'PROTECTOR'},
  {name: 'Matteo', initials: 'MA', accentHex: '#9C8D73', archetype: 'FOLLOWER'},
  {name: 'Elena', initials: 'EL', accentHex: '#6F999B', archetype: 'ANALYST'},
  {name: 'Camilla', initials: 'CA', accentHex: '#A67582', archetype: 'MANIPULATOR'},
  {name: 'Marco', initials: 'MR', accentHex: '#AD7D5E', archetype: 'INSTINCTIVE'},
  {name: 'Davide', initials: 'DA', accentHex: '#788999', archetype: 'OBSERVER'},
  {name: 'Riccardo', initials: 'RI', accentHex: '#6D8F78', archetype: 'PROTECTOR'},
  {name: 'Chiara', initials: 'CH', accentHex: '#9B89A3', archetype: 'FOLLOWER'},
];

export const PLAYER_ACCENTS = [
  '#C9A45C',
  '#7A93AC',
  '#7E9E8C',
  '#B86B6B',
  '#8E84AD',
  '#B68B5A',
  '#6F999B',
  '#A67582',
  '#9C8D73',
  '#788999',
];

export function getInitials(name: string): string {
  const cleaned = name.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'G?';
  const parts = cleaned.split(' ');
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}
