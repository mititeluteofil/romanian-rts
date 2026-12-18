import type { BuildingKind } from './buildings';
import { LAST_ERA } from './eras';
import { FACTIONS, type FactionId, type UnitDef, type UnitKind } from './factions';

/** Visual projectile style emitted on deterministic ranged simulation hits. */
export type ProjectileStyle = 'arrow' | 'bullet' | 'cannonball';

/** Comedic deterministic military quirk identifier emitted as a simulation event. */
export type MilitaryQuirkTag = 'misfire' | 'avarii' | 'smoke' | 'charge' | 'metal';

export type MilitarySpeechEvent = 'select' | 'move' | 'attack';

/** Matches `SUB = 256` in `src/sim/world.ts` without introducing a circular import. */
const TILE_SUB = 256;
const MELEE_RANGE_SUB = TILE_SUB + (TILE_SUB >> 1);

/** Oltenia's Era 4 Dacia 1300 tunată: a single car with the pre-#4d stats, not a 2× Haiduc pack. */
export const OLTENIA_ERA4_CAR = { hp: 80, costPrune: 38, costLemn: 15, trainTicks: 95 } as const;

/** The unit definition that actually applies in `era` (only Oltenia's Era 4 car differs from the data). */
export function unitEffectiveDef(faction: FactionId, kind: UnitKind, era: number): UnitDef {
  const def = FACTIONS[faction].units[kind];
  if (faction === 'oltenia' && kind === 'calaras' && era >= LAST_ERA) return { ...def, ...OLTENIA_ERA4_CAR, batchSize: 1 };
  return def;
}

/** Units spawned per queued slot of `kind` for `faction` in `era`. */
export function unitBatchSize(faction: FactionId, kind: UnitKind, era: number): number {
  return unitEffectiveDef(faction, kind, era).batchSize ?? 1;
}

export const OLTENIA_CHARGE_COOLDOWN = 80;
export const OLTENIA_CHARGE_BONUS_PERCENT = 140;
export const TARA_AVARII_INTERVAL = 180;
export const TARA_AVARII_PAUSE_TICKS = 15;
export const TARA_MISFIRE_ONE_IN = 8;
export const MOLDOVA_SMOKE_INTERVAL = 140;
export const MOLDOVA_RIFLE_PACK_FIER = 6;
export const MOLDOVA_STUBBORN_ONE_IN = 4;
export const MOLDOVA_STUBBORN_REFUSE_TICKS = 35;
export const MOLDOVA_STUBBORN_UNLOCK_IMMUNITY = 200;
export const MOLDOVA_STUBBORN_AUTOCLEAR_IMMUNITY = 120;
/** Moldova drunk wanderers: periodic roll, gates, duration, wander distance (tiles) and orders needed to sober him. */
export const MOLDOVA_DRUNK_EVERY = 300;
export const MOLDOVA_DRUNK_MIN_PEASANTS = 6;
export const MOLDOVA_DRUNK_MAX = 2;
export const MOLDOVA_DRUNK_ONE_IN = 2;
export const MOLDOVA_DRUNK_TICKS = 300;
export const MOLDOVA_DRUNK_DIST_MIN = 12;
export const MOLDOVA_DRUNK_DIST_MAX = 20;
export const MOLDOVA_DRUNK_NAGS = 3;
export const DOBROGEA_COASTAL_BONUS_PERCENT = 120;
export const ARDEAL_COFFEE_FIRST_BASE = 200;
export const ARDEAL_COFFEE_FIRST_SPREAD = 300;
export const ARDEAL_COFFEE_EVERY = 500;
export const ARDEAL_COFFEE_PAUSE = 25;
export const TARA_CIUBUC_ONE_IN = 5;
export const OLTENIA_BRAWL_CHECK_EVERY = 50;
export const OLTENIA_BRAWL_MIN_IDLE = 6;
export const OLTENIA_BRAWL_DOUBLE_AT = 12;
export const OLTENIA_BRAWL_TICKS = 450;
export const OLTENIA_BRAWL_ENEMY_RADIUS_SUB = 8 * TILE_SUB;
export const OLTENIA_BRAWL_BRUISE = 15;
export const INTIMIDATED_DAMAGE_PERCENT = 80;
export const TARA_INTIMIDATE_RADIUS_SUB = Math.floor(3.5 * TILE_SUB);
export const TARA_INTIMIDATE_TICKS = 40;
export const TARA_INTIMIDATE_COOLDOWN = 120;
export const DOBROGEA_INLAND_RADIUS_TILES = 6;
export const DOBROGEA_INLAND_DAMAGE_PERCENT = 90;
export const DOBROGEA_INLAND_COOLDOWN = 180;
export const STEGAR_METAL_RADIUS_SUB = 8 * TILE_SUB;
export const STEGAR_METAL_COOLDOWN = 180;
export const POTCOAVE_SPEED_PERCENT = 115;
export const FARA_AUTORIZATIE_HP_PERCENT = 120;
export const TARA_ERA4_CAR_COST_PERCENT = 75;
export const TARA_ERA4_CAR_SPEED_PERCENT = 115;

