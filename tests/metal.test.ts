import { describe, expect, it } from 'vitest';
import { AI_THINK_EVERY, SkirmishAi } from '../src/ai/skirmish';
import {
  BUILD_MENU,
  BUILDINGS,
  buildingsInCategory,
  TECH_IDS,
  TECHS,
} from '../src/data/buildings';
import { ERAS } from '../src/data/eras';
import { ALL_FACTION_IDS, PLAYABLE_FACTION_IDS, type FactionId, type UnitKind } from '../src/data/factions';
import {
  eraBuildingName,
  militaryBuildingName,
  STEGAR_METAL_COOLDOWN,
  STEGAR_METAL_RADIUS_SUB,
  unitMetalBaseCost,
} from '../src/data/military';
import { buildingSightRadius } from '../src/sim/fog';
import { GameMap, Terrain } from '../src/sim/map';
import {
  MAX_TABLA,
  MINA_MOUNTAIN_TICKS,
  MINA_TICKS,
  SMELT_FIER,
  SMELT_LEMN,
  SUB,
  UZINA_TICKS,
  World,
} from '../src/sim/world';

function mapFromRows(rows: string[]): GameMap {
  const map = new GameMap(rows[0]!.length, rows.length);
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const i = map.index(x, y);
      map.tiles[i] =
        ch === '#' ? Terrain.Mountain : ch === '~' ? Terrain.Water : ch === 'f' ? Terrain.Forest : Terrain.Grass;
      if (ch === 'f') map.wood[i] = 20;
    });
  });
  return map;
}

function flatArena(rows?: string[]): World {
  const map = mapFromRows(rows ?? Array.from({ length: 24 }, () => '.'.repeat(42)));
  const world = new World({ seed: 1600, map, haraci: false });
  world.placeBuilding('curte', 'ardeal', 2, 2, true);
  world.placeBuilding('curte', 'moldova', 34, 2, true);
  world.placeBuilding('curte', 'tara', 2, 16, true);
  world.placeBuilding('curte', 'dobrogea', 34, 16, true);
  return world;
}

function run(world: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) world.step();
}

