import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clipForLine, shouldPlayVoice } from '../src/audio/sound';
import { FACTION_QUIRK_LINES, FACTIONS, PLAYABLE_FACTION_IDS, type FactionQuirkTag, type UnitKind } from '../src/data/factions';
import { OLTENIA_ERA4_CAR, unitBatchSize, unitDisplayName, unitEffectiveDef } from '../src/data/military';
import { AI_THINK_EVERY, SkirmishAi } from '../src/ai/skirmish';
import { CAMPAIGN_MISSIONS } from '../src/data/campaign';
import { createCampaignMatch } from '../src/sim/campaign';
import { GameMap, Terrain } from '../src/sim/map';
import { SUB, World, type Building, type SimEvent, type Unit, type WorldSnapshot } from '../src/sim/world';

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
/** Steps `n` ticks and returns every event emitted. */
function run(world: World, n: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    world.step();
    events.push(...world.drainEvents());
  }
  return events;
}
function quirks(events: SimEvent[], tag?: string): Extract<SimEvent, { type: 'factionQuirk' }>[] {
  return events.filter(
    (e): e is Extract<SimEvent, { type: 'factionQuirk' }> => e.type === 'factionQuirk' && (tag === undefined || e.tag === tag),
  );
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
    expect(tags.length).toBe(11);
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

/** Queues `kind` at `b` and steps until the first unit of the faction appears; returns the new units and the events of that tick. */
function finishPack(world: World, b: Building, kind: UnitKind): { fresh: Unit[]; events: SimEvent[]; ticks: number } {
  const before = new Set(world.units.map((u) => u.id));
  world.issue({ type: 'train', faction: b.faction, buildingId: b.id, kind });
  let events: SimEvent[] = [];
  let ticks = 0;
  for (; ticks < 600; ticks++) {
    world.step();
    events = world.drainEvents();
    if (world.units.some((u) => !before.has(u.id))) break;
  }
  return { fresh: world.units.filter((u) => !before.has(u.id)), events, ticks: ticks + 1 };
}
function rich(world: World, f: 'moldova' | 'ardeal' | 'oltenia' | 'tara' | 'dobrogea'): void {
  world.stock[f].prune = 500;
  world.stock[f].lemn = 500;
  world.stock[f].fier = 500;
  world.stock[f].tabla = 500;
}
function peasantAt(world: World, i: number, faction: 'moldova' | 'ardeal' = 'moldova'): Unit {
  return world.spawnUnit(faction, 4 + (i % 30), 10 + Math.floor(i / 30), 'taran');
}

describe('#4d Task 2: packs, profiles, Gospodari, stubborn peasants & AI arithmetic', () => {
  it('applies the regional unit profiles', () => {
    expect(FACTIONS.moldova.units.taran).toMatchObject({ hp: 20, costPrune: 36, trainTicks: 110, batchSize: 3 });
    expect(FACTIONS.moldova.units.ostas).toMatchObject({ hp: 40, damage: 7, costPrune: 36, costLemn: 12, trainTicks: 100, batchSize: 3 });
    expect(FACTIONS.moldova.units.arcas).toMatchObject({ hp: 28, damage: 7, costPrune: 36, costLemn: 24, trainTicks: 105, batchSize: 2 });
    expect(FACTIONS.ardeal.units.taran).toMatchObject({ name: 'Gospodar', hp: 45, damage: 3, costPrune: 22, trainTicks: 100 });
    expect(FACTIONS.ardeal.gatherRatePercent).toBe(135);
    expect(FACTIONS.ardeal.carryBonus).toBe(2);
    expect(FACTIONS.oltenia.units.taran).toMatchObject({ hp: 25, damage: 4, costPrune: 15, trainTicks: 70 });
    expect(FACTIONS.oltenia.units.ostas).toMatchObject({ hp: 48, damage: 8, costPrune: 30, costLemn: 8, trainTicks: 95, batchSize: 2 });
    expect(FACTIONS.oltenia.units.calaras).toMatchObject({ hp: 72, damage: 10, costPrune: 64, costLemn: 24, trainTicks: 115, speedPercent: 160, batchSize: 2 });
    expect(FACTIONS.tara.units.ostas).toMatchObject({ hp: 54, damage: 7 });
    expect(FACTIONS.tara.units.arcas).toMatchObject({ hp: 34, damage: 6 });
    expect(FACTIONS.dobrogea.units.ostas).toMatchObject({ hp: 36, damage: 6, costPrune: 20, costLemn: 6, trainTicks: 85, batchSize: 2 });
  });

  it('Moldova peasants come out as a pack of 3 in one tick', () => {
    const world = arena();
    const court = world.placeBuilding('curte', 'moldova', 34, 2, true);
    rich(world, 'moldova');
    expect(world.unitCost('moldova', 'taran')).toMatchObject({ prune: 36, lemn: 0 });
    expect(world.trainTime('moldova', 'taran')).toBe(110);
    const { fresh, events, ticks } = finishPack(world, court, 'taran');
    expect(ticks).toBe(110);
    expect(fresh.length).toBe(3);
    expect(events.filter((e) => e.type === 'trained').length).toBe(3);
    expect(new Set(fresh.map((u) => world.map.index(Math.floor(u.x / 256), Math.floor(u.y / 256)))).size).toBe(3);
    for (const u of fresh) expect(u.hp).toBe(20);
  });

  it('other regional packs', () => {
    const cases: { f: 'moldova' | 'dobrogea' | 'oltenia'; b: 'tabara' | 'poligon' | 'grajd'; kind: UnitKind; era: number; n: number; hp?: number }[] = [
      { f: 'moldova', b: 'tabara', kind: 'ostas', era: 0, n: 3 },
      { f: 'moldova', b: 'poligon', kind: 'arcas', era: 2, n: 2 },
      { f: 'dobrogea', b: 'tabara', kind: 'ostas', era: 0, n: 2 },
      { f: 'oltenia', b: 'tabara', kind: 'ostas', era: 0, n: 2 },
      { f: 'oltenia', b: 'grajd', kind: 'calaras', era: 1, n: 2, hp: 72 },
    ];
    for (const c of cases) {
      const world = arena();
      world.placeBuilding('curte', c.f, 34, 2, true);
      const b = world.placeBuilding(c.b, c.f, 28, 8, true);
      world.era[c.f] = c.era;
      rich(world, c.f);
      const { fresh } = finishPack(world, b, c.kind);
      expect(fresh.length, `${c.f} ${c.kind}`).toBe(c.n);
      if (c.hp) for (const u of fresh) expect(u.hp).toBe(c.hp);
    }
    const world = arena();
    world.placeBuilding('curte', 'moldova', 34, 2, true);
    world.era.moldova = 2;
    expect(world.unitCost('moldova', 'arcas')).toMatchObject({ prune: 36, lemn: 24, fier: 6 });
    expect(unitDisplayName('moldova', 'arcas', 2)).toBe('Pușcaș');
    world.era.moldova = 3;
    expect(world.unitCost('moldova', 'arcas')).toMatchObject({ prune: 18, lemn: 12, fier: 3 });
    world.era.moldova = 4;
    expect(world.unitCost('moldova', 'arcas')).toMatchObject({ prune: 54, lemn: 36, fier: 9 });
  });

  it('Oltenia Era 4 car is a single unit with the old stats', () => {
    const world = arena();
    world.placeBuilding('curte', 'oltenia', 34, 2, true);
    const stable = world.placeBuilding('grajd', 'oltenia', 28, 8, true);
    world.era.oltenia = 4;
    rich(world, 'oltenia');
    expect(world.unitBatchSize('oltenia', 'calaras')).toBe(1);
    expect(world.unitCost('oltenia', 'calaras')).toMatchObject({ prune: 57, lemn: 23, fier: 0, tabla: 5 });
    expect(world.trainTime('oltenia', 'calaras')).toBe(95);
    const { fresh } = finishPack(world, stable, 'calaras');
    expect(fresh.length).toBe(1);
    expect(fresh[0]!.hp).toBe(80);
  });

  it('a pack bought in Era 3 refunds and spawns exactly what it paid for after Era 4', () => {
    const make = (): { world: World; stable: Building } => {
      const world = arena();
      world.placeBuilding('curte', 'oltenia', 34, 2, true);
      const stable = world.placeBuilding('grajd', 'oltenia', 28, 8, true);
      world.era.oltenia = 3;
      world.stock.oltenia.prune = 100;
      world.stock.oltenia.lemn = 100;
      expect(world.unitCost('oltenia', 'calaras')).toMatchObject({ prune: 32, lemn: 12 });
      world.issue({ type: 'train', faction: 'oltenia', buildingId: stable.id, kind: 'calaras' });
      world.step();
      expect(world.stock.oltenia.prune).toBe(68);
      expect(world.stock.oltenia.lemn).toBe(88);
      world.era.oltenia = 4;
      return { world, stable };
    };
    const a = make();
    a.world.issue({ type: 'cancelQueue', faction: 'oltenia', buildingId: a.stable.id });
    a.world.step();
    expect(a.world.stock.oltenia.prune).toBe(100);
    expect(a.world.stock.oltenia.lemn).toBe(100);

    const b = make();
    run(b.world, 260);
    const cars = b.world.units.filter((u) => u.kind === 'calaras');
    expect(cars.length).toBe(2);
    for (const u of cars) expect(u.hp).toBe(80);
  });

  it('gates training by pack size against the unit cap', () => {
    const world = arena();
    const court = world.placeBuilding('curte', 'moldova', 34, 2, true);
    rich(world, 'moldova');
    const fill = (n: number): void => {
      let i = 0;
      while (world.unitCount('moldova') < n) {
        world.spawnUnit('moldova', 2 + (i % 30), 8 + Math.floor(i / 30), 'ostas');
        i++;
      }
    };
    expect(world.unitCap('moldova')).toBe(24);
    fill(21);
    expect(world.canTrain('moldova', court, 'taran')).toBe(true);
    fill(22);
    expect(world.canTrain('moldova', court, 'taran')).toBe(false);

    const w2 = arena();
    const court2 = w2.placeBuilding('curte', 'moldova', 34, 2, true);
    rich(w2, 'moldova');
    for (let i = 0; i < 18; i++) w2.spawnUnit('moldova', 2 + i, 8, 'ostas');
    w2.issue({ type: 'train', faction: 'moldova', buildingId: court2.id });
    w2.step();
    expect(w2.queuedUnits('moldova')).toBe(3);
    expect(w2.canTrain('moldova', court2, 'taran')).toBe(true);
    w2.spawnUnit('moldova', 2, 9, 'ostas');
    expect(w2.canTrain('moldova', court2, 'taran')).toBe(false);

    const w3 = arena();
    const court3 = w3.placeBuilding('curte', 'ardeal', 34, 2, true);
    rich(w3, 'ardeal');
    for (let i = 0; i < 23; i++) w3.spawnUnit('ardeal', 2 + i, 8, 'ostas');
    expect(w3.canTrain('ardeal', court3, 'taran')).toBe(true);
  });

  it('a legacy Moldova slot without queueBatch finishes as exactly one peasant', () => {
    const world = arena();
    const court = world.placeBuilding('curte', 'moldova', 34, 2, true);
    rich(world, 'moldova');
    world.issue({ type: 'train', faction: 'moldova', buildingId: court.id });
    world.step();
    const snap = JSON.parse(JSON.stringify(world.toSnapshot())) as { buildings: Record<string, unknown>[] };
    for (const b of snap.buildings) delete b.queueBatch;
    const restored = World.fromSnapshot(snap as unknown as WorldSnapshot);
    run(restored, 200);
    expect(restored.unitCount('moldova', 'taran')).toBe(1);
  });

  it('Ardeal Gospodari work 35% faster and carry 7 (9 with the axe)', () => {
    const rows = grass();
    rows[10] = rows[10]!.slice(0, 20) + 'f' + rows[10]!.slice(21);
    const workTicks = (faction: 'ardeal' | 'dobrogea', topor = false): { ticks: number; carry: number } => {
      const world = new World({ seed: 1600, map: mapFromRows(rows), haraci: false });
      world.placeBuilding('curte', faction, 2, 2, true);
      if (topor) world.researched[faction].push('topor');
      const u = world.spawnUnit(faction, 19, 10, 'taran');
      world.issue({ type: 'act', faction, unitIds: [u.id], tx: 20, ty: 10 });
      let ticks = 0;
      for (let i = 0; i < 200 && u.carryAmount === 0; i++) {
        if (u.order.type === 'gather' && u.order.phase === 'working') ticks++;
        world.step();
      }
      return { ticks, carry: u.carryAmount };
    };
    expect(workTicks('ardeal')).toEqual({ ticks: 31, carry: 7 });
    expect(workTicks('dobrogea')).toEqual({ ticks: 40, carry: 5 });
    expect(workTicks('ardeal', true).carry).toBe(9);
  });

  describe('Moldova stubborn peasants', () => {
    function moldovaWorld(): World {
      const world = arena();
      world.placeBuilding('curte', 'moldova', 34, 2, true);
      world.step();
      world.drainEvents();
      return world;
    }
    /** Nags fresh peasants until one refuses for the first time. */
    function findStubborn(world: World): Unit {
      for (let i = 0; i < 60; i++) {
        const p = peasantAt(world, i);
        world.issue({ type: 'move', faction: 'moldova', unitIds: [p.id], tx: 20, ty: 18 });
        world.step();
        const ev = quirks(world.drainEvents(), 'stubborn1');
        if (ev.length > 0) return p;
      }
      throw new Error('no peasant refused in 60 tries');
    }

    it('refuses, nags, unlocks, then stays obedient without touching the RNG', () => {
      const world = moldovaWorld();
      const p = findStubborn(world);
      expect(p.order.type).toBe('idle');
      expect(p.path).toEqual([]);
      expect(p.stubbornLeft).toBe(2);
      expect(p.factionQuirkTick).toBe(34);

      world.issue({ type: 'move', faction: 'moldova', unitIds: [p.id], tx: 20, ty: 18 });
      world.step();
      expect(quirks(world.drainEvents(), 'stubborn2').length).toBe(1);
      expect(p.order.type).toBe('idle');
      expect(p.stubbornLeft).toBe(1);

      world.issue({ type: 'move', faction: 'moldova', unitIds: [p.id], tx: 20, ty: 18 });
      world.step();
      expect(quirks(world.drainEvents(), 'stubbornUnlock').length).toBe(1);
      expect(p.order.type).toBe('move');
      expect(p.path.length).toBeGreaterThan(0);
      expect(p.stubbornLeft).toBe(0);
      expect(p.factionQuirkTick).toBe(199);

      for (let i = 0; i < 150; i++) {
        const rng = world.toSnapshot().rngState;
        world.issue({ type: 'move', faction: 'moldova', unitIds: [p.id], tx: 6 + (i % 2), ty: 20 });
        world.step();
        expect(quirks(world.drainEvents()).filter((e) => e.unitId === p.id)).toEqual([]);
        expect(world.toSnapshot().rngState).toBe(rng);
        expect(p.order.type).toBe('move');
      }
    });

    it('calms down by himself after 35 ticks', () => {
      const world = moldovaWorld();
      const p = peasantAt(world, 0);
      p.stubbornLeft = 2;
      p.factionQuirkTick = 35;
      run(world, 34);
      expect(p.stubbornLeft).toBe(2);
      expect(p.factionQuirkTick).toBe(1);
      run(world, 1);
      expect(p.stubbornLeft).toBe(0);
      expect(p.factionQuirkTick).toBe(120);
    });

    it('never refuses at tick 0', () => {
      const world = arena();
      world.placeBuilding('curte', 'moldova', 34, 2, true);
      const ids = Array.from({ length: 30 }, (_, i) => peasantAt(world, i).id);
      const rng = world.toSnapshot().rngState;
      world.issue({ type: 'move', faction: 'moldova', unitIds: ids, tx: 20, ty: 18 });
      world.step();
      expect(quirks(world.drainEvents())).toEqual([]);
      expect(world.toSnapshot().rngState).toBe(rng);
      for (const id of ids) expect(world.units.find((u) => u.id === id)!.order.type).toBe('move');
    });

    it('garrison commands and acts that resolve to garrison are exempt', () => {
      const world = moldovaWorld();
      const court = world.courtOf('moldova')!;
      const tower = world.placeBuilding('turn', 'moldova', 30, 8, true);
      const a = peasantAt(world, 0);
      const b = peasantAt(world, 1);
      a.stubbornLeft = 2;
      a.factionQuirkTick = 35;
      b.stubbornLeft = 2;
      b.factionQuirkTick = 35;
      world.issue({ type: 'garrison', faction: 'moldova', unitIds: [a.id], buildingId: court.id });
      world.issue({ type: 'act', faction: 'moldova', unitIds: [b.id], tx: tower.tx, ty: tower.ty });
      world.step();
      expect(quirks(world.drainEvents())).toEqual([]);
      expect(a.order.type).toBe('garrison');
      expect(b.order.type).toBe('garrison');
      expect(a.stubbornLeft).toBe(2);
      expect(b.stubbornLeft).toBe(2);
    });

    it('rally orders are exempt', () => {
      const rows = grass();
      rows[12] = rows[12]!.slice(0, 20) + 'fff' + rows[12]!.slice(23);
      const world = new World({ seed: 1600, map: mapFromRows(rows), haraci: false });
      const court = world.placeBuilding('curte', 'moldova', 34, 2, true);
      rich(world, 'moldova');
      world.step();
      world.drainEvents();
      world.issue({ type: 'rally', faction: 'moldova', buildingId: court.id, tx: 21, ty: 12 });
      world.issue({ type: 'train', faction: 'moldova', buildingId: court.id });
      world.step();
      const rng = world.toSnapshot().rngState;
      const events = run(world, 112);
      const fresh = world.units.filter((u) => u.kind === 'taran');
      expect(fresh.length).toBe(3);
      for (const u of fresh) expect(u.order.type).toBe('gather');
      expect(quirks(events)).toEqual([]);
      expect(world.toSnapshot().rngState).toBe(rng);
    });

    it('a refusing builder still places and pays the blueprint, then gives in on the next act', () => {
      const world = moldovaWorld();
      rich(world, 'moldova');
      const p = peasantAt(world, 0);
      p.stubbornLeft = 2;
      p.factionQuirkTick = 35;
      const lemn = world.stock.moldova.lemn;
      const before = world.buildings.length;
      world.issue({ type: 'build', faction: 'moldova', unitIds: [p.id], kind: 'casa', tx: 30, ty: 6 });
      world.step();
      expect(quirks(world.drainEvents(), 'stubborn2').length).toBe(1);
      expect(world.buildings.length).toBe(before + 1);
      expect(world.stock.moldova.lemn).toBeLessThan(lemn);
      expect(p.order.type).toBe('idle');
      const site = world.buildings[world.buildings.length - 1]!;
      world.issue({ type: 'act', faction: 'moldova', unitIds: [p.id], tx: site.tx, ty: site.ty });
      world.step();
      expect(quirks(world.drainEvents(), 'stubbornUnlock').length).toBe(1);
      expect(p.order.type).toBe('build');
    });

    it('never refuses for other factions or non-peasants', () => {
      const world = arena();
      world.placeBuilding('curte', 'ardeal', 34, 2, true);
      world.step();
      const p = peasantAt(world, 0, 'ardeal');
      const rng = world.toSnapshot().rngState;
      for (let i = 0; i < 40; i++) {
        world.issue({ type: 'move', faction: 'ardeal', unitIds: [p.id], tx: 6 + (i % 2), ty: 20 });
        world.step();
      }
      expect(quirks(world.drainEvents())).toEqual([]);
      expect(world.toSnapshot().rngState).toBe(rng);
    });
  });

  describe('SkirmishAi pack arithmetic', () => {
    it('does not over-train peasants by counting slots', () => {
      const world = new World({ seed: 1600, haraci: false });
      const ai = new SkirmishAi('moldova');
      world.stock.moldova.prune = 500;
      let max = 0;
      for (let t = 0; t < 400; t++) {
        if (t % AI_THINK_EVERY === 0) ai.think(world);
        world.step();
        const court = world.courtOf('moldova')!;
        max = Math.max(max, world.unitCount('moldova', 'taran') + world.queuedUnitsAt(court, 'taran'));
      }
      expect(max).toBeLessThanOrEqual(6);
      expect(world.unitCount('moldova', 'taran')).toBe(6);
    });

    it('does not overshoot the army cap with a pack and still trains cavalry', () => {
      const world = arena();
      world.placeBuilding('curte', 'moldova', 34, 2, true);
      world.placeBuilding('tabara', 'moldova', 28, 8, true);
      world.placeBuilding('poligon', 'moldova', 22, 8, true);
      world.placeBuilding('grajd', 'moldova', 16, 8, true);
      world.era.moldova = 1;
      for (let i = 0; i < 6; i++) peasantAt(world, i);
      world.stock.moldova.prune = 900;
      world.stock.moldova.lemn = 900;
      const ai = new SkirmishAi('moldova', { attacks: false });
      for (let t = 0; t < 600; t++) {
        if (t % AI_THINK_EVERY === 0) ai.think(world);
        world.step();
      }
      const army = world.units.filter((u) => u.faction === 'moldova' && u.kind !== 'taran' && u.kind !== 'preot');
      expect(army.length).toBeLessThanOrEqual(6);
      expect(world.unitCount('moldova', 'calaras')).toBeGreaterThanOrEqual(1);
    });
  });
});

describe('#4d Task 3: Ardeal coffee breaks & Țara ciubuc', () => {
  it('staggers the first coffee by id for Ardeal peasants only', () => {
    const world = arena();
    for (let i = 0; i < 5; i++) {
      const u = peasantAt(world, i, 'ardeal');
      expect(u.factionQuirkTick).toBe(200 + ((u.id * 37) % 300));
    }
    const back = world.spawnUnit('ardeal', 10, 10, 'taran', { id: 777, hp: 10, maxHp: 10 });
    expect(back.factionQuirkTick).toBe(200 + ((777 * 37) % 300));
    expect(world.spawnUnit('ardeal', 11, 10, 'ostas').factionQuirkTick).toBe(0);
    expect(world.spawnUnit('dobrogea', 12, 10, 'taran').factionQuirkTick).toBe(0);
  });

  it('takes a coffee break only while working', () => {
    const rows = grass();
    rows[10] = rows[10]!.slice(0, 20) + 'f' + rows[10]!.slice(21);
    const world = new World({ seed: 1600, map: mapFromRows(rows), haraci: false });
    world.placeBuilding('curte', 'ardeal', 2, 2, true);
    const u = world.spawnUnit('ardeal', 19, 10, 'taran');
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [u.id], tx: 20, ty: 10 });
    for (let i = 0; i < 40 && !(u.order.type === 'gather' && u.order.phase === 'working'); i++) world.step();
    world.drainEvents();
    expect(u.order.type === 'gather' && u.order.phase).toBe('working');
    u.factionQuirkTick = 1;
    const events = run(world, 1);
    const ev = quirks(events, 'coffee');
    expect(ev.length).toBe(1);
    expect(ev[0]!.unitId).toBe(u.id);
    expect(u.bowPause).toBe(25);
    expect(u.factionQuirkTick).toBe(500);
    const order = u.order as Extract<Unit['order'], { type: 'gather' }>;
    const w0 = order.work;
    run(world, 24);
    expect(order.work).toBe(w0);

    // build site
    const site = world.placeBuilding('tabara', 'ardeal', 10, 15, false);
    const b = world.spawnUnit('ardeal', 9, 15, 'taran');
    b.order = { type: 'build', buildingId: site.id, phase: 'working', resume: null };
    b.factionQuirkTick = 1;
    const left0 = site.buildLeft;
    const evB = quirks(run(world, 1), 'coffee').filter((e) => e.unitId === b.id);
    expect(evB.length).toBe(1);
    expect(b.bowPause).toBe(25);
    run(world, 24);
    expect(site.buildLeft).toBe(left0);
  });

  it('an idle Ardeal peasant gets no coffee', () => {
    const world = arena();
    const u = peasantAt(world, 0, 'ardeal');
    u.factionQuirkTick = 0;
    const events = run(world, 100);
    expect(quirks(events, 'coffee').length).toBe(0);
    expect(u.factionQuirkTick).toBe(0);
  });

  it('Ardeal still out-gathers Dobrogea despite coffee', () => {
    const gained = (faction: 'ardeal' | 'dobrogea'): number => {
      const rows = grass();
      const forest = (y: number) => {
        rows[y] = rows[y]!.slice(0, 5) + 'ffff' + rows[y]!.slice(9);
      };
      for (let y = 4; y <= 8; y++) forest(y);
      const world = new World({ seed: 1600, map: mapFromRows(rows), haraci: false });
      for (const t of world.map.tiles.keys()) if (world.map.tiles[t] === Terrain.Forest) world.map.wood[t] = 100000;
      world.placeBuilding('curte', faction, 2, 2, true);
      const u = world.spawnUnit(faction, 4, 5, 'taran');
      world.issue({ type: 'act', faction, unitIds: [u.id], tx: 5, ty: 5 });
      const start = world.stock[faction].lemn;
      run(world, 2000);
      return world.stock[faction].lemn - start;
    };
    const a = gained('ardeal');
    const d = gained('dobrogea');
    expect(d).toBeGreaterThan(0);
    expect(a).toBeGreaterThan(d * 1.15);
  });

  it('Țara ciubuc adds one extra wood per lucky delivery', () => {
    const chop = (faction: 'tara' | 'dobrogea') => {
      const rows = grass();
      for (let y = 4; y <= 8; y++) rows[y] = rows[y]!.slice(0, 5) + 'ffff' + rows[y]!.slice(9);
      const world = new World({ seed: 1600, map: mapFromRows(rows), haraci: false });
      for (const t of world.map.tiles.keys()) if (world.map.tiles[t] === Terrain.Forest) world.map.wood[t] = 100000;
      world.placeBuilding('curte', faction, 2, 2, true);
      const u = world.spawnUnit(faction, 4, 5, 'taran');
      world.issue({ type: 'act', faction, unitIds: [u.id], tx: 5, ty: 5 });
      const start = world.stock[faction].lemn;
      let deliveries = 0;
      let prev = 0;
      const events: SimEvent[] = [];
      for (let i = 0; i < 3000; i++) {
        world.step();
        events.push(...world.drainEvents());
        if (prev > 0 && u.carryAmount === 0 && u.order.type === 'gather') deliveries++;
        prev = u.carryAmount;
      }
      return { gained: world.stock[faction].lemn - start, deliveries, ciubuc: quirks(events, 'ciubuc'), id: u.id };
    };
    const t = chop('tara');
    expect(t.deliveries).toBeGreaterThan(3);
    expect(t.ciubuc.length).toBeGreaterThanOrEqual(1);
    expect(t.ciubuc.length).toBeLessThan(t.deliveries);
    expect(t.gained).toBe(5 * t.deliveries + t.ciubuc.length);
    for (const e of t.ciubuc) {
      expect(e.faction).toBe('tara');
      expect(e.unitId).toBe(t.id);
    }
    expect(chop('dobrogea').ciubuc.length).toBe(0);
  });
});