export interface MilitaryClassProfile {
  readonly role: string;
  readonly isRanged: boolean;
  readonly preferUnits: boolean;
  /** Base weapon reach in simulation sub-units (`1 tile = 256`). */
  readonly baseRangeSub: number;
  /** Splash radius in simulation sub-units (`0` if single-target). */
  readonly splashSub: number;
  /** Percentage of incoming ranged damage absorbed (`0..100`). */
  readonly rangedArmorPercent: number;
  /** Base damage multiplier vs buildings (`100` = normal, `350` = 3.5x). */
  readonly buildingMultiplierPercent: number;
  /** Counter damage multiplier vs `counterTargets` (`100` = normal). */
  readonly counterMultiplierPercent: number;
  /** Enemy unit kinds that trigger `counterMultiplierPercent`. */
  readonly counterTargets: readonly UnitKind[];
}

const DEFAULT_MELEE_PROFILE: MilitaryClassProfile = {
  role: 'Support / Infantry',
  isRanged: false,
  preferUnits: true,
  baseRangeSub: MELEE_RANGE_SUB,
  splashSub: 0,
  rangedArmorPercent: 0,
  buildingMultiplierPercent: 100,
  counterMultiplierPercent: 100,
  counterTargets: [],
};

/** Shared class baseline and combat triangle profiles (Spec §4.2A). */
export const MILITARY_CLASS_PROFILE: Readonly<Record<UnitKind, MilitaryClassProfile>> = {
  taran: { ...DEFAULT_MELEE_PROFILE, role: 'Peasant' },
  ostas: {
    ...DEFAULT_MELEE_PROFILE,
    role: 'Infantry',
    counterMultiplierPercent: 135,
    counterTargets: ['calaras'],
  },
  smecher: { ...DEFAULT_MELEE_PROFILE, role: 'Brawler' },
  stegar: { ...DEFAULT_MELEE_PROFILE, role: 'Bannerman' },
  iscoada: { ...DEFAULT_MELEE_PROFILE, role: 'Scout' },
  preot: { ...DEFAULT_MELEE_PROFILE, role: 'Priest' },
  arcas: {
    role: 'Ranged DPS',
    isRanged: true,
    preferUnits: true,
    baseRangeSub: 5 * TILE_SUB,
    splashSub: 0,
    rangedArmorPercent: 0,
    buildingMultiplierPercent: 100,
    counterMultiplierPercent: 135,
    counterTargets: ['ostas', 'taran'],
  },
  calaras: {
    role: 'Fast Raider',
    isRanged: false,
    preferUnits: true,
    baseRangeSub: MELEE_RANGE_SUB,
    splashSub: 0,
    rangedArmorPercent: 0,
    buildingMultiplierPercent: 100,
    counterMultiplierPercent: 140,
    counterTargets: ['arcas', 'berbec', 'tun', 'preot'],
  },
  berbec: {
    role: 'Armored Siege',
    isRanged: false,
    preferUnits: false,
    baseRangeSub: MELEE_RANGE_SUB,
    splashSub: 0,
    rangedArmorPercent: 50,
    buildingMultiplierPercent: 350,
    counterMultiplierPercent: 100,
    counterTargets: [],
  },
  tun: {
    role: 'Long-Range Artillery',
    isRanged: true,
    preferUnits: false,
    baseRangeSub: Math.floor(7.5 * TILE_SUB),
    splashSub: Math.floor(1.2 * TILE_SUB),
    rangedArmorPercent: 0,
    buildingMultiplierPercent: 300,
    counterMultiplierPercent: 100,
    counterTargets: [],
  },
};

