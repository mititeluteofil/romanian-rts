import { BUILDINGS, ORCHARD_CAPACITY, TECH_IDS, TECHS, type BuildingKind, type TechDef, type TechId } from '../data/buildings';
import {
  BLESSING_COOLDOWN_TICKS,
  BLESSING_COST,
  BLESSING_PAUSE_TICKS,
  CHURCH_FAITH_WEIGHTS,
  CHURCHES,
  FAITH_CHURCH_LOSS,
  FAITH_VICTORY_GOAL,
  FAITH_VICTORY_TICKS,
  VEDENIE_COOLDOWN_TICKS,
  VEDENIE_COST,
  VEDENIE_DURATION_TICKS,
  type ChurchQuirkId,
} from '../data/churches';
import { BRIBE_ERA, ERAS, LAST_ERA } from '../data/eras';
import {
  ALL_FACTION_IDS,
  FACTIONS,
  isFighter,
  isRival,
  perFaction,
  PLAYABLE_FACTION_IDS,
  RAIDERS,
  type AbilityId,
  type FactionId,
  type FactionQuirkTag,
  type UnitKind,
} from '../data/factions';
import {
  baseRangeSubFor,
  buildingMultiplierPercent,
  counterMultiplierPercent,
  ARDEAL_COFFEE_EVERY,
  ARDEAL_COFFEE_FIRST_BASE,
  ARDEAL_COFFEE_FIRST_SPREAD,
  ARDEAL_COFFEE_PAUSE,
  DOBROGEA_COASTAL_BONUS_PERCENT,
  DOBROGEA_INLAND_COOLDOWN,
  DOBROGEA_INLAND_DAMAGE_PERCENT,
  DOBROGEA_INLAND_RADIUS_TILES,
  INTIMIDATED_DAMAGE_PERCENT,
  OLTENIA_BRAWL_BRUISE,
  OLTENIA_BRAWL_CHECK_EVERY,
  OLTENIA_BRAWL_DOUBLE_AT,
  OLTENIA_BRAWL_ENEMY_RADIUS_SUB,
  OLTENIA_BRAWL_MIN_IDLE,
  OLTENIA_BRAWL_TICKS,
  TARA_CIUBUC_ONE_IN,
  TARA_INTIMIDATE_COOLDOWN,
  TARA_INTIMIDATE_RADIUS_SUB,
  TARA_INTIMIDATE_TICKS,
  FARA_AUTORIZATIE_HP_PERCENT,
  MILITARY_CLASS_PROFILE,
  MOLDOVA_SMOKE_INTERVAL,
  MOLDOVA_DRUNK_DIST_MAX,
  MOLDOVA_DRUNK_DIST_MIN,
  MOLDOVA_DRUNK_EVERY,
  MOLDOVA_DRUNK_MAX,
  MOLDOVA_DRUNK_MIN_PEASANTS,
  MOLDOVA_DRUNK_NAGS,
  MOLDOVA_DRUNK_ONE_IN,
  MOLDOVA_DRUNK_TICKS,
  MOLDOVA_STUBBORN_AUTOCLEAR_IMMUNITY,
  MOLDOVA_STUBBORN_ONE_IN,
  MOLDOVA_STUBBORN_REFUSE_TICKS,
  MOLDOVA_STUBBORN_UNLOCK_IMMUNITY,
  OLTENIA_CHARGE_BONUS_PERCENT,
  OLTENIA_CHARGE_COOLDOWN,
  POTCOAVE_SPEED_PERCENT,
  projectileStyleFor,
  STEGAR_METAL_COOLDOWN,
  STEGAR_METAL_RADIUS_SUB,
  TARA_AVARII_INTERVAL,
  TARA_AVARII_PAUSE_TICKS,
  TARA_ERA4_CAR_COST_PERCENT,
  TARA_ERA4_CAR_SPEED_PERCENT,
  TARA_MISFIRE_ONE_IN,
  unitMetalBaseCost,
  type MilitaryQuirkTag,
  type ProjectileStyle,
  unitBatchSize,
  unitEffectiveDef,
} from '../data/military';
import { PLACES } from '../data/romania';
import { isMonumentKind, monumentProfile, type MonumentProfile } from '../data/monuments';
import {
  ALL_FACTIONS_FOG_MASK,
  decodeExploredRle,
  encodeExploredRle,
  fogFactionBit,
  FogOfWar,
  type FogState,
} from './fog';
import { GameMap, generateRomania, placeTile, Terrain, WOOD_PER_FOREST } from './map';
import { findPath, nearestPassable, nearestTile } from './pathfinding';
import { fnv1a, Rng } from './rng';

/** Simulation steps per second. Rendering interpolates between steps. */
export const TICK_RATE = 10;
export const TICK_MS = 1000 / TICK_RATE;

/** Positions are integers: SUB sub-units per tile. No floats in game state. */
export const SUB = 256;
const HALF = SUB >> 1;

// --- Balance (era 1) ---
/** Base walking speed in sub-units per tick (~1.5 tiles/s at 100%). */
const BASE_SPEED = 40;
/** What a peasant carries per trip. */
const CARRY = 5;
/** Work needed per load; scaled by 5 so +20% integer boosts stay exact (400 / 10 = 40 ticks). */
const WORK_PER_LOAD = 400;
const WORK_RATE = 10;
const WORK_RATE_BUFFED = 15;
/** How far a woodcutter looks for the next tree when his runs out. */
const FOREST_SEARCH_RADIUS = 8;
/** Room for this many people, plus houses, inns and apartment blocks. */
const BASE_UNIT_CAP = 24;
const UNITS_PER_CASA = 4;
const UNITS_PER_HAN = 6;
const UNITS_PER_BLOC = 6;
const MAX_UNIT_CAP = 72;
/** Watchtower range, cooldown and base damage. */
const TOWER_RANGE = 6 * SUB;
const TOWER_COOLDOWN = 12;
const TOWER_BASE_DAMAGE = 7;
const TOWER_GARRISON_DAMAGE = 3;
/** Stegarul aura radius and Han healing radius. */
const STEGAR_RADIUS = 4 * SUB;
const HAN_RADIUS = 4 * SUB;
const INTIMIDATION_RADIUS = 3 * SUB;

function factionCode(faction: FactionId): number {
  return ALL_FACTION_IDS.indexOf(faction) + 1;
}
/** A bribe finishes the job at once — unless it is simply pocketed. */
export const BRIBE_PRUNE = 20;
const BRIBE_POCKETED_ONE_IN = 5;
/** The sawmill turns out one wood this often. */
const GATER_TICKS = 20;
/** European funds, for those who made it to the present. */
export const FUNDS_EVERY = 600;
export const FUNDS_AMOUNT = 60;
/** Scandals: who gets caught up, for how long, and how often they start. */
const SCANDAL_RADIUS = 3 * SUB;
const SCANDAL_STUN = 50;
const SCANDAL_MIN_GAP = 300;
const SCANDAL_GAP_SPREAD = 200;
const SCANDAL_RETRY = 50;
/** The fishery lands one fish this often. */
const CHERHANA_TICKS = 15;
/** "Lasă, că se rezolvă": one time in this many it does not, and it costs. */
const REZOLVA_FAILS_ONE_IN = 4;
const REZOLVA_FAIL_PRUNE = 30;
/** "Hai la mare": who goes to the beach, for how long, and what they pay. */
const BEACH_RADIUS = 8 * SUB;
const BEACH_STUN = 80;
const BEACH_FEE = 5;
/** Against the faction you cannot stand, hits land this much harder (percent). */
const RIVAL_DAMAGE_PERCENT = 120;
/** The capital's cut of everybody else's European funds. */
export const CAPITAL_TAX = 10;
/** Bucharest traffic: speed near the court in the present, and how near. */
const TRAFFIC_SPEED_PERCENT = 70;
const TRAFFIC_RADIUS = 8 * SUB;
/** Summer on the coast, once Dobrogea has reached the present. */
export const SUMMER_EVERY = 900;
const SUMMER_FEE = 15;
const SUMMER_WEAR_PERCENT = 3;
/** Tribute to the Porte: how often, how long to pay, how much, until which era. */
export const HARACI_EVERY = 1800;
export const HARACI_DEADLINE = 300;
const HARACI_BASE = 30;
const HARACI_STEP = 15;
const HARACI_LAST_ERA = 1;
/** Unpaid tribute: how many janissaries come, and how long they stay. */
const RAID_BASE = 3;
const RAID_STEP = 2;
const RAID_TICKS = 300;

export interface Haraci {
  /** Ticks left to pay; 0 when nothing is owed. */
  due: number;
  /** Plums asked for this time. */
  amount: number;
  /** How many times the Porte has asked so far. */
  asked: number;
  /** How many times it went home empty-handed. */
  refused: number;
}
export const DISTILL_TICKS = 80;
const DISTILL_PRUNE = 5;
const DISTILL_LEMN = 1;
const MAX_PALINCA = 15;
export const MINA_TICKS = 24;
export const MINA_MOUNTAIN_TICKS = 16;
export const UZINA_TICKS = 80;
export const SMELT_FIER = 3;
export const SMELT_LEMN = 2;
export const MAX_TABLA = 40;
/** Shift-click waypoints a unit can have queued. */
export const MAX_WAYPOINTS = 16;
/** Pălincă: own units pause this long, nearby enemies longer, then the buff runs. */
const DRINK_TICKS = 30;
const ENEMY_DRINK_TICKS = 50;
const BUFF_TICKS = 300;
const DRINK_RADIUS = 5 * SUB;
/** Taunt: enemies this close must attack the taunter for this long. */
const TAUNT_RADIUS = 5 * SUB;
const TAUNT_TICKS = 50;
/** How far a soldier notices an enemy by default. */
const AGGRO_RADIUS = 5 * SUB;
const REPATH_TICKS = 8;
/** Priest passive heal/cleanse aura, prayer radius, conversion range, leash & cooldowns. */
const PRIEST_AURA_RADIUS = 4 * SUB;
const PRIEST_CHURCH_AURA_RADIUS = 6 * SUB;
const PRIEST_CONVERT_RANGE = 5 * SUB;
const PRIEST_CONVERT_CANCEL_RANGE = 7 * SUB;
const PRIEST_HEAL_BASE = 4;
const PRIEST_PRAY_FRAC = 35;
const PRIEST_CONVERT_COOLDOWN = 120;
const PRIEST_CONVERT_COOLDOWN_FAST = 80;
const PRIEST_CONVERT_BOW_PAUSE = 10;

export type ResourceKind = 'lemn' | 'prune' | 'palinca' | 'credinta' | 'fier' | 'tabla';
export type Stock = Record<ResourceKind, number>;
export type StockSnapshot = Omit<Stock, 'credinta' | 'fier' | 'tabla'> & {
  readonly credinta?: number;
  readonly fier?: number;
  readonly tabla?: number;
};

type Resume = { resource: 'lemn' | 'prune'; tile: number; buildingId: number };

export type Order =
  | { type: 'idle' }
  | { type: 'move' }
  | {
      type: 'gather';
      resource: 'lemn' | 'prune';
      /** Tile the peasant works on. */
      tile: number;
      /** Orchard id for plums, 0 for wood. */
      buildingId: number;
      phase: 'going' | 'working' | 'returning';
      work: number;
    }
  | {
      type: 'build';
      buildingId: number;
      phase: 'going' | 'working';
      /** The job he was pulled away from, to go back to afterwards. */
      resume: Resume | null;
    }
  | {
      type: 'attack';
      /** What he was told to attack (unit or building id). */
      target: number;
      /** What he is fighting right now: the target, or a threat on the way. */
      current: number;
      /** Ticks during which `current` may not change (he was taunted). */
      lock: number;
      repath: number;
    }
  | {
      type: 'attackMove';
      gx: number;
      gy: number;
    }
  | {
      type: 'garrison';
      buildingId: number;
      resume: Resume | null;
    }
  | {
      type: 'convert';
      targetId: number;
    };

/** The gathering job a peasant should go back to after a detour (building, sheltering). */
function resumeOf(o: Order): Resume | null {
  if (o.type === 'gather') return { resource: o.resource, tile: o.tile, buildingId: o.buildingId };
  if (o.type === 'build' || o.type === 'garrison') return o.resume;
  return null;
}

const ORDER_CODE: Readonly<Record<Order['type'], number>> = {
  idle: 0,
  move: 1,
  gather: 2,
  build: 3,
  attack: 4,
  attackMove: 5,
  garrison: 6,
  convert: 7,
};

export interface Unit {
  readonly id: number;
  faction: FactionId;
  readonly kind: UnitKind;
  /** Centre position in sub-units. */
  x: number;
  y: number;
  /** Position at the previous tick, for render interpolation. */
  prevX: number;
  prevY: number;
  /** Remaining waypoints as tile indices, next waypoint LAST (pop to advance). */
  path: number[];
  speed: number;
  facing: 1 | -1;
  order: Order;
  hp: number;
  maxHp: number;
  readonly damage: number;
  readonly attackCooldown: number;
  /** Ticks until he can hit again. */
  cooldown: number;
  /** Ticks of "takes half damage" left (he is the one taunting). */
  shield: number;
  carryKind: 'lemn' | 'prune';
  carryAmount: number;
  /** Ticks left standing around with a glass in hand. */
  drink: number;
  /** Ticks left gawping at (or caught up in) a scandal. */
  stun: number;
  /** Băieți de băieți only: ticks until he starts the next scandal. */
  scandalIn: number;
  /** Raiders only: ticks until they go home; 0 = stays, -1 = just left. */
  expires: number;
  /** Ticks of Church blessing protection and regen left. */
  blessedTicks: number;
  /** Ticks immune to scandal and drink stuns. */
  scandalImmune: number;
  /** Ticks of +20% gather and build speed boost. */
  workBoost: number;
  /** Ticks of +20% movement speed boost. */
  speedBoost: number;
  /** Ticks paused bowing/crossing from Church quirks or blessings (not cleansed by Priest). */
  bowPause: number;
  /** Ticks remaining before this Priest can start another conversion. */
  convertCooldown: number;
  /** Ticks remaining on an active Spovedanie (Wololo) chant. */
  chantLeft: number;
  /** Target unit id currently chanted at, 0 when not chanting. */
  chantTargetId: number;
  /** Oltenia cavalry charge cooldown in ticks (0 = next strike triggers charge bonus). */
  chargeCooldown: number;
  /** Deterministic quirk tick counter or cooldown (smoke, avarii, or stegar metal shout). */
  quirkTick: number;
  /** Moldova refusals still to come (0..2). */
  stubbornLeft: number;
  /** Ticks left of -20% outgoing damage (intimidation). */
  intimidatedTicks: number;
  /** #4d faction-quirk timer/cooldown (separate from `quirkTick`). */
  factionQuirkTick: number;
  /** Moldova drunk wanderer: ticks of drunken wandering left (0 = sober). */
  drunkTicks: number;
  /** Orders given to him while drunk; the 3rd sobers him up. */
  drunkNags: number;
  /** Shift-click waypoint queue, flat triples `[tx, ty, attackMove 0|1, ...]`, taken in order whenever he goes idle. */
  waypoints: number[];
}

export type UnitSnapshot = Omit<
  Unit,
  | 'blessedTicks'
  | 'scandalImmune'
  | 'workBoost'
  | 'speedBoost'
  | 'bowPause'
  | 'convertCooldown'
  | 'chantLeft'
  | 'chantTargetId'
  | 'chargeCooldown'
  | 'quirkTick'
  | 'stubbornLeft'
  | 'intimidatedTicks'
  | 'factionQuirkTick'
  | 'drunkTicks'
  | 'drunkNags'
  | 'waypoints'
> & {
  readonly blessedTicks?: number;
  readonly scandalImmune?: number;
  readonly workBoost?: number;
  readonly speedBoost?: number;
  readonly bowPause?: number;
  readonly convertCooldown?: number;
  readonly chantLeft?: number;
  readonly chantTargetId?: number;
  readonly chargeCooldown?: number;
  readonly quirkTick?: number;
  readonly stubbornLeft?: number;
  readonly intimidatedTicks?: number;
  readonly factionQuirkTick?: number;
  readonly drunkTicks?: number;
  readonly drunkNags?: number;
  readonly waypoints?: readonly number[];
};

export interface FactionDebuffs {
  /** Bureaucratic delay ("Dosar cu șină"): ticks left of slower building/training. */
  dosar: number;
  /** Blackout ("Pană de curent"): ticks left with gater, cazan, mina, and uzina paused. */
  panaCurent: number;
}

export interface GarrisonedUnit {
  readonly id: number;
  hp: number;
  readonly maxHp: number;
  readonly carryKind: 'lemn' | 'prune';
  readonly carryAmount: number;
  readonly resume: Resume | null;
}

export interface Building {
  readonly id: number;
  readonly kind: BuildingKind;
  readonly faction: FactionId;
  /** Top-left tile of the footprint. */
  readonly tx: number;
  readonly ty: number;
  hp: number;
  maxHp: number;
  /** Builder-ticks of work still needed. */
  buildLeft: number;
  done: boolean;
  /** Units waiting to be trained (first is in progress), and ticks left on it. */
  queue: UnitKind[];
  /** Faith cost paid per queued unit (aligned with `queue`), for exact refund on cancel. */
  queueCredinta?: number[];
  /** Iron cost paid per queued unit (aligned with `queue`), for exact refund on cancel. */
  queueFier?: number[];
  /** Sheet metal cost paid per queued unit (aligned with `queue`), for exact refund on cancel. */
  queueTabla?: number[];
  /** Units spawned per queued slot (aligned with `queue`). */
  queueBatch?: number[];
  /** Food paid per queued slot (aligned with `queue`), for exact refund on cancel. */
  queuePrune?: number[];
  /** Wood paid per queued slot (aligned with `queue`), for exact refund on cancel. */
  queueLemn?: number[];
  trainLeft: number;
  /** Cazan / Uzină: ticks left on the current batch, 0 when idle. */
  distillLeft: number;
  /** Gater / Mină / Cherhana / Turn / garrisoned defense cooldown counter. */
  sawLeft: number;
  /** Court: ticks left until the next era begins, 0 when not advancing. */
  advanceLeft: number;
  /** Church: ticks elapsed while finished, for Faith and quirk pulses. */
  faithTick: number;
  /** Monument: ticks elapsed while finished, for wear, trickles and quirks. */
  monumentTick: number;
  /** Optional rally tile for newly trained units. */
  rally?: { readonly tx: number; readonly ty: number } | null;
  /** Active technology research on this building, if any. */
  researching?: TechId | null;
  researchLeft?: number;
  researchTarget?: FactionId;
  /** Villagers currently sheltered inside this defensive building. */
  garrison?: GarrisonedUnit[];
}

export type BuildingSnapshot = Omit<
  Building,
  'faithTick' | 'monumentTick' | 'queueCredinta' | 'queueFier' | 'queueTabla' | 'queueBatch' | 'queuePrune' | 'queueLemn'
> & {
  readonly faithTick?: number;
  readonly monumentTick?: number;
  readonly queueCredinta?: readonly number[];
  readonly queueFier?: readonly number[];
  readonly queueTabla?: readonly number[];
  readonly queueBatch?: readonly number[];
  readonly queuePrune?: readonly number[];
  readonly queueLemn?: readonly number[];
};

type UnitIds = readonly number[];
export type Command =
  | {
      readonly type: 'move';
      readonly faction: FactionId;
      readonly unitIds: UnitIds;
      readonly tx: number;
      readonly ty: number;
      /** Shift-click: append a waypoint instead of replacing the current order. */
      readonly queue?: boolean;
    }
  /** "Do the obvious thing here": chop, pick, help build/repair, garrison, attack, or just walk. */
  | { readonly type: 'act'; readonly faction: FactionId; readonly unitIds: UnitIds; readonly tx: number; readonly ty: number }
  | { readonly type: 'attack'; readonly faction: FactionId; readonly unitIds: UnitIds; readonly targetId: number }
  | {
      readonly type: 'attackMove';
      readonly faction: FactionId;
      readonly unitIds: UnitIds;
      readonly tx: number;
      readonly ty: number;
      /** Shift-click: append a waypoint instead of replacing the current order. */
      readonly queue?: boolean;
    }
  | { readonly type: 'build'; readonly faction: FactionId; readonly unitIds: UnitIds; readonly kind: BuildingKind; readonly tx: number; readonly ty: number }
  | { readonly type: 'buildLine'; readonly faction: FactionId; readonly unitIds: UnitIds; readonly kind: BuildingKind; readonly tiles: readonly (readonly [number, number])[] }
  /** Send peasants into a specific defensive building (`buildingId`), or the nearest one with room. */
  | { readonly type: 'garrison'; readonly faction: FactionId; readonly unitIds: UnitIds; readonly buildingId?: number }
  /** Release all sheltered peasants from a defensive building back to work. */
  | { readonly type: 'ungarrison'; readonly faction: FactionId; readonly buildingId: number }
  /** `kind` defaults to the first thing the building trains. */
  | { readonly type: 'train'; readonly faction: FactionId; readonly buildingId: number; readonly kind?: UnitKind }
  | { readonly type: 'cancelQueue'; readonly faction: FactionId; readonly buildingId: number }
  | { readonly type: 'rally'; readonly faction: FactionId; readonly buildingId: number; readonly tx: number; readonly ty: number }
  | { readonly type: 'research'; readonly faction: FactionId; readonly buildingId: number; readonly techId: TechId; readonly targetFaction?: FactionId }
  /** Start moving the faction's court into the next era. */
  | { readonly type: 'advance'; readonly faction: FactionId }
  /** Pay to have a building site or a training finished on the spot. */
  | { readonly type: 'bribe'; readonly faction: FactionId; readonly buildingId: number }
  /** The faction's signature ability; `unitId` is who does it, where that matters. */
  | { readonly type: 'ability'; readonly faction: FactionId; readonly unitId?: number }
  /** Answer the Porte: pay the tribute, or refuse and take the raid now. */
  | { readonly type: 'haraci'; readonly faction: FactionId; readonly pay: boolean }
  /** Cast Slujbă de protecție from a finished friendly Church. */
  | { readonly type: 'blessing'; readonly faction: FactionId; readonly buildingId: number }
  /** Cast Vedenie from a finished friendly Church to reveal the whole map temporarily. */
  | { readonly type: 'vedenie'; readonly faction: FactionId; readonly buildingId: number }
  /** Order Priests to convert a target enemy unit (Spovedanie / Wololo). */
  | { readonly type: 'convert'; readonly faction: FactionId; readonly unitIds: UnitIds; readonly targetId: number };

/** What an 'act' command at a tile would do. */
export type ActKind = 'build' | 'plums' | 'wood' | 'attack' | 'garrison' | 'move';

/** Things the renderer may want to react to. Never read by the simulation. */
export type SimEvent =
  | { readonly type: 'tile'; readonly index: number }
  | { readonly type: 'built'; readonly buildingId: number }
  | { readonly type: 'distilled'; readonly buildingId: number }
  | { readonly type: 'smelted'; readonly buildingId: number }
  | { readonly type: 'trained'; readonly unitId: number }
  | { readonly type: 'full'; readonly unitId: number }
  | { readonly type: 'garrisoned'; readonly buildingId: number; readonly unitId: number }
  | { readonly type: 'ungarrisoned'; readonly buildingId: number; readonly unitId: number }
  /** `count`: how many it touched (tourists, jobs hurried); 0 = it backfired. */
  | {
      readonly type: 'ability';
      readonly faction: FactionId;
      readonly ability: AbilityId;
      readonly unitId: number;
      readonly count: number;
      /** Enemies newly touched by splash/crowd abilities (used by campaign objectives, e.g. palinca). */
      readonly enemiesAffected?: number;
    }
  | { readonly type: 'haraci'; readonly faction: FactionId; readonly amount: number }
  | { readonly type: 'haraciPaid'; readonly faction: FactionId; readonly amount: number }
  | { readonly type: 'raid'; readonly faction: FactionId; readonly count: number }
  | { readonly type: 'left'; readonly unitId: number }
  | { readonly type: 'tax'; readonly faction: FactionId }
  | { readonly type: 'summer'; readonly visitors: number }
  | { readonly type: 'eliminated'; readonly faction: FactionId }
  | {
      readonly type: 'hit';
      readonly x: number;
      readonly y: number;
      readonly fromX?: number;
      readonly fromY?: number;
      readonly projectile?: ProjectileStyle;
    }
  | { readonly type: 'militaryQuirk'; readonly faction: FactionId; readonly unitId: number; readonly tag: MilitaryQuirkTag }
  | { readonly type: 'factionQuirk'; readonly faction: FactionId; readonly unitId: number; readonly tag: FactionQuirkTag; readonly count?: number }
  | { readonly type: 'died'; readonly unitId: number; readonly faction: FactionId; readonly x: number; readonly y: number; readonly kind?: UnitKind }
  | { readonly type: 'destroyed'; readonly buildingId: number; readonly faction: FactionId }
  | { readonly type: 'era'; readonly faction: FactionId; readonly era: number }
  | { readonly type: 'bribe'; readonly faction: FactionId; readonly buildingId: number; readonly worked: boolean }
  | { readonly type: 'researched'; readonly faction: FactionId; readonly techId: TechId; readonly targetFaction?: FactionId }
  | { readonly type: 'funds'; readonly faction: FactionId }
  | { readonly type: 'scandal'; readonly unitId: number; readonly onlookers: readonly number[] }
  | { readonly type: 'blessing'; readonly faction: FactionId; readonly buildingId: number }
  | { readonly type: 'vedenie'; readonly faction: FactionId; readonly buildingId: number }
  | { readonly type: 'faithCountdown'; readonly faction: FactionId; readonly started: boolean }
  | { readonly type: 'churchDestroyed'; readonly faction: FactionId; readonly lostFaith: number }
  | { readonly type: 'churchQuirk'; readonly faction: FactionId; readonly quirk: ChurchQuirkId; readonly buildingId: number }
  | { readonly type: 'monumentStarted'; readonly faction: FactionId; readonly kind: BuildingKind; readonly buildingId: number }
  | { readonly type: 'monumentFinished'; readonly faction: FactionId; readonly kind: BuildingKind; readonly buildingId: number }
  | {
      readonly type: 'monumentQuirk';
      readonly faction: FactionId;
      readonly kind: BuildingKind;
      readonly buildingId: number;
      readonly kindTag: 'trickle' | 'pause' | 'fee';
    }
  | { readonly type: 'cleanse'; readonly priestId: number; readonly targetId: number; readonly faction: FactionId }
  | {
      readonly type: 'converted';
      readonly unitId: number;
      readonly fromFaction: FactionId;
      readonly toFaction: FactionId;
      readonly priestId: number;
    }
  | { readonly type: 'faithCompleted'; readonly faction: FactionId }
  | { readonly type: 'won'; readonly faction: FactionId; readonly reason?: 'conquest' | 'faith' | 'campaign' };

