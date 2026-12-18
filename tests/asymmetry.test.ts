import { describe, expect, it } from 'vitest';
import { FACTION_QUIRK_LINES, FACTIONS, PLAYABLE_FACTION_IDS, type FactionQuirkTag, type UnitKind } from '../src/data/factions';
import { OLTENIA_ERA4_CAR, unitBatchSize, unitEffectiveDef } from '../src/data/military';
import { GameMap, Terrain } from '../src/sim/map';
import { World, type WorldSnapshot } from '../src/sim/world';

/** '.' grass, '~' water, '=' ford, 'f' forest (20 wood), '#' mountain. */
function mapFromRows(rows: string[]): GameMap {
  const map = new GameMap(rows[0]!.length, rows.length);
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const i = map.index(x, y);
      map.tiles[i] =
        ch === '#' ? Terrain.Mountain : ch === '~' ? Terrain.Water : ch === '=' ? Terrain.Ford : ch === 'f' ? Terrain.Forest : Terrain.Grass;
      if (ch === 'f') map.wood[i] = 20;
    });
  });
  return map;
}
function grass(w = 42, h = 24): string[] { return Array.from({ length: h }, () => '.'.repeat(w)); }
function arena(rows = grass(), opts: { peaceful?: boolean } = {}): World {
  return new World({ seed: 1600, map: mapFromRows(rows), haraci: false, peaceful: opts.peaceful ?? false });
}
function campArena() {
  const world = arena();
  world.placeBuilding('curte', 'ardeal', 2, 2, true);
  const camp = world.placeBuilding('tabara', 'ardeal', 8, 2, true);
  world.era.ardeal = 2;
  world.stock.ardeal.prune = 100;
  world.stock.ardeal.lemn = 100;
  return { world, camp };
}
function train(world: World, camp: { id: number }, kind: UnitKind = 'ostas'): void {
  world.issue({ type: 'train', faction: 'ardeal', buildingId: camp.id, kind });
  world.step();
}
function cancel(world: World, camp: { id: number }): void {
  world.issue({ type: 'cancelQueue', faction: 'ardeal', buildingId: camp.id });
  world.step();
}