describe('#4d Task 4: Oltenia friendly idle brawl', () => {
  function brawlWorld(n: number, opts: { peaceful?: boolean; court?: boolean } = {}): { world: World; fighters: Unit[] } {
    const world = arena(grass(), { peaceful: opts.peaceful ?? false });
    if (opts.court !== false) world.placeBuilding('curte', 'oltenia', 2, 2, true);
    const fighters: Unit[] = [];
    for (let i = 0; i < n; i++) fighters.push(world.spawnUnit('oltenia', 20 + (i % 12), 12 + Math.floor(i / 12), 'ostas'));
    return { world, fighters };
  }

  it('6 idle fighters lose one after 45s', () => {
    const { world, fighters } = brawlWorld(6);
    const early = run(world, 400);
    expect(early.filter((e) => e.type === 'died').length).toBe(0);
    expect(fighters.filter((u) => u.hp > 0).length).toBe(6);
    expect(world.olteniaBrawlTick).toBe(400);
    const events = run(world, 1);
    const sorted = [...fighters].sort((a, b) => a.id - b.id);
    expect(fighters.filter((u) => u.hp > 0).length).toBe(5);
    expect(events.filter((e) => e.type === 'died').length).toBe(1);
    expect(world.getUnit(sorted[0]!.id)).toBeUndefined();
    expect(sorted[1]!.hp).toBe(48 - 15);
    const b = quirks(events, 'brawl');
    expect(b.length).toBe(1);
    expect(b[0]!.count).toBe(1);
    expect(b[0]!.unitId).toBe(sorted[5]!.id);
    expect(world.olteniaBrawlTick).toBe(0);
  });

  it('12 idle fighters lose two', () => {
    const { world, fighters } = brawlWorld(12);
    const events = run(world, 401);
    expect(fighters.filter((u) => u.hp > 0).length).toBe(10);
    expect(quirks(events, 'brawl')[0]!.count).toBe(2);
    expect(events.filter((e) => e.type === 'died').length).toBe(2);
  });

  it('never brawls in peaceful mode', () => {
    const { world, fighters } = brawlWorld(6, { peaceful: true });
    run(world, 2000);
    expect(fighters.every((u) => u.hp > 0)).toBe(true);
    expect(world.olteniaBrawlTick).toBe(0);
  });

  it('a hostile unit or building within 8 tiles prevents the brawl', () => {
    for (const kind of ['unit', 'building'] as const) {
      const { world, fighters } = brawlWorld(6);
      const nearest = Math.min(...fighters.map((u) => u.x)) / 256;
      if (kind === 'unit') {
        const m = world.spawnUnit('moldova', Math.floor(nearest) - 7, 12, 'ostas');
        m.bowPause = 100_000;
      } else {
        world.placeBuilding('casa', 'moldova', Math.floor(nearest) - 8, 12, true);
      }
      run(world, 1000);
      expect(fighters.every((u) => u.hp > 0)).toBe(true);
      expect(world.olteniaBrawlTick).toBe(0);
    }
  });

  it('movement resets the accumulator', () => {
    const { world, fighters } = brawlWorld(6);
    run(world, 301);
    expect(world.olteniaBrawlTick).toBe(350);
    world.issue({ type: 'move', faction: 'oltenia', unitIds: fighters.slice(0, 3).map((u) => u.id), tx: 20, ty: 3 });
    run(world, 50);
    expect(world.olteniaBrawlTick).toBe(0);
  });

  it('no Oltenian court means no brawl', () => {
    const { world, fighters } = brawlWorld(6, { court: false });
    run(world, 1000);
    expect(fighters.every((u) => u.hp > 0)).toBe(true);
    expect(world.olteniaBrawlTick).toBe(0);
  });

  it('survives a snapshot mid-count', () => {
    const { world } = brawlWorld(6);
    run(world, 300);
    const copy = World.fromSnapshot(world.toSnapshot());
    const a = run(world, 200);
    const b = run(copy, 200);
    expect(copy.checksum()).toBe(world.checksum());
    expect(b.filter((e) => e.type === 'died').length).toBe(a.filter((e) => e.type === 'died').length);
    expect(a.filter((e) => e.type === 'died').length).toBe(1);
  });
});