/** Counter damage multiplier in percent (`100` = neutral) between attacker and defender kinds. */
export function counterMultiplierPercent(
  attackerKind: UnitKind,
  defenderKind: UnitKind,
  hasPotcoaveFoc = false,
): number {
  const profile = MILITARY_CLASS_PROFILE[attackerKind];
  if (!profile.counterTargets.includes(defenderKind)) return 100;
  if (attackerKind === 'calaras' && hasPotcoaveFoc) return 160;
  return profile.counterMultiplierPercent;
}

/** Alias for `counterMultiplierPercent`. */
export const counterMultiplier = counterMultiplierPercent;

/** Building damage multiplier in percent (`100` = neutral) for an attacker unit kind. */
export function buildingMultiplierPercent(attackerKind: UnitKind, hasFaraAutorizatie = false): number {
  const base = MILITARY_CLASS_PROFILE[attackerKind].buildingMultiplierPercent;
  if (!hasFaraAutorizatie || (attackerKind !== 'berbec' && attackerKind !== 'tun')) return base;
  return Math.floor((base * 130) / 100);
}

/** Alias for `buildingMultiplierPercent`. */
export const buildingMultiplier = buildingMultiplierPercent;

/** Base attack range in sub-units (`256` per tile) factoring faction profile and `tinta_sticla`. */
export function baseRangeSubFor(faction: FactionId, kind: UnitKind, hasTintaSticla = false): number {
  if (kind === 'arcas') {
    const base = faction === 'oltenia' ? Math.floor(4.5 * TILE_SUB) : MILITARY_CLASS_PROFILE.arcas.baseRangeSub;
    return base + (hasTintaSticla ? TILE_SUB : 0);
  }
  if (kind === 'tun') {
    return faction === 'dobrogea' ? 8 * TILE_SUB : MILITARY_CLASS_PROFILE.tun.baseRangeSub;
  }
  return MILITARY_CLASS_PROFILE[kind].baseRangeSub;
}

/** Visual era tier (`0` medieval, `1` early gunpowder/lancer, `2` modern/industrial) for a unit kind. */
export function unitEraTier(kind: UnitKind, era: number): 0 | 1 | 2 {
  switch (kind) {
    case 'arcas':
      return era >= 4 ? 2 : era >= 2 ? 1 : 0;
    case 'calaras':
      return era >= 4 ? 2 : era >= 2 ? 1 : 0;
    case 'berbec':
      return era >= 3 ? 2 : 0;
    case 'tun':
      return era >= 4 ? 2 : 1;
    default:
      return 0;
  }
}

const ERA2_RIFLEMAN_NAMES: Readonly<Record<FactionId, string>> = {
  moldova: 'Pușcaș',
  ardeal: 'Carabinier',
  tara: 'Pușcaș de gardă',
  oltenia: 'Pușcaș de Craiova',
  dobrogea: 'Matelot cu flintă',
  otomani: 'Pușcaș',
};

const ERA4_VEHICLE_NAMES: Readonly<Record<FactionId, string>> = {
  moldova: 'Golf 4 TDI',
  ardeal: 'SUV de Cluj',
  tara: 'Bemveu de Bulgaria',
  oltenia: 'Dacia 1300 tunată',
  dobrogea: 'ATV de plajă',
  otomani: 'Sipahiu',
};

/** Era- and faction-aware display name for a unit. */
export function unitDisplayName(faction: FactionId, kind: UnitKind, era: number): string {
  if (kind === 'arcas' && era >= 2) return ERA2_RIFLEMAN_NAMES[faction];
  if (kind === 'calaras' && era >= 4) return ERA4_VEHICLE_NAMES[faction];
  if (kind === 'berbec' && era >= 3) return 'Buldozer';
  return FACTIONS[faction].units[kind].name;
}

/** Era-aware override name for buildings (`grajd` -> `Service Auto`, `mina` -> `Centru de Fier Vechi` in Era 4). */
export function eraBuildingName(kind: BuildingKind, era: number): string | undefined {
  if (kind === 'grajd' && era >= 4) return 'Service Auto';
  if (kind === 'mina' && era >= 4) return 'Centru de Fier Vechi';
  return undefined;
}