describe('#4c Metal Data, Resources & Deterministic World Engine', () => {
  it('1. initializes baseline stock with fier/tabla 0 and registers mina, uzina, cincinal, era names & sight radii', () => {
    const skirmish = new World({ seed: 1600, haraci: false });
    for (const f of PLAYABLE_FACTION_IDS) {
      expect(skirmish.stock[f]).toEqual({
        lemn: 50,
        prune: 30,
        palinca: 0,
        credinta: 0,
        fier: 0,
        tabla: 0,
      });
    }

    expect(BUILDINGS.mina).toMatchObject({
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
    });
    expect(BUILDINGS.uzina).toMatchObject({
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
    });
    expect(BUILDINGS.bloc.costTabla).toBe(2);
    expect(BUILDINGS.mall.costTabla).toBe(4);

    const cazanIdx = BUILD_MENU.indexOf('cazan');
    const gaterIdx = BUILD_MENU.indexOf('gater');
    expect(BUILD_MENU[cazanIdx + 1]).toBe('mina');
    expect(BUILD_MENU[gaterIdx + 1]).toBe('uzina');

    const econEra2 = buildingsInCategory('economie', 'moldova', 2, true);
    expect(econEra2).toContainEqual({ kind: 'mina', locked: false, unlockEra: 1 });
    expect(econEra2).toContainEqual({ kind: 'uzina', locked: false, unlockEra: 2 });

    expect(buildingSightRadius('mina', true)).toBe(6);
    expect(buildingSightRadius('mina', false)).toBe(4);
    expect(buildingSightRadius('uzina', true)).toBe(6);
    expect(buildingSightRadius('uzina', false)).toBe(4);

    expect(eraBuildingName('mina', 1)).toBeUndefined();
    expect(eraBuildingName('mina', 3)).toBeUndefined();
    expect(eraBuildingName('mina', 4)).toBe('Centru de Fier Vechi');
    expect(eraBuildingName('grajd', 4)).toBe('Service Auto');
    expect(militaryBuildingName('mina', 4)).toBe('Centru de Fier Vechi');
    expect(militaryBuildingName('grajd', 4)).toBe('Service Auto');

    expect(ERAS[2]!.announcement).toBe(
      'România Mare: s-o făcut industrie. Gaterul taie lemne, iar Uzina bate tablă!',
    );

    expect(TECH_IDS).toContain('cincinal');
    expect(TECHS.cincinal).toMatchObject({
      id: 'cincinal',
      name: 'Cincinalul în 4 ani',
      building: 'uzina',
      era: 3,
      costLemn: 45,
      costPrune: 30,
      costFier: 10,
      researchTicks: 90,
    });
    expect(TECHS.potcoave_foc.costFier).toBe(6);
    expect(TECHS.fara_autorizatie.costFier).toBe(10);
    expect(TECHS.pana_curent.description).toBe(
      'Oprește gaterul, cazanul, mina și uzina rivalului timp de 30s.',
    );
  });

  it('2. extracts fier automatically at MINA_TICKS on grass, MINA_MOUNTAIN_TICKS near mountain, stacks monument bonus, and pauses on panaCurent', () => {
    expect(MINA_TICKS).toBe(24);
    expect(MINA_MOUNTAIN_TICKS).toBe(16);

    const rows = Array.from({ length: 24 }, () => '.'.repeat(42));
    // Place mountain cluster at (15, 8)
    rows[8] = rows[8]!.slice(0, 15) + '#' + rows[8]!.slice(16);
    const world = flatArena(rows);
    world.era.moldova = 1;
    world.era.ardeal = 1;

    // 1-tile Chebyshev border check around (15, 8)
    expect(world.isFootprintNearMountain(13, 6, 2)).toBe(true); // diagonal corner (14,7) touches (15,8)
    expect(world.isFootprintNearMountain(16, 8, 2)).toBe(true); // orthogonal right edge
    expect(world.isFootprintNearMountain(12, 6, 2)).toBe(false); // 2 tiles away

    const grassMine = world.placeBuilding('mina', 'ardeal', 8, 8, true);
    const mtnMine = world.placeBuilding('mina', 'moldova', 16, 8, true);
    expect(world.isBuildingNearMountain(grassMine)).toBe(false);
    expect(world.isBuildingNearMountain(mtnMine)).toBe(true);

    world.stock.ardeal.fier = 0;
    world.stock.moldova.fier = 0;

    // Tick 1 yields initial 1 fier and sets cooldown (24 grass / 16 mountain)
    world.step();
    expect(world.stock.ardeal.fier).toBe(1);
    expect(grassMine.sawLeft).toBe(MINA_TICKS);
    expect(world.stock.moldova.fier).toBe(1);
    expect(mtnMine.sawLeft).toBe(MINA_MOUNTAIN_TICKS);

    // Mountain mine ticks again at 16 more ticks; grass mine waits full 24
    run(world, 15);
    expect(world.stock.ardeal.fier).toBe(1);
    expect(world.stock.moldova.fier).toBe(1);
    world.step();
    expect(world.stock.ardeal.fier).toBe(1);
    expect(world.stock.moldova.fier).toBe(2);
    run(world, 8);
    expect(world.stock.ardeal.fier).toBe(2);

    // Barajul Bicaz (+35% gaterCazanSpeedBonusPercent) accelerates mountain mine: floor(16*100/135) = 11
    world.placeBuilding('monument_3', 'moldova', 22, 8, true);
    run(world, 8); // finish the remaining 8 ticks of current cycle & trigger reset with bonus
    const fierBeforeBonusCycle = world.stock.moldova.fier;
    expect(mtnMine.sawLeft).toBe(11);
    run(world, 10);
    expect(world.stock.moldova.fier).toBe(fierBeforeBonusCycle);
    world.step();
    expect(world.stock.moldova.fier).toBe(fierBeforeBonusCycle + 1);

    // panaCurent pauses both mina and gater/cazan
    world.debuffs.ardeal.panaCurent = 30;
    const ardealFierBeforeOutage = world.stock.ardeal.fier;
    const sawBeforeOutage = grassMine.sawLeft;
    run(world, 30);
    expect(world.stock.ardeal.fier).toBe(ardealFierBeforeOutage);
    expect(grassMine.sawLeft).toBe(sawBeforeOutage);
  });

  it('3. smelts 3 fier + 2 lemn into 1 tabla every UZINA_TICKS (59 with cincinal), emits smelted, pauses on panaCurent, and stalls at MAX_TABLA = 40 without wasting wood/iron', () => {
    expect(UZINA_TICKS).toBe(80);
    expect(SMELT_FIER).toBe(3);
    expect(SMELT_LEMN).toBe(2);
    expect(MAX_TABLA).toBe(40);

    const world = flatArena();
    world.era.moldova = 2;
    const uzina = world.placeBuilding('uzina', 'moldova', 20, 8, true);

    // Missing iron or wood -> stalls cleanly without consuming either
    world.stock.moldova.fier = 2;
    world.stock.moldova.lemn = 10;
    world.stock.moldova.tabla = 0;
    run(world, 10);
    expect(uzina.distillLeft).toBe(0);
    expect(world.stock.moldova.fier).toBe(2);
    expect(world.stock.moldova.lemn).toBe(10);

    // Enough inputs -> deducts 3F + 2L on start, produces 1T after 80 countdown ticks, emits 'smelted'
    world.stock.moldova.fier = 6;
    world.stock.moldova.lemn = 4;
    world.drainEvents();
    world.step();
    expect(world.stock.moldova.fier).toBe(3);
    expect(world.stock.moldova.lemn).toBe(2);
    expect(uzina.distillLeft).toBe(UZINA_TICKS);

    run(world, UZINA_TICKS - 1);
    expect(world.stock.moldova.tabla).toBe(0);
    world.step();
    expect(world.stock.moldova.tabla).toBe(1);
    expect(uzina.distillLeft).toBe(0);
    expect(world.drainEvents()).toContainEqual({ type: 'smelted', buildingId: uzina.id });

    // panaCurent pauses in-flight batch
    world.step(); // starts second batch (3F -> 0F, 2L -> 0L, distillLeft = 80)
    expect(uzina.distillLeft).toBe(UZINA_TICKS);
    world.debuffs.moldova.panaCurent = 10;
    run(world, 10);
    expect(uzina.distillLeft).toBe(UZINA_TICKS);
    run(world, UZINA_TICKS);
    expect(world.stock.moldova.tabla).toBe(2);

    // cincinal (+35%) sets distillLeft to floor(80 * 100 / 135) = 59
    world.researched.moldova.push('cincinal');
    world.stock.moldova.fier = 10;
    world.stock.moldova.lemn = 10;
    world.step();
    expect(uzina.distillLeft).toBe(59);
    run(world, 59);
    expect(world.stock.moldova.tabla).toBe(3);

    // Review Focus #3: MAX_TABLA = 40 wood protection
    world.stock.moldova.tabla = 39;
    world.stock.moldova.fier = 12;
    world.stock.moldova.lemn = 10;
    world.drainEvents();
    world.step(); // starts 39 -> 40 batch: fier=9, lemn=8
    expect(world.stock.moldova.fier).toBe(9);
    expect(world.stock.moldova.lemn).toBe(8);
    run(world, 59);
    expect(world.stock.moldova.tabla).toBe(40);
    expect(world.drainEvents()).toContainEqual({ type: 'smelted', buildingId: uzina.id });

    // Subsequent ticks at tabla === 40 MUST NOT consume fier or lemn
    run(world, 120);
    expect(world.stock.moldova.tabla).toBe(40);
    expect(world.stock.moldova.fier).toBe(9);
    expect(world.stock.moldova.lemn).toBe(8);
    expect(uzina.distillLeft).toBe(0);
    expect(world.drainEvents().some((e) => e.type === 'smelted')).toBe(false);
  });

  it('4. enforces anti-soft-lock zero metal costs and exact era-scaled unit, building, and research metal costs', () => {
    const world = flatArena();
    const freeUnits: UnitKind[] = ['ostas', 'taran', 'stegar', 'iscoada', 'preot', 'smecher'];
    for (let era = 0; era <= 4; era++) {
      world.era.moldova = era;
      world.era.tara = era;
      for (const k of freeUnits) {
        expect(world.unitCost('moldova', k)).toMatchObject({ fier: 0, tabla: 0 });
        expect(world.unitCost('tara', k)).toMatchObject({ fier: 0, tabla: 0 });
      }
      expect(world.buildingFierCost('moldova', 'mina')).toBe(0);
      expect(world.buildingTablaCost('moldova', 'mina')).toBe(0);
      expect(world.buildingFierCost('moldova', 'uzina')).toBe(0);
      expect(world.buildingTablaCost('moldova', 'uzina')).toBe(0);
    }

    // Raw unitMetalBaseCost checks
    expect(unitMetalBaseCost('moldova', 'arcas', 1)).toEqual({ fier: 0, tabla: 0 });
    expect(unitMetalBaseCost('moldova', 'arcas', 2)).toEqual({ fier: 6, tabla: 0 }); // #4d: 2x Pușcaș pack buys iron in bulk
    expect(unitMetalBaseCost('tara', 'arcas', 2)).toEqual({ fier: 4, tabla: 0 });
    expect(unitMetalBaseCost('moldova', 'calaras', 3)).toEqual({ fier: 0, tabla: 0 });
    expect(unitMetalBaseCost('moldova', 'calaras', 4)).toEqual({ fier: 0, tabla: 3 });
    expect(unitMetalBaseCost('tara', 'calaras', 4)).toEqual({ fier: 0, tabla: 2 });
    expect(unitMetalBaseCost('moldova', 'berbec', 2)).toEqual({ fier: 8, tabla: 0 });
    expect(unitMetalBaseCost('moldova', 'berbec', 3)).toEqual({ fier: 0, tabla: 4 });
    expect(unitMetalBaseCost('moldova', 'tun', 2)).toEqual({ fier: 0, tabla: 3 });

    // Era-scaled unitCost (Era 3 = 50%, Era 4 = 150%)
    const checkUnitMetal = (faction: FactionId, era: number, kind: UnitKind, fier: number, tabla: number) => {
      world.era[faction] = era;
      const c = world.unitCost(faction, kind);
      expect({ fier: c.fier, tabla: c.tabla }).toEqual({ fier, tabla });
    };
    checkUnitMetal('moldova', 1, 'arcas', 0, 0);
    checkUnitMetal('moldova', 2, 'arcas', 6, 0); // #4d: pack of 2 (was 4)
    checkUnitMetal('moldova', 3, 'arcas', 3, 0);
    checkUnitMetal('moldova', 4, 'arcas', 9, 0);
    checkUnitMetal('tara', 2, 'arcas', 4, 0);
    checkUnitMetal('tara', 3, 'arcas', 2, 0);
    checkUnitMetal('tara', 4, 'arcas', 6, 0);

    checkUnitMetal('moldova', 3, 'calaras', 0, 0);
    checkUnitMetal('moldova', 4, 'calaras', 0, 5);
    checkUnitMetal('tara', 4, 'calaras', 0, 3);

    checkUnitMetal('moldova', 1, 'berbec', 8, 0);
    checkUnitMetal('moldova', 2, 'berbec', 8, 0);
    checkUnitMetal('moldova', 3, 'berbec', 0, 2);
    checkUnitMetal('moldova', 4, 'berbec', 0, 6);

    checkUnitMetal('moldova', 2, 'tun', 0, 3);
    checkUnitMetal('moldova', 3, 'tun', 0, 2);
    checkUnitMetal('moldova', 4, 'tun', 0, 5);

    // Building metal costs
    world.era.moldova = 3;
    expect(world.buildingFierCost('moldova', 'bloc')).toBe(0);
    expect(world.buildingTablaCost('moldova', 'bloc')).toBe(1);
    world.era.moldova = 4;
    expect(world.buildingTablaCost('moldova', 'bloc')).toBe(3);
    expect(world.buildingTablaCost('moldova', 'mall')).toBe(6);

    // Research costs (unscaled by Era costPercent, Monument discount applies)
    world.era.moldova = 3;
    expect(world.researchCost('moldova', 'potcoave_foc')).toEqual({ lemn: 30, prune: 45, credinta: 0, fier: 6, tabla: 0 });
    expect(world.researchCost('moldova', 'fara_autorizatie')).toEqual({ lemn: 50, prune: 40, credinta: 0, fier: 10, tabla: 0 });
    expect(world.researchCost('moldova', 'cincinal')).toEqual({ lemn: 45, prune: 30, credinta: 0, fier: 10, tabla: 0 });

    world.era.tara = 4;
    expect(world.researchCost('tara', 'cincinal').fier).toBe(10);
    world.placeBuilding('monument_2', 'tara', 8, 16, true); // -20% tech cost
    expect(world.researchCost('tara', 'cincinal')).toEqual({ lemn: 36, prune: 24, credinta: 0, fier: 8, tabla: 0 });
    expect(world.researchCost('tara', 'potcoave_foc').fier).toBe(4);

    // canAfford / applyBuild / applyBuildLine / canTrain / applyTrain / canResearch / applyResearch enforce metal
    world.era.ardeal = 4;
    world.spawnUnit('ardeal', 16, 8, 'iscoada'); // ensure entire build corridor is explored
    world.stock.ardeal = { lemn: 500, prune: 500, palinca: 0, credinta: 0, fier: 5, tabla: 5 };
    expect(world.canAfford('ardeal', 'mall')).toBe(false); // needs 6 tabla
    const builder = world.spawnUnit('ardeal', 10, 6, 'taran');
    world.issue({ type: 'build', faction: 'ardeal', unitIds: [builder.id], kind: 'mall', tx: 10, ty: 8 });
    world.step();
    expect(world.buildingAt(10, 8)).toBeUndefined();
    expect(world.stock.ardeal.tabla).toBe(5);

    world.stock.ardeal.tabla = 6;
    expect(world.canAfford('ardeal', 'mall')).toBe(true);
    world.issue({ type: 'build', faction: 'ardeal', unitIds: [builder.id], kind: 'mall', tx: 10, ty: 8 });
    world.step();
    expect(world.buildingAt(10, 8)?.kind).toBe('mall');
    expect(world.stock.ardeal.tabla).toBe(0);

    // buildLine bloc (3T each in Era 4)
    world.stock.ardeal.tabla = 4;
    world.issue({
      type: 'buildLine',
      faction: 'ardeal',
      unitIds: [builder.id],
      kind: 'bloc',
      tiles: [
        [15, 8],
        [18, 8],
      ],
    });
    world.step();
    expect(world.buildingAt(15, 8)?.kind).toBe('bloc');
    expect(world.buildingAt(18, 8)).toBeUndefined(); // 1T left cannot afford second bloc
    expect(world.stock.ardeal.tabla).toBe(1);

    // canTrain / applyTrain deducts fier & tabla
    const poligon = world.placeBuilding('poligon', 'ardeal', 22, 8, true);
    expect(world.canTrain('ardeal', poligon, 'arcas')).toBe(false); // has 5 fier, needs 6
    world.stock.ardeal.fier = 6;
    expect(world.canTrain('ardeal', poligon, 'arcas')).toBe(true);
    world.issue({ type: 'train', faction: 'ardeal', buildingId: poligon.id, kind: 'arcas' });
    world.step();
    expect(world.stock.ardeal.fier).toBe(0);
    expect(poligon.queue).toEqual(['arcas']);

    // canResearch / applyResearch enforces and deducts fier
    const grajd = world.placeBuilding('grajd', 'ardeal', 25, 8, true);
    world.stock.ardeal.fier = 5;
    expect(world.canResearch('ardeal', grajd, 'potcoave_foc')).toBe(false); // needs 6 fier
    world.stock.ardeal.fier = 6;
    expect(world.canResearch('ardeal', grajd, 'potcoave_foc')).toBe(true);
    world.issue({ type: 'research', faction: 'ardeal', buildingId: grajd.id, techId: 'potcoave_foc' });
    world.step();
    expect(grajd.researching).toBe('potcoave_foc');
    expect(world.stock.ardeal.fier).toBe(0);
  });

  it('5. refunds exact metal on research cancel (Review Focus #1) and cross-era unit cancel without minting (Review Focus #2)', () => {
    const world = flatArena();
    world.era.moldova = 3;
    // Set tabla = MAX_TABLA so uzina does not auto-smelt fier while we verify pure research refund
    world.stock.moldova = { lemn: 500, prune: 500, palinca: 0, credinta: 0, fier: 30, tabla: MAX_TABLA };

    const grajd = world.placeBuilding('grajd', 'moldova', 22, 6, true);
    const asediu = world.placeBuilding('asediu', 'moldova', 25, 6, true);
    const uzina = world.placeBuilding('uzina', 'moldova', 28, 6, true);
    const poligon = world.placeBuilding('poligon', 'moldova', 22, 9, true);

    // Review Focus #1: In-progress research cancel refunds exact fier
    world.issue({ type: 'research', faction: 'moldova', buildingId: grajd.id, techId: 'potcoave_foc' });
    world.issue({ type: 'research', faction: 'moldova', buildingId: asediu.id, techId: 'fara_autorizatie' });
    world.issue({ type: 'research', faction: 'moldova', buildingId: uzina.id, techId: 'cincinal' });
    world.step();
    expect(world.stock.moldova.fier).toBe(30 - 6 - 10 - 10);

    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: grajd.id });
    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: asediu.id });
    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: uzina.id });
    world.step();
    expect(world.stock.moldova.fier).toBe(30);
    expect(world.stock.moldova.lemn).toBe(500);
    expect(world.stock.moldova.prune).toBe(500);
    expect(grajd.researching).toBeNull();
    expect(asediu.researching).toBeNull();
    expect(uzina.researching).toBeNull();
    // Deactivate uzina before unit queue checks so it does not auto-smelt fier on subsequent steps
    uzina.done = false;

    // Review Focus #2a: Queue arcas in Era 1 (0F) -> advance to Era 2 (4F) -> cancel must NOT mint 4F
    world.era.moldova = 1;
    world.stock.moldova.fier = 0;
    world.issue({ type: 'train', faction: 'moldova', buildingId: poligon.id, kind: 'arcas' });
    world.step();
    expect(poligon.queue).toEqual(['arcas']);
    expect(world.stock.moldova.fier).toBe(0);
    world.era.moldova = 2;
    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: poligon.id });
    world.step();
    expect(poligon.queue).toEqual([]);
    expect(world.stock.moldova.fier).toBe(0);

    // Review Focus #2b: Queue berbec in Era 2 (8F/0T) -> advance to Era 3 (0F/2T) -> cancel refunds 8F/0T
    world.era.moldova = 2;
    world.stock.moldova.fier = 8;
    world.stock.moldova.tabla = 2;
    world.issue({ type: 'train', faction: 'moldova', buildingId: asediu.id, kind: 'berbec' });
    world.step();
    expect(world.stock.moldova.fier).toBe(0);
    expect(world.stock.moldova.tabla).toBe(2);
    world.era.moldova = 3;
    // Queue a second berbec in Era 3 (costs 0F/2T), then cancel both (LIFO)
    world.issue({ type: 'train', faction: 'moldova', buildingId: asediu.id, kind: 'berbec' });
    world.step();
    expect(world.stock.moldova.tabla).toBe(0);
    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: asediu.id }); // cancels Era 3 berbec (2T)
    world.step();
    expect(world.stock.moldova.tabla).toBe(2);
    expect(world.stock.moldova.fier).toBe(0);
    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: asediu.id }); // cancels Era 2 berbec (8F)
    world.step();
    expect(world.stock.moldova.fier).toBe(8);
    expect(world.stock.moldova.tabla).toBe(2);

    // Review Focus #2c: Queue calaras in Era 3 (0T) -> Era 4 (5T) -> cancel must NOT mint 5T
    world.era.moldova = 3;
    world.stock.moldova.tabla = 0;
    world.issue({ type: 'train', faction: 'moldova', buildingId: grajd.id, kind: 'calaras' });
    world.step();
    world.era.moldova = 4;
    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: grajd.id });
    world.step();
    expect(world.stock.moldova.tabla).toBe(0);

    // Review Focus #2d: FIFO train completion shifts queueFier/queueTabla cleanly so cancelling remaining slot refunds exact cost
    world.era.moldova = 2;
    world.stock.moldova.fier = 8;
    world.stock.moldova.tabla = 2;
    world.issue({ type: 'train', faction: 'moldova', buildingId: asediu.id, kind: 'berbec' }); // pays 8F
    world.step();
    world.era.moldova = 3;
    world.issue({ type: 'train', faction: 'moldova', buildingId: asediu.id, kind: 'berbec' }); // pays 2T
    world.step();
    // Finish the Era 2 berbec (trainTicks = 130; run until queue shifts to length 1)
    run(world, 130);
    expect(asediu.queue).toEqual(['berbec']);
    expect(asediu.queueFier).toEqual([0]);
    expect(asediu.queueTabla).toEqual([2]);
    // Cancel remaining Era 3 berbec -> refunds 2T, NOT 8F
    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: asediu.id });
    world.step();
    expect(asediu.queue).toEqual([]);
    expect(world.stock.moldova.fier).toBe(0);
    expect(world.stock.moldova.tabla).toBe(2);
  });

  it('6. triggers Stegar metal quirk on both siege hit() and proximity to a finished hostile uzina', () => {
    const world = flatArena();
    const stegar = world.spawnUnit('moldova', 10, 10, 'stegar');
    expect(STEGAR_METAL_RADIUS_SUB).toBe(8 * SUB);
    expect(STEGAR_METAL_COOLDOWN).toBe(180);

    // Friendly or unfinished enemy uzina must NOT trigger
    world.placeBuilding('uzina', 'moldova', 12, 10, true);
    const enemyBlueprint = world.placeBuilding('uzina', 'ardeal', 13, 10, false);
    world.drainEvents();
    run(world, 5);
    expect(stegar.quirkTick).toBe(0);
    expect(world.drainEvents().some((e) => e.type === 'militaryQuirk' && e.tag === 'metal')).toBe(false);

    // Far finished enemy uzina (> 8 tiles away) must NOT trigger
    world.placeBuilding('uzina', 'ardeal', 22, 10, true);
    run(world, 5);
    expect(stegar.quirkTick).toBe(0);

    // Finished enemy uzina within 8 tiles triggers once and obeys 180-tick cooldown
    enemyBlueprint.done = true;
    enemyBlueprint.buildLeft = 0;
    world.drainEvents();
    world.step();
    expect(stegar.quirkTick).toBe(STEGAR_METAL_COOLDOWN);
    expect(world.drainEvents()).toContainEqual({
      type: 'militaryQuirk',
      faction: 'moldova',
      unitId: stegar.id,
      tag: 'metal',
    });

    // Does not re-emit during cooldown
    run(world, STEGAR_METAL_COOLDOWN - 1);
    expect(world.drainEvents().some((e) => e.type === 'militaryQuirk' && e.tag === 'metal')).toBe(false);
    expect(stegar.quirkTick).toBe(1);

    // Triggers again once cooldown expires
    world.step();
    expect(stegar.quirkTick).toBe(STEGAR_METAL_COOLDOWN);
    expect(world.drainEvents()).toContainEqual({
      type: 'militaryQuirk',
      faction: 'moldova',
      unitId: stegar.id,
      tag: 'metal',
    });

    // Preserve hit() trigger on berbec/tun strike independently
    const stegar2 = world.spawnUnit('ardeal', 26, 18, 'stegar');
    const ram = world.spawnUnit('moldova', 28, 18, 'berbec');
    const targetCasa = world.placeBuilding('casa', 'ardeal', 29, 18, true);
    world.drainEvents();
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [ram.id], targetId: targetCasa.id });
    world.step();
    expect(stegar2.quirkTick).toBe(STEGAR_METAL_COOLDOWN);
    expect(world.drainEvents()).toContainEqual({
      type: 'militaryQuirk',
      faction: 'ardeal',
      unitId: stegar2.id,
      tag: 'metal',
    });
  });

  it('7. preserves fier/tabla/queueFier/queueTabla in snapshots, restores legacy saves cleanly, and covers all in checksum() (Review Focus #4)', () => {
    const world = flatArena();
    world.era.moldova = 3;
    world.stock.moldova = { lemn: 400, prune: 400, palinca: 2, credinta: 10, fier: 22, tabla: 17 };
    const asediu = world.placeBuilding('asediu', 'moldova', 22, 6, true);
    world.issue({ type: 'train', faction: 'moldova', buildingId: asediu.id, kind: 'berbec' });
    world.step();
    // Queue a second unit in Era 2 after changing era so queueFier & queueTabla hold non-uniform values
    world.era.moldova = 2;
    world.issue({ type: 'train', faction: 'moldova', buildingId: asediu.id, kind: 'berbec' });
    world.step();

    const snap = JSON.parse(JSON.stringify(world.toSnapshot()));
    const restored = World.fromSnapshot(snap);
    expect(restored.stock.moldova.fier).toBe(world.stock.moldova.fier);
    expect(restored.stock.moldova.tabla).toBe(world.stock.moldova.tabla);
    expect(restored.checksum()).toBe(world.checksum());

    // Cancelling restored queue refunds the exact queued metal costs
    restored.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: asediu.id });
    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: asediu.id });
    run(restored, 20);
    run(world, 20);
    expect(restored.checksum()).toBe(world.checksum());
    expect(restored.stock.moldova).toEqual(world.stock.moldova);

    // Checksum sensitivity to fier, tabla, queueFier, queueTabla
    const baseHash = restored.checksum();
    restored.stock.moldova.fier += 1;
    expect(restored.checksum()).not.toBe(baseHash);
    restored.stock.moldova.fier -= 1;
    restored.stock.moldova.tabla += 1;
    expect(restored.checksum()).not.toBe(baseHash);
    restored.stock.moldova.tabla -= 1;
    const restoredAsediu = restored.getBuilding(asediu.id)!;
    restoredAsediu.queueFier = [99];
    expect(restored.checksum()).not.toBe(baseHash);
    restoredAsediu.queueFier = [0];
    restoredAsediu.queueTabla = [99];
    expect(restored.checksum()).not.toBe(baseHash);

    // Legacy pre-#4c snapshot compatibility (missing / undefined fier, tabla, queueFier, queueTabla)
    const legacy = JSON.parse(JSON.stringify(world.toSnapshot()));
    for (const f of ALL_FACTION_IDS) {
      delete legacy.stock[f].fier;
      delete legacy.stock[f].tabla;
    }
    for (const b of legacy.buildings) {
      delete b.queueFier;
      delete b.queueTabla;
    }
    const fromMissing = World.fromSnapshot(legacy);
    for (const f of ALL_FACTION_IDS) {
      expect(fromMissing.stock[f].fier).toBe(0);
      expect(fromMissing.stock[f].tabla).toBe(0);
      expect(Number.isNaN(fromMissing.stock[f].fier)).toBe(false);
      expect(Number.isNaN(fromMissing.stock[f].tabla)).toBe(false);
    }
    expect(fromMissing.getBuilding(asediu.id)!.queueFier).toBeUndefined();
    expect(fromMissing.getBuilding(asediu.id)!.queueTabla).toBeUndefined();
    expect(Number.isInteger(fromMissing.checksum())).toBe(true);

    const legacyUndef = {
      ...legacy,
      stock: Object.fromEntries(
        ALL_FACTION_IDS.map((f) => [f, { ...legacy.stock[f], fier: undefined, tabla: undefined }]),
      ),
    };
    const fromUndef = World.fromSnapshot(legacyUndef);
    for (const f of ALL_FACTION_IDS) {
      expect(fromUndef.stock[f].fier).toBe(0);
      expect(fromUndef.stock[f].tabla).toBe(0);
    }
    expect(Number.isInteger(fromUndef.checksum())).toBe(true);
    run(fromUndef, 10);
    expect(Number.isInteger(fromUndef.checksum())).toBe(true);
  });
});

