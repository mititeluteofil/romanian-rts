import { describe, expect, it } from 'vitest';
import { GameMap, Terrain } from '../src/sim/map';
import { MAX_WAYPOINTS, SUB, World, type Unit, type WorldSnapshot } from '../src/sim/world';

function arena(w = 60, h = 30): World {
  const map = new GameMap(w, h);
  map.tiles.fill(Terrain.Grass);
  return new World({ seed: 1600, map, haraci: false, peaceful: false });
}
const tile = (u: Unit) => ({ tx: Math.floor(u.x / SUB), ty: Math.floor(u.y / SUB) });
function stepUntil(world: World, done: () => boolean, max = 2000): number {
  for (let i = 0; i < max; i++) {
    if (done()) return i;
    world.step();
    world.drainEvents();
  }
  throw new Error('condition not reached');
}
function near(u: Unit, tx: number, ty: number, r = 1): boolean {
  const t = tile(u);
  return Math.abs(t.tx - tx) <= r && Math.abs(t.ty - ty) <= r;
}

describe('shift-click waypoint queue', () => {
  it('an idle unit sets off at once, a marching one walks the route leg by leg', () => {
    const world = arena();
    const u = world.spawnUnit('ardeal', 5, 5, 'ostas');
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [u.id], tx: 20, ty: 5, queue: true });
    world.step();
    expect(u.order.type).toBe('move');
    expect(u.waypoints).toEqual([]);
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [u.id], tx: 20, ty: 20, queue: true });
    world.issue({ type: 'attackMove', faction: 'ardeal', unitIds: [u.id], tx: 40, ty: 20, queue: true });
    world.step();
    expect(u.waypoints).toEqual([20, 20, 0, 40, 20, 1]);

    stepUntil(world, () => near(u, 20, 5) && u.order.type !== 'move');
    stepUntil(world, () => u.order.type === 'move' && u.waypoints.length === 3);
    stepUntil(world, () => near(u, 20, 20) && u.waypoints.length === 0);
    expect(u.order.type).toBe('attackMove');
    stepUntil(world, () => u.order.type === 'idle');
    expect(near(u, 40, 20)).toBe(true);
  });

  it('a plain order replaces the queued route', () => {
    const world = arena();
    const u = world.spawnUnit('ardeal', 5, 5, 'ostas');
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [u.id], tx: 30, ty: 5 });
    world.step();
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [u.id], tx: 30, ty: 25, queue: true });
    world.step();
    expect(u.waypoints.length).toBe(3);
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [u.id], tx: 10, ty: 10 });
    world.step();
    expect(u.waypoints).toEqual([]);
    stepUntil(world, () => u.order.type === 'idle');
    run(world, 30);
    expect(near(u, 10, 10)).toBe(true);
  });

  it('resumes the route after a fight on an attack-move leg', () => {
    const world = arena();
    const u = world.spawnUnit('ardeal', 5, 15, 'ostas');
    const foe = world.spawnUnit('moldova', 15, 15, 'taran');
    world.issue({ type: 'attackMove', faction: 'ardeal', unitIds: [u.id], tx: 25, ty: 15, queue: true });
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [u.id], tx: 25, ty: 25, queue: true });
    world.step();
    stepUntil(world, () => u.order.type === 'attack');
    expect(u.waypoints).toEqual([25, 25, 0]);
    stepUntil(world, () => foe.hp <= 0);
    stepUntil(world, () => u.waypoints.length === 0 && u.order.type === 'move');
    stepUntil(world, () => u.order.type === 'idle');
    expect(near(u, 25, 25)).toBe(true);
  });

  it('caps the route and survives snapshots, legacy saves and the checksum', () => {
    const world = arena();
    const u = world.spawnUnit('ardeal', 5, 5, 'ostas');
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [u.id], tx: 50, ty: 5 });
    world.step();
    for (let i = 0; i < MAX_WAYPOINTS + 5; i++) {
      world.issue({ type: 'move', faction: 'ardeal', unitIds: [u.id], tx: 10 + i, ty: 20, queue: true });
    }
    world.step();
    expect(u.waypoints.length).toBe(MAX_WAYPOINTS * 3);

    const snap = JSON.parse(JSON.stringify(world.toSnapshot())) as WorldSnapshot;
    const copy = World.fromSnapshot(snap);
    expect(copy.getUnit(u.id)!.waypoints).toEqual(u.waypoints);
    expect(copy.checksum()).toBe(world.checksum());

    const before = world.checksum();
    u.waypoints.push(1, 1, 0);
    expect(world.checksum()).not.toBe(before);

    const legacy = JSON.parse(JSON.stringify(snap)) as { units: Array<Record<string, unknown>> };
    for (const unit of legacy.units) delete unit.waypoints;
    expect(World.fromSnapshot(legacy as unknown as WorldSnapshot).getUnit(u.id)!.waypoints).toEqual([]);
  });

  it('two identical command streams stay in lockstep', () => {
    const play = () => {
      const world = arena();
      const ids = [world.spawnUnit('ardeal', 5, 5, 'ostas').id, world.spawnUnit('ardeal', 6, 5, 'arcas').id];
      world.issue({ type: 'move', faction: 'ardeal', unitIds: ids, tx: 20, ty: 10, queue: true });
      world.issue({ type: 'attackMove', faction: 'ardeal', unitIds: ids, tx: 40, ty: 25, queue: true });
      world.issue({ type: 'move', faction: 'ardeal', unitIds: ids, tx: 10, ty: 25, queue: true });
      const sums: number[] = [];
      for (let i = 0; i < 600; i++) {
        world.step();
        world.drainEvents();
        if (i % 50 === 0) sums.push(world.checksum());
      }
      return sums;
    };
    expect(play()).toEqual(play());
  });
});

function run(world: World, n: number): void {
  for (let i = 0; i < n; i++) {
    world.step();
    world.drainEvents();
  }
}