/** Era-aware override name for buildings (delegates to `eraBuildingName`). */
export function militaryBuildingName(kind: BuildingKind, era: number): string | undefined {
  return eraBuildingName(kind, era);
}

/** Base era-aware metal cost (`fier` / `tabla`) before `World.price()` era scaling. */
export function unitMetalBaseCost(
  faction: FactionId,
  kind: UnitKind,
  era: number,
): { readonly fier: number; readonly tabla: number } {
  switch (kind) {
    case 'arcas':
      if (era < 2) return { fier: 0, tabla: 0 };
      // Moldova's 2x Pușcaș pack buys its iron in bulk: 6, not 2 x 4.
      return { fier: faction === 'moldova' ? MOLDOVA_RIFLE_PACK_FIER : 4, tabla: 0 };
    case 'calaras':
      if (era < 4) return { fier: 0, tabla: 0 };
      return {
        fier: 0,
        tabla: faction === 'tara' ? Math.floor((3 * TARA_ERA4_CAR_COST_PERCENT) / 100) : 3,
      };
    case 'berbec':
      if (era >= 3) return { fier: 0, tabla: 4 };
      if (era >= 1) return { fier: 8, tabla: 0 };
      return { fier: 0, tabla: 0 };
    case 'tun':
      return era >= 2 ? { fier: 0, tabla: 3 } : { fier: 0, tabla: 0 };
    default:
      return { fier: 0, tabla: 0 };
  }
}

/** Projectile visual style fired by `kind` in `era`, or `null` for melee troops. */
export function projectileStyleFor(kind: UnitKind, era: number): ProjectileStyle | null {
  if (kind === 'arcas') return era >= 2 ? 'bullet' : 'arrow';
  if (kind === 'tun') return 'cannonball';
  return null;
}

/** Comedic Romanian speech bubbles triggered by deterministic military quirks. */
export const MILITARY_QUIRK_LINES: Readonly<Record<MilitaryQuirkTag, readonly string[]>> = {
  misfire: ['S-a blocat prafu’ de pușcă, șefu’!', 'Iar mi-a dat țeapă cu săgețile!'],
  avarii: ['Stau doar 2 minute pe avarii, boss!'],
  smoke: ['Se vede fumul din Suceava!'],
  charge: ['Iureș oltenesc, vere!'],
  metal: ['Ștefan! Ăștia au metal!'],
};

type SpeechMap = Readonly<Record<MilitarySpeechEvent, string>>;

const ARCAS_EARLY_SPEECH: Readonly<Record<FactionId, SpeechMap>> = {
  ardeal: {
    select: 'No, am pus săgeata pe coardă.',
    move: 'Mergem domol prin pădure.',
    attack: 'Țintim bine de pe deal!',
  },
  moldova: {
    select: 'Din codru nu ne vede nimeni, wăi!',
    move: 'Ne furișăm printre brazi!',
    attack: 'Sloboziți săgețile, wăi!',
  },
  tara: {
    select: 'Arcu-i încordat, șefu’!',
    move: 'Ne așezăm la bătaie, boss!',
    attack: 'Tragem, numa’ să nu dea rateu!',
  },
  oltenia: {
    select: 'Am pietre bune în praștie, vere!',
    move: 'Fugă la țintă, vere!',
    attack: 'Îi ciuruim din mers, vere!',
  },
  dobrogea: {
    select: 'Arbaleta-i întinsă, căpitane!',
    move: 'Pe poziție la mal!',
    attack: 'Briza poartă săgeata!',
  },
  otomani: {
    select: 'Arcul ienicerilor e gata!',
    move: 'Haide, la bătaie!',
    attack: 'Ploaie de săgeți!',
  },
};

const ARCAS_GUN_SPEECH: Readonly<Record<FactionId, SpeechMap>> = {
  ardeal: {
    select: 'No, carabina-i curățată.',
    move: 'Înaintăm în cadență.',
    attack: 'Foc la comandă, fără grabă!',
  },
  moldova: {
    select: 'Pușca-i unsă, wăi!',
    move: 'Pușcașii înainte, wăi!',
    attack: 'Tragem drept ca la Mărășești!',
  },
  tara: {
    select: 'Garda e la post, șefu’!',
    move: 'Îndată luăm poziție!',
    attack: 'Foc! Să sperăm că-i praf bun!',
  },
  oltenia: {
    select: 'Carabina e gata, vere!',
    move: 'Repede pe flanc, vere!',
    attack: 'Tragem fără pauză, vere!',
  },
  dobrogea: {
    select: 'Flinta-i uscată, căpitane!',
    move: 'În rând, mateloți!',
    attack: 'Salve de pe punte!',
  },
  otomani: {
    select: 'Pușcașii sunt gata!',
    move: 'Haide înainte!',
    attack: 'Foc de voie!',
  },
};

