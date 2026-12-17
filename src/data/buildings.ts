import type { FactionId, UnitKind } from './factions';

/** Building definitions. `era` is the first era in which it can be built. */

export type BuildingKind =
  | 'curte'
  | 'livada'
  | 'casa'
  | 'han'
  | 'cazan'
  | 'tabara'
  | 'poligon'
  | 'grajd'
  | 'asediu'
  | 'turn'
  | 'zid'
  | 'poarta'
  | 'pod'
  | 'cherhana'
  | 'gater'
  | 'mina'
  | 'uzina'
  | 'bloc'
  | 'mall'
  | 'biserica'
  | 'monument_0'
  | 'monument_1'
  | 'monument_2'
  | 'monument_3'
  | 'monument_4';

export type BuildingCategory = 'economie' | 'militar' | 'aparare' | 'religie' | 'cultura';

export interface BuildingCategoryDef {
  readonly id: BuildingCategory;
  readonly label: string;
}

export const BUILDING_CATEGORIES: readonly BuildingCategoryDef[] = [
  { id: 'economie', label: 'Economie' },
  { id: 'militar', label: 'Militar' },
  { id: 'aparare', label: 'Apărare' },
  { id: 'religie', label: 'Religie' },
  { id: 'cultura', label: 'Cultură' },
];

export interface BuildingDef {
  readonly kind: BuildingKind;
  readonly name: string;
  readonly category: BuildingCategory;
  /** Footprint is size × size tiles. */
  readonly size: number;
  /** Cost in wood, before the era's prices. */
  readonly costLemn: number;
  /** Optional cost in food/plums, before faction/era modifiers. */
  readonly costPrune?: number;
  /** Optional cost in raw iron, before era modifiers. */
  readonly costFier?: number;
  /** Optional cost in sheet metal, before era modifiers. */
  readonly costTabla?: number;
  /** Builder-ticks of work at 100% build speed. */
  readonly buildTicks: number;
  /** Hit points at 100% (factions scale this). */
  readonly hp: number;
  /** Whether units have to walk around it. */
  readonly blocks: boolean;
  /** What it trains, in button order. */
  readonly trains: readonly UnitKind[];
  /** Index into ERAS: the first era that knows how to build it. */
  readonly era: number;
  /** If set, only this faction knows how to build it. */
  readonly only?: FactionId;
  /** Has to stand next to water. */
  readonly needsWater?: boolean;
  /** Must be placed on Water or Ford tiles, adjacent to passable shore or another bridge. */
  readonly needsWaterOrFord?: boolean;
  /** How many villagers (`taran`) can take shelter inside this defensive building. */
  readonly garrisonCap?: number;
  readonly description: string;
}

