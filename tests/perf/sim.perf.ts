import { describe, expect, it } from 'vitest';
import { AI_THINK_EVERY, SkirmishAi } from '../../src/ai/skirmish';
import { FACTION_IDS, type FactionId } from '../../src/data/factions';
import { PLACES } from '../../src/data/romania';
import { LockstepSink, TURN_TICKS, type RelayClientMsg } from '../../src/net/lockstep';
import { computeElevationField, isoToTile, tileToIso } from '../../src/render/elevation';
import { encodeExploredRle } from '../../src/sim/fog';
import { generateRomania, placeTile } from '../../src/sim/map';
import { findPath, nearestPassable } from '../../src/sim/pathfinding';
import { SUB, World, type Command } from '../../src/sim/world';

interface TimingStats {
  readonly samples: number;
  readonly totalMs: number;
  readonly meanMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}

function summarize(durations: readonly number[]): TimingStats {
  if (durations.length === 0) {
    return { samples: 0, totalMs: 0, meanMs: 0, p95Ms: 0, maxMs: 0 };
  }
  const sorted = [...durations].sort((a, b) => a - b);
  const totalMs = sorted.reduce((acc, v) => acc + v, 0);
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return {
    samples: sorted.length,
    totalMs,
    meanMs: totalMs / sorted.length,
    p95Ms: sorted[p95Idx] ?? 0,
    maxMs: sorted[sorted.length - 1] ?? 0,
  };
}

function fmt(stats: TimingStats): string {
  return `n=${stats.samples} mean=${stats.meanMs.toFixed(3)}ms p95=${stats.p95Ms.toFixed(3)}ms max=${stats.maxMs.toFixed(3)}ms total=${stats.totalMs.toFixed(1)}ms`;
}