describe('#4d Task 1: schema, helpers & queue plumbing', () => {
  it('has guides for playable factions and quirk lines for every tag', () => {
    for (const id of PLAYABLE_FACTION_IDS) {
      const g = FACTIONS[id].guide;
      expect(g.strengths.length).toBeGreaterThan(0);
      expect(g.tradeoff.length).toBeGreaterThan(0);
      expect(g.advice.length).toBeGreaterThan(0);
    }
    expect(FACTIONS.otomani.guide).toEqual({ strengths: '', tradeoff: '', advice: '' });
    const tags = Object.keys(FACTION_QUIRK_LINES) as FactionQuirkTag[];
    expect(tags.length).toBe(8);
    for (const tag of tags) {
      expect(FACTION_QUIRK_LINES[tag].length).toBeGreaterThan(0);
      for (const line of FACTION_QUIRK_LINES[tag]) expect(line.length).toBeGreaterThan(0);
    }
  });

  it('unitEffectiveDef / unitBatchSize only special-case the Oltenia Era 4 car', () => {
    expect(unitEffectiveDef('oltenia', 'calaras', 4)).toMatchObject({ ...OLTENIA_ERA4_CAR, batchSize: 1 });
    expect(unitEffectiveDef('oltenia', 'calaras', 3)).toBe(FACTIONS.oltenia.units.calaras);
    for (let era = 0; era <= 4; era++) {
      for (const kind of Object.keys(FACTIONS.ardeal.units) as UnitKind[]) {
        expect(unitBatchSize('ardeal', kind, era)).toBe(1);
      }
    }
    expect(unitBatchSize('oltenia', 'calaras', 4)).toBe(1);
  });

  it('refunds exactly the prune/lemn paid, even after an era price change', () => {
    const { world, camp } = campArena();
    train(world, camp);
    expect(world.stock.ardeal.prune).toBe(75);
    expect(world.stock.ardeal.lemn).toBe(90);
    world.era.ardeal = 3;
    cancel(world, camp);
    expect(world.stock.ardeal.prune).toBe(100);
    expect(world.stock.ardeal.lemn).toBe(100);
    expect(camp.queue).toEqual([]);
    expect(camp.queuePrune).toEqual([]);
    expect(camp.queueLemn).toEqual([]);
    expect(camp.queueBatch).toEqual([]);
  });

  it('FIFO shift keeps per-slot refunds aligned', () => {
    const { world, camp } = campArena();
    train(world, camp);
    train(world, camp);
    world.era.ardeal = 3;
    train(world, camp);
    expect(world.stock.ardeal.prune).toBe(100 - 25 - 25 - 13);
    for (let i = 0; i < 2000 && camp.queue.length > 2; i++) world.step();
    expect(camp.queue.length).toBe(2);
    expect(camp.queuePrune).toEqual([25, 13]);
    expect(camp.queueBatch).toEqual([1, 1]);
    cancel(world, camp);
    cancel(world, camp);
    expect(world.stock.ardeal.prune).toBe(75);
    expect(world.stock.ardeal.lemn).toBe(90);
  });

  it('restores legacy snapshots without the #4d fields', () => {
    const { world, camp } = campArena();
    train(world, camp);
    const legacy = JSON.parse(JSON.stringify(world.toSnapshot())) as {
      olteniaBrawlTick?: number;
      units: Record<string, unknown>[];
      buildings: Record<string, unknown>[];
    };
    delete legacy.olteniaBrawlTick;
    for (const u of legacy.units) {
      delete u.stubbornLeft;
      delete u.intimidatedTicks;
      delete u.factionQuirkTick;
    }
    for (const b of legacy.buildings) {
      delete b.queueBatch;
      delete b.queuePrune;
      delete b.queueLemn;
    }
    const restored = World.fromSnapshot(legacy as unknown as WorldSnapshot);
    expect(restored.olteniaBrawlTick).toBe(0);
    for (const u of restored.units) {
      expect(u.stubbornLeft).toBe(0);
      expect(u.intimidatedTicks).toBe(0);
      expect(u.factionQuirkTick).toBe(0);
    }
    const rcamp = restored.buildings.find((b) => b.kind === 'tabara')!;
    expect(rcamp.queueBatch).toBeUndefined();
    expect(rcamp.queuePrune).toBeUndefined();
    expect(rcamp.queueLemn).toBeUndefined();
    expect(restored.queuedUnits('ardeal')).toBe(1);

    // Cancelling refunds today's price (legacy behaviour).
    const cancelled = World.fromSnapshot(legacy as unknown as WorldSnapshot);
    const before = cancelled.stock.ardeal.prune;
    const cost = cancelled.unitCost('ardeal', 'ostas');
    cancelled.issue({ type: 'cancelQueue', faction: 'ardeal', buildingId: rcamp.id });
    cancelled.step();
    expect(cancelled.stock.ardeal.prune).toBe(before + cost.prune);

    // Finishing spawns exactly one unit.
    const finishing = World.fromSnapshot(legacy as unknown as WorldSnapshot);
    const units = finishing.units.length;
    for (let i = 0; i < 2000 && finishing.units.length === units; i++) finishing.step();
    expect(finishing.units.length).toBe(units + 1);
    for (let i = 0; i < 50; i++) finishing.step();
    expect(finishing.units.length).toBe(units + 1);
  });

  it('round-trips live snapshots and checksum reacts to every new field', () => {
    const { world, camp } = campArena();
    const unit = world.spawnUnit('ardeal', 20, 12, 'ostas');
    train(world, camp);
    train(world, camp);
    const restored = World.fromSnapshot(JSON.parse(JSON.stringify(world.toSnapshot())) as WorldSnapshot);
    const rcamp = restored.buildings.find((b) => b.id === camp.id)!;
    expect(rcamp.queueBatch).toEqual(camp.queueBatch);
    expect(rcamp.queuePrune).toEqual(camp.queuePrune);
    expect(rcamp.queueLemn).toEqual(camp.queueLemn);
    expect(restored.checksum()).toBe(world.checksum());

    const base = world.checksum();
    const probe = (mutate: () => void, undo: () => void): void => {
      mutate();
      expect(world.checksum()).not.toBe(base);
      undo();
      expect(world.checksum()).toBe(base);
    };
    probe(() => { unit.stubbornLeft = 1; }, () => { unit.stubbornLeft = 0; });
    probe(() => { unit.intimidatedTicks = 7; }, () => { unit.intimidatedTicks = 0; });
    probe(() => { unit.factionQuirkTick = 9; }, () => { unit.factionQuirkTick = 0; });
    probe(() => { world.olteniaBrawlTick = 50; }, () => { world.olteniaBrawlTick = 0; });
    const b0 = camp.queueBatch![0]!;
    probe(() => { camp.queueBatch![0] = 2; }, () => { camp.queueBatch![0] = b0; });
    const p0 = camp.queuePrune![0]!;
    probe(() => { camp.queuePrune![0] = 1; }, () => { camp.queuePrune![0] = p0; });
    const l0 = camp.queueLemn![0]!;
    probe(() => { camp.queueLemn![0] = 1; }, () => { camp.queueLemn![0] = l0; });
  });

  it('keeps the unit cap formula for batch 1', () => {
    const world = arena();
    const court = world.placeBuilding('curte', 'ardeal', 2, 2, true);
    world.stock.ardeal.prune = 1000;
    world.stock.ardeal.lemn = 1000;
    let guard = 0;
    while (world.unitCount('ardeal') < 23 && guard++ < 100) world.spawnUnit('ardeal', 10 + (guard % 20), 10 + Math.floor(guard / 20), 'ostas');
    expect(world.unitCount('ardeal')).toBe(23);
    expect(world.canTrain('ardeal', court, 'taran')).toBe(true);
    world.spawnUnit('ardeal', 30, 15, 'ostas');
    expect(world.canTrain('ardeal', court, 'taran')).toBe(false);
  });
});