export interface WorldOptions {
  readonly seed: number;
  /** Supply a ready map (tests); otherwise Romania is generated. */
  readonly map?: GameMap;
  /** Whether the Porte sends for tribute. Default: yes on Romania, no on a supplied map. */
  readonly haraci?: boolean;
  /** Peaceful mode disables automatic Faith Victory win/defeat countdowns. */
  readonly peaceful?: boolean;
  /** Map size scale (1 = 144×104 default, 1.5 = 216×156 bigger map). */
  readonly mapScale?: number;
  /** Whether to spawn Principatul Oltenia at Craiova in 5-faction mode. */
  readonly includeOltenia?: boolean;
  /** Campaign mode: disables automatic Conquest & Faith game-overs (delegated to CampaignRunner). */
  readonly campaignMode?: boolean;
  /** Optional subset of playable factions to spawn in setupRomania(); defaults to 4 or 5 factions. */
  readonly activeFactions?: readonly FactionId[];
  /** Optional per-faction starting place overrides (e.g. M7 Tara -> 'bucuresti' instead of 'targoviste'). */
  readonly startPlaces?: Readonly<Partial<Record<FactionId, keyof typeof PLACES>>>;
  /** Symmetric allied faction pairs initialized at match start. */
  readonly allies?: readonly (readonly [FactionId, FactionId])[];
  /** Whether Faith Victory (500 Credință + 60s countdown) is active. Default: true. */
  readonly allowFaithVictory?: boolean;
}

export interface WorldSnapshot {
  readonly version: 1;
  readonly olteniaBrawlTick?: number;
  readonly seed: number;
  readonly haraciOn: boolean;
  readonly peaceful?: boolean;
  readonly mapScale?: number;
  readonly includeOltenia?: boolean;
  readonly campaignMode?: boolean;
  readonly activeFactions?: readonly FactionId[];
  readonly startPlaces?: Readonly<Partial<Record<FactionId, keyof typeof PLACES>>>;
  readonly allyMask?: Record<FactionId, number>;
  readonly allowFaithVictory?: boolean;
  readonly faithCompletedFired?: Record<FactionId, boolean>;
  readonly tick: number;
  readonly nextId: number;
  readonly winner: FactionId | null;
  readonly winReason?: 'conquest' | 'faith' | 'campaign' | null;
  readonly rngState: number;
  readonly stock: Record<FactionId, StockSnapshot>;
  readonly faithFrac?: Record<FactionId, number>;
  readonly blessingCooldown?: Record<FactionId, number>;
  readonly vedenieTicks?: Record<FactionId, number>;
  readonly vedenieCooldown?: Record<FactionId, number>;
  readonly faithCountdown?: Record<FactionId, number>;
  readonly exploredRle?: readonly number[];
  readonly buff: Record<FactionId, number>;
  readonly abilityCooldown: Record<FactionId, number>;
  readonly era: Record<FactionId, number>;
  readonly haraci: Record<FactionId, Haraci>;
  readonly researched?: Record<FactionId, TechId[]>;
  readonly debuffs?: Record<FactionId, FactionDebuffs>;
  readonly units: UnitSnapshot[];
  readonly buildings: BuildingSnapshot[];
  readonly pending: Command[];
  readonly forestChanges: readonly (readonly [number, number])[];
  readonly customMap?: {
    readonly width: number;
    readonly height: number;
    readonly tiles: number[];
    readonly regions: number[];
    readonly wood: number[];
  };
}

type Target = { readonly unit: Unit; readonly building?: undefined } | { readonly building: Building; readonly unit?: undefined };

/**
 * The whole game state plus the rules that advance it. Pure logic: no
 * rendering, no input, no clocks. The only way to change it from outside is
 * `issue()` (queued) followed by `step()`, which is what makes replays,
 * saves and — later — lockstep multiplayer possible.
 */
export class World {
  readonly map: GameMap;
  readonly mapScale: number;
  readonly includeOltenia: boolean;
  readonly peaceful: boolean;
  readonly campaignMode: boolean;
  readonly activeFactions?: readonly FactionId[];
  readonly startPlaces?: Readonly<Partial<Record<FactionId, keyof typeof PLACES>>>;
  readonly allowFaithVictory: boolean;
  /** Symmetric per-faction alliance bitmask using `fogFactionBit(faction)`. */
  readonly allyMask: Record<FactionId, number> = perFaction(() => 0);
  /** Guard ensuring campaign Faith completion fires once per eligible streak. */
  readonly faithCompletedFired: Record<FactionId, boolean> = perFaction(() => false);
  readonly units: Unit[] = [];
  readonly buildings: Building[] = [];
  readonly stock: Record<FactionId, Stock> = perFaction(() => ({
    lemn: 50,
    prune: 30,
    palinca: 0,
    credinta: 0,
    fier: 0,
    tabla: 0,
  }));
  /** Fractional Faith accumulator in integer hundredths (100 = 1 Credință). */
  readonly faithFrac: Record<FactionId, number> = perFaction(() => 0);
  /** Ticks until each faction's Church blessing is ready again. */
  readonly blessingCooldown: Record<FactionId, number> = perFaction(() => 0);
  /** Remaining ticks of full-map Church Vedenie reveal per faction (0 when inactive). */
  readonly vedenieTicks: Record<FactionId, number> = perFaction(() => 0);
  /** Ticks until each faction's Church Vedenie charm can be cast again. */
  readonly vedenieCooldown: Record<FactionId, number> = perFaction(() => 0);
  /** Remaining ticks on each faction's Faith Victory countdown (0 when inactive). */
  readonly faithCountdown: Record<FactionId, number> = perFaction(() => 0);
  /** Deterministic bitpacked 3-state Fog of War grid. */
  readonly fog: FogOfWar;
  /** Ticks of "better after a drink" left per faction. */
  readonly buff: Record<FactionId, number> = perFaction(() => 0);
  /** Ticks until each faction's ability is ready again. */
  readonly abilityCooldown: Record<FactionId, number> = perFaction(() => 0);
  /** Index into ERAS for each faction; they advance separately. */
  readonly era: Record<FactionId, number> = perFaction(() => 0);
  /** What each faction owes the Porte right now. */
  readonly haraci: Record<FactionId, Haraci> = perFaction(() => ({ due: 0, amount: 0, asked: 0, refused: 0 }));
  /** Completed research per faction. */
  readonly researched: Record<FactionId, TechId[]> = perFaction(() => []);
  /** Active timed sabotage debuffs per faction. */
  readonly debuffs: Record<FactionId, FactionDebuffs> = perFaction(() => ({ dosar: 0, panaCurent: 0 }));
  /** The winning faction, if the match has concluded. */
  winner: FactionId | null = null;
  /** How the match was won. */
  winReason: 'conquest' | 'faith' | 'campaign' | null = null;
  tick = 0;
  /** Oltenia idle-brawl accumulator (ticks), see stepOlteniaBrawl. */
  olteniaBrawlTick = 0;

  /** Building id occupying each tile, 0 if none. */
  private readonly occupant: Int32Array;
  private readonly rng: Rng;
  private readonly seed: number;
  private readonly haraciOn: boolean;
  private readonly hasCustomMap: boolean;
  private nextId = 1;
  private pending: Command[] = [];
  private events: SimEvent[] = [];
  private readonly clearedForestTiles: number[] = [];
  private fogDirtyMask = ALL_FACTIONS_FOG_MASK;

  constructor(options: WorldOptions, skipSetup = false) {
    this.seed = options.seed;
    this.mapScale = options.mapScale ?? 1;
    this.includeOltenia = options.includeOltenia ?? false;
    this.peaceful = options.peaceful ?? false;
    this.campaignMode = options.campaignMode ?? false;
    this.activeFactions = options.activeFactions ? [...options.activeFactions] : undefined;
    this.startPlaces = options.startPlaces ? { ...options.startPlaces } : undefined;
    this.allowFaithVictory = options.allowFaithVictory ?? true;
    this.hasCustomMap = Boolean(options.map);
    this.map = options.map ?? generateRomania(options.seed, this.mapScale);
    this.occupant = new Int32Array(this.map.width * this.map.height);
    this.fog = new FogOfWar(this.map.width, this.map.height);
    this.rng = new Rng(options.seed);
    this.haraciOn = options.haraci ?? !options.map;
    if (options.allies) {
      for (const [a, b] of options.allies) this.setAllied(a, b, true);
    }
    if (!options.map && !skipSetup) this.setupRomania();
    if (!skipSetup) this.ensureFog();
  }

  toSnapshot(): WorldSnapshot {
    this.ensureFog();
    return {
      version: 1,
      olteniaBrawlTick: this.olteniaBrawlTick,
      seed: this.seed,
      haraciOn: this.haraciOn,
      peaceful: this.peaceful,
      mapScale: this.mapScale,
      includeOltenia: this.includeOltenia,
      campaignMode: this.campaignMode,
      activeFactions: this.activeFactions ? [...this.activeFactions] : undefined,
      startPlaces: this.startPlaces ? { ...this.startPlaces } : undefined,
      allyMask: perFaction((f) => this.allyMask[f]),
      allowFaithVictory: this.allowFaithVictory,
      faithCompletedFired: perFaction((f) => this.faithCompletedFired[f]),
      tick: this.tick,
      nextId: this.nextId,
      winner: this.winner,
      winReason: this.winReason,
      rngState: this.rng.getState(),
      stock: perFaction((f) => ({ ...this.stock[f] })),
      faithFrac: perFaction((f) => this.faithFrac[f]),
      blessingCooldown: perFaction((f) => this.blessingCooldown[f]),
      vedenieTicks: perFaction((f) => this.vedenieTicks[f]),
      vedenieCooldown: perFaction((f) => this.vedenieCooldown[f]),
      faithCountdown: perFaction((f) => this.faithCountdown[f]),
      exploredRle: encodeExploredRle(this.fog.cells),
      buff: perFaction((f) => this.buff[f]),
      abilityCooldown: perFaction((f) => this.abilityCooldown[f]),
      era: perFaction((f) => this.era[f]),
      haraci: perFaction((f) => ({ ...this.haraci[f] })),
      researched: perFaction((f) => [...this.researched[f]]),
      debuffs: perFaction((f) => ({ ...this.debuffs[f] })),
      units: this.units.map((u) => ({
        ...u,
        path: [...u.path],
        waypoints: [...u.waypoints],
        order:
          u.order.type === 'build' || u.order.type === 'garrison'
            ? { ...u.order, resume: u.order.resume ? { ...u.order.resume } : null }
            : { ...u.order },
      })),
      buildings: this.buildings.map((b) => ({
        ...b,
        queue: [...b.queue],
        queueCredinta: b.queueCredinta ? [...b.queueCredinta] : undefined,
        queueFier: b.queueFier ? [...b.queueFier] : undefined,
        queueTabla: b.queueTabla ? [...b.queueTabla] : undefined,
        queueBatch: b.queueBatch ? [...b.queueBatch] : undefined,
        queuePrune: b.queuePrune ? [...b.queuePrune] : undefined,
        queueLemn: b.queueLemn ? [...b.queueLemn] : undefined,
        rally: b.rally ? { ...b.rally } : null,
        garrison: (b.garrison ?? []).map((g) => ({
          ...g,
          resume: g.resume ? { ...g.resume } : null,
        })),
      })),
      pending: this.pending.map((c) => ('unitIds' in c ? { ...c, unitIds: [...c.unitIds] } : { ...c })),
      forestChanges: this.hasCustomMap ? [] : this.collectForestChanges(),
      customMap: this.hasCustomMap
        ? {
            width: this.map.width,
            height: this.map.height,
            tiles: Array.from(this.map.tiles),
            regions: Array.from(this.map.regions),
            wood: Array.from(this.map.wood),
          }
        : undefined,
    };
  }

  private collectForestChanges(): [number, number][] {
    const changes: [number, number][] = [];
    // Track tiles that started as forest (either have wood < WOOD_PER_FOREST, or became grass via clearing).
    for (const i of this.clearedForestTiles) changes.push([i, 0]);
    for (let i = 0; i < this.map.wood.length; i++) {
      const w = this.map.wood[i]!;
      if (w > 0 && w < WOOD_PER_FOREST) changes.push([i, w]);
    }
    return changes;
  }

  static fromSnapshot(snap: WorldSnapshot): World {
    let map: GameMap | undefined;
    if (snap.customMap) {
      map = new GameMap(snap.customMap.width, snap.customMap.height);
      map.tiles.set(snap.customMap.tiles);
      map.regions.set(snap.customMap.regions);
      map.wood.set(snap.customMap.wood);
    }
    const world = new World(
      {
        seed: snap.seed,
        map,
        haraci: snap.haraciOn,
        peaceful: snap.peaceful ?? false,
        mapScale: snap.mapScale ?? 1,
        includeOltenia: snap.includeOltenia ?? false,
        campaignMode: snap.campaignMode ?? false,
        activeFactions: snap.activeFactions,
        startPlaces: snap.startPlaces,
        allowFaithVictory: snap.allowFaithVictory ?? true,
      },
      true,
    );
    if (!snap.customMap) {
      for (const [i, w] of snap.forestChanges) {
        world.map.wood[i] = w;
        if (w === 0 && world.map.tiles[i] === Terrain.Forest) {
          world.map.tiles[i] = Terrain.Grass;
          world.clearedForestTiles.push(i);
        }
      }
    }
    world.tick = snap.tick;
    world.olteniaBrawlTick = snap.olteniaBrawlTick ?? 0;
    world.nextId = snap.nextId;
    world.winner = snap.winner;
    world.winReason = snap.winReason ?? (snap.winner !== null ? 'conquest' : null);
    world.rng.setState(snap.rngState);
    for (const f of ALL_FACTION_IDS) {
      if (snap.allyMask?.[f] !== undefined) world.allyMask[f] = snap.allyMask[f];
      if (snap.faithCompletedFired?.[f] !== undefined) {
        world.faithCompletedFired[f] = Boolean(snap.faithCompletedFired[f]);
      }
      if (snap.stock[f]) {
        world.stock[f] = {
          ...snap.stock[f],
          credinta: snap.stock[f].credinta ?? 0,
          fier: snap.stock[f].fier ?? 0,
          tabla: snap.stock[f].tabla ?? 0,
        };
      }
      world.faithFrac[f] = snap.faithFrac?.[f] ?? 0;
      world.blessingCooldown[f] = snap.blessingCooldown?.[f] ?? 0;
      world.vedenieTicks[f] = snap.vedenieTicks?.[f] ?? 0;
      world.vedenieCooldown[f] = snap.vedenieCooldown?.[f] ?? 0;
      world.faithCountdown[f] = snap.faithCountdown?.[f] ?? 0;
      if (snap.buff[f] !== undefined) world.buff[f] = snap.buff[f];
      if (snap.abilityCooldown[f] !== undefined) world.abilityCooldown[f] = snap.abilityCooldown[f];
      if (snap.era[f] !== undefined) world.era[f] = snap.era[f];
      if (snap.haraci[f]) world.haraci[f] = { ...snap.haraci[f] };
      if (snap.researched?.[f]) world.researched[f] = [...snap.researched[f]];
      if (snap.debuffs?.[f]) world.debuffs[f] = { ...snap.debuffs[f] };
    }
    for (const u of snap.units) {
      world.units.push({
        ...u,
        blessedTicks: u.blessedTicks ?? 0,
        scandalImmune: u.scandalImmune ?? 0,
        workBoost: u.workBoost ?? 0,
        speedBoost: u.speedBoost ?? 0,
        bowPause: u.bowPause ?? 0,
        convertCooldown: u.convertCooldown ?? 0,
        chantLeft: u.chantLeft ?? 0,
        chantTargetId: u.chantTargetId ?? 0,
        chargeCooldown: u.chargeCooldown ?? 0,
        quirkTick: u.quirkTick ?? 0,
        stubbornLeft: u.stubbornLeft ?? 0,
        intimidatedTicks: u.intimidatedTicks ?? 0,
        factionQuirkTick: u.factionQuirkTick ?? 0,
        drunkTicks: u.drunkTicks ?? 0,
        drunkNags: u.drunkNags ?? 0,
        waypoints: u.waypoints ? [...u.waypoints] : [],
        path: [...u.path],
        order:
          u.order.type === 'build' || u.order.type === 'garrison'
            ? { ...u.order, resume: u.order.resume ? { ...u.order.resume } : null }
            : { ...u.order },
      });
    }
    for (const b of snap.buildings) {
      const copy: Building = {
        ...b,
        faithTick: b.faithTick ?? 0,
        monumentTick: b.monumentTick ?? 0,
        queue: [...b.queue],
        queueCredinta: b.queueCredinta ? [...b.queueCredinta] : undefined,
        queueFier: b.queueFier ? [...b.queueFier] : undefined,
        queueTabla: b.queueTabla ? [...b.queueTabla] : undefined,
        queueBatch: b.queueBatch ? [...b.queueBatch] : undefined,
        queuePrune: b.queuePrune ? [...b.queuePrune] : undefined,
        queueLemn: b.queueLemn ? [...b.queueLemn] : undefined,
        rally: b.rally ? { ...b.rally } : null,
        garrison: (b.garrison ?? []).map((g) => ({
          ...g,
          resume: g.resume ? { ...g.resume } : null,
        })),
      };
      world.buildings.push(copy);
      const def = BUILDINGS[copy.kind];
      for (let dy = 0; dy < def.size; dy++) {
        for (let dx = 0; dx < def.size; dx++) {
          const idx = world.map.index(copy.tx + dx, copy.ty + dy);
          world.occupant[idx] = copy.id;
          if (def.blocks) world.map.blocked[idx] = 1;
          if (copy.kind === 'poarta') world.map.gateOwner[idx] = factionCode(copy.faction);
          if (copy.kind === 'pod' && copy.done) world.map.bridge[idx] = 1;
        }
      }
    }
    world.pending = snap.pending.map((c) => ('unitIds' in c ? { ...c, unitIds: [...c.unitIds] } : { ...c }));
    if (snap.exploredRle) {
      decodeExploredRle(snap.exploredRle, world.fog.cells);
    }
    world.fogDirtyMask = ALL_FACTIONS_FOG_MASK;
    world.ensureFog();
    return world;
  }

  /** 1600: Alba Iulia, Iași, Târgoviște, Constanța (and Craiova when Oltenia joins). */
  private setupRomania(): void {
    const s = this.mapScale;
    const allStarts: readonly [Exclude<FactionId, 'otomani'>, keyof typeof PLACES][] = [
      ['ardeal', 'albaIulia'],
      ['moldova', 'iasi'],
      ['tara', 'targoviste'],
      ['dobrogea', 'constanta'],
      ['oltenia', 'craiova'],
    ];
    const starts = this.activeFactions
      ? allStarts.filter(([f]) => this.activeFactions!.includes(f))
      : allStarts.filter(([f]) => f !== 'oltenia' || this.includeOltenia);
    for (const [faction, defaultPlace] of starts) {
      const placeKey = this.startPlaces?.[faction] ?? defaultPlace;
      const town = placeTile(PLACES[placeKey], s);
      const site = nearestTile(this.map, town.x - 1, town.y - 1, (_i, x, y) => this.canPlace('curte', x, y));
      const cx = site % this.map.width;
      const cy = (site - cx) / this.map.width;
      this.placeBuilding('curte', faction, cx, cy, true);
      this.spawnGroup(faction, 3, cx + 1, cy + BUILDINGS.curte.size);
    }
  }

  /** Spawn peasants on free meadow tiles as close as possible to (tx, ty). */
  private spawnGroup(faction: FactionId, count: number, tx: number, ty: number): void {
    const taken = new Set<number>();
    for (let n = 0; n < count; n++) {
      const tile = nearestTile(
        this.map,
        tx,
        ty,
        (i, x, y) => this.map.tiles[i] === Terrain.Grass && this.map.isPassable(x, y) && !taken.has(i),
      );
      if (tile === -1) return;
      taken.add(tile);
      const x = tile % this.map.width;
      this.spawnUnit(faction, x, (tile - x) / this.map.width);
    }
  }

  // --- Queries ---------------------------------------------------------------

  getUnit(id: number): Unit | undefined {
    return this.units.find((u) => u.id === id);
  }

  getBuilding(id: number): Building | undefined {
    return this.buildings.find((b) => b.id === id);
  }

  buildingAt(tx: number, ty: number): Building | undefined {
    if (!this.map.inBounds(tx, ty)) return undefined;
    const id = this.occupant[this.map.index(tx, ty)]!;
    return id === 0 ? undefined : this.getBuilding(id);
  }

  unitCount(faction: FactionId, kind?: UnitKind): number {
    let n = 0;
    for (const u of this.units) if (u.faction === faction && (kind === undefined || u.kind === kind)) n++;
    if (kind === undefined || kind === 'taran') {
      for (const b of this.buildings) {
        if (b.faction === faction && b.garrison) n += b.garrison.length;
      }
    }
    return n;
  }

  garrisonCap(building: Building): number {
    if (building.kind === 'biserica') return CHURCHES[building.faction].garrisonCap;
    if (isMonumentKind(building.kind)) return monumentProfile(building.faction, building.kind)?.garrisonCap ?? 0;
    return BUILDINGS[building.kind].garrisonCap ?? 0;
  }

  garrisonCount(building: Building): number {
    return building.garrison?.length ?? 0;
  }

  canGarrison(faction: FactionId, building: Building): boolean {
    return (
      building.faction === faction &&
      building.done &&
      this.garrisonCount(building) < this.garrisonCap(building)
    );
  }

  /** The faction's (first) finished court, if it still stands. */
  courtOf(faction: FactionId): Building | undefined {
    return this.buildings.find((b) => b.faction === faction && b.kind === 'curte' && b.done);
  }

  /** Peasants currently assigned to pick plums in an orchard. */
  orchardWorkers(buildingId: number): number {
    let n = 0;
    for (const u of this.units) {
      if (u.order.type === 'gather' && u.order.buildingId === buildingId) n++;
    }
    return n;
  }

  private markFogDirty(faction: FactionId): void {
    this.fogDirtyMask |= fogFactionBit(faction);
  }

  /** Recompute bitpacked Fog of War vision if any unit, building, or vision tech changed since last pass. */
  ensureFog(): void {
    if (this.fogDirtyMask === 0) return;
    const mask = this.fogDirtyMask;
    this.fogDirtyMask = 0;
    this.fog.recompute(this.units, this.buildings, (f) => this.hasTech(f, 'tinta_sticla'), mask);
  }

  /** Monotonic counter incremented when Fog of War visibility or Vedenie reveal changes. */
  fogVersion(): number {
    this.ensureFog();
    return this.fog.version;
  }

  /** Monotonic counter incremented only when `faction`'s Fog of War visibility or Vedenie reveal changes. */
  fogVersionFor(faction: FactionId): number {
    this.ensureFog();
    return this.fog.versionFor(faction);
  }

  /** Fog state (`0 = Unexplored`, `1 = Explored`, `2 = Visible`) for `faction` at tile `(tx, ty)`. */
  fogState(faction: FactionId, tx: number, ty: number): FogState {
    this.ensureFog();
    return this.fog.stateOf(faction, tx, ty, this.vedenieTicks[faction] > 0);
  }

  /** True when `(tx, ty)` is Explored or currently Visible for `faction`. */
  isTileExploredOrVisible(faction: FactionId, tx: number, ty: number): boolean {
    this.ensureFog();
    return this.fog.isExploredOrVisible(faction, tx, ty, this.vedenieTicks[faction] > 0);
  }

  /** True when `target` is owned by `viewer` or stands on a currently `Visible` tile for `viewer`. */
  isUnitVisibleTo(viewer: FactionId, target: Unit): boolean {
    if (target.faction === viewer) return true;
    const tx = Math.max(0, Math.min(this.map.width - 1, Math.floor(target.x / SUB)));
    const ty = Math.max(0, Math.min(this.map.height - 1, Math.floor(target.y / SUB)));
    return this.fogState(viewer, tx, ty) === 2;
  }

