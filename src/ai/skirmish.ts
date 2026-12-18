import { BUILDINGS, ORCHARD_CAPACITY, type BuildingKind, type TechId } from '../data/buildings';
import { ERAS, LAST_ERA } from '../data/eras';
import { FACTIONS, isFighter, type FactionId, type UnitKind } from '../data/factions';
import { isMonumentKind } from '../data/monuments';
import { Terrain } from '../sim/map';
import { nearestTile } from '../sim/pathfinding';
import { SUB, type Building, type Unit, type World } from '../sim/world';

/** How often the AI looks at the board, in ticks. */
export const AI_THINK_EVERY = 10;

export type Difficulty = 'usor' | 'normal' | 'greu';

export const DIFFICULTY_LABELS: Readonly<Record<Difficulty, string>> = {
  usor: 'Ușor',
  normal: 'Normal',
  greu: 'Greu',
};

interface DifficultyTuning {
  readonly thinkSkipMod: number;
  readonly wantedPeasants: number;
  readonly firstAttackTick: number;
  readonly biggestWave: number;
  readonly waveStep: number;
}

const DIFFICULTIES: Readonly<Record<Difficulty, DifficultyTuning>> = {
  usor: { thinkSkipMod: 2, wantedPeasants: 5, firstAttackTick: 4200, biggestWave: 6, waveStep: 1 },
  normal: { thinkSkipMod: 1, wantedPeasants: 6, firstAttackTick: 3000, biggestWave: 10, waveStep: 2 },
  greu: { thinkSkipMod: 1, wantedPeasants: 7, firstAttackTick: 2400, biggestWave: 12, waveStep: 2 },
};

const WOOD_RESERVE = 100;
const DEFEND_RADIUS = 9 * SUB;
const FIRST_WAVE = 4;
const HOME_GUARD = 2;
/** Keep this much of each resource in hand when paying for a new era. */
const ERA_RESERVE = 25;
const WANTED_SMECHERI = 2;

export interface AiOptions {
  /** false = a quiet neighbour: builds, defends its court, never marches. */
  readonly attacks?: boolean;
  readonly difficulty?: Difficulty;
  readonly firstAttackTick?: number;
}

export interface AiSnapshot {
  readonly faction: FactionId;
  readonly attacks: boolean;
  readonly difficulty?: Difficulty;
  readonly firstAttackTick?: number;
  readonly waveSize: number;
  readonly wavesSent: number;
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  return (ax - bx) * (ax - bx) + (ay - by) * (ay - by);
}

/**
 * A simple scripted opponent. It plays by the same rules as a person: it only
 * reads the world and issues commands. Everything it decides depends on the
 * world state alone (plus its own wave counter), so matches stay reproducible.
 *
 * The plan: orchard → army camp → (pălincă still, if the faction drinks) →
 * second orchard; keep six peasants busy; send soldiers out in growing waves;
 * come home to defend; use the faction ability when a fight is on. Whenever
 * it can spare the wood and plums it moves on to the next era and puts up
 * what that era brings (sawmill, apartment block, mall).
 */
export class SkirmishAi {
  private waveSize = FIRST_WAVE;
  private wavesSent = 0;
  private readonly attacks: boolean;
  readonly difficulty: Difficulty;
  private readonly tuning: DifficultyTuning;
  private readonly firstAttackTick: number;

  constructor(
    readonly faction: FactionId,
    options: AiOptions = {},
  ) {
    this.attacks = options.attacks ?? true;
    this.difficulty = options.difficulty ?? 'normal';
    this.tuning = DIFFICULTIES[this.difficulty];
    this.firstAttackTick = options.firstAttackTick ?? this.tuning.firstAttackTick;
  }

  toSnapshot(): AiSnapshot {
    return {
      faction: this.faction,
      attacks: this.attacks,
      difficulty: this.difficulty,
      firstAttackTick: this.firstAttackTick,
      waveSize: this.waveSize,
      wavesSent: this.wavesSent,
    };
  }

  static fromSnapshot(snap: AiSnapshot): SkirmishAi {
    const ai = new SkirmishAi(snap.faction, {
      attacks: snap.attacks,
      difficulty: snap.difficulty ?? 'normal',
      firstAttackTick: snap.firstAttackTick,
    });
    ai.waveSize = snap.waveSize;
    ai.wavesSent = snap.wavesSent;
    return ai;
  }