describe('#4d Task 5: Țara intimidation & Dobrogea inland homesickness', () => {
  /** One hit from `attacker` on `target` (1 tile apart); returns the damage dealt. */
  function oneHit(world: World, attacker: Unit, target: Unit): number {
    const hp0 = target.hp;
    world.issue({ type: 'attack', faction: attacker.faction, unitIds: [attacker.id], targetId: target.id });
    for (let i = 0; i < 20 && target.hp === hp0; i++) world.step();
    return hp0 - target.hp;
  }
  function frozen(u: Unit, hp = 1000): Unit {
    u.bowPause = 100_000;
    u.hp = u.maxHp = hp;
    return u;
  }

  it('Țara intimidates enemies within 3.5 tiles on the first blow', () => {
    const world = arena();
    world.setAllied('tara', 'dobrogea', true);
    const t = world.spawnUnit('tara', 10, 5, 'ostas');
    const m1 = frozen(world.spawnUnit('moldova', 11, 5, 'ostas'));
    const m2 = frozen(world.spawnUnit('moldova', 13, 5, 'ostas'));
    const m3 = frozen(world.spawnUnit('moldova', 15, 5, 'ostas'));
    const d = frozen(world.spawnUnit('dobrogea', 10, 6, 'ostas'));
    world.drainEvents();
    const events: SimEvent[] = [];
    const hp0 = m1.hp;
    world.issue({ type: 'attack', faction: 'tara', unitIds: [t.id], targetId: m1.id });
    for (let i = 0; i < 20 && m1.hp === hp0; i++) {
      world.step();
      events.push(...world.drainEvents());
    }
    expect(hp0 - m1.hp).toBe(7);
    expect(quirks(events, 'intimidate').length).toBe(1);
    expect(quirks(events, 'intimidate')[0]!.unitId).toBe(t.id);
    expect(m1.intimidatedTicks).toBeGreaterThanOrEqual(35);
    expect(m1.intimidatedTicks).toBeLessThanOrEqual(40);
    expect(m2.intimidatedTicks).toBeGreaterThanOrEqual(35);
    expect(m3.intimidatedTicks).toBe(0);
    expect(d.intimidatedTicks).toBe(0);
    expect(t.factionQuirkTick).toBeGreaterThanOrEqual(110);
    expect(t.factionQuirkTick).toBeLessThanOrEqual(120);
    expect(t.quirkTick).toBe(0);
    events.push(...run(world, 100));
    expect(quirks(events, 'intimidate').length).toBe(1);
    events.push(...run(world, 40));
    expect(quirks(events, 'intimidate').length).toBe(2);
  });

  it('an intimidated attacker hits 20% softer', () => {
    const world = arena();
    const a = world.spawnUnit('moldova', 10, 5, 'ostas');
    const b = world.spawnUnit('moldova', 10, 8, 'ostas');
    const ta = frozen(world.spawnUnit('dobrogea', 11, 5, 'ostas'));
    const tb = frozen(world.spawnUnit('dobrogea', 11, 8, 'ostas'));
    a.intimidatedTicks = 40;
    expect(oneHit(world, a, ta)).toBe(5);
    expect(oneHit(world, b, tb)).toBe(7);
  });

  it('Dobrogean fighters far from water hit 10% softer', () => {
    const rows = grass();
    for (let y = 0; y < rows.length; y++) rows[y] = '~~' + rows[y]!.slice(2);
    const world = new World({ seed: 1600, map: mapFromRows(rows), haraci: false });
    const d1 = world.spawnUnit('dobrogea', 4, 5, 'ostas');
    const t1 = frozen(world.spawnUnit('moldova', 5, 5, 'ostas'));
    const d2 = world.spawnUnit('dobrogea', 30, 5, 'ostas');
    const t2 = frozen(world.spawnUnit('moldova', 31, 5, 'ostas'));
    const d3 = world.spawnUnit('dobrogea', 30, 20, 'ostas');
    const t3 = frozen(world.spawnUnit('moldova', 31, 20, 'ostas'));
    world.map.bridge[world.map.index(30, 16)] = 1;
    world.drainEvents();
    expect(oneHit(world, d1, t1)).toBe(6);
    expect(quirks(world.drainEvents(), 'inland').length).toBe(0);
    const hp0 = t2.hp;
    world.issue({ type: 'attack', faction: 'dobrogea', unitIds: [d2.id], targetId: t2.id });
    const events: SimEvent[] = [];
    for (let i = 0; i < 20 && t2.hp === hp0; i++) {
      world.step();
      events.push(...world.drainEvents());
    }
    expect(hp0 - t2.hp).toBe(5);
    expect(quirks(events, 'inland').length).toBe(1);
    expect(d2.factionQuirkTick).toBeGreaterThanOrEqual(170);
    expect(d2.factionQuirkTick).toBeLessThanOrEqual(180);
    expect(oneHit(world, d3, t3)).toBe(6);
  });

  it('intimidation and inland stack in order: floor(floor(6*80/100)*90/100) = 3', () => {
    const world = arena();
    const d = world.spawnUnit('dobrogea', 30, 5, 'ostas');
    const t = frozen(world.spawnUnit('moldova', 31, 5, 'ostas'));
    d.intimidatedTicks = 40;
    expect(oneHit(world, d, t)).toBe(3);
  });
});