describe('#4c Task 2: SkirmishAi Industrial Strategy', () => {
  it('prefers a reachable mountain-adjacent tile within 18 tiles for mina and falls back to court vicinity on flat grass', () => {
    const rows = Array.from({ length: 28 }, () => '.'.repeat(48));
    // Place mountain at (24, 10): court is at (6, 10), so court center-ish (7, 11) is 15-17 tiles from (22..23, 9..10)
    // which is outside standard radius-14 fallback yet inside radius-18 mountain search.
    rows[10] = rows[10]!.slice(0, 24) + '#' + rows[10]!.slice(25);
    const map = mapFromRows(rows);
    const mtnWorld = new World({ seed: 1600, map, haraci: false });
    mtnWorld.placeBuilding('curte', 'moldova', 6, 10, true);
    mtnWorld.placeBuilding('curte', 'ardeal', 40, 20, true);
    mtnWorld.placeBuilding('livada', 'moldova', 2, 10, true);
    mtnWorld.placeBuilding('tabara', 'moldova', 2, 13, true);
    mtnWorld.era.moldova = 1;
    mtnWorld.stock.moldova = { lemn: 400, prune: 400, palinca: 0, credinta: 0, fier: 0, tabla: 0 };
    mtnWorld.spawnUnit('moldova', 8, 13, 'taran');
    mtnWorld.spawnUnit('moldova', 18, 10, 'iscoada'); // ensure mountain corridor up to x=29 is explored

    const ai = new SkirmishAi('moldova', { attacks: false });
    for (let i = 0; i < 400; i++) {
      mtnWorld.step();
      if (mtnWorld.tick % AI_THINK_EVERY === 0) ai.think(mtnWorld);
    }

    const mtnMine = mtnWorld.buildings.find((b) => b.faction === 'moldova' && b.kind === 'mina');
    expect(mtnMine).toBeDefined();
    expect(mtnWorld.isBuildingNearMountain(mtnMine!)).toBe(true);

    // Fallback: on flat grass without mountains, Era 1 AI still builds mina near court
    const flat = flatArena();
    flat.placeBuilding('livada', 'moldova', 30, 2, true);
    flat.placeBuilding('tabara', 'moldova', 30, 5, true);
    flat.era.moldova = 1;
    flat.stock.moldova = { lemn: 400, prune: 400, palinca: 0, credinta: 0, fier: 0, tabla: 0 };
    flat.spawnUnit('moldova', 32, 5, 'taran');
    const flatAi = new SkirmishAi('moldova', { attacks: false });
    for (let i = 0; i < 300; i++) {
      flat.step();
      if (flat.tick % AI_THINK_EVERY === 0) flatAi.think(flat);
    }
    const flatMine = flat.buildings.find((b) => b.faction === 'moldova' && b.kind === 'mina');
    expect(flatMine).toBeDefined();
    expect(flat.isBuildingNearMountain(flatMine!)).toBe(false);
  });

  it('builds uzina in Era 2+ alongside gater and researches cincinal in Era 3+', () => {
    const world = flatArena();
    world.placeBuilding('livada', 'moldova', 30, 2, true);
    world.placeBuilding('tabara', 'moldova', 30, 5, true);
    world.placeBuilding('mina', 'moldova', 30, 8, true);
    world.era.moldova = 2;
    world.stock.moldova = { lemn: 700, prune: 700, palinca: 0, credinta: 0, fier: 25, tabla: 0 };
    for (let i = 0; i < 4; i++) world.spawnUnit('moldova', 32, 5, 'taran');

    const ai = new SkirmishAi('moldova', { attacks: false });
    for (let i = 0; i < 600; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) ai.think(world);
    }

    const uzina = world.buildings.find((b) => b.faction === 'moldova' && b.kind === 'uzina' && b.done);
    expect(uzina).toBeDefined();

    // Advance to Era 3 with core buildings present so maybeResearchMilitary picks up cincinal
    world.era.moldova = 3;
    world.stock.moldova = { lemn: 800, prune: 800, palinca: 0, credinta: 0, fier: 40, tabla: 10 };
    for (let i = 0; i < 400; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) ai.think(world);
    }

    expect(
      world.hasTech('moldova', 'cincinal') ||
        world.buildings.some((b) => b.faction === 'moldova' && b.researching === 'cincinal'),
    ).toBe(true);
  });

  it('continues training metal-free ostas in Era 4 when fier === 0 and tabla === 0 even with poligon and grajd built', () => {
    const world = flatArena();
    world.era.moldova = 4;
    world.placeBuilding('livada', 'moldova', 28, 2, true);
    world.placeBuilding('livada', 'moldova', 28, 5, true);
    world.placeBuilding('tabara', 'moldova', 28, 8, true);
    world.placeBuilding('poligon', 'moldova', 28, 11, true);
    world.placeBuilding('grajd', 'moldova', 24, 2, true);
    world.placeBuilding('asediu', 'moldova', 24, 5, true);
    world.placeBuilding('gater', 'moldova', 24, 8, true);
    world.placeBuilding('mina', 'moldova', 24, 11, true);
    world.placeBuilding('uzina', 'moldova', 20, 2, true);
    world.placeBuilding('biserica', 'moldova', 20, 8, true);
    world.placeBuilding('casa', 'moldova', 20, 11, true);
    world.placeBuilding('casa', 'moldova', 16, 2, true);
    for (let i = 0; i < 6; i++) world.spawnUnit('moldova', 33, 6, 'taran');

    // Outage pauses mina & uzina so fier and tabla remain 0 throughout
    world.debuffs.moldova.panaCurent = 2000;
    world.stock.moldova = { lemn: 900, prune: 900, palinca: 0, credinta: 0, fier: 0, tabla: 0 };

    const ai = new SkirmishAi('moldova', { attacks: false });
    for (let i = 0; i < 500; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) ai.think(world);
    }

    expect(world.stock.moldova.fier).toBe(0);
    expect(world.stock.moldova.tabla).toBe(0);
    // cap = FIRST_WAVE (4) + HOME_GUARD (2) = 6; must NOT stall at 3 waiting on calaras/arcas
    expect(world.unitCount('moldova', 'ostas')).toBeGreaterThanOrEqual(5);
    expect(world.unitCount('moldova', 'arcas')).toBe(0);
    expect(world.unitCount('moldova', 'calaras')).toBe(0);
  });

  it('reserves tabla for mall in Era 4 even while an active attacking AI trains replacements', () => {
    const world = flatArena();
    world.era.moldova = 4;
    world.placeBuilding('livada', 'moldova', 28, 2, true);
    world.placeBuilding('livada', 'moldova', 28, 5, true);
    world.placeBuilding('tabara', 'moldova', 28, 8, true);
    world.placeBuilding('poligon', 'moldova', 28, 11, true);
    world.placeBuilding('grajd', 'moldova', 24, 2, true);
    world.placeBuilding('asediu', 'moldova', 24, 5, true);
    world.placeBuilding('gater', 'moldova', 24, 8, true);
    world.placeBuilding('mina', 'moldova', 24, 11, true);
    world.placeBuilding('uzina', 'moldova', 20, 2, true);
    world.placeBuilding('biserica', 'moldova', 20, 8, true);
    world.placeBuilding('casa', 'moldova', 20, 11, true);
    world.placeBuilding('casa', 'moldova', 16, 2, true);
    for (let i = 0; i < 6; i++) world.spawnUnit('moldova', 33, 6, 'taran');

    // Start below mall's 6-tabla cost (3T); uzina smelts +1T every 80 ticks while army continuously demands replacements
    world.stock.moldova = { lemn: 700, prune: 700, palinca: 0, credinta: 0, fier: 18, tabla: 3 };
    const ai = new SkirmishAi('moldova', { attacks: true });

    for (let i = 0; i < 1200; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) ai.think(world);
      // Simulate ongoing front-line attrition so raiseArmy keeps wanting replacements while saving for mall
      if (world.tick % 90 === 0) {
        const victim = world.units.find(
          (u) => u.faction === 'moldova' && (u.kind === 'calaras' || u.kind === 'tun' || u.kind === 'ostas'),
        );
        if (victim) victim.hp = 0;
      }
    }

    expect(world.buildings.some((b) => b.faction === 'moldova' && b.kind === 'mall' && b.done)).toBe(true);
    expect(world.unitCount('moldova', 'ostas')).toBeGreaterThanOrEqual(1);
  });
});