export const BUILDINGS: Readonly<Record<BuildingKind, BuildingDef>> = {
  curte: {
    kind: 'curte',
    name: 'Curte',
    category: 'economie',
    size: 3,
    costLemn: 0,
    buildTicks: 0,
    hp: 1200,
    blocks: true,
    trains: ['taran', 'iscoada'],
    era: 0,
    garrisonCap: 6,
    description: 'Aici se aduc lemnele și prunele, de aici vin țăranii și tot aici se pot adăposti șase țărani ca să tragă în dușmani.',
  },
  livada: {
    kind: 'livada',
    name: 'Livadă de pruni',
    category: 'economie',
    size: 2,
    costLemn: 30,
    buildTicks: 60,
    hp: 250,
    blocks: false,
    trains: [],
    era: 0,
    description: 'Țăranii culeg prune. Încap cel mult trei.',
  },
  casa: {
    kind: 'casa',
    name: 'Casă țărănească',
    category: 'economie',
    size: 2,
    costLemn: 30,
    buildTicks: 50,
    hp: 280,
    blocks: true,
    trains: [],
    era: 0,
    description: 'O casă cu prispă și cuptor. Mai încap patru oameni.',
  },
  han: {
    kind: 'han',
    name: 'Han',
    category: 'economie',
    size: 2,
    costLemn: 55,
    buildTicks: 90,
    hp: 420,
    blocks: true,
    trains: [],
    era: 1,
    description: 'Mai încap șase oameni, iar ai tăi își trag sufletul și se vindecă pe lângă el.',
  },
  cazan: {
    kind: 'cazan',
    name: 'Cazan de pălincă',
    category: 'economie',
    size: 2,
    costLemn: 50,
    buildTicks: 100,
    hp: 300,
    blocks: true,
    trains: [],
    era: 0,
    description: 'Face din 5 prune și un lemn o pălincă. Singur, fără grabă.',
  },
  tabara: {
    kind: 'tabara',
    name: 'Tabără de oaste',
    category: 'militar',
    size: 2,
    costLemn: 60,
    buildTicks: 120,
    hp: 500,
    blocks: true,
    trains: ['ostas', 'stegar', 'iscoada'],
    era: 0,
    description: 'De aici vin oștenii, stegarul Auraș și iscoadele.',
  },
  poligon: {
    kind: 'poligon',
    name: 'Poligon',
    category: 'militar',
    size: 2,
    costLemn: 65,
    buildTicks: 110,
    hp: 460,
    blocks: true,
    trains: ['arcas'],
    era: 0,
    description: 'De aici vin arcașii și, din Epoca României Mari, pușcașii.',
  },
  grajd: {
    kind: 'grajd',
    name: 'Grajd',
    category: 'militar',
    size: 2,
    costLemn: 75,
    buildTicks: 120,
    hp: 500,
    blocks: true,
    trains: ['calaras'],
    era: 0,
    description: 'Crește călărași și cai iuți; în Prezent devine Service Auto.',
  },
  asediu: {
    kind: 'asediu',
    name: 'Atelier de asediu',
    category: 'militar',
    size: 2,
    costLemn: 95,
    costPrune: 20,
    buildTicks: 140,
    hp: 540,
    blocks: true,
    trains: ['berbec', 'tun'],
    era: 1,
    description: 'Meșterește berbeci de spargere, buldozere și tunuri grele din Epoca României Mari.',
  },
  turn: {
    kind: 'turn',
    name: 'Turn de veghe',
    category: 'aparare',
    size: 2,
    costLemn: 50,
    buildTicks: 80,
    hp: 450,
    blocks: true,
    trains: [],
    era: 0,
    garrisonCap: 4,
    description: 'Trage singur în dușmani; încap patru țărani la adăpost ca să tragă și mai tare.',
  },
  zid: {
    kind: 'zid',
    name: 'Palisadă / Zid',
    category: 'aparare',
    size: 1,
    costLemn: 8,
    buildTicks: 20,
    hp: 320,
    blocks: true,
    trains: [],
    era: 0,
    description: 'Zid de apărare: oprește dușmanul la trecători.',
  },
  poarta: {
    kind: 'poarta',
    name: 'Poartă',
    category: 'aparare',
    size: 1,
    costLemn: 15,
    buildTicks: 25,
    hp: 360,
    blocks: false,
    trains: [],
    era: 0,
    description: 'Lasă ai tăi să treacă, dar ține dușmanii afară.',
  },
  pod: {
    kind: 'pod',
    name: 'Pod',
    category: 'aparare',
    size: 1,
    costLemn: 20,
    buildTicks: 35,
    hp: 300,
    blocks: false,
    trains: [],
    era: 0,
    needsWaterOrFord: true,
    description: 'Punte peste apă sau vad: treci cu oastea fără să înoți.',
  },
  cherhana: {
    kind: 'cherhana',
    name: 'Cherhana',
    category: 'economie',
    size: 2,
    costLemn: 40,
    buildTicks: 80,
    hp: 300,
    blocks: true,
    trains: [],
    era: 0,
    only: 'dobrogea',
    needsWater: true,
    description: 'Pescărie la malul apei: aduce pește singură, fără țărani.',
  },
  gater: {
    kind: 'gater',
    name: 'Gater',
    category: 'economie',
    size: 2,
    costLemn: 80,
    buildTicks: 120,
    hp: 350,
    blocks: true,
    trains: [],
    era: 2,
    description: 'Industrie: scoate lemne singur, fără țărani și fără pădure. Nu întreba de unde.',
  },
  mina: {
    kind: 'mina',
    name: 'Mină de fier',
    category: 'economie',
    size: 2,
    costLemn: 65,
    buildTicks: 100,
    hp: 400,
    blocks: true,
    trains: [],
    era: 1,
    description: 'Scoate fier singură. Lângă munte merge cu +50% mai repede — altfel strângi fier vechi din curte!',
  },
  uzina: {
    kind: 'uzina',
    name: 'Uzină',
    category: 'economie',
    size: 2,
    costLemn: 95,
    buildTicks: 130,
    hp: 520,
    blocks: true,
    trains: [],
    era: 2,
    description: 'Topitorie: preface 3 fier și 2 lemn în 1 tablă, până la 40 în stoc. Necesară pentru tunuri, buldozere și mașini.',
  },
  bloc: {
    kind: 'bloc',
    name: 'Bloc',
    category: 'economie',
    size: 2,
    costLemn: 100,
    costTabla: 2,
    buildTicks: 140,
    hp: 600,
    blocks: true,
    trains: [],
    era: 3,
    description: 'Mai încap șase oameni. Apa caldă, după program.',
  },
  mall: {
    kind: 'mall',
    name: 'Mall',
    category: 'economie',
    size: 3,
    costLemn: 140,
    costTabla: 4,
    buildTicks: 200,
    hp: 900,
    blocks: true,
    trains: ['taran', 'smecher'],
    era: 4,
    description: 'Aici se fac țăranii de azi. Și băieții de băieți, care fac scandal.',
  },
  biserica: {
    kind: 'biserica',
    name: 'Biserică',
    category: 'religie',
    size: 2,
    costLemn: 75,
    costPrune: 25,
    buildTicks: 140,
    hp: 520,
    blocks: true,
    trains: ['preot'],
    era: 1,
    description: 'Aduce Credință, formează preoți și ține slujbe de protecție pentru oaste.',
  },
  monument_0: {
    kind: 'monument_0',
    name: 'Monument Voievodal',
    category: 'cultura',
    size: 3,
    costLemn: 90,
    costPrune: 40,
    buildTicks: 150,
    hp: 700,
    blocks: true,
    trains: [],
    era: 0,
    description: 'Monument unic al principatului din epoca Voievodatului.',
  },
  monument_1: {
    kind: 'monument_1',
    name: 'Monument Fanariot',
    category: 'cultura',
    size: 3,
    costLemn: 120,
    costPrune: 60,
    buildTicks: 180,
    hp: 850,
    blocks: true,
    trains: [],
    era: 1,
    description: 'Monument unic al principatului din epoca Fanariotă.',
  },
  monument_2: {
    kind: 'monument_2',
    name: 'Monument România Mare',
    category: 'cultura',
    size: 3,
    costLemn: 160,
    costPrune: 80,
    buildTicks: 210,
    hp: 1000,
    blocks: true,
    trains: [],
    era: 2,
    description: 'Monument unic al principatului din epoca României Mari.',
  },
  monument_3: {
    kind: 'monument_3',
    name: 'Monument Epoca de Aur',
    category: 'cultura',
    size: 3,
    costLemn: 200,
    costPrune: 100,
    buildTicks: 250,
    hp: 1250,
    blocks: true,
    trains: [],
    era: 3,
    description: 'Monument unic al principatului din Epoca de Aur.',
  },
  monument_4: {
    kind: 'monument_4',
    name: 'Monument Prezent',
    category: 'cultura',
    size: 3,
    costLemn: 260,
    costPrune: 130,
    buildTicks: 280,
    hp: 1400,
    blocks: true,
    trains: [],
    era: 4,
    description: 'Monument unic al principatului din Prezent.',
  },
};