describe('#4d Task 6: quirk voice routing', () => {
  const q = (faction: 'moldova' | 'ardeal' | 'oltenia' | 'tara' | 'dobrogea', text: string, avoid?: string, roll: () => number = () => 0) =>
    clipForLine({ faction, unitKind: 'taran', kind: 'quirk', text }, avoid, roll);

  it('routes stage-specific quirk lines to their clips', () => {
    expect(q('moldova', 'Și vrei, wăi?')).toBe('moldova/si-vrei-1.mp3');
    expect(q('moldova', 'Și, și vrei, wăi?!')).toBe('moldova/si-vrei-2.mp3');
    expect(q('moldova', 'Și, și vrei, wăi?!', 'moldova/si-vrei-2.mp3')).toBe('moldova/si-vrei-3.mp3');
    expect(q('moldova', 'Hai wăi, atâta mă fuți cu cursorul la cap!')).toBe('moldova/italia.mp3');
    expect(q('ardeal', 'Poate mâine după o cafă…')).toBe('ardeal/maine-cafa.mp3');
    expect(q('ardeal', 'Mâine ne apucăm…')).toBe('ardeal/maine-ne-apucam.mp3');
    expect(q('oltenia', 'Cu toată lumea ne batem, vere!')).toBe('oltenia/toata-lumea.mp3');
    expect(q('oltenia', 'Nu stăm patru ore pe câmp!')).toBe('oltenia/patru-ore.mp3');
    expect(q('tara', 'Hai să producem ceva pentru societate!')).toBe('tara/hai-producem.mp3');
    expect(['tara/baga-sabia.mp3', 'tara/sabia-teaca-nsfw.mp3', 'tara/natia-matii.mp3']).toContain(q('tara', 'Bagă sabia-n teacă, că te tai singur!'));
    expect(q('tara', 'Puterea intimidării!')).toBe('common/puterea-intimidarii.mp3');
    expect(q('dobrogea', 'Aici e modul practice, să prinzi regulile…')).toBe('dobrogea/modul-practice.mp3');
    expect(q('dobrogea', 'Să prinzi regulile, că marea-i departe!')).toBe('dobrogea/prinzi-regulile.mp3');
  });

  it('every quirk line of every faction resolves to an existing clip', () => {
    const owners: Record<FactionQuirkTag, 'moldova' | 'ardeal' | 'oltenia' | 'tara' | 'dobrogea'> = {
      stubborn1: 'moldova', stubborn2: 'moldova', stubbornUnlock: 'moldova', drunk: 'moldova', drunkRefuse: 'moldova', drunkSober: 'moldova', coffee: 'ardeal',
      brawl: 'oltenia', ciubuc: 'tara', intimidate: 'tara', inland: 'dobrogea',
    };
    for (const tag of Object.keys(FACTION_QUIRK_LINES) as FactionQuirkTag[]) {
      for (const line of FACTION_QUIRK_LINES[tag]) {
        const clip = q(owners[tag], line);
        expect(clip, `${tag}: ${line}`).toBeDefined();
        expect(existsSync(join(__dirname, '..', 'public', 'voices', clip!)), `${clip}`).toBe(true);
      }
    }
  });

  it('always plays quirk voices, while routine chatter still rotates', () => {
    expect(shouldPlayVoice({ faction: 'moldova', unitKind: 'taran', kind: 'quirk', text: 'x' }, () => 0.99)).toBe(true);
    const seen = new Set<string | undefined>();
    for (const r of [0, 0.4, 0.9]) {
      seen.add(clipForLine({ faction: 'moldova', unitKind: 'taran', kind: 'select', text: 'Și vrei, wăi?' }, undefined, () => r));
    }
    expect(seen.size).toBe(3);
  });
});