  think(world: World): void {
    if (this.tuning.thinkSkipMod > 1 && Math.floor(world.tick / AI_THINK_EVERY) % this.tuning.thinkSkipMod !== 0) {
      return;
    }
    const faction = this.faction;
    const court = world.courtOf(faction);
    if (!court || world.winner !== null) return;

    const mine = world.units.filter((u) => u.faction === faction);
    const peasants = mine.filter((u) => u.kind === 'taran');
    const soldiers = mine.filter((u) => isFighter(u.kind));
    const buildings = world.buildings.filter((b) => b.faction === faction);

    const owed = world.haraci[faction];
    if (owed.due > 0 && world.stock[faction].prune >= owed.amount) {
      world.issue({ type: 'haraci', faction, pay: true });
    }

    // Commands only land next tick, so remember who was just given the hammer.
    const { builderId, reserveWood, siegeReserveWood, reserveTabla, savingForMonument } = this.growEconomy(
      world,
      court,
      peasants,
      buildings,
    );
    this.putPeasantsToWork(world, court, peasants.filter((u) => u.id !== builderId), buildings);
    this.raiseArmy(world, peasants, soldiers, buildings, reserveWood, siegeReserveWood, reserveTabla, savingForMonument);
    this.command(world, court, soldiers);
    this.useAbility(world, court, soldiers, buildings);
  }

  // --- Economy ----------------------------------------------------------------