  /** True when `b` is owned by `viewer`, `vedenieTicks` is active, or any tile in its footprint is `Visible`. */
  isBuildingVisibleTo(viewer: FactionId, b: Building): boolean {
    if (b.faction === viewer) return true;
    if (this.vedenieTicks[viewer] > 0) return true;
    const size = BUILDINGS[b.kind].size;
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        if (this.fogState(viewer, b.tx + dx, b.ty + dy) === 2) return true;
      }
    }
    return false;
  }

  canPlace(
    kind: BuildingKind,
    tx: number,
    ty: number,
    faction?: FactionId,
    pendingExtras?: ReadonlyArray<{ readonly tx: number; readonly ty: number }>,
  ): boolean {
    if (faction && isMonumentKind(kind) && !this.canBuild(faction, kind)) return false;
    const def = BUILDINGS[kind];
    const size = def.size;
    if (def.needsWaterOrFord) {
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) {
          const x = tx + dx;
          const y = ty + dy;
          if (!this.map.inBounds(x, y)) return false;
          if (faction && this.fogState(faction, x, y) === 0) return false;
          const t = this.map.terrainAt(x, y);
          if (t !== Terrain.Water && t !== Terrain.Ford) return false;
          if (this.occupant[this.map.index(x, y)] !== 0) return false;
          if (pendingExtras?.some((p) => p.tx === x && p.ty === y)) return false;
        }
      }
      const dirs = [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ] as const;
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) {
          const x = tx + dx;
          const y = ty + dy;
          for (const [ox, oy] of dirs) {
            const nx = x + ox;
            const ny = y + oy;
            if (!this.map.inBounds(nx, ny)) continue;
            const nt = this.map.terrainAt(nx, ny);
            if (nt === Terrain.Grass || nt === Terrain.Forest || nt === Terrain.Ford) return true;
            if (this.buildingAt(nx, ny)?.kind === 'pod') return true;
            if (pendingExtras?.some((p) => p.tx === nx && p.ty === ny)) return true;
          }
        }
      }
      return false;
    }
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const x = tx + dx;
        const y = ty + dy;
        if (!this.map.inBounds(x, y)) return false;
        if (faction && this.fogState(faction, x, y) === 0) return false;
        if (this.map.terrainAt(x, y) !== Terrain.Grass) return false;
        if (this.occupant[this.map.index(x, y)] !== 0) return false;
      }
    }
    if (!def.needsWater) return true;
    // A fishery needs a shore: some water right next to the footprint.
    for (let dy = -1; dy <= size; dy++) {
      for (let dx = -1; dx <= size; dx++) {
        if (!this.map.inBounds(tx + dx, ty + dy)) continue;
        const t = this.map.terrainAt(tx + dx, ty + dy);
        if (t === Terrain.Water || t === Terrain.Ford) return true;
      }
    }
    return false;
  }

  /** True if any tile on the 1-tile Chebyshev border around `[tx..tx+size-1, ty..ty+size-1]` is Mountain. */
  isFootprintNearMountain(tx: number, ty: number, size: number): boolean {
    for (let dy = -1; dy <= size; dy++) {
      for (let dx = -1; dx <= size; dx++) {
        if (dx >= 0 && dx < size && dy >= 0 && dy < size) continue;
        const x = tx + dx;
        const y = ty + dy;
        if (!this.map.inBounds(x, y)) continue;
        if (this.map.terrainAt(x, y) === Terrain.Mountain) return true;
      }
    }
    return false;
  }

  /** True if any tile on the 1-tile Chebyshev border around `building`'s footprint is Mountain. */
  isBuildingNearMountain(building: Building): boolean {
    return this.isFootprintNearMountain(building.tx, building.ty, BUILDINGS[building.kind].size);
  }

  /** Factions that still have a court. */
  alive(): FactionId[] {
    return PLAYABLE_FACTION_IDS.filter((f) => this.buildings.some((b) => b.faction === f && b.kind === 'curte'));
  }

  /** Everyone who fights without being told to. */
  fighterCount(faction: FactionId): number {
    let n = 0;
    for (const u of this.units) if (u.faction === faction && isFighter(u.kind)) n++;
    return n;
  }

  /** Living, finished Era Monuments owned by `faction`. */
  finishedMonuments(faction: FactionId): Building[] {
    return this.buildings.filter((b) => b.faction === faction && b.done && b.hp > 0 && isMonumentKind(b.kind));
  }

  private monumentSum(faction: FactionId, pick: (p: MonumentProfile) => number | undefined): number {
    let total = 0;
    for (const b of this.buildings) {
      if (b.faction !== faction || !b.done || b.hp <= 0 || !isMonumentKind(b.kind)) continue;
      const p = monumentProfile(faction, b.kind);
      if (p) total += pick(p) ?? 0;
    }
    return total;
  }

  private monumentMax(faction: FactionId, pick: (p: MonumentProfile) => number | undefined): number {
    let best = 0;
    for (const b of this.buildings) {
      if (b.faction !== faction || !b.done || b.hp <= 0 || !isMonumentKind(b.kind)) continue;
      const p = monumentProfile(faction, b.kind);
      if (p) best = Math.max(best, pick(p) ?? 0);
    }
    return best;
  }

  /** Effective defensive firing range in sub-units for `turn`, garrisoned buildings, and firing Monuments. */
  towerRangeFor(faction: FactionId): number {
    return TOWER_RANGE + this.monumentSum(faction, (p) => p.towerRangeBonus) * SUB;
  }

  /** Effective Dobrogea beach ability radius in sub-units. */
  plajaRadiusFor(faction: FactionId): number {
    const bonus = this.monumentSum(faction, (p) => p.plajaRadiusBonusPercent);
    return bonus > 0 ? Math.floor((BEACH_RADIUS * (100 + bonus)) / 100) : BEACH_RADIUS;
  }

  /** Effective wood & food cost to advance into the next era for `faction`. */
  eraCost(faction: FactionId): { lemn: number; prune: number } {
    const next = ERAS[this.era[faction] + 1];
    if (!next) return { lemn: 0, prune: 0 };
    const discount = Math.min(90, this.monumentSum(faction, (p) => p.eraTechCostDiscountPercent));
    if (discount <= 0) return { lemn: next.advanceLemn, prune: next.advancePrune };
    return {
      lemn: Math.floor((next.advanceLemn * (100 - discount)) / 100),
      prune: Math.floor((next.advancePrune * (100 - discount)) / 100),
    };
  }

  /** Effective bribe prune cost for `faction`. */
  bribeCost(faction: FactionId): number {
    const discount = Math.min(90, this.monumentSum(faction, (p) => p.bribeCostDiscountPercent));
    return discount > 0 ? Math.max(1, Math.floor((BRIBE_PRUNE * (100 - discount)) / 100)) : BRIBE_PRUNE;
  }

  /** Effective research cost for `techId` owned by `faction`. */
  researchCost(
    faction: FactionId,
    techId: TechId,
  ): { lemn: number; prune: number; credinta: number; fier: number; tabla: number } {
    const def = TECHS[techId];
    if (!def) return { lemn: 0, prune: 0, credinta: 0, fier: 0, tabla: 0 };
    const discount = Math.min(90, this.monumentSum(faction, (p) => p.eraTechCostDiscountPercent));
    const scale = (v: number) => (discount > 0 ? Math.floor((v * (100 - discount)) / 100) : v);
    return {
      lemn: scale(def.costLemn),
      prune: scale(def.costPrune),
      credinta: def.costCredinta ?? 0,
      fier: scale(def.costFier ?? 0),
      tabla: scale(def.costTabla ?? 0),
    };
  }

  /** A price in this faction's current era (half in the Epoca de Aur, dearer today). */
  private price(faction: FactionId, base: number): number {
    return Math.ceil((base * ERAS[this.era[faction]]!.costPercent) / 100);
  }

  buildingCost(faction: FactionId, kind: BuildingKind): number {
    const base = BUILDINGS[kind].costLemn;
    let scaled = base;
    if (kind === 'biserica') {
      scaled = Math.round((base * CHURCHES[faction].costPercent) / 100);
    } else if (isMonumentKind(kind)) {
      const profile = monumentProfile(faction, kind);
      scaled = Math.round((base * (profile?.costPercent ?? 100)) / 100);
    }
    return this.price(faction, scaled);
  }

  buildingFoodCost(faction: FactionId, kind: BuildingKind): number {
    const base = BUILDINGS[kind].costPrune ?? 0;
    let pct = 100;
    let onStartFee = 0;
    if (kind === 'biserica') {
      pct = CHURCHES[faction].costPercent;
    } else if (isMonumentKind(kind)) {
      const profile = monumentProfile(faction, kind);
      pct = profile?.pruneCostPercent ?? profile?.costPercent ?? 100;
      onStartFee = profile?.onStartPruneFee ?? 0;
    }
    const scaled = Math.round((base * pct) / 100);
    return this.price(faction, scaled) + onStartFee;
  }

  /** Effective iron (`fier`) cost to place `kind` in `faction`'s current era. */
  buildingFierCost(faction: FactionId, kind: BuildingKind): number {
    const base = BUILDINGS[kind].costFier ?? 0;
    return base > 0 ? this.price(faction, base) : 0;
  }

  /** Effective sheet metal (`tabla`) cost to place `kind` in `faction`'s current era. */
  buildingTablaCost(faction: FactionId, kind: BuildingKind): number {
    const base = BUILDINGS[kind].costTabla ?? 0;
    return base > 0 ? this.price(faction, base) : 0;
  }

  private priestPoolCount(faction: FactionId): number {
    let n = 0;
    for (const u of this.units) if (u.faction === faction && u.kind === 'preot' && u.hp > 0) n++;
    for (const b of this.buildings) {
      if (b.faction !== faction || b.hp <= 0) continue;
      for (const k of b.queue) if (k === 'preot') n++;
    }
    return n;
  }

  unitCost(
    faction: FactionId,
    kind: UnitKind,
  ): { prune: number; lemn: number; credinta: number; fier: number; tabla: number } {
    const def = unitEffectiveDef(faction, kind, this.era[faction]);
    let costPrune = def.costPrune;
    let costLemn = def.costLemn;
    if (faction === 'tara' && kind === 'calaras' && this.era[faction] >= LAST_ERA) {
      costPrune = Math.floor((costPrune * TARA_ERA4_CAR_COST_PERCENT) / 100);
      costLemn = Math.floor((costLemn * TARA_ERA4_CAR_COST_PERCENT) / 100);
    }
    let credinta = this.price(faction, def.costCredinta ?? 0);
    if (kind === 'preot' && credinta > 0 && this.priestPoolCount(faction) === 0) {
      credinta = 0;
    }
    const metal = unitMetalBaseCost(faction, kind, this.era[faction]);
    return {
      prune: this.price(faction, costPrune),
      lemn: this.price(faction, costLemn),
      credinta,
      fier: metal.fier > 0 ? this.price(faction, metal.fier) : 0,
      tabla: metal.tabla > 0 ? this.price(faction, metal.tabla) : 0,
    };
  }

  /** Effective walking speed in sub-units per tick including potcoave_foc and Tara Era 4 car bonus. */
  effectiveSpeedFor(faction: FactionId, kind: UnitKind): number {
    const def = FACTIONS[faction].units[kind];
    let speed = Math.floor((BASE_SPEED * (def.speedPercent ?? FACTIONS[faction].speedPercent)) / 100);
    if (kind === 'calaras') {
      if (this.hasTech(faction, 'potcoave_foc')) {
        speed = Math.floor((speed * POTCOAVE_SPEED_PERCENT) / 100);
      }
      if (faction === 'tara' && this.era[faction] >= LAST_ERA) {
        speed = Math.floor((speed * TARA_ERA4_CAR_SPEED_PERCENT) / 100);
      }
    }
    return speed;
  }

  trainTime(faction: FactionId, kind: UnitKind): number {
    const base = unitEffectiveDef(faction, kind, this.era[faction]).trainTicks;
    let ticks = Math.ceil((base * ERAS[this.era[faction]]!.trainTimePercent) / 100);
    if (kind === 'smecher') {
      const discount = Math.min(90, this.monumentSum(faction, (p) => p.smecherTrainDiscountPercent));
      if (discount > 0) ticks = Math.max(1, Math.floor((ticks * (100 - discount)) / 100));
    }
    return ticks;
  }

  /** How many people the faction has room for. */
  unitCap(faction: FactionId): number {
    let houses = 0;
    let hans = 0;
    let blocks = 0;
    let monumentPop = 0;
    for (const b of this.buildings) {
      if (b.faction !== faction || !b.done) continue;
      if (b.kind === 'casa') houses++;
      else if (b.kind === 'han') hans++;
      else if (b.kind === 'bloc') blocks++;
      else if (isMonumentKind(b.kind)) {
        monumentPop += monumentProfile(faction, b.kind)?.popCapBonus ?? 0;
      }
    }
    const maxCap = houses > 0 || hans > 0 ? MAX_UNIT_CAP + 12 : MAX_UNIT_CAP;
    return (
      Math.min(maxCap, BASE_UNIT_CAP + houses * UNITS_PER_CASA + hans * UNITS_PER_HAN + blocks * UNITS_PER_BLOC) +
      monumentPop
    );
  }

  hasTech(faction: FactionId, techId: TechId): boolean {
    return this.researched[faction].includes(techId);
  }

  /** Technologies this building can research right now. */
  availableTechs(building: Building): TechDef[];
  availableTechs(faction: FactionId, building: Building): readonly TechId[];
  availableTechs(arg1: Building | FactionId, arg2?: Building): TechDef[] | readonly TechId[] {
    if (typeof arg1 === 'string') {
      return this.eligibleTechs(arg1, arg2!).map((t) => t.id);
    }
    return this.eligibleTechs(arg1.faction, arg1);
  }

  private eligibleTechs(faction: FactionId, building: Building): TechDef[] {
    if (building.faction !== faction || !building.done || building.researching) return [];
    const era = this.era[faction];
    return TECH_IDS.map((id) => TECHS[id]).filter(
      (t) =>
        t.building === building.kind &&
        era >= t.era &&
        (!t.only || t.only === faction) &&
        !this.hasTech(faction, t.id) &&
        !this.buildings.some((b) => b.faction === faction && b.researching === t.id),
    );
  }

  canResearch(faction: FactionId, building: Building, techId: TechId): boolean {
    if (building.faction !== faction || !building.done || building.researching) return false;
    const def = TECHS[techId];
    if (!def || def.building !== building.kind || this.era[faction] < def.era) return false;
    if (def.only && def.only !== faction) return false;
    if (this.hasTech(faction, techId)) return false;
    if (this.buildings.some((b) => b.faction === faction && b.researching === techId)) return false;
    const stock = this.stock[faction];
    const cost = this.researchCost(faction, techId);
    return (
      stock.lemn >= cost.lemn &&
      stock.prune >= cost.prune &&
      stock.credinta >= cost.credinta &&
      stock.fier >= cost.fier &&
      stock.tabla >= cost.tabla
    );
  }

  /** Whether the faction's era knows how to build this at all (and Monument limit-1 holds). */
  canBuild(faction: FactionId, kind: BuildingKind): boolean {
    const def = BUILDINGS[kind];
    if (kind === 'curte' || (def.only && def.only !== faction)) return false;
    if (this.era[faction] < def.era) return false;
    if (isMonumentKind(kind) && this.buildings.some((b) => b.faction === faction && b.kind === kind && b.hp > 0)) {
      return false;
    }
    return true;
  }

  canAfford(faction: FactionId, kind: BuildingKind): boolean {
    const stock = this.stock[faction];
    return (
      stock.lemn >= this.buildingCost(faction, kind) &&
      stock.prune >= this.buildingFoodCost(faction, kind) &&
      stock.fier >= this.buildingFierCost(faction, kind) &&
      stock.tabla >= this.buildingTablaCost(faction, kind)
    );
  }

  canBless(faction: FactionId, building: Building): boolean {
    return (
      building.done &&
      building.kind === 'biserica' &&
      building.faction === faction &&
      this.stock[faction].credinta >= BLESSING_COST &&
      this.blessingCooldown[faction] === 0
    );
  }

  canVedenie(faction: FactionId, building: Building): boolean {
    return (
      building.done &&
      building.hp > 0 &&
      building.kind === 'biserica' &&
      building.faction === faction &&
      this.stock[faction].credinta >= VEDENIE_COST &&
      this.vedenieCooldown[faction] === 0
    );
  }

  /** What this building can train right now (the court stops in the present; tun unlocks in Era 2). */
  trainable(building: Building): readonly UnitKind[] {
    if (building.kind === 'curte' && this.era[building.faction] >= LAST_ERA) return [];
    if (building.kind === 'asediu' && this.era[building.faction] < 2) {
      return BUILDINGS.asediu.trains.filter((k) => k !== 'tun');
    }
    return BUILDINGS[building.kind].trains;
  }

  /** Whether this building can queue one more unit (of `kind`, or its first). */
  canTrain(faction: FactionId, building: Building, kind?: UnitKind): boolean {
    const options = this.trainable(building);
    const wanted = kind ?? options[0];
    if (!wanted || !options.includes(wanted) || !building.done || building.faction !== faction) return false;
    const cost = this.unitCost(faction, wanted);
    const stock = this.stock[faction];
    return (
      stock.prune >= cost.prune &&
      stock.lemn >= cost.lemn &&
      stock.credinta >= cost.credinta &&
      stock.fier >= cost.fier &&
      stock.tabla >= cost.tabla &&
      this.unitCount(faction) + this.queuedUnits(faction) + this.unitBatchSize(faction, wanted) <= this.unitCap(faction)
    );
  }

  /** Units waiting in `building`'s queue, packs counted fully; optionally only of `kind`. */
  queuedUnitsAt(building: Building, kind?: UnitKind): number {
    const batches =
      building.queueBatch && building.queueBatch.length === building.queue.length ? building.queueBatch : undefined;
    let n = 0;
    for (let i = 0; i < building.queue.length; i++) {
      if (kind === undefined || building.queue[i] === kind) n += batches?.[i] ?? 1;
    }
    return n;
  }

  queuedUnits(faction: FactionId): number {
    let n = 0;
    for (const b of this.buildings) if (b.faction === faction) n += this.queuedUnitsAt(b);
    return n;
  }

  /** Units one queued slot of `kind` will spawn for `faction` right now. */
  unitBatchSize(faction: FactionId, kind: UnitKind): number {
    return unitBatchSize(faction, kind, this.era[faction]);
  }

  /** Whether the faction can start moving into the next era. */
  canAdvance(faction: FactionId): boolean {
    const court = this.courtOf(faction);
    const next = ERAS[this.era[faction] + 1];
    if (!court || !next || court.advanceLeft > 0) return false;
    const stock = this.stock[faction];
    const cost = this.eraCost(faction);
    return stock.lemn >= cost.lemn && stock.prune >= cost.prune;
  }

  /** Whether there is something at this building a bribe could hurry along. */
  canBribe(faction: FactionId, building: Building): boolean {
    if (building.faction !== faction || this.era[faction] < BRIBE_ERA) return false;
    if (this.stock[faction].prune < this.bribeCost(faction)) return false;
    return this.isBusy(building);
  }

  abilityReady(faction: FactionId): boolean {
    return (
      this.abilityCooldown[faction] === 0 &&
      this.stock[faction].palinca >= FACTIONS[faction].ability.costPalinca
    );
  }

  /** True when `a` and `b` are the same faction or share a symmetric alliance. */
  areAllies(a: FactionId, b: FactionId): boolean {
    return a === b || (this.allyMask[a] & fogFactionBit(b)) !== 0;
  }

  /** True when `a` and `b` are not allied. */
  areHostile(a: FactionId, b: FactionId): boolean {
    return !this.areAllies(a, b);
  }

  /** Set or clear a symmetric alliance between `a` and `b`, cancelling mutual attack/convert orders when allied. */
  setAllied(a: FactionId, b: FactionId, allied: boolean): void {
    if (a === b) return;
    const bitA = fogFactionBit(a);
    const bitB = fogFactionBit(b);
    if (allied) {
      this.allyMask[a] |= bitB;
      this.allyMask[b] |= bitA;
      for (const u of this.units) {
        if (u.faction !== a && u.faction !== b) continue;
        const otherFaction = u.faction === a ? b : a;
        if (u.order.type === 'attack') {
          const cur = this.getUnit(u.order.current) ?? this.getBuilding(u.order.current);
          const tgt = this.getUnit(u.order.target) ?? this.getBuilding(u.order.target);
          if (cur?.faction === otherFaction || tgt?.faction === otherFaction) {
            u.order = { type: 'idle' };
            u.path.length = 0;
            u.chantLeft = 0;
            u.chantTargetId = 0;
          }
        } else if (u.order.type === 'convert') {
          const tgt = this.getUnit(u.order.targetId);
          if (tgt?.faction === otherFaction) {
            u.order = { type: 'idle' };
            u.path.length = 0;
            u.chantLeft = 0;
            u.chantTargetId = 0;
          }
        }
      }
    } else {
      this.allyMask[a] &= ~bitB;
      this.allyMask[b] &= ~bitA;
    }
  }

  /** What an 'act' command from this faction would do at a tile. */
  describeTarget(faction: FactionId, tx: number, ty: number): ActKind {
    const building = this.buildingAt(tx, ty);
    if (building) {
      if (this.areHostile(faction, building.faction)) return 'attack';
      if (building.faction !== faction) return 'move';
      if (!building.done) return 'build';
      if (building.kind === 'livada' && building.hp >= building.maxHp) return 'plums';
      if (building.hp < building.maxHp) return 'build';
      if (building.kind === 'livada') return 'plums';
      if (
        (building.kind === 'turn' || building.kind === 'biserica' || isMonumentKind(building.kind)) &&
        this.canGarrison(faction, building)
      ) {
        return 'garrison';
      }
      return 'move';
    }
    if (this.map.inBounds(tx, ty)) {
      const i = this.map.index(tx, ty);
      if (this.map.tiles[i] === Terrain.Forest && this.map.wood[i]! > 0) return 'wood';
    }
    return 'move';
  }

  isMoving(unit: Unit): boolean {
    return unit.x !== unit.prevX || unit.y !== unit.prevY;
  }

  /** Chopping, picking, hammering or swinging: used for the work animation. */
  isWorking(unit: Unit): boolean {
    if (unit.drink > 0 || unit.stun > 0 || unit.bowPause > 0) return false;
    const o = unit.order;
    if (o.type === 'gather' || o.type === 'build') return o.phase === 'working';
    return o.type === 'attack' && unit.path.length === 0 && !this.isMoving(unit);
  }

  /** Events since the last call; for the renderer only. */
  drainEvents(): SimEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  // --- Setup helpers (also used by tests) -------------------------------------

  /** `back` is only passed when an existing unit comes back (e.g. out of a shelter). */
  spawnUnit(
    faction: FactionId,
    tx: number,
    ty: number,
    kind: UnitKind = 'taran',
    back?: { readonly id: number; readonly hp: number; readonly maxHp: number },
  ): Unit {
    const def = unitEffectiveDef(faction, kind, this.era[faction]);
    const x = tx * SUB + HALF;
    const y = ty * SUB + HALF;
    let maxHp = back?.maxHp ?? def.hp;
    let hp = back?.hp ?? def.hp;
    if (!back && (kind === 'berbec' || kind === 'tun') && this.hasTech(faction, 'fara_autorizatie')) {
      const gain = Math.floor((maxHp * (FARA_AUTORIZATIE_HP_PERCENT - 100)) / 100);
      maxHp += gain;
      hp += gain;
    }
    const id = back?.id ?? this.nextId++;
    const unit: Unit = {
      id,
      faction,
      kind,
      x,
      y,
      prevX: x,
      prevY: y,
      path: [],
      speed: this.effectiveSpeedFor(faction, kind),
      facing: 1,
      order: { type: 'idle' },
      hp,
      maxHp,
      damage: def.damage,
      attackCooldown: def.cooldown,
      cooldown: 0,
      shield: 0,
      carryKind: 'lemn',
      carryAmount: 0,
      drink: 0,
      stun: 0,
      scandalIn: kind === 'smecher' ? SCANDAL_MIN_GAP + this.rng.int(SCANDAL_GAP_SPREAD) : 0,
      expires: 0,
      blessedTicks: 0,
      scandalImmune: 0,
      workBoost: 0,
      speedBoost: 0,
      bowPause: 0,
      convertCooldown: 0,
      chantLeft: 0,
      chantTargetId: 0,
      chargeCooldown: 0,
      quirkTick: 0,
      stubbornLeft: 0,
      intimidatedTicks: 0,
      drunkTicks: 0,
      drunkNags: 0,
      waypoints: [],
      factionQuirkTick:
        faction === 'ardeal' && kind === 'taran' ? ARDEAL_COFFEE_FIRST_BASE + ((id * 37) % ARDEAL_COFFEE_FIRST_SPREAD) : 0,
    };
    this.units.push(unit);
    this.markFogDirty(faction);
    return unit;
  }

  placeBuilding(kind: BuildingKind, faction: FactionId, tx: number, ty: number, done: boolean): Building {
    const def = BUILDINGS[kind];
    const mProfile = monumentProfile(faction, kind);
    const baseHp = mProfile
      ? (mProfile.hpOverride ?? Math.round((def.hp * (mProfile.hpPercent ?? 100)) / 100))
      : def.hp;
    let maxHp = Math.floor((baseHp * FACTIONS[faction].buildingHpPercent) / 100);
    if (kind === 'biserica') maxHp = Math.floor((maxHp * CHURCHES[faction].hpPercent) / 100);
    if (this.hasTech(faction, 'zidarie')) maxHp = Math.floor(maxHp * 1.25);
    let buildTicks = Math.floor((def.buildTicks * FACTIONS[faction].buildTimePercent) / 100);
    if (kind === 'biserica') buildTicks = Math.floor((buildTicks * CHURCHES[faction].buildTimePercent) / 100);
    if (mProfile?.buildTimePercent) buildTicks = Math.floor((buildTicks * mProfile.buildTimePercent) / 100);
    const building: Building = {
      id: this.nextId++,
      kind,
      faction,
      tx,
      ty,
      hp: maxHp,
      maxHp,
      buildLeft: done ? 0 : buildTicks,
      done,
      queue: [],
      trainLeft: 0,
      distillLeft: 0,
      sawLeft: 0,
      advanceLeft: 0,
      faithTick: 0,
      monumentTick: 0,
      rally: null,
      researching: null,
      researchLeft: 0,
      garrison: [],
    };
    this.buildings.push(building);
    this.markFogDirty(faction);
    const fCode = factionCode(faction);
    for (let dy = 0; dy < def.size; dy++) {
      for (let dx = 0; dx < def.size; dx++) {
        const i = this.map.index(tx + dx, ty + dy);
        this.occupant[i] = building.id;
        if (def.blocks) this.map.blocked[i] = 1;
        if (kind === 'poarta') this.map.gateOwner[i] = fCode;
        if (kind === 'pod' && done) this.map.bridge[i] = 1;
      }
    }
    return building;
  }

  /** Set a faction's era deterministically (clamped to `[0, LAST_ERA]`). */
  setFactionEra(faction: FactionId, era: number): void {
    const clamped = Math.max(0, Math.min(LAST_ERA, Math.floor(era)));
    this.era[faction] = clamped;
    if (faction === 'tara' && clamped >= LAST_ERA) {
      for (const u of this.units) {
        if (u.faction === 'tara' && u.kind === 'calaras' && u.hp > 0) {
          u.speed = this.effectiveSpeedFor('tara', 'calaras');
        }
      }
    }
    this.markFogDirty(faction);
  }

  /** Merge integer resource amounts into `this.stock[faction]`. */
  setFactionStock(faction: FactionId, stock: Partial<Stock>): void {
    const target = this.stock[faction];
    if (stock.lemn !== undefined) target.lemn = Math.max(0, Math.floor(stock.lemn));
    if (stock.prune !== undefined) target.prune = Math.max(0, Math.floor(stock.prune));
    if (stock.palinca !== undefined) target.palinca = Math.max(0, Math.floor(stock.palinca));
    if (stock.credinta !== undefined) target.credinta = Math.max(0, Math.floor(stock.credinta));
    if (stock.fier !== undefined) target.fier = Math.max(0, Math.floor(stock.fier));
    if (stock.tabla !== undefined) target.tabla = Math.max(0, Math.floor(stock.tabla));
  }

  /**
   * Deterministically place a campaign building near `(nearTx, nearTy)` ignoring initial Fog of War,
   * preferring a 1-tile clearance margin around the footprint.
   */
  placeCampaignBuilding(
    kind: BuildingKind,
    faction: FactionId,
    nearTx: number,
    nearTy: number,
    done = true,
    maxRadius = 24,
  ): Building | null {
    if (isMonumentKind(kind) && !this.canBuild(faction, kind)) return null;
    const size = BUILDINGS[kind].size;
    const cx = Math.max(0, Math.min(this.map.width - 1, Math.floor(nearTx)));
    const cy = Math.max(0, Math.min(this.map.height - 1, Math.floor(nearTy)));
    let site = nearestTile(
      this.map,
      cx,
      cy,
      (_i, x, y) => {
        for (let dy = -1; dy <= size; dy++) {
          for (let dx = -1; dx <= size; dx++) {
            if (this.buildingAt(x + dx, y + dy)) return false;
          }
        }
        return this.canPlace(kind, x, y);
      },
      maxRadius,
    );
    if (site === -1) {
      site = nearestTile(this.map, cx, cy, (_i, x, y) => this.canPlace(kind, x, y), maxRadius);
    }
    if (site === -1) return null;
    const tx = site % this.map.width;
    const ty = (site - tx) / this.map.width;
    const building = this.placeBuilding(kind, faction, tx, ty, done);
    this.ensureFog();
    return building;
  }

  /**
   * Spawn a persistent campaign wave around `(originTx, originTy)` and order `attackMove`
   * toward `attackCourtOf`'s living court or `(targetTx, targetTy)`.
   */
  spawnCampaignWave(
    faction: FactionId,
    composition: ReadonlyArray<{ readonly kind: UnitKind; readonly count: number }>,
    originTx: number,
    originTy: number,
    targetTx: number,
    targetTy: number,
    attackCourtOf?: FactionId,
  ): Unit[] {
    const fCode = factionCode(faction);
    const ox = Math.max(0, Math.min(this.map.width - 1, Math.floor(originTx)));
    const oy = Math.max(0, Math.min(this.map.height - 1, Math.floor(originTy)));
    const court = attackCourtOf ? this.courtOf(attackCourtOf) : undefined;
    const destTx = court ? court.tx : Math.max(0, Math.min(this.map.width - 1, Math.floor(targetTx)));
    const destTy = court ? court.ty : Math.max(0, Math.min(this.map.height - 1, Math.floor(targetTy)));

    const taken = new Set<number>();
    for (const u of this.units) taken.add(this.tileOf(u));
    const spawned: Unit[] = [];

    for (const { kind, count } of composition) {
      for (let i = 0; i < count; i++) {
        const spot = nearestPassable(this.map, ox, oy, taken, fCode);
        if (spot === -1) break;
        taken.add(spot);
        const sx = spot % this.map.width;
        const sy = (spot - sx) / this.map.width;
        const unit = this.spawnUnit(faction, sx, sy, kind);
        unit.expires = 0;
        spawned.push(unit);
      }
    }
    if (spawned.length > 0) {
      this.orderAttackMove(spawned, destTx, destTy);
    }
    this.ensureFog();
    return spawned;
  }

  /** Trigger an immediate Porte Haraci demand if `faction` pays tribute and has no active debt. */
  demandHaraci(faction: FactionId, extraAmount = 0): boolean {
    if (!FACTIONS[faction].paysHaraci) return false;
    const owed = this.haraci[faction];
    if (owed.due > 0 || !this.courtOf(faction)) return false;
    owed.amount = Math.max(0, HARACI_BASE + HARACI_STEP * owed.asked + Math.floor(extraAmount));
    owed.asked++;
    owed.due = HARACI_DEADLINE + (this.hasTech(faction, 'clopot_alarma') ? 150 : 0);
    this.events.push({ type: 'haraci', faction, amount: owed.amount });
    return true;
  }

  /** Conclude a campaign match with an explicit winner and winReason. */
  setCampaignOutcome(winner: FactionId, reason: 'conquest' | 'faith' | 'campaign' = 'campaign'): void {
    if (this.winner !== null) return;
    this.winner = winner;
    this.winReason = reason;
    this.events.push({ type: 'won', faction: winner, reason });
  }

  // --- Stepping ---------------------------------------------------------------

  /** Queue a command; it takes effect at the start of the next step. */
  issue(command: Command): void {
    this.pending.push(command);
  }

  step(): void {
    const commands = this.pending;
    this.pending = [];
    for (const command of commands) this.apply(command);
    for (const unit of this.units) this.stepUnit(unit);
    // Snapshot: a unit trained this tick starts acting next tick.
    for (const building of [...this.buildings]) this.stepBuilding(building);
    if (!this.peaceful && this.tick % OLTENIA_BRAWL_CHECK_EVERY === 0) this.stepOlteniaBrawl();
    if (this.tick > 0 && this.tick % MOLDOVA_DRUNK_EVERY === 0) this.stepMoldovaDrunk();
    this.removeDead();
    for (const faction of PLAYABLE_FACTION_IDS) {
      if (this.buff[faction] > 0) this.buff[faction]--;
      if (this.abilityCooldown[faction] > 0) this.abilityCooldown[faction]--;
      if (this.blessingCooldown[faction] > 0) this.blessingCooldown[faction]--;
      if (this.vedenieCooldown[faction] > 0) this.vedenieCooldown[faction]--;
      if (this.vedenieTicks[faction] > 0) {
        this.vedenieTicks[faction]--;
        if (this.vedenieTicks[faction] === 0) this.fog.bumpVersion(faction);
      }
      if (this.debuffs[faction].dosar > 0) this.debuffs[faction].dosar--;
      if (this.debuffs[faction].panaCurent > 0) this.debuffs[faction].panaCurent--;
    }
    this.tick++;
    if (this.tick % FUNDS_EVERY === 0) {
      // Once Țara Românească is in the present, the capital takes its cut.
      const capital = this.era.tara >= LAST_ERA && this.courtOf('tara') ? this.stock.tara : null;
      for (const faction of PLAYABLE_FACTION_IDS) {
        if (this.era[faction] < LAST_ERA || !this.courtOf(faction)) continue;
        const fundsBonus = this.monumentSum(faction, (p) => p.euFundsBonusPercent);
        let amount = fundsBonus > 0 ? Math.floor((FUNDS_AMOUNT * (100 + fundsBonus)) / 100) : FUNDS_AMOUNT;
        if (capital && faction !== 'tara') {
          amount -= CAPITAL_TAX;
          capital.lemn += CAPITAL_TAX;
          capital.prune += CAPITAL_TAX;
          this.events.push({ type: 'tax', faction });
        }
        this.stock[faction].lemn += amount;
        this.stock[faction].prune += amount;
        this.events.push({ type: 'funds', faction });
      }
    }
    if (this.tick % SUMMER_EVERY === 0 && this.era.dobrogea >= LAST_ERA && this.courtOf('dobrogea')) {
      // Everybody comes to the seaside, pays, and leaves the place a little worse.
      const visitors = this.alive().length - 1;
      if (visitors > 0) {
        this.stock.dobrogea.prune += SUMMER_FEE * visitors;
        for (const b of this.buildings) {
          if (b.faction !== 'dobrogea') continue;
          b.hp = Math.max(1, b.hp - Math.floor((b.maxHp * SUMMER_WEAR_PERCENT) / 100));
        }
        this.events.push({ type: 'summer', visitors });
      }
    }
    if (this.haraciOn) this.stepHaraci();
    if (this.tick % 20 === 0) this.stepPriestPrayer();
    this.stepFaithVictory();
    this.ensureFog();
  }

  private ownUnits(faction: FactionId, ids: UnitIds): Unit[] {
    return ids
      .map((id) => this.getUnit(id))
      .filter((u): u is Unit => u !== undefined && u.faction === faction)
      .sort((a, b) => a.id - b.id);
  }

  private apply(command: Command): void {
    const queued = (command.type === 'move' || command.type === 'attackMove') && command.queue === true;
    if ('unitIds' in command && !queued) {
      // Any direct order replaces the shift-click route.
      for (const unit of this.ownUnits(command.faction, command.unitIds)) unit.waypoints.length = 0;
    }
    switch (command.type) {
      case 'move':
        if (queued) {
          this.queueWaypoint(this.obedient(this.ownUnits(command.faction, command.unitIds)), command.tx, command.ty, false);
          break;
        }
        this.orderMove(this.obedient(this.ownUnits(command.faction, command.unitIds)), command.tx, command.ty);
        break;
      case 'act':
        this.applyAct(command);
        break;
      case 'attack': {
        const target = this.resolve(command.targetId);
        if (!target || !this.areHostile(command.faction, (target.unit ?? target.building).faction)) break;
        for (const unit of this.ownUnits(command.faction, command.unitIds).filter((u) => this.checkMoldovaDrunk(u))) {
          this.orderAttack(unit, command.targetId);
        }
        break;
      }
      case 'attackMove':
        if (queued) {
          this.queueWaypoint(
            this.ownUnits(command.faction, command.unitIds).filter((u) => this.checkMoldovaDrunk(u)),
            command.tx,
            command.ty,
            true,
          );
          break;
        }
        this.orderAttackMove(
          this.ownUnits(command.faction, command.unitIds).filter((u) => this.checkMoldovaDrunk(u)),
          command.tx,
          command.ty,
        );
        break;
      case 'build':
        this.applyBuild(command);
        break;
      case 'buildLine':
        this.applyBuildLine(command);
        break;
      case 'garrison':
        this.applyGarrison(command.faction, command.unitIds, command.buildingId);
        break;
      case 'ungarrison':
        this.applyUngarrison(command.faction, command.buildingId, true);
        break;
      case 'train': {
        const building = this.getBuilding(command.buildingId);
        if (!building) break;
        const kind = command.kind ?? this.trainable(building)[0];
        if (!kind || !this.canTrain(command.faction, building, kind)) break;
        const cost = this.unitCost(command.faction, kind);
        this.stock[command.faction].prune -= cost.prune;
        this.stock[command.faction].lemn -= cost.lemn;
        this.stock[command.faction].credinta -= cost.credinta;
        this.stock[command.faction].fier -= cost.fier;
        this.stock[command.faction].tabla -= cost.tabla;
        const queueLen = building.queue.length;
        if (queueLen === 0) building.trainLeft = this.trainTime(command.faction, kind);
        building.queueCredinta = pushQueuePaid(building.queueCredinta, queueLen, cost.credinta);
        building.queueFier = pushQueuePaid(building.queueFier, queueLen, cost.fier);
        building.queueTabla = pushQueuePaid(building.queueTabla, queueLen, cost.tabla);
        // #4d: record the exact pack and food/wood paid; pre-#4d slots were single units at today's price.
        const faction = command.faction;
        building.queueBatch = pushQueuePaid(building.queueBatch, queueLen, this.unitBatchSize(faction, kind), 1);
        building.queuePrune = pushQueuePaid(building.queuePrune, queueLen, cost.prune, (i) => this.unitCost(faction, building.queue[i]!).prune);
        building.queueLemn = pushQueuePaid(building.queueLemn, queueLen, cost.lemn, (i) => this.unitCost(faction, building.queue[i]!).lemn);
        building.queue.push(kind);
        break;
      }
      case 'cancelQueue':
        this.applyCancelQueue(command.faction, command.buildingId);
        break;
      case 'rally': {
        const building = this.getBuilding(command.buildingId);
        if (!building || building.faction !== command.faction || !this.map.inBounds(command.tx, command.ty)) break;
        building.rally = { tx: command.tx, ty: command.ty };
        break;
      }
      case 'research':
        this.applyResearch(command.faction, command.buildingId, command.techId, command.targetFaction);
        break;
      case 'advance': {
        if (!this.canAdvance(command.faction)) break;
        const next = ERAS[this.era[command.faction] + 1]!;
        const cost = this.eraCost(command.faction);
        this.stock[command.faction].lemn -= cost.lemn;
        this.stock[command.faction].prune -= cost.prune;
        const slow = FACTIONS[command.faction].buildTimePercent;
        this.courtOf(command.faction)!.advanceLeft = Math.floor((next.advanceTicks * slow) / 100);
        break;
      }
      case 'bribe':
        this.applyBribe(command.faction, command.buildingId);
        break;
      case 'haraci': {
        const owed = this.haraci[command.faction];
        if (owed.due === 0) break;
        if (!command.pay) {
          owed.due = 0;
          this.raid(command.faction);
        } else if (this.stock[command.faction].prune >= owed.amount) {
          this.stock[command.faction].prune -= owed.amount;
          owed.due = 0;
          this.events.push({ type: 'haraciPaid', faction: command.faction, amount: owed.amount });
        }
        break;
      }
      case 'ability':
        this.applyAbility(command.faction, command.unitId);
        break;
      case 'blessing':
        this.applyBlessing(command.faction, command.buildingId);
        break;
      case 'vedenie':
        this.applyVedenie(command.faction, command.buildingId);
        break;
      case 'convert': {
        const target = this.getUnit(command.targetId);
        if (!target || target.hp <= 0 || !this.areHostile(command.faction, target.faction)) break;
        for (const unit of this.ownUnits(command.faction, command.unitIds)) {
          if (unit.kind === 'preot') this.orderConvert(unit, target.id);
        }
        break;
      }
    }
  }

  /**
   * #4d Moldova „Și vrei, wăi?”: a direct order to a Moldovan peasant may be refused twice before he gives in.
   * Rolls `this.rng` only while applying commands (like bribe/rezolva), in ownUnits() id order, so lockstep peers agree.
   * Returns whether the peasant obeys this order.
   */
  private checkMoldovaStubborn(unit: Unit): boolean {
    if (unit.faction !== 'moldova' || unit.kind !== 'taran' || unit.hp <= 0) return true;
    if (unit.drunkTicks > 0) return this.checkMoldovaDrunk(unit);
    if (unit.stubbornLeft === 2) {
      unit.stubbornLeft = 1;
      unit.factionQuirkTick = MOLDOVA_STUBBORN_REFUSE_TICKS;
      this.events.push({ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'stubborn2' });
      return false;
    }
    if (unit.stubbornLeft === 1) {
      unit.stubbornLeft = 0;
      unit.factionQuirkTick = MOLDOVA_STUBBORN_UNLOCK_IMMUNITY;
      this.events.push({ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'stubbornUnlock' });
      return true;
    }
    if (unit.factionQuirkTick === 0 && this.tick > 0 && this.rng.int(MOLDOVA_STUBBORN_ONE_IN) === 0) {
      unit.stubbornLeft = 2;
      unit.factionQuirkTick = MOLDOVA_STUBBORN_REFUSE_TICKS;
      this.events.push({ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'stubborn1' });
      return false;
    }
    return true;
  }

  /**
   * Moldova drunk wanderers: every order given to a drunk peasant is a nag. The first two are refused,
   * the third sobers him up and is executed. Consumes no RNG and applies before the stubborn roll.
   */
  private checkMoldovaDrunk(unit: Unit): boolean {
    if (unit.drunkTicks <= 0 || unit.hp <= 0) return true;
    unit.drunkNags++;
    if (unit.drunkNags >= MOLDOVA_DRUNK_NAGS) {
      unit.drunkTicks = 0;
      unit.drunkNags = 0;
      this.events.push({ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'drunkSober' });
      return true;
    }
    this.events.push({ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'drunkRefuse' });
    return false;
  }

  /** Sobers a drunk peasant: he stops wherever he is. */
  private soberUp(unit: Unit): void {
    unit.drunkTicks = 0;
    unit.drunkNags = 0;
    unit.order = { type: 'idle' };
    unit.path.length = 0;
  }

  private obedient(units: Unit[]): Unit[] {
    return units.filter((u) => this.checkMoldovaStubborn(u));
  }

  private applyAct(command: Extract<Command, { type: 'act' }>, fromRally = false): void {
    const kind = this.describeTarget(command.faction, command.tx, command.ty);
    const all = this.ownUnits(command.faction, command.unitIds);
    // Garrison orders skip the stubborn roll but still nag a drunk peasant.
    const units = fromRally ? all : kind === 'garrison' ? all.filter((u) => this.checkMoldovaDrunk(u)) : this.obedient(all);
    const building = this.buildingAt(command.tx, command.ty);
    if (kind === 'attack' && building) {
      for (const unit of units) this.orderAttack(unit, building.id);
    } else if (kind === 'build' && building) {
      for (const unit of units) this.orderBuild(unit, building);
    } else if (kind === 'garrison' && building) {
      for (const unit of units) {
        if (unit.kind === 'taran') this.orderGarrison(unit, building);
        else this.orderMove([unit], command.tx, command.ty);
      }
    } else if (kind === 'plums' && building) {
      for (const unit of units) this.orderPickPlums(unit, building);
    } else if (kind === 'wood') {
      // Spread the group over neighbouring trees.
      const taken = new Set<number>();
      for (const unit of units) {
        const tile = this.findForest(command.tx, command.ty, 6, taken);
        if (tile === -1) continue;
        taken.add(tile);
        this.orderChop(unit, tile);
      }
    } else {
      this.orderMove(units, command.tx, command.ty);
    }
  }

  private nearestShelter(unit: Unit, reserved?: ReadonlyMap<number, number>): Building | undefined {
    let best: Building | undefined;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (!this.canGarrison(unit.faction, b)) continue;
      const incoming = reserved?.get(b.id) ?? 0;
      if (this.garrisonCount(b) + incoming >= this.garrisonCap(b)) continue;
      const size = BUILDINGS[b.kind].size;
      const cx = (b.tx * 2 + size) * HALF;
      const cy = (b.ty * 2 + size) * HALF;
      const d = distSq(cx, cy, unit.x, unit.y);
      if (d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  private applyGarrison(faction: FactionId, unitIds: UnitIds, buildingId?: number): void {
    const peasants = this.ownUnits(faction, unitIds).filter((u) => u.kind === 'taran' && this.checkMoldovaDrunk(u));
    if (peasants.length === 0) return;
    if (buildingId !== undefined) {
      const building = this.getBuilding(buildingId);
      if (!building || !this.canGarrison(faction, building)) return;
      for (const unit of peasants) this.orderGarrison(unit, building);
      return;
    }
    const reserved = new Map<number, number>();
    for (const unit of peasants) {
      const shelter = this.nearestShelter(unit, reserved) ?? this.nearestShelter(unit);
      if (!shelter) continue;
      reserved.set(shelter.id, (reserved.get(shelter.id) ?? 0) + 1);
      this.orderGarrison(unit, shelter);
    }
  }

  /**
   * Let sheltered peasants out next to the building. `evacuate` is used when the
   * building is being removed: then nobody may stay behind, so peasants may share a tile.
   */
  private applyUngarrison(faction: FactionId, buildingId: number, resumeWork: boolean, evacuate = false): void {
    const building = this.getBuilding(buildingId);
    if (!building || building.faction !== faction || !building.garrison || building.garrison.length === 0) return;
    const def = BUILDINGS[building.kind];
    const taken = new Set<number>();
    for (const u of this.units) taken.add(this.tileOf(u));
    const fCode = factionCode(faction);
    const ex = building.tx + (def.size >> 1);
    const ey = building.ty + def.size;
    while (building.garrison.length > 0) {
      let spot = nearestPassable(this.map, ex, ey, taken, fCode);
      if (spot === -1 && evacuate) spot = nearestPassable(this.map, ex, ey, new Set(), fCode);
      if (spot === -1) break;
      const g = building.garrison.shift()!;
      taken.add(spot);
      const sx = spot % this.map.width;
      const unit = this.spawnUnit(faction, sx, (spot - sx) / this.map.width, 'taran', g);
      unit.carryKind = g.carryKind;
      unit.carryAmount = g.carryAmount;
      this.events.push({ type: 'ungarrisoned', buildingId: building.id, unitId: unit.id });
      if (resumeWork && g.resume) {
        if (g.resume.resource === 'prune') {
          const orchard = this.getBuilding(g.resume.buildingId);
          if (orchard) this.orderPickPlums(unit, orchard);
        } else {
          this.orderChop(unit, g.resume.tile);
        }
      }
    }
  }

  private applyBuild(command: Extract<Command, { type: 'build' }>): void {
    if (!this.canBuild(command.faction, command.kind)) return;
    if (!this.canPlace(command.kind, command.tx, command.ty, command.faction)) return;
    if (!this.canAfford(command.faction, command.kind)) return;
    this.stock[command.faction].lemn -= this.buildingCost(command.faction, command.kind);
    this.stock[command.faction].prune -= this.buildingFoodCost(command.faction, command.kind);
    this.stock[command.faction].fier -= this.buildingFierCost(command.faction, command.kind);
    this.stock[command.faction].tabla -= this.buildingTablaCost(command.faction, command.kind);
    const building = this.placeBuilding(command.kind, command.faction, command.tx, command.ty, false);
    if (isMonumentKind(command.kind)) {
      this.events.push({
        type: 'monumentStarted',
        faction: command.faction,
        kind: command.kind,
        buildingId: building.id,
      });
      if ((monumentProfile(command.faction, command.kind)?.onStartPruneFee ?? 0) > 0) {
        this.events.push({
          type: 'monumentQuirk',
          faction: command.faction,
          kind: command.kind,
          buildingId: building.id,
          kindTag: 'fee',
        });
      }
    }
    for (const unit of this.obedient(this.ownUnits(command.faction, command.unitIds))) this.orderBuild(unit, building);
  }

  private isTileReachable(unit: Unit, goalIdx: number): boolean {
    const w = this.map.width;
    const ux = Math.floor(unit.x / SUB);
    const uy = Math.floor(unit.y / SUB);
    if (goalIdx === this.map.index(ux, uy)) return true;
    const gx = goalIdx % w;
    const gy = (goalIdx - gx) / w;
    const path = findPath(this.map, ux, uy, gx, gy, factionCode(unit.faction));
    return path.length > 0 && path[path.length - 1] === goalIdx;
  }

  private applyBuildLine(command: Extract<Command, { type: 'buildLine' }>): void {
    if (!this.canBuild(command.faction, command.kind)) return;
    const placed: Building[] = [];
    for (const [tx, ty] of command.tiles) {
      if (!this.canPlace(command.kind, tx, ty, command.faction, placed) || !this.canAfford(command.faction, command.kind)) continue;
      this.stock[command.faction].lemn -= this.buildingCost(command.faction, command.kind);
      this.stock[command.faction].prune -= this.buildingFoodCost(command.faction, command.kind);
      this.stock[command.faction].fier -= this.buildingFierCost(command.faction, command.kind);
      this.stock[command.faction].tabla -= this.buildingTablaCost(command.faction, command.kind);
      placed.push(this.placeBuilding(command.kind, command.faction, tx, ty, false));
    }
    if (placed.length > 0) {
      const candidates =
        placed.length > 1 ? [placed[0]!, placed[placed.length - 1]!, ...placed.slice(1, -1)] : placed;
      for (const unit of this.obedient(this.ownUnits(command.faction, command.unitIds))) {
        const taken = this.unitDestinations(unit.id);
        let chosen: Building | undefined;
        for (const b of candidates) {
          const approach = this.approachTile(b, unit, taken);
          if (approach !== -1 && (candidates.length === 1 || this.isTileReachable(unit, approach))) {
            chosen = b;
            break;
          }
        }
        this.orderBuild(unit, chosen ?? placed[0]!);
      }
    }
  }

  private applyCancelQueue(faction: FactionId, buildingId: number): void {
    const building = this.getBuilding(buildingId);
    if (!building || building.faction !== faction) return;
    if (building.researching) {
      const cost = this.researchCost(faction, building.researching);
      this.stock[faction].lemn += cost.lemn;
      this.stock[faction].prune += cost.prune;
      this.stock[faction].credinta += cost.credinta;
      this.stock[faction].fier += cost.fier;
      this.stock[faction].tabla += cost.tabla;
      building.researching = null;
      building.researchLeft = 0;
      building.researchTarget = undefined;
      return;
    }
    const queueLen = building.queue.length;
    const paidCredinta = popQueuePaid(building.queueCredinta, queueLen);
    const paidFier = popQueuePaid(building.queueFier, queueLen);
    const paidTabla = popQueuePaid(building.queueTabla, queueLen);
    const paidPrune = popQueuePaid(building.queuePrune, queueLen);
    const paidLemn = popQueuePaid(building.queueLemn, queueLen);
    popQueuePaid(building.queueBatch, queueLen);
    const kind = building.queue.pop();
    if (!kind) return;
    const cost = this.unitCost(faction, kind);
    this.stock[faction].prune += paidPrune ?? cost.prune;
    this.stock[faction].lemn += paidLemn ?? cost.lemn;
    this.stock[faction].credinta += paidCredinta ?? cost.credinta;
    this.stock[faction].fier += paidFier ?? cost.fier;
    this.stock[faction].tabla += paidTabla ?? cost.tabla;
    if (building.queue.length === 0) building.trainLeft = 0;
  }

  private applyResearch(
    faction: FactionId,
    buildingId: number,
    techId: TechId,
    targetFaction?: FactionId,
  ): void {
    const building = this.getBuilding(buildingId);
    if (!building || !this.canResearch(faction, building, techId)) return;
    const def = TECHS[techId];
    const cost = this.researchCost(faction, techId);
    this.stock[faction].lemn -= cost.lemn;
    this.stock[faction].prune -= cost.prune;
    this.stock[faction].credinta -= cost.credinta;
    this.stock[faction].fier -= cost.fier;
    this.stock[faction].tabla -= cost.tabla;
    building.researching = techId;
    let ticks = Math.floor((def.researchTicks * FACTIONS[faction].buildTimePercent) / 100);
    const timeDiscount = Math.min(90, this.monumentSum(faction, (p) => p.techTimeDiscountPercent));
    if (timeDiscount > 0) {
      ticks = Math.max(1, Math.floor((ticks * (100 - timeDiscount)) / 100));
    }
    building.researchLeft = ticks;
    building.researchTarget =
      (targetFaction && this.areHostile(faction, targetFaction) ? targetFaction : undefined) ??
      this.pickRivalTarget(faction);
  }

  private pickRivalTarget(faction: FactionId): FactionId | undefined {
    const rivals = this.alive().filter((f) => this.areHostile(faction, f));
    if (rivals.length === 0) return undefined;
    return rivals.find((f) => isRival(faction, f)) ?? rivals[0];
  }

  private completeResearch(building: Building): void {
    const techId = building.researching;
    if (!techId) return;
    const faction = building.faction;
    const rawTarget =
      building.researchTarget && this.areHostile(faction, building.researchTarget) ? building.researchTarget : undefined;
    const target = rawTarget ?? this.pickRivalTarget(faction);
    building.researching = null;
    building.researchLeft = 0;
    building.researchTarget = undefined;
    if (!this.hasTech(faction, techId)) this.researched[faction].push(techId);
    if (techId === 'tinta_sticla') this.markFogDirty(faction);

    if (techId === 'zidarie') {
      for (const b of this.buildings) {
        if (b.faction !== faction) continue;
        const gain = Math.floor(b.maxHp * 0.25);
        b.maxHp += gain;
        b.hp += gain;
      }
    } else if (techId === 'dosar' && target) {
      this.debuffs[target].dosar = 450;
    } else if (techId === 'para' && target) {
      const owed = this.haraci[target];
      if (owed.due > 0) {
        owed.amount += 20;
      } else if (FACTIONS[target].paysHaraci && this.era[target] <= HARACI_LAST_ERA && this.courtOf(target)) {
        owed.amount = HARACI_BASE + HARACI_STEP * owed.asked + 20;
        owed.asked++;
        owed.due = HARACI_DEADLINE + (this.hasTech(target, 'clopot_alarma') ? 150 : 0);
        this.events.push({ type: 'haraci', faction: target, amount: owed.amount });
      }
    } else if (techId === 'pana_curent' && target) {
      this.debuffs[target].panaCurent = 300;
    } else if (techId === 'potcoave_foc') {
      for (const u of this.units) {
        if (u.faction !== faction || u.kind !== 'calaras' || u.hp <= 0) continue;
        u.speed = this.effectiveSpeedFor(faction, 'calaras');
      }
    } else if (techId === 'fara_autorizatie') {
      for (const u of this.units) {
        if (u.faction !== faction || u.hp <= 0) continue;
        if (u.kind !== 'berbec' && u.kind !== 'tun') continue;
        const gain = Math.floor((u.maxHp * (FARA_AUTORIZATIE_HP_PERCENT - 100)) / 100);
        u.maxHp += gain;
        u.hp += gain;
      }
    }
    this.events.push({ type: 'researched', faction, techId, targetFaction: target });
  }

  private applyBribe(faction: FactionId, buildingId: number): void {
    const building = this.getBuilding(buildingId);
    if (!building || !this.canBribe(faction, building)) return;
    this.stock[faction].prune -= this.bribeCost(faction);
    // Sometimes the plums are taken and nothing moves. That is the era.
    const monumentSuccess = this.monumentMax(faction, (p) => p.bribeSuccessOverride);
    const pocketedOneIn = Math.max(
      this.hasTech(faction, 'pila') ? 10 : BRIBE_POCKETED_ONE_IN,
      monumentSuccess > 0 ? monumentSuccess + 1 : 0,
    );
    const worked = this.rng.int(pocketedOneIn) !== 0;
    if (worked) {
      this.hurry(building);
      if (this.hasTech(faction, 'acatist_prioritar')) {
        this.stock[faction].credinta += 15;
      }
    }
    this.events.push({ type: 'bribe', faction, buildingId, worked });
  }

  /** Whether a building has something in progress. */
  private isBusy(building: Building): boolean {
    return (
      !building.done ||
      building.queue.length > 0 ||
      building.advanceLeft > 0 ||
      (building.researchLeft ?? 0) > 0
    );
  }

  /** Mark a building completed and trigger completion quirks (Voroneț and Monuments). */
  private finishBuilding(building: Building): void {
    building.buildLeft = 0;
    building.done = true;
    this.markFogDirty(building.faction);
    if (building.kind === 'pod') {
      const def = BUILDINGS[building.kind];
      for (let dy = 0; dy < def.size; dy++) {
        for (let dx = 0; dx < def.size; dx++) {
          this.map.bridge[this.map.index(building.tx + dx, building.ty + dy)] = 1;
        }
      }
    }
    this.events.push({ type: 'built', buildingId: building.id });
    if (building.kind === 'biserica' && CHURCHES[building.faction].quirk === 'voronet') {
      this.triggerChurchPeasantBuff(building, 'voronet');
    }
    if (isMonumentKind(building.kind)) {
      this.events.push({
        type: 'monumentFinished',
        faction: building.faction,
        kind: building.kind,
        buildingId: building.id,
      });
      const profile = monumentProfile(building.faction, building.kind);
      if (profile?.onFinishPruneFee && profile.onFinishPruneFee > 0) {
        const fee = Math.min(this.stock[building.faction].prune, profile.onFinishPruneFee);
        this.stock[building.faction].prune -= fee;
        this.events.push({
          type: 'monumentQuirk',
          faction: building.faction,
          kind: building.kind,
          buildingId: building.id,
          kindTag: 'fee',
        });
      }
      if (profile?.onFinishPauseTicks && profile.onFinishPauseTicks > 0) {
        this.pauseNearbyUnits(building, profile.onFinishPauseTicks);
        this.events.push({
          type: 'monumentQuirk',
          faction: building.faction,
          kind: building.kind,
          buildingId: building.id,
          kindTag: 'pause',
        });
      }
    }
  }

  /** Pause friendly living units within 6 tiles of `building` via `bowPause`. */
  private pauseNearbyUnits(building: Building, ticks: number): number {
    const center = buildingCenter(building);
    const r2 = (6 * SUB) * (6 * SUB);
    let affected = 0;
    for (const u of this.units) {
      if (u.hp <= 0 || u.faction !== building.faction) continue;
      if (distSq(center.x, center.y, u.x, u.y) > r2) continue;
      u.bowPause = Math.max(u.bowPause, ticks);
      affected++;
    }
    return affected;
  }

  /** Finish whatever the building is in the middle of. */
  private hurry(building: Building): void {
    if (!building.done) {
      this.finishBuilding(building);
    } else if (building.advanceLeft > 0) {
      building.advanceLeft = 1;
    } else if ((building.researchLeft ?? 0) > 0) {
      building.researchLeft = 1;
    } else if (building.queue.length > 0) {
      building.trainLeft = 1;
    }
  }

  private applyBlessing(faction: FactionId, buildingId: number): void {
    const building = this.getBuilding(buildingId);
    if (!building || !this.canBless(faction, building)) return;
    this.stock[faction].credinta -= BLESSING_COST;
    this.blessingCooldown[faction] = BLESSING_COOLDOWN_TICKS;
    const center = buildingCenter(building);
    const r2 = (8 * SUB) * (8 * SUB);
    const duration = CHURCHES[faction].blessingDuration;
    for (const u of this.units) {
      if (u.hp <= 0 || u.faction !== faction) continue;
      if (distSq(center.x, center.y, u.x, u.y) > r2) continue;
      u.bowPause = BLESSING_PAUSE_TICKS;
      u.blessedTicks = duration;
    }
    this.events.push({ type: 'blessing', faction, buildingId: building.id });
    const quirk = CHURCHES[faction].quirk;
    if (quirk === 'voronet' || quirk === 'dervent') {
      this.triggerChurchPeasantBuff(building, quirk);
    }
  }

  private applyVedenie(faction: FactionId, buildingId: number): void {
    const building = this.getBuilding(buildingId);
    if (!building || !this.canVedenie(faction, building)) return;
    this.stock[faction].credinta -= VEDENIE_COST;
    this.vedenieTicks[faction] = VEDENIE_DURATION_TICKS;
    this.vedenieCooldown[faction] = VEDENIE_COOLDOWN_TICKS;
    this.fog.bumpVersion(faction);
    this.events.push({ type: 'vedenie', faction, buildingId: building.id });
  }

  /** Apply Voroneț (workBoost) or Dervent (speedBoost) peasant blessing/completion quirk. */
  private triggerChurchPeasantBuff(building: Building, quirk: 'voronet' | 'dervent'): void {
    const faction = building.faction;
    const center = buildingCenter(building);
    const r2 = (6 * SUB) * (6 * SUB);
    const workDuration = this.hasTech(faction, 'voronet_albastru') ? 300 : 200;
    let affected = 0;
    for (const u of this.units) {
      if (u.hp <= 0 || u.faction !== faction || u.kind !== 'taran') continue;
      if (distSq(center.x, center.y, u.x, u.y) > r2) continue;
      u.bowPause = BLESSING_PAUSE_TICKS;
      if (quirk === 'voronet') u.workBoost = workDuration;
      else u.speedBoost = 200;
      affected++;
    }
    if (affected > 0) {
      this.events.push({ type: 'churchQuirk', faction, quirk, buildingId: building.id });
    }
  }

  // --- The Porte ---------------------------------------------------------------

  private stepHaraci(): void {
    for (const faction of PLAYABLE_FACTION_IDS) {
      const owed = this.haraci[faction];
      if (owed.due > 0) {
        owed.due--;
        if (owed.due === 0) this.raid(faction);
      }
    }
    if (this.tick % HARACI_EVERY !== 0) return;
    for (const faction of PLAYABLE_FACTION_IDS) {
      const owed = this.haraci[faction];
      // Dobrogea already belongs to the Porte, and nobody pays after independence.
      if (!FACTIONS[faction].paysHaraci || this.era[faction] > HARACI_LAST_ERA) continue;
      if (owed.due > 0 || !this.courtOf(faction)) continue;
      owed.amount = HARACI_BASE + HARACI_STEP * owed.asked;
      owed.asked++;
      owed.due = HARACI_DEADLINE + (this.hasTech(faction, 'clopot_alarma') ? 150 : 0);
      this.events.push({ type: 'haraci', faction, amount: owed.amount });
    }
  }

  /** The tribute was not paid: janissaries come for the court, more each time. */
  private raid(faction: FactionId): void {
    const court = this.courtOf(faction);
    if (!court) return;
    const owed = this.haraci[faction];
    const refusedBefore = owed.refused;
    const count = RAID_BASE + RAID_STEP * refusedBefore;
    owed.refused++;
    const mixCavalry = this.era[faction] >= 1 || refusedBefore >= 1;
    const taken = new Set<number>();
    for (const u of this.units) taken.add(this.tileOf(u));
    for (let n = 0; n < count; n++) {
      // They come up from the south, from the Danube.
      const spot = nearestPassable(this.map, court.tx + 1, court.ty + 12, taken);
      if (spot === -1) break;
      taken.add(spot);
      const sx = spot % this.map.width;
      const kind: UnitKind = mixCavalry && n % 3 === 2 ? 'calaras' : 'ostas';
      const raider = this.spawnUnit(RAIDERS, sx, (spot - sx) / this.map.width, kind);
      raider.expires = RAID_TICKS;
      this.orderAttack(raider, court.id);
    }
    this.events.push({ type: 'raid', faction, count });
  }

  private applyAbility(faction: FactionId, unitId: number | undefined): void {
    if (!this.abilityReady(faction)) return;
    const def = FACTIONS[faction].ability;

    if (def.id === 'palinca') {
      // Everyone of ours stops for a glass; enemies standing close can't say no
      // either, and they take longer over it.
      const doubleRefined = this.hasTech(faction, 'palinca_dubla');
      const enemyDrink = doubleRefined ? Math.floor(ENEMY_DRINK_TICKS * 1.5) : ENEMY_DRINK_TICKS;
      const buffDur = doubleRefined ? Math.floor(BUFF_TICKS * 1.5) : BUFF_TICKS;
      const own = this.units.filter((u) => u.faction === faction);
      let enemiesAffected = 0;
      for (const enemy of this.units) {
        if (!this.areHostile(faction, enemy.faction) || enemy.scandalImmune > 0 || enemy.blessedTicks > 0) continue;
        if (own.some((u) => distSq(u.x, u.y, enemy.x, enemy.y) <= DRINK_RADIUS * DRINK_RADIUS)) {
          enemy.drink = enemyDrink;
          enemiesAffected++;
        }
      }
      for (const unit of own) {
        if (unit.scandalImmune === 0 && unit.blessedTicks === 0) unit.drink = DRINK_TICKS;
      }
      this.buff[faction] = DRINK_TICKS + buffDur;
      this.events.push({
        type: 'ability',
        faction,
        ability: 'palinca',
        unitId: own[0]?.id ?? 0,
        count: own.length,
        enemiesAffected,
      });
    } else if (def.id === 'iures') {
      const own = this.units.filter((u) => u.faction === faction);
      for (const unit of own) {
        unit.drink = 0;
        unit.stun = 0;
      }
      this.buff[faction] = 220;
      this.events.push({ type: 'ability', faction, ability: 'iures', unitId: own[0]?.id ?? 0, count: own.length });
    } else if (def.id === 'rezolva') {
      // Everything in progress gets "sorted out" — or, one time in four, nothing does.
      const busy = this.buildings.filter((b) => b.faction === faction && this.isBusy(b));
      if (busy.length === 0) return;
      const worked = this.rng.int(REZOLVA_FAILS_ONE_IN) !== 0;
      if (worked) for (const b of busy) this.hurry(b);
      else this.stock[faction].prune = Math.max(0, this.stock[faction].prune - REZOLVA_FAIL_PRUNE);
      this.events.push({ type: 'ability', faction, ability: 'rezolva', unitId: 0, count: worked ? busy.length : 0 });
    } else if (def.id === 'plaja') {
      // Enemy soldiers near the court drop everything for the beach, and pay for the sunbed.
      const court = this.courtOf(faction);
      if (!court) return;
      const cx = (court.tx * 2 + BUILDINGS.curte.size) * HALF;
      const cy = (court.ty * 2 + BUILDINGS.curte.size) * HALF;
      const radius = this.plajaRadiusFor(faction);
      const feeMult = Math.max(1, this.monumentMax(faction, (p) => p.plajaFeeMultiplier));
      let tourists = 0;
      for (const enemy of this.units) {
        if (!this.areHostile(faction, enemy.faction) || !isFighter(enemy.kind)) continue;
        if (distSq(cx, cy, enemy.x, enemy.y) > radius * radius) continue;
        enemy.stun = BEACH_STUN;
        tourists++;
      }
      if (tourists === 0) return;
      this.stock[faction].prune += BEACH_FEE * feeMult * tourists;
      this.events.push({ type: 'ability', faction, ability: 'plaja', unitId: 0, count: tourists });
    } else if (def.id === 'taunt') {
      const taunter = unitId === undefined ? undefined : this.getUnit(unitId);
      if (!taunter || taunter.faction !== faction) return;
      for (const enemy of this.units) {
        if (!this.areHostile(faction, enemy.faction) || !isFighter(enemy.kind) || enemy.kind === 'preot') continue;
        if (distSq(taunter.x, taunter.y, enemy.x, enemy.y) > TAUNT_RADIUS * TAUNT_RADIUS) continue;
        const target = enemy.order.type === 'attack' ? enemy.order.target : taunter.id;
        enemy.order = { type: 'attack', target, current: taunter.id, lock: TAUNT_TICKS, repath: 0 };
      }
      taunter.shield = TAUNT_TICKS;
      this.events.push({ type: 'ability', faction, ability: 'taunt', unitId: taunter.id, count: 1 });
    } else {
      return;
    }

    this.stock[faction].palinca -= def.costPalinca;
    let cooldown = def.cooldownTicks;
    if (def.id === 'iures') {
      const discount = Math.min(90, this.monumentSum(faction, (p) => p.iuresCooldownDiscountPercent));
      if (discount > 0) cooldown = Math.max(1, Math.floor((cooldown * (100 - discount)) / 100));
    }
    this.abilityCooldown[faction] = cooldown;
  }

  // --- Orders -----------------------------------------------------------------

  private tileOf(unit: Unit): number {
    return this.map.index(Math.floor(unit.x / SUB), Math.floor(unit.y / SUB));
  }

  private sendTo(unit: Unit, goal: number): void {
    const w = this.map.width;
    const sx = Math.floor(unit.x / SUB);
    const sy = Math.floor(unit.y / SUB);
    const gx = goal % w;
    const gy = (goal - gx) / w;
    unit.path = findPath(this.map, sx, sy, gx, gy, factionCode(unit.faction)).reverse();
    // Caught between tiles with nowhere to go: settle on the current tile.
    if (unit.path.length === 0) unit.path.push(this.map.index(sx, sy));
  }

  /** Destination (or current) tile for every unit except `excludeId`, for crowd fan-out. */
  private unitDestinations(excludeId = -1): Set<number> {
    const taken = new Set<number>();
    for (const u of this.units) {
      if (u.id === excludeId) continue;
      taken.add(u.path.length > 0 ? u.path[0]! : this.tileOf(u));
    }
    return taken;
  }

  /**
   * Shift-click: units already marching (move, attack-move, or a fight on the way) get the point appended to
   * their route; everyone else sets off for it right away.
   */
  private queueWaypoint(units: Unit[], tx: number, ty: number, attack: boolean): void {
    const startNow: Unit[] = [];
    for (const unit of units) {
      const marching =
        unit.waypoints.length > 0 ||
        unit.order.type === 'attack' ||
        ((unit.order.type === 'move' || unit.order.type === 'attackMove') && unit.path.length > 0);
      if (!marching) startNow.push(unit);
      else if (unit.waypoints.length < MAX_WAYPOINTS * 3) unit.waypoints.push(tx, ty, attack ? 1 : 0);
    }
    if (startNow.length === 0) return;
    if (attack) this.orderAttackMove(startNow, tx, ty);
    else this.orderMove(startNow, tx, ty);
  }

  private orderMove(units: Unit[], tx: number, ty: number): void {
    // Fan out around the target tile and avoid stationary bystanders.
    const moving = new Set(units.map((u) => u.id));
    const taken = new Set<number>();
    for (const other of this.units) {
      if (!moving.has(other.id) && other.path.length === 0) taken.add(this.tileOf(other));
    }
    for (const unit of units) {
      const goal = nearestPassable(this.map, tx, ty, taken, factionCode(unit.faction));
      if (goal === -1) continue;
      taken.add(goal);
      unit.order = { type: 'move' };
      this.sendTo(unit, goal);
    }
  }

  private orderAttackMove(units: Unit[], tx: number, ty: number): void {
    const moving = new Set(units.map((u) => u.id));
    const taken = new Set<number>();
    for (const other of this.units) {
      if (!moving.has(other.id) && other.path.length === 0) taken.add(this.tileOf(other));
    }
    for (const unit of units) {
      const goal = nearestPassable(this.map, tx, ty, taken, factionCode(unit.faction));
      if (goal === -1) continue;
      taken.add(goal);
      const gx = goal % this.map.width;
      const gy = (goal - gx) / this.map.width;
      unit.order = { type: 'attackMove', gx, gy };
      this.sendTo(unit, goal);
    }
  }

  private orderAttack(unit: Unit, targetId: number): void {
    if (unit.kind === 'preot') {
      const target = this.resolve(targetId);
      if (target?.unit && this.areHostile(unit.faction, target.unit.faction)) {
        this.orderConvert(unit, target.unit.id);
      }
      return;
    }
    unit.order = { type: 'attack', target: targetId, current: targetId, lock: 0, repath: 0 };
  }

  private orderConvert(unit: Unit, targetId: number): void {
    if (unit.order.type === 'convert' && unit.order.targetId === targetId) return;
    unit.chantLeft = 0;
    unit.chantTargetId = 0;
    unit.path.length = 0;
    unit.order = { type: 'convert', targetId };
  }

  private findForest(tx: number, ty: number, radius: number, taken?: ReadonlySet<number>): number {
    return nearestTile(
      this.map,
      tx,
      ty,
      (i) => this.map.tiles[i] === Terrain.Forest && this.map.wood[i]! > 0 && !taken?.has(i),
      radius,
    );
  }

  private orderChop(unit: Unit, tile: number): void {
    unit.order = { type: 'gather', resource: 'lemn', tile, buildingId: 0, phase: 'going', work: 0 };
    this.startGatherTrip(unit);
  }

  private orderPickPlums(unit: Unit, orchard: Building): void {
    const already = unit.order.type === 'gather' && unit.order.buildingId === orchard.id;
    if (already) return;
    // One footprint tile per picker.
    const used = new Set<number>();
    for (const other of this.units) {
      if (other.order.type === 'gather' && other.order.buildingId === orchard.id) used.add(other.order.tile);
    }
    if (used.size >= ORCHARD_CAPACITY) {
      this.events.push({ type: 'full', unitId: unit.id });
      return;
    }
    const size = BUILDINGS[orchard.kind].size;
    let tile = -1;
    for (let dy = 0; dy < size && tile === -1; dy++) {
      for (let dx = 0; dx < size && tile === -1; dx++) {
        const i = this.map.index(orchard.tx + dx, orchard.ty + dy);
        if (!used.has(i)) tile = i;
      }
    }
    if (tile === -1) return;
    unit.order = { type: 'gather', resource: 'prune', tile, buildingId: orchard.id, phase: 'going', work: 0 };
    this.startGatherTrip(unit);
  }

  /** Head for the work tile — or for the depot first, if already loaded. */
  private startGatherTrip(unit: Unit): void {
    if (unit.order.type !== 'gather') return;
    if (unit.carryAmount > 0 && unit.carryKind === unit.order.resource) {
      this.headToDepot(unit);
      return;
    }
    unit.carryAmount = 0;
    unit.order.phase = 'going';
    this.sendTo(unit, unit.order.tile);
  }

  private orderBuild(unit: Unit, building: Building): void {
    const approach = this.approachTile(building, unit, this.unitDestinations(unit.id));
    if (approach === -1) return;
    const resume = resumeOf(unit.order);
    unit.order = { type: 'build', buildingId: building.id, phase: 'going', resume };
    this.sendTo(unit, approach);
  }

  private orderGarrison(unit: Unit, building: Building): void {
    if (unit.kind !== 'taran') return;
    const approach = this.approachTile(building, unit, this.unitDestinations(unit.id));
    if (approach === -1) return;
    const resume = resumeOf(unit.order);
    unit.order = { type: 'garrison', buildingId: building.id, resume };
    this.sendTo(unit, approach);
  }

  private isAdjacent(building: Building, tile: number): boolean {
    const size = BUILDINGS[building.kind].size;
    const tx = tile % this.map.width;
    const ty = (tile - tx) / this.map.width;
    return tx >= building.tx - 1 && tx <= building.tx + size && ty >= building.ty - 1 && ty <= building.ty + size;
  }

  /** Passable tile next to (or inside, if walkable) a building, nearest to the unit, fanning out around `taken`. */
  private approachTile(building: Building, unit: Unit, taken?: ReadonlySet<number>): number {
    const size = BUILDINGS[building.kind].size;
    const ux = Math.floor(unit.x / SUB);
    const uy = Math.floor(unit.y / SUB);
    let freeBest = -1;
    let freeD = 0;
    let anyBest = -1;
    let anyD = 0;
    for (let ty = building.ty - 1; ty <= building.ty + size; ty++) {
      for (let tx = building.tx - 1; tx <= building.tx + size; tx++) {
        if (!this.map.isPassable(tx, ty, factionCode(unit.faction))) continue;
        const idx = this.map.index(tx, ty);
        const d = (tx - ux) * (tx - ux) + (ty - uy) * (ty - uy);
        if (anyBest === -1 || d < anyD) {
          anyBest = idx;
          anyD = d;
        }
        if (!taken?.has(idx) && (freeBest === -1 || d < freeD)) {
          freeBest = idx;
          freeD = d;
        }
      }
    }
    return freeBest !== -1 ? freeBest : anyBest;
  }

  /** Passable tile adjacent to an enemy unit so attackers surround it instead of stacking. */
  private approachUnitTile(target: Unit, unit: Unit, taken: ReadonlySet<number>): number {
    const targetTile = this.tileOf(target);
    if (!taken.has(targetTile)) return targetTile;
    const ttx = Math.floor(target.x / SUB);
    const tty = Math.floor(target.y / SUB);
    const ux = Math.floor(unit.x / SUB);
    const uy = Math.floor(unit.y / SUB);
    let best = -1;
    let bestD = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const tx = ttx + dx;
        const ty = tty + dy;
        if (!this.map.isPassable(tx, ty, factionCode(unit.faction))) continue;
        const idx = this.map.index(tx, ty);
        if (taken.has(idx)) continue;
        const d = (tx - ux) * (tx - ux) + (ty - uy) * (ty - uy);
        if (best === -1 || d < bestD) {
          best = idx;
          bestD = d;
        }
      }
    }
    return best !== -1 ? best : targetTile;
  }

  private nearestDepot(unit: Unit): Building | undefined {
    let best: Building | undefined;
    let bestD = 0;
    for (const b of this.buildings) {
      if (b.kind !== 'curte' || !b.done || b.faction !== unit.faction) continue;
      const cx = (b.tx * 2 + BUILDINGS[b.kind].size) * HALF;
      const cy = (b.ty * 2 + BUILDINGS[b.kind].size) * HALF;
      const d = distSq(cx, cy, unit.x, unit.y);
      if (!best || d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  private headToDepot(unit: Unit): void {
    if (unit.order.type !== 'gather') return;
    const depot = this.nearestDepot(unit);
    const approach = depot ? this.approachTile(depot, unit) : -1;
    if (approach === -1) {
      unit.order = { type: 'idle' };
      return;
    }
    unit.order.phase = 'returning';
    this.sendTo(unit, approach);
  }

  // --- Per-tick behaviour -----------------------------------------------------

  /** #4d: Oltenians idling together too long start a "friendly" brawl (removeDead emits the deaths). */
  private stepOlteniaBrawl(): void {
    const idle = this.courtOf('oltenia')
      ? this.units.filter(
          (u) =>
            u.faction === 'oltenia' &&
            u.hp > 0 &&
            isFighter(u.kind) &&
            u.order.type === 'idle' &&
            u.stun === 0 &&
            u.drink === 0 &&
            u.bowPause === 0 &&
            u.expires === 0,
        )
      : [];
    if (idle.length < OLTENIA_BRAWL_MIN_IDLE || this.olteniaEnemyNear(idle)) {
      this.olteniaBrawlTick = 0;
      return;
    }
    this.olteniaBrawlTick += OLTENIA_BRAWL_CHECK_EVERY;
    if (this.olteniaBrawlTick < OLTENIA_BRAWL_TICKS) return;
    this.olteniaBrawlTick = 0;
    idle.sort((a, b) => a.hp - b.hp || a.id - b.id);
    const toDrop = idle.length >= OLTENIA_BRAWL_DOUBLE_AT ? 2 : 1;
    for (let i = 0; i < toDrop; i++) idle[i]!.hp = 0;
    const buddy = idle[toDrop]!;
    buddy.hp = Math.max(1, buddy.hp - OLTENIA_BRAWL_BRUISE);
    const winner = idle[idle.length - 1]!;
    this.events.push({ type: 'factionQuirk', faction: 'oltenia', unitId: winner.id, tag: 'brawl', count: toDrop });
  }

  /**
   * Moldova „Ei se îmbată și umblă random pe hartă!”: every MOLDOVA_DRUNK_EVERY ticks, with enough peasants
   * about, one of them may get drunk and attack-move to a random spot 12-20 tiles away.
   */
  private stepMoldovaDrunk(): void {
    let peasants = 0;
    let drunk = 0;
    const candidates: Unit[] = [];
    for (const u of this.units) {
      if (u.faction !== 'moldova' || u.kind !== 'taran' || u.hp <= 0) continue;
      peasants++;
      if (u.drunkTicks > 0) {
        drunk++;
      } else if (u.drink === 0 && u.stun === 0 && u.stubbornLeft === 0) {
        candidates.push(u);
      }
    }
    if (peasants < MOLDOVA_DRUNK_MIN_PEASANTS || drunk >= MOLDOVA_DRUNK_MAX) return;
    if (this.rng.int(MOLDOVA_DRUNK_ONE_IN) !== 0 || candidates.length === 0) return;
    candidates.sort((a, b) => a.id - b.id);
    const unit = candidates[this.rng.int(candidates.length)]!;
    // Destination on the rim of a Chebyshev square of radius d (always 4 draws, reflected back into the map).
    const d = MOLDOVA_DRUNK_DIST_MIN + this.rng.int(MOLDOVA_DRUNK_DIST_MAX - MOLDOVA_DRUNK_DIST_MIN + 1);
    const alongX = this.rng.int(2) === 0;
    const sign = this.rng.int(2) === 0 ? -1 : 1;
    const offset = this.rng.int(2 * d + 1) - d;
    const ux = Math.floor(unit.x / SUB);
    const uy = Math.floor(unit.y / SUB);
    let dx = alongX ? sign * d : offset;
    let dy = alongX ? offset : sign * d;
    if (!this.map.inBounds(ux + dx, uy + dy)) {
      if (alongX) dx = -dx;
      else dy = -dy;
    }
    const tx = Math.min(Math.max(ux + dx, 0), this.map.width - 1);
    const ty = Math.min(Math.max(uy + dy, 0), this.map.height - 1);
    unit.drunkTicks = MOLDOVA_DRUNK_TICKS;
    unit.drunkNags = 0;
    this.orderAttackMove([unit], tx, ty);
    this.events.push({ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'drunk' });
  }

  private olteniaEnemyNear(units: readonly Unit[]): boolean {
    const r2 = OLTENIA_BRAWL_ENEMY_RADIUS_SUB * OLTENIA_BRAWL_ENEMY_RADIUS_SUB;
    for (const o of this.units) {
      if (o.hp <= 0 || !this.areHostile('oltenia', o.faction)) continue;
      for (const u of units) if (distSq(u.x, u.y, o.x, o.y) <= r2) return true;
    }
    for (const b of this.buildings) {
      if (b.hp <= 0 || !this.areHostile('oltenia', b.faction)) continue;
      for (const u of units) if (this.reachSq(u, { building: b }) <= r2) return true;
    }
    return false;
  }

  private stepUnit(unit: Unit): void {
    unit.prevX = unit.x;
    unit.prevY = unit.y;
    if (unit.hp <= 0) return; // fell earlier this tick
    if (unit.expires > 0 && --unit.expires === 0) {
      // The raid is over: back to Stambul with whatever they got.
      unit.expires = -1;
      unit.hp = 0;
      return;
    }
    if (unit.cooldown > 0) unit.cooldown--;
    // #4d faction-quirk timers keep ticking while drinking, stunned or bowing.
    if (unit.factionQuirkTick > 0) unit.factionQuirkTick--;
    if (unit.intimidatedTicks > 0) unit.intimidatedTicks--;
    if (unit.stubbornLeft > 0 && unit.factionQuirkTick === 0) {
      // Nobody nagged him again within 3.5s: he calms down by himself (keeps SkirmishAi economies moving).
      unit.stubbornLeft = 0;
      unit.factionQuirkTick = MOLDOVA_STUBBORN_AUTOCLEAR_IMMUNITY;
    }
    if (unit.drunkTicks > 0 && --unit.drunkTicks === 0) this.soberUp(unit);
    if (unit.chargeCooldown > 0) unit.chargeCooldown--;
    if (unit.kind === 'stegar' && unit.quirkTick > 0) unit.quirkTick--;
    if (unit.convertCooldown > 0) unit.convertCooldown--;
    if (unit.shield > 0) unit.shield--;
    if (unit.blessedTicks > 0) {
      if (this.tick % 10 === 0 && unit.hp < unit.maxHp) {
        unit.hp = Math.min(unit.maxHp, unit.hp + 1);
      }
      unit.blessedTicks--;
    }
    if (unit.scandalImmune > 0) unit.scandalImmune--;
    if (unit.workBoost > 0) unit.workBoost--;
    if (unit.speedBoost > 0) unit.speedBoost--;
    if (unit.drink > 0) {
      unit.drink--;
      unit.chantLeft = 0;
      unit.chantTargetId = 0;
      return;
    }
    if (unit.stun > 0) {
      unit.stun--;
      unit.chantLeft = 0;
      unit.chantTargetId = 0;
      return;
    }
    if (unit.bowPause > 0) {
      unit.bowPause--;
      unit.chantLeft = 0;
      unit.chantTargetId = 0;
      return;
    }
    if (
      unit.faction === 'ardeal' &&
      unit.kind === 'taran' &&
      unit.factionQuirkTick === 0 &&
      (unit.order.type === 'gather' || unit.order.type === 'build') &&
      unit.order.phase === 'working'
    ) {
      // „Poate mâine după o cafă…” — a 2.5s breather every 50s of work.
      unit.bowPause = ARDEAL_COFFEE_PAUSE;
      unit.factionQuirkTick = ARDEAL_COFFEE_EVERY;
      this.events.push({ type: 'factionQuirk', faction: 'ardeal', unitId: unit.id, tag: 'coffee' });
      return;
    }
    if (unit.kind === 'calaras' && this.era[unit.faction] >= LAST_ERA) {
      if (unit.faction === 'moldova') {
        if (unit.path.length > 0) {
          unit.quirkTick++;
          if (unit.quirkTick >= MOLDOVA_SMOKE_INTERVAL) {
            unit.quirkTick = 0;
            this.events.push({ type: 'militaryQuirk', faction: 'moldova', unitId: unit.id, tag: 'smoke' });
          }
        }
      } else if (unit.faction === 'tara') {
        if (unit.path.length > 0 || unit.order.type === 'attack') {
          unit.quirkTick++;
          if (unit.quirkTick >= TARA_AVARII_INTERVAL && unit.scandalImmune === 0) {
            unit.quirkTick = 0;
            unit.bowPause = TARA_AVARII_PAUSE_TICKS;
            this.events.push({ type: 'militaryQuirk', faction: 'tara', unitId: unit.id, tag: 'avarii' });
            return;
          }
        }
      }
    }
    if (unit.kind === 'smecher') this.stepScandal(unit);
    if (unit.kind === 'stegar' && unit.quirkTick === 0) {
      const r2 = STEGAR_METAL_RADIUS_SUB * STEGAR_METAL_RADIUS_SUB;
      for (const b of this.buildings) {
        if (!b.done || b.hp <= 0 || b.kind !== 'uzina' || !this.areHostile(unit.faction, b.faction)) continue;
        const bSize = BUILDINGS[b.kind].size;
        const nx = Math.min(Math.max(unit.x, b.tx * SUB), (b.tx + bSize) * SUB);
        const ny = Math.min(Math.max(unit.y, b.ty * SUB), (b.ty + bSize) * SUB);
        if (distSq(unit.x, unit.y, nx, ny) <= r2) {
          unit.quirkTick = STEGAR_METAL_COOLDOWN;
          this.events.push({ type: 'militaryQuirk', faction: unit.faction, unitId: unit.id, tag: 'metal' });
          break;
        }
      }
    }
    const order = unit.order;
    if (order.type !== 'convert' && (unit.chantLeft > 0 || unit.chantTargetId !== 0)) {
      unit.chantLeft = 0;
      unit.chantTargetId = 0;
    }
    if (unit.kind === 'preot' && this.tick % 10 === 0 && unit.chantLeft === 0) {
      this.stepPriestAura(unit);
    }
    switch (order.type) {
      case 'idle':
        if (unit.waypoints.length >= 3) {
          // Next leg of the shift-click route.
          const [tx, ty, attack] = unit.waypoints.splice(0, 3) as [number, number, number];
          if (attack === 1) this.orderAttackMove([unit], tx, ty);
          else this.orderMove([unit], tx, ty);
          break;
        }
        if (unit.kind === 'preot') {
          if (unit.convertCooldown === 0 && unit.chantLeft === 0 && !this.hasFriendlyNeedingSupport(unit)) {
            const enemyId = this.nearestEnemyUnit(unit, PRIEST_CONVERT_RANGE);
            if (enemyId !== 0) {
              this.orderConvert(unit, enemyId);
              if (unit.order.type === 'convert') this.stepConvert(unit, unit.order);
            }
          }
        } else if (isFighter(unit.kind) && (this.tick + unit.id) % 5 === 0) {
          // Soldiers standing around keep an eye out; peasants mind their own business.
          const threat = this.nearestEnemy(
            unit,
            this.aggroRadiusFor(unit),
            false,
            false,
            MILITARY_CLASS_PROFILE[unit.kind].preferUnits,
          );
          if (threat !== 0) this.orderAttack(unit, threat);
        }
        break;
      case 'move':
        this.walk(unit);
        if (unit.path.length === 0) unit.order = { type: 'idle' };
        break;
      case 'attackMove':
        if (unit.kind === 'preot') {
          if (unit.convertCooldown === 0 && unit.chantLeft === 0 && !this.hasFriendlyNeedingSupport(unit)) {
            const enemyId = this.nearestEnemyUnit(unit, PRIEST_CONVERT_RANGE);
            if (enemyId !== 0) {
              this.orderConvert(unit, enemyId);
              if (unit.order.type === 'convert') this.stepConvert(unit, unit.order);
              break;
            }
          }
          this.walk(unit);
          if (unit.path.length === 0) unit.order = { type: 'idle' };
          break;
        }
        // Drunk Moldovan peasants pick fights on the way, too.
        if ((isFighter(unit.kind) || unit.drunkTicks > 0) && (this.tick + unit.id) % 5 === 0) {
          const threat = this.nearestEnemy(
            unit,
            this.aggroRadiusFor(unit),
            false,
            false,
            MILITARY_CLASS_PROFILE[unit.kind].preferUnits,
          );
          if (threat !== 0) {
            this.orderAttack(unit, threat);
            break;
          }
        }
        this.walk(unit);
        if (unit.path.length === 0) unit.order = { type: 'idle' };
        break;
      case 'gather':
        this.stepGather(unit, order);
        break;
      case 'build':
        this.stepBuild(unit, order);
        break;
      case 'garrison':
        this.stepGarrison(unit, order);
        break;
      case 'attack':
        this.stepAttack(unit, order);
        break;
      case 'convert':
        this.stepConvert(unit, order);
        break;
    }
  }

  /**
   * Băieții de băieți start scandals wherever there is an audience: everyone
   * within a few steps — friend or foe, but not their own kind — stops what
   * he is doing to watch. Handy in an enemy camp, a nuisance in your orchard.
   */
  private stepScandal(unit: Unit): void {
    unit.scandalIn--;
    if (unit.scandalIn > 0) return;
    const onlookers: number[] = [];
    for (const other of this.units) {
      if (other.kind === 'smecher' || other.hp <= 0) continue;
      if (other.scandalImmune > 0 || other.blessedTicks > 0) continue;
      if (distSq(unit.x, unit.y, other.x, other.y) > SCANDAL_RADIUS * SCANDAL_RADIUS) continue;
      other.stun = SCANDAL_STUN;
      onlookers.push(other.id);
    }
    if (onlookers.length === 0) {
      unit.scandalIn = SCANDAL_RETRY; // nobody to impress; he will try again soon
      return;
    }
    unit.scandalIn = SCANDAL_MIN_GAP + this.rng.int(SCANDAL_GAP_SPREAD);
    this.events.push({ type: 'scandal', unitId: unit.id, onlookers });
  }

  // --- Combat -----------------------------------------------------------------

  private resolve(id: number): Target | undefined {
    const unit = this.getUnit(id);
    if (unit) return unit.hp > 0 ? { unit } : undefined;
    const building = this.getBuilding(id);
    return building && building.hp > 0 ? { building } : undefined;
  }

  /** Squared distance from a unit to the nearest point of a target. */
  private reachSq(unit: Unit, target: Target): number {
    if (target.unit) return distSq(unit.x, unit.y, target.unit.x, target.unit.y);
    const b = target.building;
    const size = BUILDINGS[b.kind].size;
    const nx = Math.min(Math.max(unit.x, b.tx * SUB), (b.tx + size) * SUB);
    const ny = Math.min(Math.max(unit.y, b.ty * SUB), (b.ty + size) * SUB);
    return distSq(unit.x, unit.y, nx, ny);
  }

  /** True if any tile within `radiusTiles` Chebyshev distance of `unit` matches `match`. */
  private unitNearTerrain(
    unit: Unit,
    radiusTiles: number,
    match: (tileIdx: number, terrain: Terrain) => boolean,
  ): boolean {
    const ux = Math.floor(unit.x / SUB);
    const uy = Math.floor(unit.y / SUB);
    for (let dy = -radiusTiles; dy <= radiusTiles; dy++) {
      for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
        const tx = ux + dx;
        const ty = uy + dy;
        if (!this.map.inBounds(tx, ty)) continue;
        const idx = this.map.index(tx, ty);
        if (match(idx, this.map.terrainAt(tx, ty))) return true;
      }
    }
    return false;
  }

  /** Effective attack range in sub-units (`256` per tile) including tinta_sticla and Moldova forest bonus. */
  attackRangeFor(unit: Unit): number {
    let range = baseRangeSubFor(unit.faction, unit.kind, this.hasTech(unit.faction, 'tinta_sticla'));
    if (
      unit.faction === 'moldova' &&
      unit.kind === 'arcas' &&
      this.unitNearTerrain(unit, 1, (idx, t) => t === Terrain.Forest && this.map.wood[idx]! > 0)
    ) {
      range += SUB;
    }
    return range;
  }

  private aggroRadiusFor(unit: Unit): number {
    return Math.max(AGGRO_RADIUS, this.attackRangeFor(unit));
  }

  /**
   * Id of the closest enemy within `radius`: soldiers first (unless `preferUnits` is false for siege),
   * then any unit, then buildings. 0 if there is nothing to fight.
   */
  private nearestEnemy(
    unit: Unit,
    radius: number,
    unitsOnly = false,
    fightersOnly = false,
    preferUnits = true,
  ): number {
    const limit = radius * radius;
    if (!preferUnits && !unitsOnly) {
      let bestB = 0;
      let bestBD = 0;
      for (const b of this.buildings) {
        if (!this.areHostile(unit.faction, b.faction) || b.hp <= 0) continue;
        const d = this.reachSq(unit, { building: b });
        if (d > limit) continue;
        if (bestB === 0 || d < bestBD) {
          bestB = b.id;
          bestBD = d;
        }
      }
      if (bestB !== 0) return bestB;
    }
    let best = 0;
    let bestD = 0;
    let bestRank = 3;
    for (const other of this.units) {
      if (!this.areHostile(unit.faction, other.faction) || other.hp <= 0) continue;
      if (fightersOnly && !isFighter(other.kind)) continue;
      const d = distSq(unit.x, unit.y, other.x, other.y);
      if (d > limit) continue;
      const rank = isFighter(other.kind) ? 0 : 1;
      if (rank < bestRank || (rank === bestRank && d < bestD)) {
        best = other.id;
        bestD = d;
        bestRank = rank;
      }
    }
    if (best !== 0 || unitsOnly || !preferUnits) return best;
    for (const b of this.buildings) {
      if (!this.areHostile(unit.faction, b.faction) || b.hp <= 0) continue;
      const d = this.reachSq(unit, { building: b });
      if (d > limit) continue;
      if (best === 0 || d < bestD) {
        best = b.id;
        bestD = d;
      }
    }
    return best;
  }

  private nearestEnemyUnit(unit: Unit, radius: number): number {
    const limit = radius * radius;
    let best = 0;
    let bestD = 0;
    for (const other of this.units) {
      if (!this.areHostile(unit.faction, other.faction) || other.hp <= 0) continue;
      const d = distSq(unit.x, unit.y, other.x, other.y);
      if (d <= limit && (best === 0 || d < bestD)) {
        best = other.id;
        bestD = d;
      }
    }
    return best;
  }

  private hasFriendlyNeedingSupport(unit: Unit): boolean {
    const r2 = PRIEST_AURA_RADIUS * PRIEST_AURA_RADIUS;
    for (const u of this.units) {
      if (u.hp <= 0 || u.id === unit.id || u.faction !== unit.faction) continue;
      if (u.hp >= u.maxHp && u.stun === 0 && u.drink === 0 && u.drunkTicks === 0) continue;
      if (distSq(unit.x, unit.y, u.x, u.y) <= r2) return true;
    }
    return false;
  }

  private stepPriestAura(unit: Unit): void {
    const r2 = PRIEST_AURA_RADIUS * PRIEST_AURA_RADIUS;
    let bestHeal: Unit | undefined;
    let bestMissing = 0;
    let bestCleanse: Unit | undefined;
    let bestCleanseD2 = 0;
    for (const u of this.units) {
      if (u.hp <= 0 || u.faction !== unit.faction) continue;
      const d2 = distSq(unit.x, unit.y, u.x, u.y);
      if (d2 > r2) continue;
      if (u.hp < u.maxHp) {
        const missing = u.maxHp - u.hp;
        if (!bestHeal || missing > bestMissing || (missing === bestMissing && u.id < bestHeal.id)) {
          bestHeal = u;
          bestMissing = missing;
        }
      }
      if (u.stun > 0 || u.drink > 0 || u.drunkTicks > 0) {
        if (!bestCleanse || d2 < bestCleanseD2 || (d2 === bestCleanseD2 && u.id < bestCleanse.id)) {
          bestCleanse = u;
          bestCleanseD2 = d2;
        }
      }
    }
    if (bestHeal) {
      let heal = PRIEST_HEAL_BASE;
      const healPercent = CHURCHES[unit.faction].healAuraPercent;
      if (healPercent > 100 && this.nearFinishedChurch(unit, PRIEST_CHURCH_AURA_RADIUS)) {
        heal = Math.floor((heal * healPercent) / 100);
      }
      if (this.hasTech(unit.faction, 'pelerinaj_mare')) {
        heal += 2;
      }
      bestHeal.hp = Math.min(bestHeal.maxHp, bestHeal.hp + heal);
    }
    if (bestCleanse) {
      bestCleanse.stun = 0;
      bestCleanse.drink = 0;
      if (bestCleanse.drunkTicks > 0) this.soberUp(bestCleanse);
      this.events.push({ type: 'cleanse', priestId: unit.id, targetId: bestCleanse.id, faction: unit.faction });
    }
  }

  private nearFinishedChurch(unit: Unit, radius: number): boolean {
    const r2 = radius * radius;
    for (const b of this.buildings) {
      if (b.faction !== unit.faction || b.kind !== 'biserica' || !b.done || b.hp <= 0) continue;
      const c = buildingCenter(b);
      if (distSq(c.x, c.y, unit.x, unit.y) <= r2) return true;
    }
    return false;
  }

  private stepConvert(unit: Unit, order: Extract<Order, { type: 'convert' }>): void {
    const target = this.getUnit(order.targetId);
    if (!target || target.hp <= 0 || !this.areHostile(unit.faction, target.faction)) {
      unit.chantLeft = 0;
      unit.chantTargetId = 0;
      unit.order = { type: 'idle' };
      unit.path.length = 0;
      return;
    }
    const d2 = distSq(unit.x, unit.y, target.x, target.y);
    if (unit.chantLeft === 0) {
      if (d2 > PRIEST_CONVERT_RANGE * PRIEST_CONVERT_RANGE) {
        if (unit.path.length === 0 || (this.tick + unit.id) % REPATH_TICKS === 0) {
          const goal = this.approachUnitTile(target, unit, this.unitDestinations(unit.id));
          if (goal === -1) {
            unit.order = { type: 'idle' };
            return;
          }
          this.sendTo(unit, goal);
        }
        this.walk(unit);
        return;
      }
      unit.path.length = 0;
      if (target.x !== unit.x) unit.facing = target.x > unit.x ? 1 : -1;
      if (unit.convertCooldown > 0) return;
      unit.chantTargetId = target.id;
      unit.chantLeft = CHURCHES[unit.faction].convertTicks * (target.kind === 'preot' ? 2 : 1);
    }

    if (d2 > PRIEST_CONVERT_CANCEL_RANGE * PRIEST_CONVERT_CANCEL_RANGE) {
      unit.chantLeft = 0;
      unit.chantTargetId = 0;
      unit.order = { type: 'idle' };
      unit.path.length = 0;
      return;
    }
    if (target.x !== unit.x) unit.facing = target.x > unit.x ? 1 : -1;
    unit.chantLeft--;
    if (unit.chantLeft === 0) {
      const oldFaction = target.faction;
      target.faction = unit.faction;
      this.markFogDirty(oldFaction);
      this.markFogDirty(unit.faction);
      target.order = { type: 'idle' };
      target.path.length = 0;
      target.chantLeft = 0;
      target.chantTargetId = 0;
      target.bowPause = PRIEST_CONVERT_BOW_PAUSE;
      target.expires = 0;
      target.quirkTick = 0;
      target.stubbornLeft = 0;
      target.factionQuirkTick = 0;
      target.drunkTicks = 0;
      target.drunkNags = 0;
      target.intimidatedTicks = 0;
      if (target.kind === 'calaras') {
        target.speed = this.effectiveSpeedFor(unit.faction, 'calaras');
      }
      if (this.hasTech(unit.faction, 'slujba_iute')) {
        target.blessedTicks = Math.max(target.blessedTicks, 100);
        target.speedBoost = Math.max(target.speedBoost, 100);
      }
      for (const other of this.units) {
        if (!this.areAllies(unit.faction, other.faction)) continue;
        if (other.order.type === 'attack') {
          if (other.order.target === target.id) {
            other.order = { type: 'idle' };
            other.path.length = 0;
          } else if (other.order.current === target.id) {
            other.order.current = other.order.target;
            other.order.lock = 0;
            other.order.repath = 0;
            other.path.length = 0;
          }
        } else if (other.id !== unit.id && other.order.type === 'convert' && other.order.targetId === target.id) {
          other.chantLeft = 0;
          other.chantTargetId = 0;
          other.order = { type: 'idle' };
          other.path.length = 0;
        }
      }
      unit.convertCooldown = this.hasTech(unit.faction, 'slujba_iute')
        ? PRIEST_CONVERT_COOLDOWN_FAST
        : PRIEST_CONVERT_COOLDOWN;
      unit.chantTargetId = 0;
      unit.order = { type: 'idle' };
      this.events.push({
        type: 'converted',
        unitId: target.id,
        fromFaction: oldFaction,
        toFaction: unit.faction,
        priestId: unit.id,
      });
    }
  }

  private stepAttack(unit: Unit, order: Extract<Order, { type: 'attack' }>): void {
    if (unit.kind === 'preot') {
      const target = this.resolve(order.current) ?? this.resolve(order.target);
      if (target?.unit && this.areHostile(unit.faction, target.unit.faction)) {
        this.orderConvert(unit, target.unit.id);
      } else {
        unit.order = { type: 'idle' };
        unit.path.length = 0;
      }
      return;
    }
    if (order.lock > 0) order.lock--;
    let current = this.resolve(order.current);
    if (current && !this.areHostile(unit.faction, (current.unit ?? current.building).faction)) current = undefined;
    if (!current) {
      // What he was fighting is gone (or converted): back to the original target, if any.
      order.lock = 0;
      order.current = order.target;
      current = this.resolve(order.target);
      if (current && !this.areHostile(unit.faction, (current.unit ?? current.building).faction)) current = undefined;
    }
    // On the way to a building, defenders come first — but an army on a siege
    // leaves the peasants alone. Siege units (preferUnits=false) stay locked on buildings.
    const preferUnits = MILITARY_CLASS_PROFILE[unit.kind].preferUnits;
    const scan =
      !current ||
      (preferUnits && order.lock === 0 && current.building && (this.tick + unit.id) % 5 === 0);
    if (scan) {
      const threat = this.nearestEnemy(
        unit,
        this.aggroRadiusFor(unit),
        current !== undefined,
        current !== undefined,
        preferUnits,
      );
      if (threat !== 0) {
        order.current = threat;
        if (!current) order.target = threat;
        current = this.resolve(threat);
      }
    }
    if (!current) {
      unit.order = { type: 'idle' };
      unit.path.length = 0;
      return;
    }

    const range = this.attackRangeFor(unit);
    if (this.reachSq(unit, current) <= range * range) {
      unit.path.length = 0;
      const tx = current.unit ? current.unit.x : (current.building.tx * 2 + BUILDINGS[current.building.kind].size) * HALF;
      if (tx !== unit.x) unit.facing = tx > unit.x ? 1 : -1;
      if (unit.cooldown === 0) this.hit(unit, current);
      return;
    }

    order.repath--;
    if (order.repath <= 0 || unit.path.length === 0) {
      order.repath = REPATH_TICKS;
      const taken = this.unitDestinations(unit.id);
      const goal = current.unit
        ? this.approachUnitTile(current.unit, unit, taken)
        : this.approachTile(current.building, unit, taken);
      if (goal === -1) {
        unit.order = { type: 'idle' };
        return;
      }
      this.sendTo(unit, goal);
    }
    this.walk(unit);
  }

  private hasNearbyStegar(unit: Unit): boolean {
    const r2 = STEGAR_RADIUS * STEGAR_RADIUS;
    for (const u of this.units) {
      if (u.hp <= 0 || u.id === unit.id || u.faction !== unit.faction || u.kind !== 'stegar') continue;
      const dx = u.x - unit.x;
      const dy = u.y - unit.y;
      if (dx * dx + dy * dy <= r2) return true;
    }
    return false;
  }

  private hasNearbyFriendlyFighter(stegar: Unit): boolean {
    const r2 = STEGAR_RADIUS * STEGAR_RADIUS;
    for (const u of this.units) {
      if (u.hp <= 0 || u.id === stegar.id || u.faction !== stegar.faction || !isFighter(u.kind) || u.kind === 'stegar') continue;
      const dx = u.x - stegar.x;
      const dy = u.y - stegar.y;
      if (dx * dx + dy * dy <= r2) return true;
    }
    return false;
  }

  private hasEnemySmecherNearby(unit: Unit): boolean {
    const r2 = INTIMIDATION_RADIUS * INTIMIDATION_RADIUS;
    for (const u of this.units) {
      if (u.hp <= 0 || !this.areHostile(unit.faction, u.faction) || u.kind !== 'smecher') continue;
      const dx = u.x - unit.x;
      const dy = u.y - unit.y;
      if (dx * dx + dy * dy <= r2) return true;
    }
    return false;
  }

  private hit(attacker: Unit, target: Target): void {
    if (attacker.faction === 'tara' && attacker.kind === 'arcas' && this.rng.int(TARA_MISFIRE_ONE_IN) === 0) {
      attacker.cooldown = attacker.attackCooldown;
      this.events.push({ type: 'militaryQuirk', faction: attacker.faction, unitId: attacker.id, tag: 'misfire' });
      return;
    }
    let damage = attacker.damage;
    if (attacker.kind === 'stegar') {
      // "De ce nu lovește? Ăla-i cu steagul!" — only swings his pole for 3 dmg when cornered alone.
      if (this.hasNearbyFriendlyFighter(attacker)) {
        attacker.cooldown = attacker.attackCooldown;
        return;
      }
      damage = 3;
    }
    if (
      (attacker.kind === 'ostas' || attacker.kind === 'smecher' || attacker.kind === 'calaras') &&
      this.hasTech(attacker.faction, 'instructie')
    ) {
      damage += 2;
    }
    if (attacker.kind === 'arcas' && this.hasTech(attacker.faction, 'tinta_sticla')) {
      damage += 2;
    }
    if (this.hasNearbyStegar(attacker)) {
      damage += 2;
    }
    if (this.buff[attacker.faction] > 0) damage = Math.floor((damage * 3) / 2);
    if (attacker.blessedTicks > 0 && CHURCHES[attacker.faction].blessingDamageBonusPercent > 0) {
      damage = Math.floor((damage * (100 + CHURCHES[attacker.faction].blessingDamageBonusPercent)) / 100);
    }
    if (isFighter(attacker.kind) && attacker.damage > 0) {
      const armyBonus = this.monumentSum(attacker.faction, (p) => p.armyDamageBonusPercent);
      if (armyBonus > 0) damage = Math.floor((damage * (100 + armyBonus)) / 100);
    }
    if (
      attacker.faction === 'dobrogea' &&
      attacker.kind === 'arcas' &&
      this.unitNearTerrain(
        attacker,
        2,
        (idx, t) => t === Terrain.Water || t === Terrain.Ford || this.map.bridge[idx] === 1,
      )
    ) {
      damage = Math.floor((damage * DOBROGEA_COASTAL_BONUS_PERCENT) / 100);
    }
    if (attacker.faction === 'oltenia' && attacker.kind === 'calaras' && attacker.chargeCooldown === 0) {
      damage = Math.floor((damage * OLTENIA_CHARGE_BONUS_PERCENT) / 100);
      attacker.chargeCooldown = OLTENIA_CHARGE_COOLDOWN;
      this.events.push({ type: 'militaryQuirk', faction: 'oltenia', unitId: attacker.id, tag: 'charge' });
    }
    const victim = (target.unit ?? target.building).faction;
    if (isRival(attacker.faction, victim)) damage = Math.floor((damage * RIVAL_DAMAGE_PERCENT) / 100);
    if (this.hasEnemySmecherNearby(attacker)) damage = Math.max(1, Math.floor((damage * 4) / 5));
    // #4d: an intimidated attacker hits 20% softer.
    if (attacker.intimidatedTicks > 0) damage = Math.max(1, Math.floor((damage * INTIMIDATED_DAMAGE_PERCENT) / 100));
    // #4d Dobrogea: far from water, fords and bridges the sailors fight homesick.
    if (
      attacker.faction === 'dobrogea' &&
      isFighter(attacker.kind) &&
      !this.unitNearTerrain(
        attacker,
        DOBROGEA_INLAND_RADIUS_TILES,
        (idx, t) => t === Terrain.Water || t === Terrain.Ford || this.map.bridge[idx] === 1,
      )
    ) {
      damage = Math.max(1, Math.floor((damage * DOBROGEA_INLAND_DAMAGE_PERCENT) / 100));
      if (attacker.factionQuirkTick === 0) {
        attacker.factionQuirkTick = DOBROGEA_INLAND_COOLDOWN;
        this.events.push({ type: 'factionQuirk', faction: 'dobrogea', unitId: attacker.id, tag: 'inland' });
      }
    }
    // #4d Țara „Bagă sabia-n teacă!”: the first blow in 12s cows every enemy within 3.5 tiles for 4s.
    if (attacker.faction === 'tara' && isFighter(attacker.kind) && attacker.factionQuirkTick === 0) {
      attacker.factionQuirkTick = TARA_INTIMIDATE_COOLDOWN;
      const r2 = TARA_INTIMIDATE_RADIUS_SUB * TARA_INTIMIDATE_RADIUS_SUB;
      for (const eu of this.units) {
        if (eu.hp <= 0 || !this.areHostile('tara', eu.faction)) continue;
        if (distSq(attacker.x, attacker.y, eu.x, eu.y) <= r2) {
          eu.intimidatedTicks = Math.max(eu.intimidatedTicks, TARA_INTIMIDATE_TICKS);
        }
      }
      this.events.push({ type: 'factionQuirk', faction: 'tara', unitId: attacker.id, tag: 'intimidate' });
    }
    attacker.cooldown = attacker.attackCooldown;

    const profile = MILITARY_CLASS_PROFILE[attacker.kind];
    const projectile = projectileStyleFor(attacker.kind, this.era[attacker.faction]) ?? undefined;
    const fromMeta = projectile ? { fromX: attacker.x, fromY: attacker.y, projectile } : undefined;
    const hasFaraAutorizatie = this.hasTech(attacker.faction, 'fara_autorizatie');
    const buildingMult = buildingMultiplierPercent(attacker.kind, hasFaraAutorizatie);
    const buildingDmg = buildingMult !== 100 ? Math.floor((damage * buildingMult) / 100) : damage;

    let impactX: number;
    let impactY: number;
    if (target.unit) {
      const counterPct = counterMultiplierPercent(
        attacker.kind,
        target.unit.kind,
        this.hasTech(attacker.faction, 'potcoave_foc'),
      );
      const unitDmg = counterPct !== 100 ? Math.floor((damage * counterPct) / 100) : damage;
      impactX = target.unit.x;
      impactY = target.unit.y;
      this.applyUnitDamage(target.unit, unitDmg, profile.isRanged, fromMeta);
    } else {
      const b = target.building;
      const size = BUILDINGS[b.kind].size;
      impactX = Math.min(Math.max(attacker.x, b.tx * SUB), (b.tx + size) * SUB);
      impactY = Math.min(Math.max(attacker.y, b.ty * SUB), (b.ty + size) * SUB);
      this.applyBuildingDamage(b, buildingDmg, attacker, false, fromMeta);
    }

    if (attacker.kind === 'tun' && profile.splashSub > 0) {
      const splashR2 = profile.splashSub * profile.splashSub;
      const unitSplashDmg = Math.max(1, damage >> 1);
      for (const eu of this.units) {
        if (eu.hp <= 0 || !this.areHostile(attacker.faction, eu.faction)) continue;
        if (target.unit && eu.id === target.unit.id) continue;
        if (distSq(impactX, impactY, eu.x, eu.y) <= splashR2) {
          this.applyUnitDamage(eu, unitSplashDmg, true);
        }
      }
      const bldgSplashDmg = Math.max(1, Math.floor(buildingDmg / 2));
      for (const eb of this.buildings) {
        if (eb.hp <= 0 || !this.areHostile(attacker.faction, eb.faction)) continue;
        if (target.building && eb.id === target.building.id) continue;
        const eSize = BUILDINGS[eb.kind].size;
        const nx = Math.min(Math.max(impactX, eb.tx * SUB), (eb.tx + eSize) * SUB);
        const ny = Math.min(Math.max(impactY, eb.ty * SUB), (eb.ty + eSize) * SUB);
        if (distSq(impactX, impactY, nx, ny) <= splashR2) {
          this.applyBuildingDamage(eb, bldgSplashDmg, attacker, true);
        }
      }
    }

    if (attacker.kind === 'berbec' || attacker.kind === 'tun') {
      const r2 = STEGAR_METAL_RADIUS_SUB * STEGAR_METAL_RADIUS_SUB;
      for (const u of this.units) {
        if (u.hp <= 0 || u.kind !== 'stegar' || u.quirkTick !== 0) continue;
        if (
          distSq(attacker.x, attacker.y, u.x, u.y) <= r2 ||
          distSq(impactX, impactY, u.x, u.y) <= r2
        ) {
          u.quirkTick = STEGAR_METAL_COOLDOWN;
          this.events.push({ type: 'militaryQuirk', faction: u.faction, unitId: u.id, tag: 'metal' });
        }
      }
    }
  }

  /** Apply incoming damage modifiers (wall/tower reinforcement and nearby Monument aura) to a building. */
  private applyBuildingDamage(
    building: Building,
    baseDamage: number,
    attacker: Unit,
    isSplash = false,
    fromMeta?: { readonly fromX: number; readonly fromY: number; readonly projectile: ProjectileStyle },
  ): void {
    let damage = baseDamage;
    if (building.kind === 'zid' || building.kind === 'poarta' || building.kind === 'turn') {
      const wallBonus = this.monumentSum(building.faction, (p) => p.wallTowerHpPercent);
      if (wallBonus > 0) damage = Math.max(1, Math.floor((damage * 100) / (100 + wallBonus)));
    }
    const nearbyArmor = this.nearbyMonumentBuildingArmor(building);
    if (nearbyArmor > 0) {
      damage = Math.max(1, Math.floor((damage * (100 - Math.min(75, nearbyArmor))) / 100));
    }
    const size = BUILDINGS[building.kind].size;
    building.hp -= damage;
    const x = Math.min(Math.max(attacker.x, building.tx * SUB), (building.tx + size) * SUB);
    const y = Math.min(Math.max(attacker.y, building.ty * SUB), (building.ty + size) * SUB);
    this.events.push(
      !isSplash && fromMeta
        ? { type: 'hit', x, y, fromX: fromMeta.fromX, fromY: fromMeta.fromY, projectile: fromMeta.projectile }
        : { type: 'hit', x, y },
    );
  }

  private nearbyMonumentBuildingArmor(target: Building): number {
    const tc = buildingCenter(target);
    const r2 = (6 * SUB) * (6 * SUB);
    let armor = 0;
    for (const b of this.buildings) {
      if (b.faction !== target.faction || !b.done || b.hp <= 0 || !isMonumentKind(b.kind)) continue;
      const pct = monumentProfile(target.faction, b.kind)?.nearbyBuildingArmorPercent ?? 0;
      if (pct <= 0) continue;
      const mc = buildingCenter(b);
      if (distSq(mc.x, mc.y, tc.x, tc.y) <= r2) armor += pct;
    }
    return armor;
  }

  /** Apply incoming damage modifiers (ranged armor, shield, blessing, Camera împăcării, Monument armor aura) to a target unit. */
  private applyUnitDamage(
    target: Unit,
    baseDamage: number,
    isRanged = false,
    fromMeta?: { readonly fromX: number; readonly fromY: number; readonly projectile: ProjectileStyle },
  ): void {
    let damage = baseDamage;
    const rangedArmor = isRanged ? MILITARY_CLASS_PROFILE[target.kind].rangedArmorPercent : 0;
    if (rangedArmor > 0) {
      damage = Math.max(1, Math.floor((damage * (100 - rangedArmor)) / 100));
    }
    if (target.shield > 0) damage = Math.max(1, damage >> 1);
    if (target.blessedTicks > 0) damage = Math.max(1, Math.floor((damage * 70) / 100));
    if (this.hasChurchArmorAura(target)) damage = Math.max(1, Math.floor((damage * 85) / 100));
    if (isFighter(target.kind)) {
      const armor = this.nearbyMonumentFighterArmor(target);
      if (armor > 0) damage = Math.max(1, Math.floor((damage * (100 - Math.min(75, armor))) / 100));
    }
    target.hp -= damage;
    this.events.push(
      fromMeta
        ? { type: 'hit', x: target.x, y: target.y, fromX: fromMeta.fromX, fromY: fromMeta.fromY, projectile: fromMeta.projectile }
        : { type: 'hit', x: target.x, y: target.y },
    );
  }

  private nearbyMonumentFighterArmor(unit: Unit): number {
    const r2 = (6 * SUB) * (6 * SUB);
    let armor = 0;
    for (const b of this.buildings) {
      if (b.faction !== unit.faction || !b.done || b.hp <= 0 || !isMonumentKind(b.kind)) continue;
      const pct = monumentProfile(unit.faction, b.kind)?.nearbyFighterArmorPercent ?? 0;
      if (pct <= 0) continue;
      const c = buildingCenter(b);
      if (distSq(c.x, c.y, unit.x, unit.y) <= r2) armor += pct;
    }
    return armor;
  }

  private hasChurchArmorAura(unit: Unit): boolean {
    if (!isFighter(unit.kind) || !this.hasTech(unit.faction, 'camera_impacarii')) return false;
    const r2 = (5 * SUB) * (5 * SUB);
    for (const b of this.buildings) {
      if (b.faction !== unit.faction || b.kind !== 'biserica' || !b.done || b.hp <= 0) continue;
      const c = buildingCenter(b);
      if (distSq(c.x, c.y, unit.x, unit.y) <= r2) return true;
    }
    return false;
  }

  private hasFinishedChurch(faction: FactionId): boolean {
    return this.buildings.some((b) => b.faction === faction && b.kind === 'biserica' && b.done && b.hp > 0);
  }

  private removeDead(): void {
    for (let i = this.units.length - 1; i >= 0; i--) {
      const unit = this.units[i]!;
      if (unit.hp > 0) continue;
      if (unit.expires === -1) this.events.push({ type: 'left', unitId: unit.id });
      else this.events.push({ type: 'died', unitId: unit.id, faction: unit.faction, x: unit.x, y: unit.y, kind: unit.kind });
      this.units.splice(i, 1);
      this.markFogDirty(unit.faction);
    }
    const fallen: FactionId[] = [];
    let bridgeRemoved = false;
    for (let i = this.buildings.length - 1; i >= 0; i--) {
      const building = this.buildings[i]!;
      if (building.hp > 0) continue;
      const wasFinishedChurch = building.kind === 'biserica' && building.done;
      const owner = building.faction;
      if (this.removeBuilding(i)) bridgeRemoved = true;
      if (wasFinishedChurch) {
        const lost = Math.min(this.stock[owner].credinta, FAITH_CHURCH_LOSS);
        this.stock[owner].credinta -= lost;
        this.events.push({ type: 'churchDestroyed', faction: owner, lostFaith: lost });
        if (this.stock[owner].credinta < FAITH_VICTORY_GOAL || !this.hasFinishedChurch(owner)) {
          this.faithCompletedFired[owner] = false;
          if (this.faithCountdown[owner] > 0) {
            this.faithCountdown[owner] = 0;
            this.events.push({ type: 'faithCountdown', faction: owner, started: false });
          }
        }
      }
      const courtLeft = this.buildings.some((b) => b.faction === owner && b.kind === 'curte');
      if (building.kind === 'curte' && !courtLeft) fallen.push(owner);
    }
    for (const faction of fallen) {
      // No court, no principality: its buildings stand empty no more and its people go home.
      // Buildings first: tearing down a shelter lets its peasants out, and they must go home too.
      for (let i = this.buildings.length - 1; i >= 0; i--) {
        if (this.buildings[i]!.faction === faction && this.removeBuilding(i)) bridgeRemoved = true;
      }
      for (let i = this.units.length - 1; i >= 0; i--) {
        const unit = this.units[i]!;
        if (unit.faction !== faction) continue;
        this.events.push({ type: 'left', unitId: unit.id });
        this.units.splice(i, 1);
        this.markFogDirty(faction);
      }
      this.haraci[faction].due = 0;
      this.faithCompletedFired[faction] = false;
      if (this.faithCountdown[faction] > 0) {
        this.faithCountdown[faction] = 0;
        this.events.push({ type: 'faithCountdown', faction, started: false });
      }
      this.events.push({ type: 'eliminated', faction });
    }
    if (bridgeRemoved) this.rescueStrandedUnits();
    if (!this.campaignMode && fallen.length > 0 && this.winner === null) {
      const alive = this.alive();
      if (alive.length === 1) {
        this.winner = alive[0]!;
        this.winReason = 'conquest';
        this.events.push({ type: 'won', faction: this.winner, reason: 'conquest' });
      }
    }
  }

  private removeBuilding(index: number): boolean {
    const building = this.buildings[index]!;
    if (building.garrison && building.garrison.length > 0) {
      this.applyUngarrison(building.faction, building.id, false, true);
    }
    const def = BUILDINGS[building.kind];
    for (let dy = 0; dy < def.size; dy++) {
      for (let dx = 0; dx < def.size; dx++) {
        const t = this.map.index(building.tx + dx, building.ty + dy);
        this.occupant[t] = 0;
        this.map.blocked[t] = 0;
        this.map.gateOwner[t] = 0;
        this.map.bridge[t] = 0;
      }
    }
    this.buildings.splice(index, 1);
    this.markFogDirty(building.faction);
    this.events.push({ type: 'destroyed', buildingId: building.id, faction: building.faction });
    return building.kind === 'pod';
  }

  /** Nudge any living unit stranded on a now-impassable tile and refresh or cancel in-flight paths crossing collapsed tiles. */
  private rescueStrandedUnits(): void {
    const w = this.map.width;
    for (const u of this.units) {
      if (u.hp <= 0) continue;
      const fCode = factionCode(u.faction);
      const tx = Math.floor(u.x / SUB);
      const ty = Math.floor(u.y / SUB);
      if (!this.map.isPassable(tx, ty, fCode)) {
        let spot = nearestPassable(this.map, tx, ty, undefined, fCode);
        if (spot === -1) spot = nearestPassable(this.map, tx, ty);
        if (spot === -1) continue;
        const nx = spot % w;
        const ny = (spot - nx) / w;
        u.x = nx * SUB + HALF;
        u.y = ny * SUB + HALF;
        this.markFogDirty(u.faction);
        u.prevX = u.x;
        u.prevY = u.y;
        u.path.length = 0;
        if (
          u.order.type === 'move' ||
          u.order.type === 'attackMove' ||
          u.order.type === 'build' ||
          u.order.type === 'garrison'
        ) {
          u.order = { type: 'idle' };
        }
        continue;
      }
      if (u.path.length === 0) continue;
      let pathBlocked = false;
      for (let i = 0; i < u.path.length; i++) {
        const idx = u.path[i]!;
        const px = idx % w;
        const py = (idx - px) / w;
        if (!this.map.isPassable(px, py, fCode)) {
          pathBlocked = true;
          break;
        }
      }
      if (!pathBlocked) continue;

      const goal = u.path[0]!;
      const gx = goal % w;
      const gy = (goal - gx) / w;
      if (!this.map.isPassable(gx, gy, fCode)) {
        u.path.length = 0;
        if (
          u.order.type === 'move' ||
          u.order.type === 'attackMove' ||
          u.order.type === 'build' ||
          u.order.type === 'garrison'
        ) {
          u.order = { type: 'idle' };
        }
        continue;
      }

      const rerouted = findPath(this.map, tx, ty, gx, gy, fCode).reverse();
      if (rerouted.length === 0 || rerouted[0] !== goal) {
        u.path =
          rerouted.length > 0 && (u.order.type === 'gather' || u.order.type === 'attack' || u.order.type === 'convert')
            ? rerouted
            : [];
        if (
          u.path.length === 0 &&
          (u.order.type === 'move' || u.order.type === 'attackMove' || u.order.type === 'build' || u.order.type === 'garrison')
        ) {
          u.order = { type: 'idle' };
        }
      } else {
        u.path = rerouted;
      }
    }
  }

  // --- Economy ----------------------------------------------------------------

  private stepGather(unit: Unit, order: Extract<Order, { type: 'gather' }>): void {
    if (order.phase === 'going') {
      this.walk(unit);
      if (unit.path.length > 0) return;
      if (this.tileOf(unit) !== order.tile || !this.nodeHasResource(order)) {
        this.retarget(unit, order);
        return;
      }
      order.phase = 'working';
      order.work = WORK_PER_LOAD;
      return;
    }

    if (order.phase === 'working') {
      if (!this.nodeHasResource(order)) {
        this.retarget(unit, order);
        return;
      }
      if (this.hasTech(unit.faction, 'acatist_recolta') && this.rng.int(600) === 0) {
        unit.bowPause = 15;
        return;
      }
      let rate = this.buff[unit.faction] > 0 ? WORK_RATE_BUFFED : WORK_RATE;
      if (unit.workBoost > 0) rate = Math.floor((rate * 120) / 100);
      if (this.hasTech(unit.faction, 'acatist_recolta')) rate = Math.floor((rate * 120) / 100);
      const gatherBonus = this.monumentSum(unit.faction, (p) => p.gatherBonusPercent);
      if (gatherBonus > 0) rate = Math.floor((rate * (100 + gatherBonus)) / 100);
      const factionRate = FACTIONS[unit.faction].gatherRatePercent ?? 100;
      if (factionRate !== 100) rate = Math.floor((rate * factionRate) / 100);
      order.work -= rate;
      if (order.work > 0) return;
      const carry =
        CARRY +
        (FACTIONS[unit.faction].carryBonus ?? 0) +
        (this.hasTech(unit.faction, 'topor') ? 2 : 0) +
        this.monumentSum(unit.faction, (p) => p.carryBonus);
      let amount = carry;
      if (order.resource === 'lemn') {
        amount = Math.min(carry, this.map.wood[order.tile]!);
        this.map.wood[order.tile] = this.map.wood[order.tile]! - amount;
        if (this.map.wood[order.tile] === 0) {
          this.map.tiles[order.tile] = Terrain.Grass;
          if (!this.hasCustomMap) this.clearedForestTiles.push(order.tile);
          this.events.push({ type: 'tile', index: order.tile });
        }
      }
      unit.carryKind = order.resource;
      unit.carryAmount = amount;
      this.headToDepot(unit);
      return;
    }

    // returning
    this.walk(unit);
    if (unit.path.length > 0) return;
    const depot = this.nearestDepot(unit);
    if (!depot || !this.isAdjacent(depot, this.tileOf(unit))) {
      unit.order = { type: 'idle' };
      return;
    }
    if (unit.carryAmount > 0 && unit.faction === 'tara' && this.rng.int(TARA_CIUBUC_ONE_IN) === 0) {
      this.stock.tara[unit.carryKind] += 1; // „Hai să producem ceva pentru societate!”
      this.events.push({ type: 'factionQuirk', faction: 'tara', unitId: unit.id, tag: 'ciubuc' });
    }
    this.stock[unit.faction][unit.carryKind] += unit.carryAmount;
    unit.carryAmount = 0;
    if (this.nodeHasResource(order)) {
      order.phase = 'going';
      this.sendTo(unit, order.tile);
    } else {
      this.retarget(unit, order);
    }
  }

  private nodeHasResource(order: Extract<Order, { type: 'gather' }>): boolean {
    if (order.resource === 'lemn') {
      return this.map.tiles[order.tile] === Terrain.Forest && this.map.wood[order.tile]! > 0;
    }
    const orchard = this.getBuilding(order.buildingId);
    return orchard !== undefined && orchard.done;
  }

  /** The tree is gone (or unreachable): look for the next one nearby. */
  private retarget(unit: Unit, order: Extract<Order, { type: 'gather' }>): void {
    if (order.resource === 'lemn') {
      const w = this.map.width;
      const tx = order.tile % w;
      const next = this.findForest(tx, (order.tile - tx) / w, FOREST_SEARCH_RADIUS);
      if (next !== -1 && next !== this.tileOf(unit)) {
        order.tile = next;
        order.phase = 'going';
        this.sendTo(unit, next);
        return;
      }
      if (next !== -1) {
        order.tile = next;
        order.phase = 'working';
        order.work = WORK_PER_LOAD;
        return;
      }
    }
    unit.order = { type: 'idle' };
  }

  private findAdjacentUnfinishedChain(
    unit: Unit,
    tx: number,
    ty: number,
    kinds: readonly BuildingKind[],
  ): Building | undefined {
    let best: Building | undefined;
    let bestDist = Infinity;
    for (const b of this.buildings) {
      if (b.done || b.faction !== unit.faction || !kinds.includes(b.kind)) continue;
      const dist = Math.abs(b.tx - tx) + Math.abs(b.ty - ty);
      if (dist <= 3 && dist < bestDist && this.approachTile(b, unit) !== -1) {
        bestDist = dist;
        best = b;
      }
    }
    return best;
  }

  private stepBuild(unit: Unit, order: Extract<Order, { type: 'build' }>): void {
    const building = this.getBuilding(order.buildingId);
    if (!building) {
      unit.order = { type: 'idle' };
      return;
    }
    if (order.phase === 'going') {
      this.walk(unit);
      if (unit.path.length > 0) return;
      if (!this.isAdjacent(building, this.tileOf(unit))) {
        unit.order = { type: 'idle' };
        return;
      }
      order.phase = 'working';
    }
    if (this.debuffs[unit.faction].dosar > 0 && this.tick % 3 === 0) {
      return;
    }
    const buildBonus = this.monumentSum(unit.faction, (p) => p.buildSpeedBonusPercent);
    if (!building.done) {
      let progress = unit.workBoost > 0 && this.tick % 5 === 0 ? 2 : 1;
      if (buildBonus > 0) {
        progress += Math.floor(((this.tick + 1) * buildBonus) / 100) - Math.floor((this.tick * buildBonus) / 100);
      }
      building.buildLeft -= progress;
      if (building.buildLeft <= 0) {
        this.finishBuilding(building);
        const chainKinds: readonly BuildingKind[] | null =
          building.kind === 'zid' || building.kind === 'poarta'
            ? ['zid', 'poarta']
            : building.kind === 'pod'
              ? ['pod']
              : null;
        if (chainKinds) {
          const nextLink = this.findAdjacentUnfinishedChain(unit, building.tx, building.ty, chainKinds);
          if (nextLink) {
            const savedResume = order.resume;
            this.orderBuild(unit, nextLink);
            if (unit.order.type === 'build' && savedResume) {
              unit.order.resume = savedResume;
            }
            return;
          }
        }
      }
    } else if (building.hp < building.maxHp) {
      if (this.tick % 25 === 0 && this.stock[unit.faction].lemn > 0) {
        this.stock[unit.faction].lemn--;
      }
      let repair = unit.workBoost > 0 ? 6 : 5;
      if (buildBonus > 0) repair = Math.floor((repair * (100 + buildBonus)) / 100);
      building.hp = Math.min(building.maxHp, building.hp + repair);
    }
    if (building.done && building.hp >= building.maxHp) {
      const resume = order.resume;
      unit.order = { type: 'idle' };
      if (building.kind === 'livada') {
        // Whoever planted the orchard starts picking straight away.
        this.orderPickPlums(unit, building);
      } else if (resume?.resource === 'prune') {
        const orchard = this.getBuilding(resume.buildingId);
        if (orchard) this.orderPickPlums(unit, orchard);
      } else if (resume) {
        this.orderChop(unit, resume.tile);
      }
    }
  }

  private stepGarrison(unit: Unit, order: Extract<Order, { type: 'garrison' }>): void {
    const building = this.getBuilding(order.buildingId);
    if (!building || !building.done || building.faction !== unit.faction) {
      unit.order = { type: 'idle' };
      return;
    }
    if (!this.canGarrison(unit.faction, building)) {
      const nextShelter = this.nearestShelter(unit);
      if (nextShelter) {
        this.orderGarrison(unit, nextShelter);
      } else {
        this.events.push({ type: 'full', unitId: unit.id });
        unit.order = { type: 'idle' };
      }
      return;
    }
    if (!this.isAdjacent(building, this.tileOf(unit))) {
      this.walk(unit);
      if (unit.path.length > 0) return;
      if (!this.isAdjacent(building, this.tileOf(unit))) {
        const approach = this.approachTile(building, unit, this.unitDestinations(unit.id));
        if (approach === -1) {
          unit.order = { type: 'idle' };
          return;
        }
        this.sendTo(unit, approach);
        return;
      }
    }
    if (!this.canGarrison(unit.faction, building)) {
      unit.order = { type: 'idle' };
      return;
    }
    // Only the court takes deliveries; anywhere else the peasant keeps the load on his back.
    if (unit.carryAmount > 0 && building.kind === 'curte') {
      this.stock[unit.faction][unit.carryKind] += unit.carryAmount;
      unit.carryAmount = 0;
    }
    if (!building.garrison) building.garrison = [];
    building.garrison.push({
      id: unit.id,
      hp: unit.hp,
      maxHp: unit.maxHp,
      carryKind: unit.carryKind,
      carryAmount: unit.carryAmount,
      resume: order.resume,
    });
    unit.expires = -1;
    unit.hp = 0;
    this.events.push({ type: 'garrisoned', buildingId: building.id, unitId: unit.id });
  }

  private stepBuilding(building: Building): void {
    if (!building.done || building.hp <= 0) return;
    const def = BUILDINGS[building.kind];
    const stock = this.stock[building.faction];
    const slowDosar = this.debuffs[building.faction].dosar > 0 && this.tick % 3 === 0;

    if (building.queue.length > 0 && !slowDosar) {
      building.trainLeft--;
      if (building.trainLeft <= 0) {
        const queueLen = building.queue.length;
        shiftQueuePaid(building.queueCredinta, queueLen);
        shiftQueuePaid(building.queueFier, queueLen);
        shiftQueuePaid(building.queueTabla, queueLen);
        shiftQueuePaid(building.queuePrune, queueLen);
        shiftQueuePaid(building.queueLemn, queueLen);
        // The pack paid for at enqueue time (legacy pre-#4d slots: single units).
        const batch = shiftQueuePaid(building.queueBatch, queueLen) ?? 1;
        const kind = building.queue.shift()!;
        // Step out onto free tiles, not onto somebody's head.
        const taken = new Set<number>();
        for (const u of this.units) taken.add(this.tileOf(u));
        const peasantIds: number[] = [];
        const fighters: Unit[] = [];
        for (let n = 0; n < batch; n++) {
          const spot = nearestPassable(
            this.map,
            building.tx + (def.size >> 1),
            building.ty + def.size,
            taken,
            factionCode(building.faction),
          );
          if (spot === -1) break; // no room: as before #4d, whatever cannot step out is lost
          taken.add(spot);
          const sx = spot % this.map.width;
          const unit = this.spawnUnit(building.faction, sx, (spot - sx) / this.map.width, kind);
          this.events.push({ type: 'trained', unitId: unit.id });
          if (unit.kind === 'taran') peasantIds.push(unit.id);
          else fighters.push(unit);
        }
        if (building.rally) {
          const { tx, ty } = building.rally;
          if (peasantIds.length > 0) this.applyAct({ type: 'act', faction: building.faction, unitIds: peasantIds, tx, ty }, true);
          if (fighters.length > 0) this.orderAttackMove(fighters, tx, ty);
        }
        const next = building.queue[0];
        building.trainLeft = next ? this.trainTime(building.faction, next) : 0;
      }
    }

    if (building.researching && (building.researchLeft ?? 0) > 0 && !slowDosar) {
      building.researchLeft = (building.researchLeft ?? 1) - 1;
      if (building.researchLeft <= 0) {
        this.completeResearch(building);
      }
    }

    if (building.advanceLeft > 0) {
      building.advanceLeft--;
      if (building.advanceLeft === 0 && this.era[building.faction] < LAST_ERA) {
        this.era[building.faction]++;
        if (building.faction === 'tara' && this.era[building.faction] >= LAST_ERA) {
          for (const u of this.units) {
            if (u.faction === 'tara' && u.kind === 'calaras' && u.hp > 0) {
              u.speed = this.effectiveSpeedFor('tara', 'calaras');
            }
          }
        }
        this.events.push({ type: 'era', faction: building.faction, era: this.era[building.faction] });
      }
    }

    const garrisoned = building.garrison?.length ?? 0;
    const mProfile = monumentProfile(building.faction, building.kind);
    const firesDefensively =
      building.kind === 'turn' ||
      ((building.kind === 'curte' || building.kind === 'biserica' || isMonumentKind(building.kind)) && garrisoned > 0) ||
      Boolean(mProfile?.firesArrows);
    if (firesDefensively) {
      if (building.sawLeft > 0) building.sawLeft--;
      if (building.sawLeft <= 0) {
        const center = buildingCenter(building);
        const range = this.towerRangeFor(building.faction);
        let bestEnemy: Unit | undefined;
        let bestD2 = range * range;
        for (const u of this.units) {
          if (u.hp <= 0 || !this.areHostile(building.faction, u.faction)) continue;
          const d2 = distSq(center.x, center.y, u.x, u.y);
          if (d2 <= bestD2) {
            bestD2 = d2;
            bestEnemy = u;
          }
        }
        if (bestEnemy) {
          const baseDmg = building.kind === 'turn' || mProfile?.firesArrows ? TOWER_BASE_DAMAGE : 4;
          const dmg = baseDmg + this.era[building.faction] * 2 + garrisoned * TOWER_GARRISON_DAMAGE;
          this.applyUnitDamage(bestEnemy, dmg, true);
          let cd = Math.max(6, TOWER_COOLDOWN - garrisoned);
          if (garrisoned > 0 && this.hasTech(building.faction, 'clopot_alarma')) {
            cd = Math.max(4, Math.floor((cd * 70) / 100));
          }
          building.sawLeft = cd;
        }
      }
    }

    if (building.kind === 'biserica') {
      this.stepChurch(building);
    }

    if (mProfile) {
      this.stepMonument(building, mProfile);
    }

    if (building.kind === 'han' && this.tick % 15 === 0) {
      const cx = (building.tx * 2 + def.size) * HALF;
      const cy = (building.ty * 2 + def.size) * HALF;
      const r2 = HAN_RADIUS * HAN_RADIUS;
      for (const u of this.units) {
        if (u.hp <= 0 || u.faction !== building.faction || u.hp >= u.maxHp) continue;
        if (distSq(cx, cy, u.x, u.y) <= r2) {
          u.hp = Math.min(u.maxHp, u.hp + 2);
        }
      }
    }

    if (building.kind === 'cherhana') {
      building.sawLeft--;
      if (building.sawLeft <= 0) {
        const bonus = this.monumentSum(building.faction, (p) => p.cherhanaSpeedBonusPercent);
        building.sawLeft = bonus > 0 ? Math.max(1, Math.floor((CHERHANA_TICKS * 100) / (100 + bonus))) : CHERHANA_TICKS;
        stock.prune++;
      }
    }

    const powerOut = this.debuffs[building.faction].panaCurent > 0;

    if (building.kind === 'gater' && !powerOut) {
      building.sawLeft--;
      if (building.sawLeft <= 0) {
        const bonus = this.monumentSum(building.faction, (p) => p.gaterCazanSpeedBonusPercent);
        building.sawLeft = bonus > 0 ? Math.max(1, Math.floor((GATER_TICKS * 100) / (100 + bonus))) : GATER_TICKS;
        stock.lemn++;
      }
    }

    if (building.kind === 'cazan' && !powerOut) {
      if (building.distillLeft === 0) {
        if (stock.palinca < MAX_PALINCA && stock.prune >= DISTILL_PRUNE && stock.lemn >= DISTILL_LEMN) {
          stock.prune -= DISTILL_PRUNE;
          stock.lemn -= DISTILL_LEMN;
          const bonus = this.monumentSum(building.faction, (p) => p.gaterCazanSpeedBonusPercent);
          building.distillLeft = bonus > 0 ? Math.max(1, Math.floor((DISTILL_TICKS * 100) / (100 + bonus))) : DISTILL_TICKS;
        }
      } else {
        building.distillLeft--;
        if (building.distillLeft === 0) {
          stock.palinca++;
          this.events.push({ type: 'distilled', buildingId: building.id });
        }
      }
    }

    if (building.kind === 'mina' && !powerOut) {
      building.sawLeft--;
      if (building.sawLeft <= 0) {
        const base = this.isBuildingNearMountain(building) ? MINA_MOUNTAIN_TICKS : MINA_TICKS;
        const bonus = this.monumentSum(building.faction, (p) => p.gaterCazanSpeedBonusPercent);
        building.sawLeft = bonus > 0 ? Math.max(1, Math.floor((base * 100) / (100 + bonus))) : base;
        stock.fier++;
      }
    }

    if (building.kind === 'uzina' && !powerOut) {
      if (building.distillLeft === 0) {
        if (stock.tabla < MAX_TABLA && stock.fier >= SMELT_FIER && stock.lemn >= SMELT_LEMN) {
          stock.fier -= SMELT_FIER;
          stock.lemn -= SMELT_LEMN;
          const cincinalBonus = this.hasTech(building.faction, 'cincinal') ? 35 : 0;
          const monumentBonus = this.monumentSum(building.faction, (p) => p.gaterCazanSpeedBonusPercent);
          const bonus = cincinalBonus + monumentBonus;
          building.distillLeft = bonus > 0 ? Math.max(1, Math.floor((UZINA_TICKS * 100) / (100 + bonus))) : UZINA_TICKS;
        }
      } else {
        building.distillLeft--;
        if (building.distillLeft === 0) {
          stock.tabla++;
          this.events.push({ type: 'smelted', buildingId: building.id });
        }
      }
    }
  }

  /** Step periodic Monument quirks: heal aura, building wear, resource trickle, and comedic pauses. */
  private stepMonument(building: Building, profile: MonumentProfile): void {
    building.monumentTick++;
    const t = building.monumentTick;
    const stock = this.stock[building.faction];

    if ((profile.healAuraPer10 ?? 0) > 0 && t % 10 === 0) {
      const center = buildingCenter(building);
      const r2 = (5 * SUB) * (5 * SUB);
      const heal = profile.healAuraPer10!;
      for (const u of this.units) {
        if (u.hp <= 0 || u.faction !== building.faction || u.hp >= u.maxHp) continue;
        if (distSq(center.x, center.y, u.x, u.y) <= r2) {
          u.hp = Math.min(u.maxHp, u.hp + heal);
        }
      }
    }

    if ((profile.periodicWearHp ?? 0) > 0 && (profile.periodicWearIntervalTicks ?? 0) > 0) {
      if (t % profile.periodicWearIntervalTicks! === 0 && building.hp > 150) {
        building.hp = Math.max(150, building.hp - profile.periodicWearHp!);
      }
    }

    if ((profile.trickleIntervalTicks ?? 0) > 0 && t % profile.trickleIntervalTicks! === 0) {
      const lemn = profile.trickleLemn ?? 0;
      const prune = profile.tricklePrune ?? 0;
      if (lemn > 0 || prune > 0) {
        stock.lemn += lemn;
        stock.prune += prune;
        this.events.push({
          type: 'monumentQuirk',
          faction: building.faction,
          kind: building.kind,
          buildingId: building.id,
          kindTag: 'trickle',
        });
      }
    }

    if ((profile.periodicPauseTicks ?? 0) > 0 && (profile.periodicPauseIntervalTicks ?? 0) > 0) {
      if (t % profile.periodicPauseIntervalTicks! === 0) {
        this.pauseNearbyUnits(building, profile.periodicPauseTicks!);
        this.events.push({
          type: 'monumentQuirk',
          faction: building.faction,
          kind: building.kind,
          buildingId: building.id,
          kindTag: 'pause',
        });
      }
    }
  }

  private stepChurch(building: Building): void {
    building.faithTick++;
    const faction = building.faction;
    const stock = this.stock[faction];
    const profile = CHURCHES[faction];
    const center = buildingCenter(building);

    if (building.faithTick % 20 === 0) {
      let rank = 0;
      for (const b of this.buildings) {
        if (b.faction === faction && b.kind === 'biserica' && b.done && b.hp > 0 && b.id < building.id) rank++;
      }
      const weight = CHURCH_FAITH_WEIGHTS[Math.min(rank, CHURCH_FAITH_WEIGHTS.length - 1)]!;
      const faithPercent =
        profile.faithPercent +
        (this.hasTech(faction, 'voronet_albastru') ? 20 : 0) +
        this.monumentSum(faction, (p) => p.faithBonusPercent);
      this.faithFrac[faction] += Math.floor((weight * faithPercent) / 100);
      if (this.faithFrac[faction] >= 100) {
        const gained = Math.floor(this.faithFrac[faction] / 100);
        this.faithFrac[faction] %= 100;
        stock.credinta += gained;
      }
    }

    if (profile.quirk === 'dervent' && building.faithTick % 40 === 0) {
      stock.prune += this.hasTech(faction, 'pelerinaj_mare') ? 2 : 1;
    }

    if (building.faithTick % 10 === 0) {
      if (profile.quirk === 'biertan') {
        const r2 = (5 * SUB) * (5 * SUB);
        let cured = 0;
        for (const u of this.units) {
          if (u.hp <= 0 || u.faction !== faction) continue;
          if (u.stun === 0 && u.drink === 0) continue;
          if (distSq(center.x, center.y, u.x, u.y) > r2) continue;
          u.stun = 0;
          u.drink = 0;
          u.bowPause = BLESSING_PAUSE_TICKS;
          u.hp = Math.min(u.maxHp, u.hp + 15);
          u.scandalImmune = 300;
          cured++;
        }
        if (cured > 0) {
          this.events.push({ type: 'churchQuirk', faction, quirk: 'biertan', buildingId: building.id });
        }
      }
      if (this.hasTech(faction, 'camera_impacarii') && building.garrison) {
        for (const g of building.garrison) {
          if (g.hp < g.maxHp) g.hp = Math.min(g.maxHp, g.hp + 2);
        }
      }
    }

    if (building.faithTick % 60 === 0) {
      if (profile.quirk === 'brancoveanu') {
        const r = (this.hasTech(faction, 'acatist_prioritar') ? 8 : 6) * SUB;
        const r2 = r * r;
        let skimmed = 0;
        for (const u of this.units) {
          if (skimmed >= 3) break;
          if (u.hp <= 0 || !this.areHostile(faction, u.faction)) continue;
          if (distSq(center.x, center.y, u.x, u.y) > r2) continue;
          if (this.stock[u.faction].credinta > 0) this.stock[u.faction].credinta -= 1;
          stock.credinta += 1;
          skimmed++;
        }
        if (skimmed > 0) {
          this.events.push({ type: 'churchQuirk', faction, quirk: 'brancoveanu', buildingId: building.id });
        }
      }
      if (this.hasTech(faction, 'cutia_pos')) {
        const r2 = (6 * SUB) * (6 * SUB);
        let nearby = 0;
        for (const u of this.units) {
          if (u.hp > 0 && u.faction === faction && distSq(center.x, center.y, u.x, u.y) <= r2) {
            nearby++;
            if (nearby >= 2) break;
          }
        }
        if (nearby >= 2) {
          stock.lemn += 2;
          stock.prune += 2;
        }
      }
    }
  }

  private stepPriestPrayer(): void {
    for (const u of this.units) {
      if (u.hp <= 0 || u.kind !== 'preot' || u.order.type !== 'idle') continue;
      if (!this.nearFinishedChurch(u, PRIEST_AURA_RADIUS)) continue;
      this.faithFrac[u.faction] += PRIEST_PRAY_FRAC;
      if (this.faithFrac[u.faction] >= 100) {
        const gained = Math.floor(this.faithFrac[u.faction] / 100);
        this.faithFrac[u.faction] %= 100;
        this.stock[u.faction].credinta += gained;
      }
    }
  }

  private stepFaithVictory(): void {
    if (this.peaceful || !this.allowFaithVictory || this.winner !== null) return;
    for (const f of PLAYABLE_FACTION_IDS) {
      const eligible = this.stock[f].credinta >= FAITH_VICTORY_GOAL && this.hasFinishedChurch(f);
      if (this.campaignMode) {
        if (!eligible) {
          this.faithCompletedFired[f] = false;
          if (this.faithCountdown[f] > 0) {
            this.faithCountdown[f] = 0;
            this.events.push({ type: 'faithCountdown', faction: f, started: false });
          }
          continue;
        }
        if (this.faithCompletedFired[f]) continue;
        if (this.faithCountdown[f] === 0) {
          this.faithCountdown[f] = FAITH_VICTORY_TICKS;
          this.events.push({ type: 'faithCountdown', faction: f, started: true });
        } else {
          this.faithCountdown[f]--;
          if (this.faithCountdown[f] === 0) {
            this.faithCompletedFired[f] = true;
            this.events.push({ type: 'faithCompleted', faction: f });
          }
        }
        continue;
      }
      if (eligible) {
        if (this.faithCountdown[f] === 0) {
          this.faithCountdown[f] = FAITH_VICTORY_TICKS;
          this.events.push({ type: 'faithCountdown', faction: f, started: true });
        } else {
          this.faithCountdown[f]--;
          if (this.faithCountdown[f] === 0) {
            this.winner = f;
            this.winReason = 'faith';
            this.events.push({ type: 'won', faction: f, reason: 'faith' });
            break;
          }
        }
      } else if (this.faithCountdown[f] > 0) {
        this.faithCountdown[f] = 0;
        this.events.push({ type: 'faithCountdown', faction: f, started: false });
      }
    }
  }

  /** Advance along the path by this tick's movement budget. */
  private walk(unit: Unit): void {
    if (unit.path.length === 0) return;
    const w = this.map.width;
    const tileIdx = this.tileOf(unit);
    const terrain = this.map.tiles[tileIdx];
    const onBridge = this.map.bridge[tileIdx] === 1;
    let moveBonus = 0;
    let fordFullSpeed = unit.faction === 'dobrogea' && unit.kind === 'calaras';
    let removeTraffic = false;
    const unitIsFighter = isFighter(unit.kind);
    for (const b of this.buildings) {
      if (b.faction !== unit.faction || !b.done || b.hp <= 0 || !isMonumentKind(b.kind)) continue;
      const p = monumentProfile(unit.faction, b.kind);
      if (!p) continue;
      if (p.moveSpeedBonusPercent) moveBonus += p.moveSpeedBonusPercent;
      if (unitIsFighter && p.fighterSpeedBonusPercent) moveBonus += p.fighterSpeedBonusPercent;
      if (p.fordFullSpeed) fordFullSpeed = true;
      if (p.removeTraffic) removeTraffic = true;
    }

    let budget = unit.speed;
    if (!onBridge) {
      if (terrain === Terrain.Forest) budget = unit.speed >> 1;
      else if (terrain === Terrain.Ford && !fordFullSpeed) budget = Math.floor(unit.speed / 3);
    }
    if (unit.speedBoost > 0) {
      budget = Math.floor((budget * 120) / 100);
    }
    if (this.hasNearbyStegar(unit)) {
      budget = Math.floor((budget * 115) / 100);
    }
    if (moveBonus > 0) {
      budget = Math.floor((budget * (100 + moveBonus)) / 100);
    }
    if (FACTIONS[unit.faction].traffic && this.era[unit.faction] >= LAST_ERA && !removeTraffic) {
      // The present, near the capital: everybody is stuck in it together.
      const court = this.courtOf(unit.faction);
      if (court) {
        const cx = (court.tx * 2 + BUILDINGS.curte.size) * HALF;
        const cy = (court.ty * 2 + BUILDINGS.curte.size) * HALF;
        if (distSq(cx, cy, unit.x, unit.y) <= TRAFFIC_RADIUS * TRAFFIC_RADIUS) {
          budget = Math.floor((budget * TRAFFIC_SPEED_PERCENT) / 100);
        }
      }
    }

    const fCode = factionCode(unit.faction);
    const startTx = Math.floor(unit.x / SUB);
    const startTy = Math.floor(unit.y / SUB);
    while (budget > 0 && unit.path.length > 0) {
      const next = unit.path[unit.path.length - 1]!;
      const tx = next % w;
      const ty = (next - tx) / w;
      const curTx = Math.floor(unit.x / SUB);
      const curTy = Math.floor(unit.y / SUB);
      if ((tx !== curTx || ty !== curTy) && !this.map.isPassable(tx, ty, fCode)) {
        unit.path.length = 0;
        break;
      }
      const dx = tx * SUB + HALF - unit.x;
      const dy = ty * SUB + HALF - unit.y;
      if (dx !== 0) unit.facing = dx > 0 ? 1 : -1;
      // Math.sqrt is correctly rounded by spec, so this stays deterministic.
      const dist = Math.floor(Math.sqrt(dx * dx + dy * dy));
      if (dist <= budget) {
        unit.x += dx;
        unit.y += dy;
        budget -= dist;
        unit.path.pop();
      } else {
        unit.x += Math.trunc((dx * budget) / dist);
        unit.y += Math.trunc((dy * budget) / dist);
        budget = 0;
      }
    }
    if (Math.floor(unit.x / SUB) !== startTx || Math.floor(unit.y / SUB) !== startTy) {
      this.markFogDirty(unit.faction);
    }
  }

  /** Checksum of the full state; two clients in sync always agree on it. */
  checksum(): number {
    this.ensureFog();
    const winReasonCode =
      this.winReason === 'campaign'
        ? 3
        : this.winReason === 'faith'
          ? 2
          : this.winReason === 'conquest'
            ? 1
            : 0;
    const values: number[] = [
      this.tick,
      this.peaceful ? 1 : 0,
      this.winner ? factionCode(this.winner) : 0,
      winReasonCode,
    ];
    for (const faction of ALL_FACTION_IDS) {
      const s = this.stock[faction];
      values.push(
        s.lemn,
        s.prune,
        s.palinca,
        s.credinta,
        s.fier,
        s.tabla,
        this.faithFrac[faction],
        this.blessingCooldown[faction],
        this.vedenieTicks[faction],
        this.vedenieCooldown[faction],
        this.faithCountdown[faction],
        this.buff[faction],
        this.abilityCooldown[faction],
        this.era[faction],
        this.haraci[faction].due,
        this.haraci[faction].refused,
        this.debuffs[faction].dosar,
        this.debuffs[faction].panaCurent,
        this.researched[faction].length,
        this.allyMask[faction],
        this.faithCompletedFired[faction] ? 1 : 0,
      );
    }
    values.push(this.fog.exploredChecksum());
    values.push(this.olteniaBrawlTick);
    for (const u of this.units) {
      values.push(
        u.id,
        factionCode(u.faction),
        u.x,
        u.y,
        u.hp,
        u.path.length,
        u.carryAmount,
        u.drink,
        u.stun,
        u.cooldown,
        u.expires,
        u.blessedTicks,
        u.scandalImmune,
        u.workBoost,
        u.speedBoost,
        u.bowPause,
        u.convertCooldown,
        u.chantLeft,
        u.chantTargetId,
        u.chargeCooldown,
        u.quirkTick,
        u.stubbornLeft,
        u.intimidatedTicks,
        u.factionQuirkTick,
        u.drunkTicks,
        u.drunkNags,
        u.order.type === 'convert' ? u.order.targetId : 0,
        ORDER_CODE[u.order.type],
        u.waypoints.length,
        ...u.waypoints,
      );
    }
    for (const b of this.buildings) {
      values.push(
        b.id,
        b.hp,
        b.buildLeft,
        b.done ? 1 : 0,
        b.queue.length,
        b.trainLeft,
        b.distillLeft,
        b.sawLeft,
        b.advanceLeft,
        b.faithTick,
        b.monumentTick,
        b.researchLeft ?? 0,
      );
      if (b.queueCredinta && b.queueCredinta.length > 0) {
        for (const c of b.queueCredinta) values.push(c);
      }
      if (b.queueFier && b.queueFier.length > 0) {
        for (const f of b.queueFier) values.push(f);
      }
      if (b.queueTabla && b.queueTabla.length > 0) {
        for (const t of b.queueTabla) values.push(t);
      }
      for (const arr of [b.queueBatch, b.queuePrune, b.queueLemn]) {
        values.push(arr?.length ?? 0);
        if (arr) for (const v of arr) values.push(v);
      }
      if (b.garrison && b.garrison.length > 0) {
        values.push(b.garrison.length);
        for (const g of b.garrison) values.push(g.hp);
      }
    }
    return fnv1a(values);
  }
}

function pushQueuePaid(
  arr: number[] | undefined,
  queueLen: number,
  amount: number,
  fill: number | ((index: number) => number) = 0,
): number[] {
  const target = arr ?? [];
  // Pre-#4d saves may lack an array for slots queued earlier: pad them first.
  while (target.length < queueLen) target.push(typeof fill === 'number' ? fill : fill(target.length));
  target.push(amount);
  return target;
}

function shiftQueuePaid(arr: number[] | undefined, queueLen: number): number | undefined {
  return arr && arr.length === queueLen ? arr.shift() : undefined;
}

function popQueuePaid(arr: number[] | undefined, queueLen: number): number | undefined {
  return arr && arr.length === queueLen ? arr.pop() : undefined;
}

function buildingCenter(b: Building): { x: number; y: number } {
  const size = BUILDINGS[b.kind].size;
  return { x: (b.tx * 2 + size) * HALF, y: (b.ty * 2 + size) * HALF };
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  return (ax - bx) * (ax - bx) + (ay - by) * (ay - by);
}