describe('#4d Task 8: determinism, save parity & campaign compatibility', () => {
  function fiveFactionMatch() {
    const world = new World({ seed: 1600, includeOltenia: true });
    const ais = PLAYABLE_FACTION_IDS.map((f) => new SkirmishAi(f));
    return { world, ais };
  }
  function stepMatch(world: World, ais: SkirmishAi[], ticks: number, onTick?: (events: SimEvent[]) => void): void {
    for (let i = 0; i < ticks; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) for (const ai of ais) ai.think(world);
      const events = world.drainEvents();
      if (onTick) onTick(events);
    }
  }
  function checkInvariants(world: World): void {
    for (const u of world.units) {
      if (u.faction === 'moldova' && u.kind === 'taran') {
        expect(u.stubbornLeft > 0 && u.factionQuirkTick === 0, `stubborn peasant ${u.id} stuck`).toBe(false);
      }
      expect(u.intimidatedTicks).toBeLessThanOrEqual(40);
      expect(u.factionQuirkTick).toBeLessThanOrEqual(500);
    }
  }

  function playFive(): { sums: number[]; tags: Set<string> } {
    const { world, ais } = fiveFactionMatch();
    const sums: number[] = [];
    const tags = new Set<string>();
    stepMatch(world, ais, 2400, (events) => {
      for (const e of quirks(events)) tags.add(e.tag);
      if (world.tick % 100 === 0) {
        sums.push(world.checksum());
        checkInvariants(world);
      }
    });
    return { sums, tags };
  }

  it('a 5-faction AI match is deterministic and exercises the quirks', () => {
    const a = playFive();
    const b = playFive();
    expect(a.sums).toHaveLength(24);
    expect(a.sums).toEqual(b.sums);
    for (const tag of ['stubborn1', 'coffee', 'ciubuc']) expect([...a.tags], tag).toContain(tag);
  });

  it('a mid-match snapshot restores and continues with identical checksums', () => {
    const { world, ais } = fiveFactionMatch();
    stepMatch(world, ais, 1200);
    const wSnap = JSON.parse(JSON.stringify(world.toSnapshot())) as WorldSnapshot;
    const aSnaps = JSON.parse(JSON.stringify(ais.map((ai) => ai.toSnapshot()))) as ReturnType<SkirmishAi['toSnapshot']>[];
    const world2 = World.fromSnapshot(wSnap);
    const ais2 = aSnaps.map((s) => SkirmishAi.fromSnapshot(s));
    expect(world2.checksum()).toBe(world.checksum());
    for (let i = 0; i < 600; i++) {
      stepMatch(world, ais, 1);
      stepMatch(world2, ais2, 1);
      if ((i + 1) % 50 === 0) expect(world2.checksum(), `tick ${world.tick}`).toBe(world.checksum());
    }
  });

  it('campaign missions M1-M7 run and keep the player court standing', () => {
    for (const m of CAMPAIGN_MISSIONS) {
      const { world, ais, campaign } = createCampaignMatch(m.id, 'normal');
      for (let i = 0; i < 600; i++) {
        world.step();
        if (world.tick % 10 === 0) for (const ai of ais) ai.think(world);
        campaign.afterStep(world, world.drainEvents());
        world.drainEvents();
      }
      expect(world.courtOf(m.player), m.id).toBeDefined();
    }
  });

  it('Moldova and Oltenia campaign missions replay identically', () => {
    for (const id of ['m2_moldova', 'm4_oltenia'] as const) {
      const run = () => {
        const { world, ais, campaign } = createCampaignMatch(id, 'normal');
        for (let i = 0; i < 600; i++) {
          world.step();
          if (world.tick % 10 === 0) for (const ai of ais) ai.think(world);
          campaign.afterStep(world, world.drainEvents());
          world.drainEvents();
        }
        return [world.checksum(), campaign.campaignChecksum()];
      };
      expect(run(), id).toEqual(run());
    }
  });
});