const CALARAS_CAVALRY_SPEECH: Readonly<Record<FactionId, SpeechMap>> = {
  ardeal: {
    select: 'No, husaru-i în șa.',
    move: 'Trap întins, nu galop nebun.',
    attack: 'Pentru cetate, înainte!',
  },
  moldova: {
    select: 'Călărașii-s gata, wăi!',
    move: 'În galop peste dealuri!',
    attack: 'Șarja moldovenească, wăi!',
  },
  tara: {
    select: 'Pe cai, șefu’!',
    move: 'Îi ajungem din urmă, boss!',
    attack: 'În ei cu toată cavaleria!',
  },
  oltenia: {
    select: 'Șaua pusă, vere!',
    move: 'Nu stăm pe loc, dăm bice!',
    attack: 'Iureș oltenesc, vere!',
  },
  dobrogea: {
    select: 'Stepă și vad — nimic nu ne oprește!',
    move: 'Trecem apa în galop!',
    attack: 'Lovim din fugă!',
  },
  otomani: {
    select: 'Sipahiii așteaptă ordinul!',
    move: 'În galop, haide!',
    attack: 'Pe ei, pentru Poartă!',
  },
};

const CALARAS_VEHICLE_SPEECH: Readonly<Record<FactionId, SpeechMap>> = {
  ardeal: {
    select: 'No, SUV-u’ are tracțiune integrală.',
    move: 'Mergem domol, da’ confortabil.',
    attack: 'Dă-te la o parte de pe bandă!',
  },
  moldova: {
    select: 'Golfu’ toarce ca un motan, wăi!',
    move: 'Se vede fumul din Suceava!',
    attack: 'Îi afumăm cu TDI-u’, wăi!',
  },
  tara: {
    select: 'Stau pe avarii!',
    move: 'Îi dau talpă prin centru, boss!',
    attack: 'Fă loc, că am numere de Bulgaria!',
  },
  oltenia: {
    select: 'Dă-i blană, vere!',
    move: 'Dacia tunată zboară, vere!',
    attack: 'Iureș pe patru roți, vere!',
  },
  dobrogea: {
    select: 'ATV-u’ urcă și pe plajă!',
    move: 'Trecem vadul fără grijă!',
    attack: 'Cu ATV-u’ peste ei!',
  },
  otomani: CALARAS_CAVALRY_SPEECH.otomani,
};

const BERBEC_RAM_SPEECH: SpeechMap = {
  select: 'Berbecul e la poartă!',
  move: 'Împingeți grinda, măi!',
  attack: 'Spargeți poarta și zidurile!',
};

const BERBEC_BULLDOZER_SPEECH: SpeechMap = {
  select: 'Buldozerul e pornit!',
  move: 'Dărâmăm tot fără autorizație!',
  attack: 'Intrăm cu lama-n zid!',
};

const TUN_SPEECH: SpeechMap = {
  select: 'Se încarcă tunul!',
  move: 'Rulăm ghiulelele pe poziție!',
  attack: 'Foc de artilerie!',
};

/** Faction- and era-aware comedic voice line for the 4 new military unit classes. */
export function militaryUnitSpeech(
  faction: FactionId,
  kind: UnitKind,
  era: number,
  event: MilitarySpeechEvent,
): string | undefined {
  switch (kind) {
    case 'arcas':
      return (era >= 2 ? ARCAS_GUN_SPEECH : ARCAS_EARLY_SPEECH)[faction][event];
    case 'calaras':
      return (era >= 4 && faction !== 'otomani' ? CALARAS_VEHICLE_SPEECH : CALARAS_CAVALRY_SPEECH)[faction][event];
    case 'berbec':
      return (era >= 3 ? BERBEC_BULLDOZER_SPEECH : BERBEC_RAM_SPEECH)[event];
    case 'tun':
      return TUN_SPEECH[event];
    default:
      return undefined;
  }
}