/** What a peasant can put up, in menu order. */
export const BUILD_MENU: readonly BuildingKind[] = [
  'livada',
  'casa',
  'han',
  'cherhana',
  'cazan',
  'mina',
  'tabara',
  'poligon',
  'grajd',
  'asediu',
  'turn',
  'zid',
  'poarta',
  'pod',
  'gater',
  'uzina',
  'bloc',
  'mall',
  'biserica',
  'monument_0',
  'monument_1',
  'monument_2',
  'monument_3',
  'monument_4',
];

export interface CategoryBuildingEntry {
  readonly kind: BuildingKind;
  readonly locked: boolean;
  readonly unlockEra: number;
}

/** Buildings in a given category that are available to the faction (with era lock state). */
export function buildingsInCategory(
  category: BuildingCategory,
  faction: FactionId,
  era: number,
  drinks: boolean,
): CategoryBuildingEntry[] {
  const entries: CategoryBuildingEntry[] = [];
  for (const kind of BUILD_MENU) {
    const def = BUILDINGS[kind];
    if (def.category !== category) continue;
    if (def.only && def.only !== faction) continue;
    if (kind === 'cazan' && !drinks) continue;
    entries.push({ kind, locked: def.era > era, unlockEra: def.era });
  }
  return entries;
}

/** Categories that contain at least one buildable (or upcoming-era) entry for this faction. */
export function visibleBuildCategories(
  faction: FactionId,
  era: number,
  drinks: boolean,
): BuildingCategoryDef[] {
  return BUILDING_CATEGORIES.filter((cat) => buildingsInCategory(cat.id, faction, era, drinks).length > 0);
}