describe('deterministic simulation & lockstep performance budgets', () => {
  it('runs a 2,000-tick 4-AI Romania skirmish within tick CPU budget and deterministically', () => {
    const runMatch = () => {
      const world = new World({ seed: 1600 });
      const ais = FACTION_IDS.map((f) => new SkirmishAi(f));
      const tickDurations: number[] = [];

      // Warm up JIT for 100 ticks before recording tick timings.
      for (let i = 0; i < 100; i++) {
        world.step();
        if (world.tick % AI_THINK_EVERY === 0) for (const ai of ais) ai.think(world);
      }

      for (let i = 0; i < 2000 && world.winner === null; i++) {
        const t0 = performance.now();
        world.step();
        if (world.tick % AI_THINK_EVERY === 0) for (const ai of ais) ai.think(world);
        tickDurations.push(performance.now() - t0);
      }

      return {
        checksum: world.checksum(),
        tick: world.tick,
        units: world.units.length,
        buildings: world.buildings.length,
        stats: summarize(tickDurations),
      };
    };

    const run1 = runMatch();
    const run2 = runMatch();

    console.info(
      `[perf:sim] 4-AI 2000-tick skirmish: ${fmt(run1.stats)} | units=${run1.units} buildings=${run1.buildings} checksum=${run1.checksum}`,
    );

    // Determinism invariant: two fresh runs produce identical checksums and counts.
    expect(run2.checksum).toBe(run1.checksum);
    expect(run2.units).toBe(run1.units);
    expect(run2.buildings).toBe(run1.buildings);
    // Sanity: AI actually grew economy & units (not stalled).
    expect(run1.units).toBeGreaterThanOrEqual(20);
    expect(run1.buildings).toBeGreaterThanOrEqual(8);

    // Generous regression budget (10 Hz sim = 100ms/tick; even 4x speed is 25ms/tick).
    expect(run1.stats.meanMs).toBeLessThan(4.0);
    expect(run1.stats.p95Ms).toBeLessThan(15.0);
  });

  it('handles 200-unit crowded combat + cross-map pathfinding within budget and without NaN/OOB', () => {
    const world = new World({ seed: 1600, haraci: false });
    const center = placeTile(PLACES.albaIulia);
    const east = placeTile(PLACES.bucuresti);

    const ardealIds: number[] = [];
    const moldovaIds: number[] = [];

    for (let i = 0; i < 100; i++) {
      const dx = (i % 10) - 5;
      const dy = Math.floor(i / 10) - 5;
      const idxA = nearestPassable(world.map, center.x + dx, center.y + dy);
      const idxM = nearestPassable(world.map, center.x + 12 + dx, center.y + dy);
      expect(idxA).toBeGreaterThanOrEqual(0);
      expect(idxM).toBeGreaterThanOrEqual(0);
      ardealIds.push(world.spawnUnit('ardeal', idxA % world.map.width, Math.floor(idxA / world.map.width), 'ostas').id);
      moldovaIds.push(world.spawnUnit('moldova', idxM % world.map.width, Math.floor(idxM / world.map.width), 'ostas').id);
    }

    // Issue simultaneous crowd movement orders into the same clash zone.
    world.issue({ type: 'move', faction: 'ardeal', unitIds: ardealIds, tx: center.x + 6, ty: center.y });
    world.issue({ type: 'move', faction: 'moldova', unitIds: moldovaIds, tx: center.x + 6, ty: center.y });

    const tickDurations: number[] = [];
    for (let i = 0; i < 300; i++) {
      const t0 = performance.now();
      world.step();
      tickDurations.push(performance.now() - t0);
    }

    // Cross-map A* pathfinding batch from Alba Iulia (adjacent to court) to every other town.
    const startIdx = nearestPassable(world.map, center.x, center.y);
    const startX = startIdx % world.map.width;
    const startY = Math.floor(startIdx / world.map.width);
    const pfStart = performance.now();
    let pathsFound = 0;
    for (const place of Object.values(PLACES)) {
      const dest = placeTile(place);
      if (dest.x === center.x && dest.y === center.y) continue;
      const destIdx = nearestPassable(world.map, dest.x, dest.y);
      const path = findPath(
        world.map,
        startX,
        startY,
        destIdx % world.map.width,
        Math.floor(destIdx / world.map.width),
      );
      expect(path.length, place.name).toBeGreaterThan(0);
      pathsFound++;
    }
    const eastIdx = nearestPassable(world.map, east.x, east.y);
    const pfLong = findPath(
      world.map,
      startX,
      startY,
      eastIdx % world.map.width,
      Math.floor(eastIdx / world.map.width),
    );
    expect(pfLong.length).toBeGreaterThan(10);
    const pfTotalMs = performance.now() - pfStart;

    const stats = summarize(tickDurations);
    console.info(
      `[perf:sim] 200-unit clash (300 ticks): ${fmt(stats)} | surviving=${world.units.length} | all-towns A* (${pathsFound} paths)=${pfTotalMs.toFixed(1)}ms`,
    );

    // Coordinate safety invariant: every surviving unit stays finite and inside map bounds.
    const maxX = world.map.width * SUB;
    const maxY = world.map.height * SUB;
    for (const u of world.units) {
      expect(Number.isFinite(u.x)).toBe(true);
      expect(Number.isFinite(u.y)).toBe(true);
      expect(u.x).toBeGreaterThanOrEqual(0);
      expect(u.y).toBeGreaterThanOrEqual(0);
      expect(u.x).toBeLessThanOrEqual(maxX);
      expect(u.y).toBeLessThanOrEqual(maxY);
    }

    expect(stats.meanMs).toBeLessThan(10.0);
    expect(stats.p95Ms).toBeLessThan(30.0);
    expect(pfTotalMs).toBeLessThan(250.0);
  });

  it('keeps 2-player LockstepSink peers bit-identical across 600 ticks (200 relay turns) within turn budget', () => {
    const humanFactions: readonly FactionId[] = ['ardeal', 'moldova'];
    const aiFactions = FACTION_IDS.filter((f) => !humanFactions.includes(f));

    const worldA = new World({ seed: 1600 });
    const worldB = new World({ seed: 1600 });
    const aisA = aiFactions.map((f) => new SkirmishAi(f));
    const aisB = aiFactions.map((f) => new SkirmishAi(f));

    // In-memory deterministic relay matching worker/index.ts `MatchRoom.flush()` semantics.
    const pending = new Map<number, Map<string, { cmds: readonly Command[]; hash?: number }>>();
    const deliverTurn = (turn: number) => {
      const bucket = pending.get(turn);
      if (!bucket || bucket.size < 2) return;
      const ordered = [...bucket.keys()].sort();
      const merged: Command[] = [];
      let refHash: number | undefined;
      let desync = false;
      for (const p of ordered) {
        const sub = bucket.get(p)!;
        merged.push(...sub.cmds);
        if (sub.hash !== undefined) {
          if (refHash === undefined) refHash = sub.hash;
          else if (refHash !== sub.hash) desync = true;
        }
      }
      pending.delete(turn);
      const packet = { type: 'turn' as const, turn, cmds: merged, desync };
      sinkA.receive(packet);
      sinkB.receive(packet);
    };

    const submit = (player: string) => (msg: RelayClientMsg) => {
      if (msg.type !== 'turn') return;
      let bucket = pending.get(msg.turn);
      if (!bucket) {
        bucket = new Map();
        pending.set(msg.turn, bucket);
      }
      bucket.set(player, { cmds: msg.cmds, hash: msg.hash });
      deliverTurn(msg.turn);
    };

    const sinkA = new LockstepSink(submit('HostA'));
    const sinkB = new LockstepSink(submit('GuestB'));

    const courtA = worldA.courtOf('ardeal')!;
    const courtB = worldB.courtOf('moldova')!;
    const ardealPeasants = worldA.units.filter((u) => u.faction === 'ardeal').map((u) => u.id);
    const moldovaPeasants = worldB.units.filter((u) => u.faction === 'moldova').map((u) => u.id);

    const turnDurations: number[] = [];
    let hashChecks = 0;

    for (let turn = 0; turn < 200; turn++) {
      // Inject deterministic player actions across turns.
      if (turn === 1) {
        sinkA.send({ type: 'train', faction: 'ardeal', buildingId: courtA.id, kind: 'taran' });
        sinkB.send({ type: 'train', faction: 'moldova', buildingId: courtB.id, kind: 'taran' });
      }
      if (turn === 10) {
        sinkA.send({ type: 'move', faction: 'ardeal', unitIds: ardealPeasants, tx: courtA.tx + 3, ty: courtA.ty + 2 });
        sinkB.send({ type: 'move', faction: 'moldova', unitIds: moldovaPeasants, tx: courtB.tx - 3, ty: courtB.ty + 2 });
      }
      if (turn === 40) {
        sinkA.send({ type: 'train', faction: 'ardeal', buildingId: courtA.id, kind: 'taran' });
      }

      const t0 = performance.now();
      for (let sub = 0; sub < TURN_TICKS; sub++) {
        // Both peers submit & consume the merged turn at turn boundaries.
        const readyA = sinkA.beforeStep(worldA);
        const readyB = sinkB.beforeStep(worldB);
        // If peer A submitted first, re-check once peer B's submission triggered relay flush.
        const finalA = readyA || sinkA.beforeStep(worldA);
        const finalB = readyB || sinkB.beforeStep(worldB);
        expect(finalA).toBe(true);
        expect(finalB).toBe(true);

        worldA.step();
        worldB.step();
        if (worldA.tick % AI_THINK_EVERY === 0) {
          for (const ai of aisA) ai.think(worldA);
          for (const ai of aisB) ai.think(worldB);
        }
        sinkA.afterStep();
        sinkB.afterStep();

        if (worldA.tick % 50 === 0) {
          expect(worldA.checksum()).toBe(worldB.checksum());
          hashChecks++;
        }
      }
      turnDurations.push(performance.now() - t0);
    }

    const stats = summarize(turnDurations);
    console.info(
      `[perf:lockstep] 2-peer 200 turns (600 ticks): ${fmt(stats)} | hashChecks=${hashChecks} desynced=${sinkA.desynced || sinkB.desynced} checksum=${worldA.checksum()}`,
    );

    expect(hashChecks).toBe(12);
    expect(sinkA.desynced).toBe(false);
    expect(sinkB.desynced).toBe(false);
    expect(worldA.checksum()).toBe(worldB.checksum());
    expect(worldA.units.length).toBe(worldB.units.length);
    expect(worldA.buildings.length).toBe(worldB.buildings.length);
    expect(worldA.stock).toEqual(worldB.stock);

    // Both worlds + lockstep turn overhead combined should stay well under 15ms/turn.
    expect(stats.meanMs).toBeLessThan(15.0);
    expect(stats.p95Ms).toBeLessThan(40.0);
  });

  it('computes isometric elevation & 10,000 iso projection round-trips within budget', () => {
    const map = generateRomania(1600, 1);

    const tElev0 = performance.now();
    const elev = computeElevationField(map);
    const elevMs = performance.now() - tElev0;

    const tProj0 = performance.now();
    let maxPassableErr = 0;
    let sumPassableErr = 0;
    let passableSamples = 0;
    let nonFiniteCount = 0;
    for (let i = 0; i < 10_000; i++) {
      const tx = 10 + ((i * 37) % (map.width - 20)) + 0.35;
      const ty = 10 + ((i * 53) % (map.height - 20)) + 0.65;
      const iso = tileToIso(tx, ty, elev);
      const back = isoToTile(iso.x, iso.y, elev);
      if (!Number.isFinite(back.tx) || !Number.isFinite(back.ty)) nonFiniteCount++;
      if (map.isPassable(Math.floor(tx), Math.floor(ty))) {
        const err = Math.max(Math.abs(back.tx - tx), Math.abs(back.ty - ty));
        sumPassableErr += err;
        if (err > maxPassableErr) maxPassableErr = err;
        passableSamples++;
      }
    }
    const projMs = performance.now() - tProj0;
    const meanPassableErr = sumPassableErr / passableSamples;

    console.info(
      `[perf:iso] elevation=${elevMs.toFixed(1)}ms | 10k tileToIso<->isoToTile=${projMs.toFixed(1)}ms | passable=${passableSamples} meanErr=${meanPassableErr.toFixed(4)} maxErr=${maxPassableErr.toFixed(4)} tiles`,
    );

    expect(nonFiniteCount).toBe(0);
    expect(passableSamples).toBeGreaterThan(1000);
    expect(meanPassableErr).toBeLessThan(0.05);
    expect(maxPassableErr).toBeLessThan(0.5);
    expect(elevMs).toBeLessThan(100.0);
    expect(projMs).toBeLessThan(100.0);
  });

  it('generates 432x312 map and runs cross-map A* batch within budget', () => {
    const tMap0 = performance.now();
    const map = generateRomania(1600, 3);
    const mapMs = performance.now() - tMap0;
    expect(map.width).toBe(432);
    expect(map.height).toBe(312);

    const origin = placeTile(PLACES.albaIulia, 3);
    const startIdx = nearestPassable(map, origin.x, origin.y);
    const sx = startIdx % map.width;
    const sy = Math.floor(startIdx / map.width);

    // Warm up reusable scratch buffers once, then measure all-towns cross-map A*.
    const warmDest = placeTile(PLACES.bucuresti, 3);
    const warmIdx = nearestPassable(map, warmDest.x, warmDest.y);
    findPath(map, sx, sy, warmIdx % map.width, Math.floor(warmIdx / map.width));

    const tPf0 = performance.now();
    let pathsFound = 0;
    for (const place of Object.values(PLACES)) {
      const dest = placeTile(place, 3);
      if (dest.x === origin.x && dest.y === origin.y) continue;
      const destIdx = nearestPassable(map, dest.x, dest.y);
      const path = findPath(map, sx, sy, destIdx % map.width, Math.floor(destIdx / map.width));
      expect(path.length, place.name).toBeGreaterThan(0);
      pathsFound++;
    }
    const pfMs = performance.now() - tPf0;

    console.info(`[perf:bigmap] 432x312 generate=${mapMs.toFixed(1)}ms | all-towns A* (${pathsFound} paths)=${pfMs.toFixed(1)}ms`);

    expect(pathsFound).toBe(8);
    expect(mapMs).toBeLessThan(500.0);
    expect(pfMs).toBeLessThan(250.0);
  });

  it('recomputes FogOfWar and encodes explored RLE on 432x312 map within 5ms budget', () => {
    const world = new World({ seed: 1600, mapScale: 3, includeOltenia: true });
    expect(world.map.width).toBe(432);
    expect(world.map.height).toBe(312);

    // Add realistic mid-game units & towers across all 5 factions
    for (const f of FACTION_IDS) {
      const court = world.courtOf(f)!;
      for (let k = 0; k < 12; k++) {
        const spot = nearestPassable(world.map, court.tx + (k - 6) * 3, court.ty + ((k % 4) - 2) * 3);
        if (spot !== -1) {
          const sx = spot % world.map.width;
          world.spawnUnit(f, sx, (spot - sx) / world.map.width, k % 3 === 0 ? 'iscoada' : k % 3 === 1 ? 'calaras' : 'arcas');
        }
      }
    }

    const hasTech = (f: FactionId) => world.hasTech(f, 'tinta_sticla');
    // Warm up JIT once
    world.fog.recompute(world.units, world.buildings, hasTech);
    encodeExploredRle(world.fog.cells);

    const durations: number[] = [];
    let lastRleLen = 0;
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      world.fog.recompute(world.units, world.buildings, hasTech);
      lastRleLen = encodeExploredRle(world.fog.cells).length;
      durations.push(performance.now() - t0);
    }

    const stats = summarize(durations);
    console.info(`[perf:fog] 432x312 recompute+RLE (rle=${lastRleLen}): ${fmt(stats)}`);
    expect(lastRleLen).toBeGreaterThan(2);
    expect(stats.meanMs).toBeLessThan(5.0);
    expect(stats.p95Ms).toBeLessThan(5.0);
  });
});