  /** Trains peasants and runs the build order. Returns the builder id (if any) and resources reserved for pending goals. */
  private growEconomy(
    world: World,
    court: Building,
    peasants: Unit[],
    buildings: Building[],
  ): {
    builderId: number | null;
    reserveWood: number;
    siegeReserveWood: number;
    reserveTabla: number;
    savingForMonument: boolean;
  } {
    const faction = this.faction;
    const era = world.era[faction];
    const nursery = buildings.find((b) => b.done && world.trainable(b).includes('taran'));
    if (nursery) {
      const coming = world.queuedUnitsAt(nursery, 'taran');
      if (peasants.length + coming < this.tuning.wantedPeasants && world.canTrain(faction, nursery, 'taran')) {
        world.issue({ type: 'train', faction, buildingId: nursery.id, kind: 'taran' });
      }
    }

    const stock = world.stock[faction];
    const monumentKind = `monument_${era}` as BuildingKind;
    const canMonument = world.canBuild(faction, monumentKind);
    const hasAnyMonument = buildings.some((b) => isMonumentKind(b.kind));
    const savingForMonument = canMonument && !hasAnyMonument && world.tick >= 1350;
    const next = ERAS[era + 1];
    const eraCost = world.eraCost(faction);
    const holdAdvanceForMonument =
      savingForMonument &&
      buildings.some((b) => b.kind === 'asediu' && b.done) &&
      stock.prune >= world.buildingFoodCost(faction, monumentKind) + 40 &&
      stock.lemn < world.buildingCost(faction, monumentKind) + 60 + eraCost.lemn;

    // New times, when they can be paid for without emptying the pantry.
    if (
      next &&
      !holdAdvanceForMonument &&
      buildings.some((b) => b.kind === 'tabara' && b.done) &&
      stock.lemn >= eraCost.lemn + ERA_RESERVE &&
      stock.prune >= eraCost.prune + ERA_RESERVE &&
      world.canAdvance(faction)
    ) {
      world.issue({ type: 'advance', faction });
    }
    const savingForEra = Boolean(
      next && !holdAdvanceForMonument && stock.prune >= eraCost.prune && stock.lemn < eraCost.lemn + ERA_RESERVE,
    );
    const eraWoodReserve = savingForEra ? eraCost.lemn + ERA_RESERVE : 0;

    const pickBuilder = () =>
      peasants.find((u) => u.order.type === 'idle') ??
      peasants.find((u) => u.order.type === 'gather' && u.order.resource === 'lemn') ??
      peasants[0];

    const count = (kind: BuildingKind) => buildings.filter((b) => b.kind === kind).length;
    const mallTablaGoal = era >= LAST_ERA && count('mall') === 0 ? world.buildingTablaCost(faction, 'mall') : 0;

    // One building site at a time — and never leave one standing unfinished.
    const site0 = buildings.find((b) => !b.done);
    if (site0) {
      const tended = peasants.some((u) => u.order.type === 'build' && u.order.buildingId === site0.id);
      const helper = tended ? undefined : pickBuilder();
      if (!helper) {
        this.maybeResearchMilitary(world, buildings, eraWoodReserve);
        return {
          builderId: null,
          reserveWood: eraWoodReserve,
          siegeReserveWood: eraWoodReserve,
          reserveTabla: mallTablaGoal,
          savingForMonument: false,
        };
      }
      world.issue({ type: 'act', faction, unitIds: [helper.id], tx: site0.tx, ty: site0.ty });
      return {
        builderId: helper.id,
        reserveWood: eraWoodReserve,
        siegeReserveWood: eraWoodReserve,
        reserveTabla: mallTablaGoal,
        savingForMonument: false,
      };
    }
    let kindNext: BuildingKind | null = null;
    if (count('livada') === 0) kindNext = 'livada';
    else if (world.canBuild(faction, 'cherhana') && count('cherhana') === 0) kindNext = 'cherhana';
    else if (count('tabara') === 0) kindNext = 'tabara';
    else if (FACTIONS[faction].ability.id === 'palinca' && count('cazan') === 0) kindNext = 'cazan';
    else if (world.canBuild(faction, 'gater') && count('gater') === 0) kindNext = 'gater';
    else if (count('livada') < 2 && peasants.length >= 5) kindNext = 'livada';
    else if (
      world.canBuild(faction, 'biserica') &&
      count('biserica') === 0 &&
      stock.lemn >= world.buildingCost(faction, 'biserica') + ERA_RESERVE &&
      stock.prune >= world.buildingFoodCost(faction, 'biserica') + ERA_RESERVE
    ) {
      kindNext = 'biserica';
    } else if (
      world.canBuild(faction, 'mina') &&
      count('mina') === 0 &&
      (!world.canBuild(faction, 'biserica') ||
        count('biserica') > 0 ||
        stock.prune < world.buildingFoodCost(faction, 'biserica') + ERA_RESERVE)
    ) {
      kindNext = 'mina';
    } else if (world.canBuild(faction, 'uzina') && count('uzina') === 0 && count('mina') > 0) {
      kindNext = 'uzina';
    } else if (era >= LAST_ERA && count('mall') === 0) kindNext = 'mall';
    else if (count('poligon') === 0) kindNext = 'poligon';
    else if (count('grajd') === 0) kindNext = 'grajd';
    else if (
      world.canBuild(faction, 'asediu') &&
      count('asediu') === 0 &&
      stock.lemn >= world.buildingCost(faction, 'asediu') + ERA_RESERVE &&
      stock.prune >= world.buildingFoodCost(faction, 'asediu') + ERA_RESERVE
    ) {
      kindNext = 'asediu';
    }
    if (
      canMonument &&
      !kindNext &&
      (!hasAnyMonument || era >= LAST_ERA) &&
      stock.lemn >= world.buildingCost(faction, monumentKind) + 60 &&
      stock.prune >= world.buildingFoodCost(faction, monumentKind) + 40
    ) {
      kindNext = monumentKind;
    } else if (
      !kindNext &&
      world.canBuild(faction, 'bloc') &&
      count('bloc') < 2 &&
      world.unitCount(faction) >= world.unitCap(faction) - 3
    ) {
      kindNext = 'bloc';
    }
    const monumentLemnGoal = canMonument ? world.buildingCost(faction, monumentKind) + 60 : 0;
    const nextCost = kindNext ? world.buildingCost(faction, kindNext) + (isMonumentKind(kindNext) ? 60 : 0) : 0;
    const goalWood = Math.max(eraWoodReserve, nextCost, savingForMonument ? monumentLemnGoal : 0);
    const reserveWood =
      !savingForEra && !savingForMonument && count('poligon') > 0 && count('grajd') > 0 ? 0 : goalWood;
    const nextTabla = kindNext ? world.buildingTablaCost(faction, kindNext) : 0;
    const reserveTabla = Math.max(mallTablaGoal, nextTabla);
    if (!kindNext || !world.canAfford(faction, kindNext)) {
      this.maybeResearchMilitary(world, buildings, Math.max(goalWood, monumentLemnGoal));
      return { builderId: null, reserveWood, siegeReserveWood: goalWood, reserveTabla, savingForMonument };
    }

    // Leave a one-tile lane around everything so nothing gets walled in.
    const size = BUILDINGS[kindNext].size;
    const kind = kindNext;
    const acceptSite = (_i: number, x: number, y: number) => {
      for (let dy = -1; dy <= size; dy++) {
        for (let dx = -1; dx <= size; dx++) {
          if (world.buildingAt(x + dx, y + dy)) return false;
        }
      }
      return world.canPlace(kind, x, y, faction);
    };
    let site =
      kind === 'mina'
        ? nearestTile(
            world.map,
            court.tx + 1,
            court.ty + 1,
            (i, x, y) => acceptSite(i, x, y) && world.isFootprintNearMountain(x, y, size),
            18,
          )
        : -1;
    if (site === -1) {
      site = nearestTile(world.map, court.tx + 1, court.ty + 1, acceptSite, 14);
    }
    if (site === -1 && size >= 3) {
      site = nearestTile(world.map, court.tx + 1, court.ty + 1, acceptSite, 22);
    }
    if (site === -1) {
      this.maybeResearchMilitary(world, buildings, eraWoodReserve);
      return {
        builderId: null,
        reserveWood: eraWoodReserve,
        siegeReserveWood: eraWoodReserve,
        reserveTabla: mallTablaGoal,
        savingForMonument: false,
      };
    }
    const builder = pickBuilder();
    if (!builder) return { builderId: null, reserveWood, siegeReserveWood: goalWood, reserveTabla, savingForMonument };
    const tx = site % world.map.width;
    world.issue({ type: 'build', faction, unitIds: [builder.id], kind, tx, ty: (site - tx) / world.map.width });
    return {
      builderId: builder.id,
      reserveWood: eraWoodReserve,
      siegeReserveWood: eraWoodReserve,
      reserveTabla,
      savingForMonument: false,
    };
  }