describe('Moldova drunk wanderers', () => {
  function drunkWorld(opts: { peasants?: number; seed?: number; peaceful?: boolean; faction?: 'moldova' | 'ardeal' } = {}): World {
    const world = new World({ seed: opts.seed ?? 1600, map: mapFromRows(grass(80, 60)), haraci: false, peaceful: opts.peaceful ?? false });
    world.placeBuilding('curte', 'moldova', 70, 2, true);
    for (let i = 0; i < (opts.peasants ?? 8); i++) world.spawnUnit(opts.faction ?? 'moldova', 36 + (i % 4), 28 + Math.floor(i / 4), 'taran');
    return world;
  }
  const tileOf = (u: Unit): [number, number] => [Math.floor(u.x / SUB), Math.floor(u.y / SUB)];
  /** Runs to each multiple of 300 ticks, asserts nothing drunk happened in between, returns the first drunk peasant. */
  function firstDrunk(world: World, windows = 14): { unit: Unit; start: [number, number]; at: number } {
    for (let k = 1; k <= windows; k++) {
      expect(quirks(run(world, 300 * k - world.tick), 'drunk')).toEqual([]);
      expect(world.tick).toBe(300 * k);
      const before = new Map(world.units.map((u) => [u.id, tileOf(u)] as const));
      const ev = quirks(run(world, 1), 'drunk');
      if (ev.length > 0) {
        expect(ev.length).toBe(1);
        expect(ev[0]!.faction).toBe('moldova');
        const unit = world.getUnit(ev[0]!.unitId)!;
        return { unit, start: before.get(unit.id)!, at: world.tick };
      }
    }
    throw new Error('nobody got drunk');
  }
  const cheb = (a: [number, number], b: [number, number]): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  const nag = (world: World, u: Unit): SimEvent[] => {
    world.issue({ type: 'move', faction: 'moldova', unitIds: [u.id], tx: 30, ty: 30 });
    return run(world, 1);
  };

  it('rolls every 300 ticks and sets a 30s attack-move wander', () => {
    const world = drunkWorld();
    const { unit, start, at } = firstDrunk(world);
    expect(at % 300).toBe(1);
    expect(unit.drunkTicks).toBe(300);
    expect(unit.drunkNags).toBe(0);
    expect(unit.order.type).toBe('attackMove');
    expect(unit.path.length).toBeGreaterThan(0);
    const o = unit.order as { gx: number; gy: number };
    expect(cheb(start, [o.gx, o.gy])).toBeGreaterThanOrEqual(12);
    expect(cheb(start, [o.gx, o.gy])).toBeLessThanOrEqual(20);
  });

  it('picks destinations 12-20 tiles away for many seeds', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const world = drunkWorld({ seed });
      const { unit, start } = firstDrunk(world, 30);
      const o = unit.order as { gx: number; gy: number };
      const d = cheb(start, [o.gx, o.gy]);
      expect(d, `seed ${seed}`).toBeGreaterThanOrEqual(12);
      expect(d, `seed ${seed}`).toBeLessThanOrEqual(20);
    }
  });

  it('applies in peaceful matches too', () => {
    const { unit } = firstDrunk(drunkWorld({ peaceful: true }), 30);
    expect(unit.drunkTicks).toBe(300);
  });

  it('never triggers below 6 peasants, for other factions, or with two already drunk', () => {
    const few = drunkWorld({ peasants: 5 });
    expect(quirks(run(few, 3100))).toEqual([]);
    for (const u of few.units) expect(u.drunkTicks).toBe(0);

    const ardeal = drunkWorld({ faction: 'ardeal' });
    expect(quirks(run(ardeal, 3100))).toEqual([]);
    for (const u of ardeal.units) expect(u.drunkTicks).toBe(0);

    const two = drunkWorld();
    run(two, 299);
    const [a, b] = two.units.filter((u) => u.kind === 'taran');
    a!.drunkTicks = 50;
    b!.drunkTicks = 50;
    const rng = two.toSnapshot().rngState;
    expect(quirks(run(two, 1))).toEqual([]);
    expect(two.toSnapshot().rngState).toBe(rng);
    expect(two.units.filter((u) => u.drunkTicks > 0).length).toBe(2);
  });

  it('only picks eligible peasants', () => {
    const world = drunkWorld({ peasants: 6 });
    const ps = world.units.filter((u) => u.kind === 'taran');
    ps[0]!.stubbornLeft = 1;
    ps[0]!.factionQuirkTick = 100_000;
    ps[1]!.drink = 100_000;
    ps[2]!.stun = 100_000;
    const eligible = new Set([ps[3]!.id, ps[4]!.id, ps[5]!.id]);
    const { unit } = firstDrunk(world, 30);
    expect(eligible.has(unit.id)).toBe(true);
  });

  it('is deterministic: identical runs give identical checksums', () => {
    const sums = (): number[] => {
      const w = drunkWorld();
      const out: number[] = [];
      for (let i = 0; i < 1500; i++) {
        w.step();
        w.drainEvents();
        if (i % 100 === 99) out.push(w.checksum());
      }
      return out;
    };
    expect(sums()).toEqual(sums());
  });

  it('fights an enemy met on the way', () => {
    const world = drunkWorld();
    const { unit } = firstDrunk(world);
    const [tx, ty] = tileOf(unit);
    const enemy = world.spawnUnit('ardeal', Math.min(tx + 2, 78), ty, 'ostas');
    enemy.bowPause = 100_000;
    enemy.hp = enemy.maxHp = 1000;
    let attacked = false;
    for (let i = 0; i < 60; i++) {
      world.step();
      world.drainEvents();
      if (unit.order.type === 'attack' && unit.order.target === enemy.id) attacked = true;
    }
    expect(attacked).toBe(true);
    expect(enemy.hp).toBeLessThan(1000);
  });

  describe('orders while drunk', () => {
    function drunkOne(): { world: World; p: Unit } {
      const world = drunkWorld();
      const { unit } = firstDrunk(world);
      return { world, p: unit };
    }

    it('refuses orders 1-2 and obeys the 3rd, with no stubborn roll', () => {
      const { world, p } = drunkOne();
      const goal = (p.order as { gx: number; gy: number }).gx;
      const rng = world.toSnapshot().rngState;
      let ev = nag(world, p);
      expect(quirks(ev, 'drunkRefuse').length).toBe(1);
      expect(p.drunkNags).toBe(1);
      expect(p.order.type).toBe('attackMove');
      expect((p.order as { gx: number }).gx).toBe(goal);
      ev = nag(world, p);
      expect(quirks(ev, 'drunkRefuse').length).toBe(1);
      expect(p.drunkNags).toBe(2);
      expect(p.order.type).toBe('attackMove');
      ev = nag(world, p);
      expect(quirks(ev, 'drunkSober').length).toBe(1);
      expect(quirks(ev, 'drunkRefuse')).toEqual([]);
      expect(p.drunkTicks).toBe(0);
      expect(p.drunkNags).toBe(0);
      expect(p.order.type).toBe('move');
      expect(quirks(ev).filter((e) => e.tag.startsWith('stubborn'))).toEqual([]);
      expect(world.toSnapshot().rngState).toBe(rng);
      expect(p.stubbornLeft).toBe(0);
    });

    it('counts garrison orders as nags', () => {
      const { world, p } = drunkOne();
      const court = world.courtOf('moldova')!;
      world.issue({ type: 'garrison', faction: 'moldova', unitIds: [p.id], buildingId: court.id });
      expect(quirks(run(world, 1), 'drunkRefuse').length).toBe(1);
      expect(p.order.type).toBe('attackMove');
      world.issue({ type: 'act', faction: 'moldova', unitIds: [p.id], tx: court.tx, ty: court.ty });
      expect(quirks(run(world, 1), 'drunkRefuse').length).toBe(1);
      world.issue({ type: 'garrison', faction: 'moldova', unitIds: [p.id], buildingId: court.id });
      expect(quirks(run(world, 1), 'drunkSober').length).toBe(1);
      expect(p.order.type).toBe('garrison');
      expect(p.drunkTicks).toBe(0);
    });

    it('counts attack and attackMove orders as nags', () => {
      const { world, p } = drunkOne();
      world.issue({ type: 'attackMove', faction: 'moldova', unitIds: [p.id], tx: 10, ty: 10 });
      expect(quirks(run(world, 1), 'drunkRefuse').length).toBe(1);
      expect(p.drunkNags).toBe(1);
    });

    it('sobers to idle after 300 ticks', () => {
      const { world, p } = drunkOne();
      run(world, 299);
      expect(p.drunkTicks).toBe(1);
      run(world, 1);
      expect(p.drunkTicks).toBe(0);
      expect(p.drunkNags).toBe(0);
      expect(p.order.type).toBe('idle');
      expect(p.path).toEqual([]);
    });

    it('a priest cleanse sobers him', () => {
      const { world, p } = drunkOne();
      const [tx, ty] = tileOf(p);
      world.spawnUnit('moldova', tx + 1, ty, 'preot');
      run(world, 40);
      expect(p.drunkTicks).toBe(0);
      expect(p.drunkNags).toBe(0);
      expect(p.order.type).toBe('idle');
    });

    it('priest conversion clears drunk state', () => {
      const world = drunkWorld();
      const p = world.units.find((u) => u.kind === 'taran')!;
      p.drunkTicks = 200;
      p.drunkNags = 2;
      const [tx, ty] = tileOf(p);
      const priest = world.spawnUnit('ardeal', tx + 1, ty, 'preot');
      world.issue({ type: 'convert', faction: 'ardeal', unitIds: [priest.id], targetId: p.id });
      run(world, 400);
      expect(p.faction).toBe('ardeal');
      expect(p.drunkTicks).toBe(0);
      expect(p.drunkNags).toBe(0);
    });
  });

  describe('state plumbing', () => {
    it('round-trips snapshots and defaults legacy snapshots to sober', () => {
      const world = drunkWorld();
      const p = world.units.find((u) => u.kind === 'taran')!;
      p.drunkTicks = 123;
      p.drunkNags = 2;
      const snap = JSON.parse(JSON.stringify(world.toSnapshot())) as WorldSnapshot;
      const restored = World.fromSnapshot(snap);
      const rp = restored.getUnit(p.id)!;
      expect(rp.drunkTicks).toBe(123);
      expect(rp.drunkNags).toBe(2);
      expect(restored.checksum()).toBe(world.checksum());

      const legacy = JSON.parse(JSON.stringify(world.toSnapshot())) as { units: Record<string, unknown>[] };
      for (const u of legacy.units) {
        delete u.drunkTicks;
        delete u.drunkNags;
      }
      const old = World.fromSnapshot(legacy as unknown as WorldSnapshot);
      for (const u of old.units) {
        expect(u.drunkTicks).toBe(0);
        expect(u.drunkNags).toBe(0);
      }
    });

    it('checksum reacts to drunkTicks and drunkNags', () => {
      const world = drunkWorld();
      const p = world.units.find((u) => u.kind === 'taran')!;
      const base = world.checksum();
      p.drunkTicks = 5;
      expect(world.checksum()).not.toBe(base);
      p.drunkTicks = 0;
      expect(world.checksum()).toBe(base);
      p.drunkNags = 1;
      expect(world.checksum()).not.toBe(base);
      p.drunkNags = 0;
      expect(world.checksum()).toBe(base);
    });

    it('spawned units start sober', () => {
      const world = drunkWorld();
      for (const u of world.units) {
        expect(u.drunkTicks).toBe(0);
        expect(u.drunkNags).toBe(0);
      }
    });
  });

  describe('voice routing', () => {
    const q = (text: string): string | undefined => clipForLine({ faction: 'moldova', unitKind: 'taran', kind: 'quirk', text });
    it('routes the drunk lines to existing clips', () => {
      expect(q(FACTION_QUIRK_LINES.drunk[0]!)).toBe('common/umbla-random.mp3');
      expect(q(FACTION_QUIRK_LINES.drunkRefuse[0]!)).toBe('common/suntem-razna.mp3');
      const sober = q(FACTION_QUIRK_LINES.drunkSober[0]!);
      expect(sober).toBeDefined();
      for (const tag of ['drunk', 'drunkRefuse', 'drunkSober'] as const) {
        for (const line of FACTION_QUIRK_LINES[tag]) {
          const clip = q(line);
          expect(existsSync(join(__dirname, '..', 'public', 'voices', clip!)), `${tag}: ${clip}`).toBe(true);
        }
      }
    });
  });
});
