export interface CharacterAvatarDef {
  id: string;
  label: string;
  gender: 'M' | 'F';
  sheetUrl: string;
  row: 0 | 1 | 2;
  col: 0 | 1 | 2;
  zoom: number;
  xBias?: number;
  yBias?: number;
}

const SHEET_NOBLES = './src/assets/images/portraits_grid_nobles_1796664625143.jpg';
const SHEET_STRATEGISTS = './src/assets/images/portraits_grid_strategists_1796664629922.jpg';
const SHEET_MYSTICS = './src/assets/images/portraits_grid_mystics_1796664630920.jpg';
const SHEET_VETERANS = './src/assets/images/portraits_grid_veterans_1796664635988.jpg';
const SHEET_CHALLENGERS = './src/assets/images/portraits_grid_challengers_1796664636458.jpg';

/**
 * Catalog of 40 photorealistic character portraits.
 * Players can freely choose any icon; NPCs randomly draw from the remaining unselected icons.
 */
export const AVATAR_CATALOG: readonly CharacterAvatarDef[] = [
  // Sheet 1: Nobles (9 portraits)
  {id: 'av_01', label: 'Analista di Corte', gender: 'M', sheetUrl: SHEET_NOBLES, row: 0, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_02', label: 'Nobile d’Argento', gender: 'M', sheetUrl: SHEET_NOBLES, row: 0, col: 1, zoom: 3.45, yBias: -0.01},
  {id: 'av_03', label: 'Dama in Cremisi', gender: 'F', sheetUrl: SHEET_NOBLES, row: 0, col: 2, zoom: 3.45, yBias: -0.01},
  {id: 'av_04', label: 'Osservatrice in Smeraldo', gender: 'F', sheetUrl: SHEET_NOBLES, row: 1, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_05', label: 'Custode Leale', gender: 'F', sheetUrl: SHEET_NOBLES, row: 1, col: 1, zoom: 3.45, yBias: -0.01},
  {id: 'av_06', label: 'Giovane Stratega', gender: 'M', sheetUrl: SHEET_NOBLES, row: 1, col: 2, zoom: 3.45, yBias: -0.01},
  {id: 'av_07', label: 'Ispettrice Forense', gender: 'F', sheetUrl: SHEET_NOBLES, row: 2, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_08', label: 'Contessa delle Perle', gender: 'F', sheetUrl: SHEET_NOBLES, row: 2, col: 1, zoom: 3.45, yBias: -0.01},
  {id: 'av_09', label: 'Veterano del Nord', gender: 'M', sheetUrl: SHEET_NOBLES, row: 2, col: 2, zoom: 3.45, yBias: -0.01},

  // Sheet 2: Strategists (9 portraits — higher zoom & upward bias to frame faces above bottom captions)
  {id: 'av_10', label: 'Scrittore Noir', gender: 'M', sheetUrl: SHEET_STRATEGISTS, row: 0, col: 0, zoom: 4.05, yBias: -0.028},
  {id: 'av_11', label: 'Capitano di Fregata', gender: 'M', sheetUrl: SHEET_STRATEGISTS, row: 0, col: 1, zoom: 4.05, yBias: -0.028},
  {id: 'av_12', label: 'Cronista del Castello', gender: 'F', sheetUrl: SHEET_STRATEGISTS, row: 0, col: 2, zoom: 4.05, yBias: -0.028},
  {id: 'av_13', label: 'Professore di Logica', gender: 'M', sheetUrl: SHEET_STRATEGISTS, row: 1, col: 0, zoom: 4.05, yBias: -0.028},
  {id: 'av_14', label: 'Soprano in Seta Nera', gender: 'F', sheetUrl: SHEET_STRATEGISTS, row: 1, col: 1, zoom: 4.05, yBias: -0.028},
  {id: 'av_15', label: 'Prodigio degli Scacchi', gender: 'M', sheetUrl: SHEET_STRATEGISTS, row: 1, col: 2, zoom: 4.05, yBias: -0.028},
  {id: 'av_16', label: 'Magistrato Severo', gender: 'M', sheetUrl: SHEET_STRATEGISTS, row: 2, col: 0, zoom: 4.05, yBias: -0.028},
  {id: 'av_17', label: 'Pittrice Bohemien', gender: 'F', sheetUrl: SHEET_STRATEGISTS, row: 2, col: 1, zoom: 4.05, yBias: -0.028},
  {id: 'av_18', label: 'Diplomatico d’Ambasciata', gender: 'M', sheetUrl: SHEET_STRATEGISTS, row: 2, col: 2, zoom: 4.05, yBias: -0.028},

  // Sheet 3: Mystics (9 portraits)
  {id: 'av_19', label: 'Antiquario Segreto', gender: 'M', sheetUrl: SHEET_MYSTICS, row: 0, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_20', label: 'Architetta Reale', gender: 'F', sheetUrl: SHEET_MYSTICS, row: 0, col: 1, zoom: 3.45, yBias: -0.01},
  {id: 'av_21', label: 'Esploratore delle Alpi', gender: 'M', sheetUrl: SHEET_MYSTICS, row: 0, col: 2, zoom: 3.45, yBias: -0.01},
  {id: 'av_22', label: 'Étoile in Velluto', gender: 'F', sheetUrl: SHEET_MYSTICS, row: 1, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_23', label: 'Maestro Sommelier', gender: 'M', sheetUrl: SHEET_MYSTICS, row: 1, col: 1, zoom: 3.45, yBias: -0.01},
  {id: 'av_24', label: 'Giornalista d’Inchiesta', gender: 'F', sheetUrl: SHEET_MYSTICS, row: 1, col: 2, zoom: 3.45, yBias: -0.01},
  {id: 'av_25', label: 'Guardia d’Onore', gender: 'M', sheetUrl: SHEET_MYSTICS, row: 2, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_26', label: 'Botanica del Maniero', gender: 'F', sheetUrl: SHEET_MYSTICS, row: 2, col: 1, zoom: 3.45, yBias: -0.01},
  {id: 'av_27', label: 'Orologiaio di Precisione', gender: 'M', sheetUrl: SHEET_MYSTICS, row: 2, col: 2, zoom: 3.45, yBias: -0.01},

  // Sheet 4: Veterans (6 portraits)
  {id: 'av_28', label: 'Matriarca in Broccato', gender: 'F', sheetUrl: SHEET_VETERANS, row: 0, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_29', label: 'Pilota d’Epoca', gender: 'M', sheetUrl: SHEET_VETERANS, row: 0, col: 1, zoom: 3.45, yBias: -0.01},
  {id: 'av_30', label: 'Violinista Notturna', gender: 'F', sheetUrl: SHEET_VETERANS, row: 0, col: 2, zoom: 3.45, yBias: -0.01},
  {id: 'av_31', label: 'Banchiere del Leone', gender: 'M', sheetUrl: SHEET_VETERANS, row: 1, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_32', label: 'Bibliotecaria d’Archivio', gender: 'F', sheetUrl: SHEET_VETERANS, row: 2, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_33', label: 'Tattico Militare', gender: 'M', sheetUrl: SHEET_VETERANS, row: 2, col: 1, zoom: 3.45, yBias: -0.01},
  {id: 'av_34', label: 'Direttrice Editoriale', gender: 'F', sheetUrl: SHEET_VETERANS, row: 2, col: 2, zoom: 3.45, yBias: -0.01},

  // Sheet 5: Challengers (6 portraits -> total 40)
  {id: 'av_35', label: 'Illusionista di Corte', gender: 'M', sheetUrl: SHEET_CHALLENGERS, row: 0, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_36', label: 'Campionessa di Scherma', gender: 'F', sheetUrl: SHEET_CHALLENGERS, row: 0, col: 1, zoom: 3.45, yBias: -0.01},
  {id: 'av_37', label: 'Astronomo della Torre', gender: 'M', sheetUrl: SHEET_CHALLENGERS, row: 0, col: 2, zoom: 3.45, yBias: -0.01},
  {id: 'av_38', label: 'Ereditiera del Rubino', gender: 'F', sheetUrl: SHEET_CHALLENGERS, row: 1, col: 0, zoom: 3.45, yBias: -0.01},
  {id: 'av_39', label: 'Storica del Casato', gender: 'F', sheetUrl: SHEET_CHALLENGERS, row: 1, col: 2, zoom: 3.45, yBias: -0.01},
  {id: 'av_40', label: 'Crittografa Reale', gender: 'F', sheetUrl: SHEET_CHALLENGERS, row: 2, col: 1, zoom: 3.45, yBias: -0.01},
];

const AVATAR_BY_ID = new Map<string, CharacterAvatarDef>(
  AVATAR_CATALOG.map((a) => [a.id, a])
);

export function getAvatarById(id?: string | null): CharacterAvatarDef | undefined {
  if (!id) return undefined;
  return AVATAR_BY_ID.get(id);
}

export function getRandomAvatarId(excludeIds?: Iterable<string>): string {
  const excluded = new Set(excludeIds ?? []);
  const available = AVATAR_CATALOG.filter((a) => !excluded.has(a.id));
  const pool = available.length > 0 ? available : AVATAR_CATALOG;
  return pool[Math.floor(Math.random() * pool.length)].id;
}