  private putPeasantsToWork(world: World, court: Building, peasants: Unit[], buildings: Building[]): void {
    const faction = this.faction;
    let onWood = peasants.filter((u) => u.order.type === 'gather' && u.order.resource === 'lemn').length;
    const hasFishery = buildings.some((b) => b.kind === 'cherhana' && b.done);
    const pruneRich = world.stock[faction].prune >= 250 && world.stock[faction].lemn < 250;
    const wantedOnWood =
      (hasFishery && world.stock[faction].prune >= 150) || pruneRich
        ? 4
        : world.stock[faction].lemn < WOOD_RESERVE
          ? 3
          : 2;

    const idle = peasants.filter((u) => u.order.type === 'idle');
    if (idle.length > 0) {
      const orchards = buildings.filter((b) => b.kind === 'livada' && b.done);
      const free = new Map<number, number>();
      for (const o of orchards) free.set(o.id, ORCHARD_CAPACITY - world.orchardWorkers(o.id));

      for (const unit of idle) {
        const orchard = orchards.find((o) => (free.get(o.id) ?? 0) > 0);
        if (orchard && onWood >= wantedOnWood) {
          free.set(orchard.id, (free.get(orchard.id) ?? 0) - 1);
          world.issue({ type: 'act', faction, unitIds: [unit.id], tx: orchard.tx, ty: orchard.ty });
          continue;
        }
        const forest = this.forestByFoot(world, court);
        if (forest !== -1) {
          const fx = forest % world.map.width;
          world.issue({ type: 'act', faction, unitIds: [unit.id], tx: fx, ty: (forest - fx) / world.map.width });
          onWood++;
        } else if (orchard) {
          free.set(orchard.id, (free.get(orchard.id) ?? 0) - 1);
          world.issue({ type: 'act', faction, unitIds: [unit.id], tx: orchard.tx, ty: orchard.ty });
        }
      }
    }

    // With a fishery or overflowing orchard stock, pull spare orchard pickers onto wood.
    if ((hasFishery || pruneRich) && world.stock[faction].prune >= 200 && onWood < wantedOnWood) {
      const pickers = peasants.filter(
        (u) => u.order.type === 'gather' && u.order.resource === 'prune' && u.order.phase !== 'returning',
      );
      for (const picker of pickers) {
        if (onWood >= wantedOnWood) break;
        const forest = this.forestByFoot(world, court);
        if (forest === -1) break;
        const fx = forest % world.map.width;
        world.issue({ type: 'act', faction, unitIds: [picker.id], tx: fx, ty: (forest - fx) / world.map.width });
        onWood++;
      }
    }
  }