/** How many peasants can pick plums in one orchard. */
export const ORCHARD_CAPACITY = 3;

// --- Research & Cross-Faction Debuffs --------------------------------------

export type TechId =
  | 'topor'
  | 'zidarie'
  | 'instructie'
  | 'palinca_dubla'
  | 'pila'
  | 'dosar'
  | 'para'
  | 'pana_curent'
  | 'clopot_alarma'
  | 'acatist_recolta'
  | 'cutia_pos'
  | 'voronet_albastru'
  | 'camera_impacarii'
  | 'acatist_prioritar'
  | 'slujba_iute'
  | 'pelerinaj_mare'
  | 'tinta_sticla'
  | 'potcoave_foc'
  | 'fara_autorizatie'
  | 'cincinal';

export interface TechDef {
  readonly id: TechId;
  readonly name: string;
  readonly building: BuildingKind;
  readonly era: number;
  readonly costLemn: number;
  readonly costPrune: number;
  readonly costCredinta?: number;
  readonly costFier?: number;
  readonly costTabla?: number;
  readonly only?: FactionId;
  readonly researchTicks: number;
  /** True if this research applies a timed debuff / sabotage to a rival faction. */
  readonly isDebuff?: boolean;
  readonly description: string;
}

export const TECHS: Readonly<Record<TechId, TechDef>> = {
  topor: {
    id: 'topor',
    name: 'Coasă și topor nou',
    building: 'curte',
    era: 0,
    costLemn: 25,
    costPrune: 25,
    researchTicks: 80,
    description: 'Țăranii duc cu 2 lemne sau prune mai mult la fiecare drum.',
  },
  zidarie: {
    id: 'zidarie',
    name: 'Zidărie trainică',
    building: 'curte',
    era: 1,
    costLemn: 40,
    costPrune: 30,
    researchTicks: 100,
    description: 'Toate clădirile tale primesc +25% trăinicie (HP).',
  },
  instructie: {
    id: 'instructie',
    name: 'Instrucție de oaste',
    building: 'tabara',
    era: 0,
    costLemn: 30,
    costPrune: 40,
    researchTicks: 90,
    description: 'Oștenii tăi lovesc cu +2 mai tare.',
  },
  palinca_dubla: {
    id: 'palinca_dubla',
    name: 'Pălincă dublu rafinată',
    building: 'cazan',
    era: 1,
    costLemn: 25,
    costPrune: 35,
    researchTicks: 90,
    description: 'Pălinca ține cu 50% mai mult, iar dușmanii stau mai mult la pahar.',
  },
  pila: {
    id: 'pila',
    name: 'Pila potrivită',
    building: 'curte',
    era: 1,
    costLemn: 15,
    costPrune: 30,
    researchTicks: 70,
    description: 'Șpaga reușește 9 dăți din 10 în loc de 4 din 5.',
  },
  dosar: {
    id: 'dosar',
    name: 'Dosar cu șină',
    building: 'curte',
    era: 2,
    costLemn: 35,
    costPrune: 35,
    researchTicks: 80,
    isDebuff: true,
    description: 'Sabotaj birocratic: rivalul construiește și antrenează mai greu timp de 45s.',
  },
  para: {
    id: 'para',
    name: 'Pâră la Poartă',
    building: 'curte',
    era: 0,
    costLemn: 15,
    costPrune: 35,
    researchTicks: 70,
    isDebuff: true,
    description: 'Pârăști rivalul la Stambul: Poarta îi cere haraci cu +20 mai scump.',
  },
  pana_curent: {
    id: 'pana_curent',
    name: 'Pană de curent',
    building: 'curte',
    era: 3,
    costLemn: 40,
    costPrune: 40,
    researchTicks: 90,
    isDebuff: true,
    description: 'Oprește gaterul, cazanul, mina și uzina rivalului timp de 30s.',
  },
  clopot_alarma: {
    id: 'clopot_alarma',
    name: 'Clopot de alarmă',
    building: 'biserica',
    era: 1,
    costLemn: 0,
    costPrune: 0,
    costCredinta: 40,
    researchTicks: 80,
    description: 'Prelungește termenul pentru haraci cu +15s și grăbește focul din clădirile cu țărani adăpostiți cu +30%.',
  },
  acatist_recolta: {
    id: 'acatist_recolta',
    name: 'Acatist pentru recoltă',
    building: 'biserica',
    era: 1,
    costLemn: 0,
    costPrune: 0,
    costCredinta: 50,
    researchTicks: 80,
    description: 'Țăranii adună cu +20% mai repede, dar din când în când se opresc 1.5s să-și facă cruce.',
  },
  cutia_pos: {
    id: 'cutia_pos',
    name: 'Cutia milei cu POS',
    building: 'biserica',
    era: 4,
    costLemn: 0,
    costPrune: 0,
    costCredinta: 80,
    researchTicks: 100,
    description: 'Bisericile terminate aduc +2 lemne și +2 hrană la fiecare 6s cât timp au cel puțin 2 unități aliate în jur.',
  },
  voronet_albastru: {
    id: 'voronet_albastru',
    name: 'Albastru de Voroneț',
    building: 'biserica',
    era: 1,
    only: 'moldova',
    costLemn: 0,
    costPrune: 0,
    costCredinta: 45,
    researchTicks: 80,
    description: 'Mănăstirile produc încă +20% Credință, iar sporul de muncă după slujbă ține 30s în loc de 20s.',
  },
  camera_impacarii: {
    id: 'camera_impacarii',
    name: 'Camera împăcării',
    building: 'biserica',
    era: 1,
    only: 'ardeal',
    costLemn: 0,
    costPrune: 0,
    costCredinta: 45,
    researchTicks: 80,
    description: 'Camera împăcării vindecă și țăranii adăpostiți, iar oștenii din preajma bisericii au -15% daune primite.',
  },
  acatist_prioritar: {
    id: 'acatist_prioritar',
    name: 'Acatist prioritar',
    building: 'biserica',
    era: 1,
    only: 'tara',
    costLemn: 0,
    costPrune: 0,
    costCredinta: 50,
    researchTicks: 80,
    description: 'Mărește raza acatistelor la 8 dale și fiecare șpagă reușită aduce +15 Credință.',
  },
  slujba_iute: {
    id: 'slujba_iute',
    name: 'Slujbă pe repede-nainte',
    building: 'biserica',
    era: 1,
    only: 'oltenia',
    costLemn: 0,
    costPrune: 0,
    costCredinta: 50,
    researchTicks: 80,
    description: 'Scade așteptarea conversiei de la 12s la 8s și dă dușmanilor convertiți 10s de Iureș.',
  },
  pelerinaj_mare: {
    id: 'pelerinaj_mare',
    name: 'Pelerinaj la malul mării',
    building: 'biserica',
    era: 1,
    only: 'dobrogea',
    costLemn: 0,
    costPrune: 0,
    costCredinta: 45,
    researchTicks: 80,
    description: 'Dublează peștele adus din pelerinaj (+2) și sporește vindecarea preoților cu +2 HP.',
  },
  tinta_sticla: {
    id: 'tinta_sticla',
    name: 'Țintă la sticlă',
    building: 'poligon',
    era: 1,
    costLemn: 35,
    costPrune: 35,
    researchTicks: 85,
    description: 'Arcașii și pușcașii trag cu +1 dală mai departe și lovesc cu +2 mai tare.',
  },
  potcoave_foc: {
    id: 'potcoave_foc',
    name: 'Potcoave de foc',
    building: 'grajd',
    era: 1,
    costLemn: 30,
    costPrune: 45,
    costFier: 6,
    researchTicks: 85,
    description: 'Cavaleria și mașinile merg cu +15% mai repede și dau 160% contra arcașilor și mașinilor de asediu.',
  },
  fara_autorizatie: {
    id: 'fara_autorizatie',
    name: 'Fără autorizație',
    building: 'asediu',
    era: 2,
    costLemn: 50,
    costPrune: 40,
    costFier: 10,
    researchTicks: 100,
    description: 'Mașinile de asediu au +20% trăinicie (HP) și fac cu +30% mai multe stricăciuni clădirilor.',
  },
  cincinal: {
    id: 'cincinal',
    name: 'Cincinalul în 4 ani',
    building: 'uzina',
    era: 3,
    costLemn: 45,
    costPrune: 30,
    costFier: 10,
    researchTicks: 90,
    description: 'Uzinele produc tablă cu +35% mai repede — șuruburile rămase după montaj sunt de rezervă!',
  },
};

export const TECH_IDS: readonly TechId[] = Object.keys(TECHS) as TechId[];