  /**
   * The forest tile that is the shortest walk from the court — not the closest
   * as the crow flies, which may sit across a river. Fords are not crossed.
   */
  private forestByFoot(world: World, court: Building): number {
    const map = world.map;
    const w = map.width;
    const seen = new Uint8Array(w * map.height);
    const queue: number[] = [];
    const size = BUILDINGS.curte.size;
    for (let y = court.ty - 1; y <= court.ty + size; y++) {
      for (let x = court.tx - 1; x <= court.tx + size; x++) {
        if (!map.isPassable(x, y)) continue;
        seen[map.index(x, y)] = 1;
        queue.push(map.index(x, y));
      }
    }
    const maxBfs = Math.min(18000, Math.max(4000, Math.round((4000 * (w * map.height)) / (144 * 104))));
    for (let head = 0; head < queue.length && head < maxBfs; head++) {
      const i = queue[head]!;
      if (map.tiles[i] === Terrain.Forest && map.wood[i]! > 0) return i;
      const x = i % w;
      const y = (i - x) / w;
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!map.isPassable(nx, ny)) continue;
        const n = map.index(nx, ny);
        if (seen[n] || map.tiles[n] === Terrain.Ford) continue;
        seen[n] = 1;
        queue.push(n);
      }
    }
    // Nothing on this bank: settle for the closest in a straight line.
    return nearestTile(map, court.tx + 1, court.ty + 1, (i) => map.tiles[i] === Terrain.Forest && map.wood[i]! > 0, 40);
  }

  // --- War ----------------------------------------------------------------------

  private maybeResearchMilitary(world: World, buildings: Building[], reserveWood: number): void {
    const faction = this.faction;
    const stock = world.stock[faction];
    const pairs: readonly [BuildingKind, TechId][] = [
      ['uzina', 'cincinal'],
      ['poligon', 'tinta_sticla'],
      ['grajd', 'potcoave_foc'],
      ['asediu', 'fara_autorizatie'],
    ];
    for (const [bKind, techId] of pairs) {
      const b = buildings.find((bld) => bld.kind === bKind && bld.done && !bld.researching && bld.queue.length === 0);
      if (!b || !world.canResearch(faction, b, techId)) continue;
      const cost = world.researchCost(faction, techId);
      if (
        stock.lemn >= cost.lemn + reserveWood + 60 &&
        stock.prune >= cost.prune + 60 &&
        stock.credinta >= cost.credinta &&
        stock.fier >= cost.fier &&
        stock.tabla >= cost.tabla
      ) {
        world.issue({ type: 'research', faction, buildingId: b.id, techId });
        return;
      }
    }
  }

  private raiseArmy(
    world: World,
    peasants: Unit[],
    soldiers: Unit[],
    buildings: Building[],
    reserveWood: number,
    siegeReserveWood: number,
    reserveTabla: number,
    savingForMonument: boolean,
  ): void {
    const faction = this.faction;
    const stock = world.stock[faction];
    const prune = stock.prune;
    // Don't starve the economy: peasants come first until there are enough.
    const reserve = peasants.length < this.tuning.wantedPeasants ? world.unitCost(faction, 'taran').prune : 0;

    const canAffordUnit = (kind: UnitKind, extraWood = 0) => {
      const cost = world.unitCost(faction, kind);
      const extraTabla = cost.tabla > 0 ? reserveTabla : 0;
      return (
        prune >= cost.prune + reserve &&
        stock.lemn >= cost.lemn + extraWood &&
        stock.credinta >= cost.credinta &&
        stock.fier >= cost.fier &&
        stock.tabla >= cost.tabla + extraTabla
      );
    };

    const fighters = soldiers.filter((u) => u.kind !== 'preot');
    if (savingForMonument && fighters.length >= 6) return;
    const mall = buildings.find((b) => b.kind === 'mall' && b.done);
    const smecheri = fighters.filter((u) => u.kind === 'smecher').length;
    if (
      mall &&
      smecheri + world.queuedUnitsAt(mall, 'smecher') < WANTED_SMECHERI &&
      canAffordUnit('smecher') &&
      world.canTrain(faction, mall, 'smecher')
    ) {
      world.issue({ type: 'train', faction, buildingId: mall.id, kind: 'smecher' });
      return;
    }

    const church = buildings.find((b) => b.kind === 'biserica' && b.done);
    const priests = soldiers.filter((u) => u.kind === 'preot').length;
    if (
      church &&
      church.queue.length < 2 &&
      priests + world.queuedUnitsAt(church, 'preot') < 2 &&
      canAffordUnit('preot') &&
      world.canTrain(faction, church, 'preot')
    ) {
      world.issue({ type: 'train', faction, buildingId: church.id, kind: 'preot' });
      return;
    }

    const camp = buildings.find((b) => b.kind === 'tabara' && b.done);
    const range = buildings.find((b) => b.kind === 'poligon' && b.done);
    const stable = buildings.find((b) => b.kind === 'grajd' && b.done);
    const siege = buildings.find((b) => b.kind === 'asediu' && b.done);

    const totalQueued =
      (camp ? world.queuedUnitsAt(camp) : 0) +
      (range ? world.queuedUnitsAt(range) : 0) +
      (stable ? world.queuedUnitsAt(stable) : 0) +
      (siege ? world.queuedUnitsAt(siege) : 0);
    // Keep only the next wave plus a small home guard; the army grows wave by wave.
    const cap = this.waveSize + HOME_GUARD;
    if (fighters.length + totalQueued >= cap) return;

    const countWithQueue = (kind: UnitKind) =>
      fighters.filter((u) => u.kind === kind).length +
      buildings.reduce((sum, b) => sum + world.queuedUnitsAt(b, kind), 0);

    const nO = countWithQueue('ostas');
    const nA = countWithQueue('arcas');
    const nC = countWithQueue('calaras');
    const hasMetalFor = (kind: UnitKind) => {
      const cost = world.unitCost(faction, kind);
      const extraTabla = cost.tabla > 0 ? reserveTabla : 0;
      return stock.fier >= cost.fier && stock.tabla >= cost.tabla + extraTabla;
    };
    const canAffordWithReserve = (kind: UnitKind) => {
      const extraWood =
        kind === 'ostas' || (kind === 'calaras' && nC === 0)
          ? 0
          : kind === 'berbec' || kind === 'tun'
            ? siegeReserveWood
            : reserveWood;
      return canAffordUnit(kind, extraWood);
    };

    if (siege && siege.queue.length < 2) {
      if (
        world.era[faction] >= 2 &&
        countWithQueue('tun') < 1 &&
        canAffordWithReserve('tun') &&
        world.canTrain(faction, siege, 'tun')
      ) {
        world.issue({ type: 'train', faction, buildingId: siege.id, kind: 'tun' });
        return;
      }
      if (
        world.era[faction] >= 1 &&
        countWithQueue('berbec') < 1 &&
        canAffordWithReserve('berbec') &&
        world.canTrain(faction, siege, 'berbec')
      ) {
        world.issue({ type: 'train', faction, buildingId: siege.id, kind: 'berbec' });
        return;
      }
    }

    // Leave room in the first wave for archers & cavalry once poligon/grajd finish (unless past tick 1200 or lacking metal).
    const reserveMixedSlots =
      ((!range && hasMetalFor('arcas')) || (!stable && hasMetalFor('calaras'))) && world.tick < 1200;
    const maxOstasEarly = Math.max(2, Math.ceil((cap * 40) / 100));
    const tot = Math.max(1, nO + nA + nC);
    const candidates: { b: Building | undefined; kind: UnitKind; deficit: number }[] = [
      { b: camp, kind: 'ostas', deficit: 35 * tot - 100 * nO },
      { b: range, kind: 'arcas', deficit: 35 * tot - 100 * nA },
      { b: stable, kind: 'calaras', deficit: 25 * tot - 100 * nC },
    ];
    candidates.sort((a, b) => b.deficit - a.deficit);
    for (const c of candidates) {
      if (!c.b || c.b.queue.length >= 2 || c.b.researching) continue;
      // A pack must not push the army past the wave cap (Moldova 3x Răzeș would otherwise crowd out cavalry).
      if (fighters.length + totalQueued > 0 && fighters.length + totalQueued + world.unitBatchSize(faction, c.kind) > cap) continue;
      if (
        c.kind === 'ostas' &&
        (reserveMixedSlots || (stable && nC === 0 && nO >= 3 && hasMetalFor('calaras'))) &&
        nO >= maxOstasEarly
      ) {
        continue;
      }
      if (c.kind === 'arcas' && !stable && world.tick < 1200 && nA >= 2) continue;
      if (!canAffordWithReserve(c.kind) || !world.canTrain(faction, c.b, c.kind)) continue;
      world.issue({ type: 'train', faction, buildingId: c.b.id, kind: c.kind });
      return;
    }
  }

  private command(world: World, court: Building, soldiers: Unit[]): void {
    if (soldiers.length === 0) return;
    const faction = this.faction;
    const fighters = soldiers.filter((u) => u.kind !== 'preot');
    const priests = soldiers.filter((u) => u.kind === 'preot');
    const cx = (court.tx * 2 + BUILDINGS.curte.size) * (SUB / 2);
    const cy = (court.ty * 2 + BUILDINGS.curte.size) * (SUB / 2);

    // Home under attack: everybody back (Priests convert intruders instead of meleeing).
    let intruder: Unit | undefined;
    let intruderD = DEFEND_RADIUS * DEFEND_RADIUS;
    for (const u of world.units) {
      if (!world.areHostile(faction, u.faction)) continue;
      const d = distSq(u.x, u.y, cx, cy);
      if (d <= intruderD) {
        intruder = u;
        intruderD = d;
      }
    }
    if (intruder) {
      // Whoever is already out fighting stays out; the rest defend.
      const defenders = fighters.filter((u) => u.order.type !== 'attack');
      if (defenders.length > 0) {
        world.issue({ type: 'attack', faction, unitIds: defenders.map((u) => u.id), targetId: intruder.id });
      }
      const idlePriests = priests.filter((u) => u.order.type === 'idle');
      if (idlePriests.length > 0) {
        world.issue({ type: 'convert', faction, unitIds: idlePriests.map((u) => u.id), targetId: intruder.id });
      }
      return;
    }

    // Quiet neighbours never march — including against rival Churches during Faith countdowns.
    if (!this.attacks) return;

    // Urgent Faith Victory counterplay: rally to smash the leading rival's nearest finished Church.
    const faithTarget = this.pickFaithTarget(world, cx, cy);
    if (faithTarget) {
      const rallyFighters = fighters.filter((u) => u.order.type === 'idle');
      if (rallyFighters.length > 0) {
        world.issue({ type: 'attack', faction, unitIds: rallyFighters.map((u) => u.id), targetId: faithTarget.id });
        const escortPriests = priests.filter(
          (u) =>
            u.order.type === 'idle' &&
            distSq(u.x, u.y, (faithTarget.tx + 1) * SUB, (faithTarget.ty + 1) * SUB) > (6 * SUB) * (6 * SUB),
        );
        if (escortPriests.length > 0) {
          world.issue({
            type: 'attackMove',
            faction,
            unitIds: escortPriests.map((u) => u.id),
            tx: faithTarget.tx,
            ty: faithTarget.ty,
          });
        }
      }
      return;
    }

    // Otherwise gather a wave at home, then march on the enemy court.
    const waiting = fighters.filter((u) => u.order.type === 'idle');
    if (world.tick < this.firstAttackTick || waiting.length < this.waveSize) return;
    const enemyCourt = this.pickTarget(world, cx, cy);
    if (enemyCourt) {
      world.issue({ type: 'attack', faction, unitIds: waiting.slice(0, this.waveSize).map((u) => u.id), targetId: enemyCourt.id });
      const escortPriests = priests.filter((u) => u.order.type === 'idle');
      if (escortPriests.length > 0) {
        world.issue({
          type: 'attackMove',
          faction,
          unitIds: escortPriests.map((u) => u.id),
          tx: enemyCourt.tx,
          ty: enemyCourt.ty,
        });
      }
      this.waveSize = Math.min(this.tuning.biggestWave, this.waveSize + this.tuning.waveStep);
      this.wavesSent++;
    }
  }

  /** Nearest finished Church belonging to the rival closest to winning by Faith, if any. */
  private pickFaithTarget(world: World, cx: number, cy: number): Building | undefined {
    let bestFaction: FactionId | undefined;
    let bestCountdown = Infinity;
    for (const f of world.alive()) {
      if (!world.areHostile(this.faction, f)) continue;
      const cd = world.faithCountdown[f];
      if (cd > 0 && cd < bestCountdown) {
        bestCountdown = cd;
        bestFaction = f;
      }
    }
    if (!bestFaction) return undefined;
    let best: Building | undefined;
    let bestD = 0;
    for (const b of world.buildings) {
      if (b.faction !== bestFaction || b.kind !== 'biserica' || !b.done || b.hp <= 0) continue;
      const d = distSq(b.tx * SUB, b.ty * SUB, cx, cy);
      if (!best || d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  /** Waves alternate: the closest neighbour that is not the rival, then the rival. */
  private pickTarget(world: World, cx: number, cy: number): Building | undefined {
    const courts = world
      .alive()
      .filter((f) => world.areHostile(this.faction, f))
      .map((f) => world.courtOf(f))
      .filter((b): b is Building => b !== undefined);
    const rival = FACTIONS[this.faction].rival;
    const rivalCourt = courts.find((b) => b.faction === rival);
    if (rivalCourt && (this.wavesSent % 2 === 1 || courts.length === 1)) return rivalCourt;
    let best: Building | undefined;
    let bestD = 0;
    for (const b of courts) {
      if (b === rivalCourt) continue;
      const d = distSq(b.tx * SUB, b.ty * SUB, cx, cy);
      if (!best || d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best ?? rivalCourt;
  }

  private useAbility(world: World, court: Building, soldiers: Unit[], buildings: Building[]): void {
    const faction = this.faction;
    if (!world.abilityReady(faction)) return;
    const ability = FACTIONS[faction].ability.id;

    if (ability === 'rezolva') {
      // Worth a try whenever two things are waiting, or the times are changing.
      const busy = buildings.filter((b) => !b.done || b.queue.length > 0 || b.advanceLeft > 0);
      if (busy.length >= 2 || busy.some((b) => b.advanceLeft > 0)) world.issue({ type: 'ability', faction });
      return;
    }

    const enemies = world.units.filter((u) => world.areHostile(faction, u.faction) && isFighter(u.kind));
    if (enemies.length === 0) return;

    if (ability === 'plaja') {
      // Send them to the beach once a proper raiding party is at the gates.
      const cx = (court.tx * 2 + BUILDINGS.curte.size) * (SUB / 2);
      const cy = (court.ty * 2 + BUILDINGS.curte.size) * (SUB / 2);
      const beachRadius = world.plajaRadiusFor(faction);
      const atTheGates = enemies.filter((e) => distSq(cx, cy, e.x, e.y) <= beachRadius * beachRadius);
      if (atTheGates.length >= 2) world.issue({ type: 'ability', faction });
      return;
    }

    const fighters = soldiers.filter((u) => u.kind !== 'preot');
    const near = 3 * SUB;
    const foesAround = (u: Unit) => enemies.filter((e) => distSq(u.x, u.y, e.x, e.y) <= near * near).length;
    if (ability === 'taunt') {
      // The healthiest soldier with at least two enemies on him does the shouting.
      let best: Unit | undefined;
      for (const u of fighters) {
        if (foesAround(u) >= 2 && (!best || u.hp > best.hp)) best = u;
      }
      if (best) world.issue({ type: 'ability', faction, unitId: best.id });
    } else if (
      (ability === 'palinca' || ability === 'iures') &&
      fighters.filter((u) => foesAround(u) >= 1).length >= 2
    ) {
      // A round for everyone once a proper fight is on.
      world.issue({ type: 'ability', faction });
    }
  }
}
