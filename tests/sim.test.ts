import { describe, expect, it } from 'vitest';
import { clipForLine, shouldPlayVoice, SoundEngine, type VoiceLineContext } from '../src/audio/sound';
import {
  BUILD_MENU,
  BUILDING_CATEGORIES,
  BUILDINGS,
  buildingsInCategory,
  TECH_IDS,
  TECHS,
  visibleBuildCategories,
  type TechId,
} from '../src/data/buildings';
import {
  buildingMultiplierPercent,
  counterMultiplierPercent,
  MILITARY_CLASS_PROFILE,
  MILITARY_QUIRK_LINES,
  militaryBuildingName,
  militaryUnitSpeech,
  projectileStyleFor,
  unitDisplayName,
  unitEraTier,
  type MilitaryQuirkTag,
} from '../src/data/military';
import {
  isMonumentKind,
  MONUMENTS,
  monumentDisplayName,
  monumentEraIndex,
  monumentProfile,
} from '../src/data/monuments';
import {
  BLESSING_COOLDOWN_TICKS,
  BLESSING_COST,
  BLESSING_PAUSE_TICKS,
  CHURCH_FAITH_WEIGHTS,
  CHURCHES,
  churchNameForEra,
  FAITH_CHURCH_LOSS,
  FAITH_VICTORY_GOAL,
  FAITH_VICTORY_TICKS,
  VEDENIE_COOLDOWN_TICKS,
  VEDENIE_COST,
  VEDENIE_DURATION_TICKS,
} from '../src/data/churches';
import {
  clearSave,
  DEFAULT_NICKNAME,
  formatSaveSummary,
  loadGame,
  loadNickname,
  sanitizeNickname,
  saveGame,
  saveNickname,
} from '../src/save';
import { PLACES, Region } from '../src/data/romania';
import {
  buildingSightRadius,
  decodeExploredRle,
  diskOffsets,
  encodeExploredRle,
  exploredChecksum,
  FogOfWar,
  unitSightRadius,
} from '../src/sim/fog';
import { GameMap, generateRomania, latToY, lonToX, placeTile, Terrain, WOOD_PER_FOREST } from '../src/sim/map';
import { findPath, nearestPassable, nearestTile } from '../src/sim/pathfinding';
import { AI_THINK_EVERY, SkirmishAi } from '../src/ai/skirmish';
import { ERAS, LAST_ERA } from '../src/data/eras';
import {
  ALL_FACTION_IDS,
  FACTION_IDS,
  FACTIONS,
  isFighter,
  isRival,
  PLAYABLE_FACTION_IDS,
  PREOT,
  PRIEST_LINES,
  PRIEST_SPECIAL_LINES,
  RAIDERS,
  type UnitKind,
} from '../src/data/factions';
import { LockstepSink, TURN_TICKS, type RelayClientMsg } from '../src/net/lockstep';
import {
  BRIBE_PRUNE,
  CAPITAL_TAX,
  DISTILL_TICKS,
  FUNDS_AMOUNT,
  FUNDS_EVERY,
  HARACI_DEADLINE,
  HARACI_EVERY,
  SUB,
  SUMMER_EVERY,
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

function tileAt(lon: number, lat: number): { x: number; y: number } {
  return { x: Math.floor(lonToX(lon)), y: Math.floor(latToY(lat)) };
}

function run(world: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) world.step();
}

describe('the map of Romania', () => {
  const map = generateRomania(1600);

  it('is identical every time for the same seed', () => {
    expect([...generateRomania(1600).tiles]).toEqual([...map.tiles]);
  });

  it('puts the towns in the right principalities', () => {
    const region = (p: { at: readonly [number, number] }) => {
      const t = tileAt(p.at[0], p.at[1]);
      return map.regionAt(t.x, t.y);
    };
    expect(region(PLACES.albaIulia)).toBe(Region.Ardeal);
    expect(region(PLACES.cluj)).toBe(Region.Ardeal);
    expect(region(PLACES.timisoara)).toBe(Region.Ardeal);
    expect(region(PLACES.iasi)).toBe(Region.Moldova);
    expect(region(PLACES.suceava)).toBe(Region.Moldova);
    expect(region(PLACES.targoviste)).toBe(Region.TaraRomaneasca);
    expect(region(PLACES.bucuresti)).toBe(Region.TaraRomaneasca);
    expect(region(PLACES.craiova)).toBe(Region.TaraRomaneasca);
    expect(region(PLACES.constanta)).toBe(Region.Dobrogea);
  });

  it('has the neighbours, the sea and the Carpathians where they belong', () => {
    const terrain = (lon: number, lat: number) => {
      const t = tileAt(lon, lat);
      return map.terrainAt(t.x, t.y);
    };
    expect(terrain(28.86, 47.0)).toBe(Terrain.Abroad); // Chișinău
    expect(terrain(20.5, 47.3)).toBe(Terrain.Abroad); // Hungary
    expect(terrain(25.6, 43.4)).toBe(Terrain.Abroad); // Bulgaria
    expect(terrain(29.6, 44.0)).toBe(Terrain.Water); // Black Sea
    expect(terrain(24.74, 45.6)).toBe(Terrain.Mountain); // Făgăraș
    expect(terrain(25.6, 46.8)).toBe(Terrain.Mountain); // Eastern Carpathians
    expect(terrain(26.1, 44.43)).not.toBe(Terrain.Mountain); // București, on the plain
  });

  it('lets a peasant walk from Alba Iulia to every other town', () => {
    const from = placeTile(PLACES.albaIulia);
    for (const place of Object.values(PLACES)) {
      const to = placeTile(place);
      if (to.x === from.x && to.y === from.y) continue;
      expect(map.isPassable(to.x, to.y), place.name).toBe(true);
      const path = findPath(map, from.x, from.y, to.x, to.y);
      expect(path[path.length - 1], place.name).toBe(map.index(to.x, to.y));
    }
  });

  it('has no way out of the country', () => {
    const from = placeTile(PLACES.albaIulia);
    const abroad = tileAt(20.5, 47.3);
    const path = findPath(map, from.x, from.y, abroad.x, abroad.y);
    for (const i of path) expect(map.tiles[i]).not.toBe(Terrain.Abroad);
  });
});

describe('pathfinding', () => {
  it('walks around a wall and never steps on impassable tiles', () => {
    const map = mapFromRows(['.......', '.####..', '....#..', '....#..', '.......']);
    const path = findPath(map, 1, 2, 5, 2);
    expect(path.length).toBeGreaterThan(4);
    expect(path[path.length - 1]).toBe(map.index(5, 2));
    for (const idx of path) {
      const x = idx % map.width;
      expect(map.isPassable(x, (idx - x) / map.width)).toBe(true);
    }
  });

  it('does not cut diagonally between two obstacles', () => {
    const map = mapFromRows(['.#.', '#..', '...']);
    expect(findPath(map, 0, 0, 2, 2)).toEqual([]);
  });

  it('stops at the closest reachable tile when the goal is cut off', () => {
    const map = mapFromRows(['...~.', '...~.', '...~.']);
    const path = findPath(map, 0, 1, 4, 1);
    expect(path[path.length - 1]).toBe(map.index(2, 1));
  });

  it('prefers open ground over forest', () => {
    const map = mapFromRows(['.....', '.fff.', '.....']);
    const path = findPath(map, 0, 1, 4, 1);
    for (const idx of path.slice(0, -1)) {
      const x = idx % map.width;
      expect(map.terrainAt(x, (idx - x) / map.width)).toBe(Terrain.Grass);
    }
  });

  it('finds distinct nearby tiles for a group', () => {
    const map = mapFromRows(['.....', '..#..', '.....']);
    const taken = new Set<number>();
    for (let i = 0; i < 4; i++) {
      const idx = nearestPassable(map, 2, 1, taken);
      expect(idx).not.toBe(-1);
      expect(idx).not.toBe(map.index(2, 1));
      expect(taken.has(idx)).toBe(false);
      taken.add(idx);
    }
  });

  it('walks around buildings', () => {
    const map = mapFromRows(['.....', '.....', '.....']);
    map.blocked[map.index(2, 0)] = 1;
    map.blocked[map.index(2, 1)] = 1;
    const path = findPath(map, 0, 0, 4, 0);
    expect(path).not.toContain(map.index(2, 0));
    expect(path).not.toContain(map.index(2, 1));
    expect(path[path.length - 1]).toBe(map.index(4, 0));
  });
});

/** A small meadow with a court, a wood and three peasants. */
function village(): { world: World; ids: number[] } {
  const map = mapFromRows([
    '..............ff',
    '..............ff',
    '..............ff',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
  ]);
  const world = new World({ seed: 1, map });
  world.placeBuilding('curte', 'ardeal', 1, 1, true);
  const ids = [
    world.spawnUnit('ardeal', 5, 2).id,
    world.spawnUnit('ardeal', 5, 3).id,
    world.spawnUnit('ardeal', 5, 4).id,
  ];
  return { world, ids };
}

describe('economy', () => {
  it('starts with a court and three peasants in each of the four capitals', () => {
    const world = new World({ seed: 1600 });
    const alba = placeTile(PLACES.albaIulia);
    const towns = { ardeal: PLACES.albaIulia, moldova: PLACES.iasi, tara: PLACES.targoviste, dobrogea: PLACES.constanta };
    for (const faction of FACTION_IDS) {
      const town = placeTile(towns[faction as keyof typeof towns]);
      const court = world.courtOf(faction)!;
      expect(Math.abs(court.tx - town.x) + Math.abs(court.ty - town.y), faction).toBeLessThan(6);
      expect(world.unitCount(faction), faction).toBe(3);
    }
    expect(world.alive()).toEqual([...FACTION_IDS]);
    expect(world.unitCount(RAIDERS)).toBe(0);
    for (const u of world.units) expect(world.map.isPassable(Math.floor(u.x / SUB), Math.floor(u.y / SUB))).toBe(true);
    expect(nearestTile(world.map, alba.x, alba.y, (i) => world.map.wood[i]! > 0, 12)).not.toBe(-1);
  });

  it('moves a unit to the tile it was sent to', () => {
    const { world, ids } = village();
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [ids[0]!], tx: 9, ty: 8 });
    run(world, 200);
    const unit = world.getUnit(ids[0]!)!;
    expect(unit.x).toBe(9 * SUB + SUB / 2);
    expect(unit.y).toBe(8 * SUB + SUB / 2);
    expect(unit.order.type).toBe('idle');
  });

  it('ignores commands for units of another faction', () => {
    const { world, ids } = village();
    world.issue({ type: 'move', faction: 'moldova', unitIds: ids, tx: 9, ty: 8 });
    run(world, 50);
    expect(world.getUnit(ids[0]!)!.x).toBe(5 * SUB + SUB / 2);
  });

  it('chops wood, brings it to the court and clears the forest', () => {
    const { world, ids } = village();
    const before = world.stock.ardeal.lemn;
    world.issue({ type: 'act', faction: 'ardeal', unitIds: ids, tx: 14, ty: 1 });
    run(world, 3000);
    // 6 forest tiles × 20 wood, all of it delivered.
    expect(world.stock.ardeal.lemn).toBe(before + 120);
    expect([...world.map.tiles].filter((t) => t === Terrain.Forest)).toHaveLength(0);
    expect(world.drainEvents().filter((e) => e.type === 'tile')).toHaveLength(6);
    for (const id of ids) expect(world.getUnit(id)!.order.type).toBe('idle');
  });

  it('builds an orchard slowly, then picks plums in it', () => {
    const { world, ids } = village();
    const lemn = world.stock.ardeal.lemn;
    const prune = world.stock.ardeal.prune;
    world.issue({ type: 'build', faction: 'ardeal', unitIds: [ids[0]!], kind: 'livada', tx: 7, ty: 6 });
    world.step();
    const orchard = world.buildingAt(7, 6)!;
    expect(orchard.done).toBe(false);
    expect(world.stock.ardeal.lemn).toBe(lemn - BUILDINGS.livada.costLemn);
    // Ardeal needs 30% more builder-ticks than the base 60.
    expect(orchard.buildLeft).toBe(78);
    run(world, 150);
    expect(orchard.done).toBe(true);
    run(world, 400);
    expect(world.stock.ardeal.prune).toBeGreaterThan(prune);
    expect(world.orchardWorkers(orchard.id)).toBe(1);
  });

  it('sends builders back to what they were doing', () => {
    const { world, ids } = village();
    world.stock.ardeal.lemn = 100;
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [ids[0]!], tx: 14, ty: 1 });
    run(world, 20);
    world.issue({ type: 'build', faction: 'ardeal', unitIds: [ids[0]!], kind: 'cazan', tx: 7, ty: 6 });
    run(world, 400);
    expect(world.buildingAt(7, 6)?.done).toBe(true);
    const order = world.getUnit(ids[0]!)!.order;
    expect(order.type).toBe('gather');
    expect(order.type === 'gather' && order.resource).toBe('lemn');
  });

  it('refuses to build on forest, on another building, or without wood', () => {
    const { world, ids } = village();
    expect(world.canPlace('livada', 14, 0)).toBe(false);
    expect(world.canPlace('livada', 2, 2)).toBe(false);
    expect(world.canPlace('livada', 15, 9)).toBe(false);
    world.stock.ardeal.lemn = 10;
    world.issue({ type: 'build', faction: 'ardeal', unitIds: ids, kind: 'cazan', tx: 7, ty: 6 });
    world.step();
    expect(world.buildingAt(7, 6)).toBeUndefined();
    expect(world.stock.ardeal.lemn).toBe(10);
  });

  it('lets only three peasants pick in one orchard', () => {
    const { world, ids } = village();
    const fourth = world.spawnUnit('ardeal', 6, 4).id;
    const orchard = world.placeBuilding('livada', 'ardeal', 7, 6, true);
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [...ids, fourth], tx: 7, ty: 6 });
    world.step();
    expect(world.orchardWorkers(orchard.id)).toBe(3);
    expect(world.drainEvents().filter((e) => e.type === 'full')).toHaveLength(1);
  });

  it('trains a peasant for plums', () => {
    const { world } = village();
    const court = world.buildings[0]!;
    world.issue({ type: 'train', faction: 'ardeal', buildingId: court.id });
    world.step();
    expect(world.stock.ardeal.prune).toBe(8); // #4d: 30 - 22 Gospodar
    run(world, 100);
    expect(world.unitCount('ardeal')).toBe(4);
    world.stock.ardeal.prune = 0;
    world.issue({ type: 'train', faction: 'ardeal', buildingId: court.id });
    run(world, 100);
    expect(world.unitCount('ardeal')).toBe(4);
  });

  it('turns plums and wood into pălincă until one of them runs out', () => {
    const { world } = village();
    world.placeBuilding('cazan', 'ardeal', 8, 6, true);
    world.stock.ardeal.prune = 50;
    world.stock.ardeal.lemn = 4;
    run(world, (DISTILL_TICKS + 1) * 10);
    expect(world.stock.ardeal.palinca).toBe(4);
    expect(world.stock.ardeal.prune).toBe(30);
    expect(world.stock.ardeal.lemn).toBe(0);
  });

  it('a round of pălincă stops work, then speeds it up', () => {
    const timeToFirstLoad = (treat: boolean) => {
      const { world, ids } = village();
      world.stock.ardeal.palinca = 3;
      const before = world.stock.ardeal.lemn;
      if (treat) world.issue({ type: 'ability', faction: 'ardeal' });
      world.issue({ type: 'act', faction: 'ardeal', unitIds: [ids[0]!], tx: 14, ty: 1 });
      world.step();
      if (treat) {
        expect(world.stock.ardeal.palinca).toBe(0);
        expect(world.getUnit(ids[0]!)!.drink).toBeGreaterThan(0);
      }
      let ticks = 1;
      while (world.stock.ardeal.lemn === before && ticks < 2000) {
        world.step();
        ticks++;
      }
      return ticks;
    };
    const sober = timeToFirstLoad(false);
    const treated = timeToFirstLoad(true);
    // 30 ticks lost to drinking, some of them won back by chopping faster.
    expect(treated).toBeGreaterThan(sober);
    expect(treated).toBeLessThan(sober + 30);
  });

  it('is deterministic: same seed and commands give the same checksums', () => {
    const play = () => {
      const world = new World({ seed: 1600 });
      const ids = world.units.filter((u) => u.faction === 'ardeal').map((u) => u.id);
      const alba = placeTile(PLACES.albaIulia);
      const forest = nearestTile(world.map, alba.x, alba.y, (i) => world.map.wood[i]! > 0, 12);
      const fx = forest % world.map.width;
      const fy = (forest - fx) / world.map.width;
      const spot = nearestTile(world.map, alba.x + 4, alba.y + 4, (_i, x, y) => world.canPlace('livada', x, y), 10);
      const ox = spot % world.map.width;
      const oy = (spot - ox) / world.map.width;
      const sums: number[] = [];
      for (let i = 0; i < 1500; i++) {
        if (i === 3) world.issue({ type: 'act', faction: 'ardeal', unitIds: ids.slice(1), tx: fx, ty: fy });
        if (i === 5) {
          world.issue({ type: 'build', faction: 'ardeal', unitIds: [ids[0]!], kind: 'livada', tx: ox, ty: oy });
        }
        if (i === 600) world.issue({ type: 'train', faction: 'ardeal', buildingId: world.buildings[0]!.id });
        if (i === 700) {
          world.issue({ type: 'move', faction: 'ardeal', unitIds: ids.slice(2), tx: alba.x - 6, ty: alba.y + 5 });
        }
        world.step();
        sums.push(world.checksum());
      }
      return { sums, lemn: world.stock.ardeal.lemn, prune: world.stock.ardeal.prune };
    };
    const a = play();
    const b = play();
    expect(a.sums).toEqual(b.sums);
    expect(a.lemn).toBeGreaterThan(20);
    expect(a.prune).toBeGreaterThan(15);
  });
});

/** An open field with one court per side, far enough apart not to notice each other. */
function battlefield(): World {
  const map = mapFromRows(Array.from({ length: 16 }, () => '.'.repeat(40)));
  const world = new World({ seed: 1, map });
  world.placeBuilding('curte', 'ardeal', 1, 6, true);
  world.placeBuilding('curte', 'moldova', 36, 6, true);
  return world;
}

describe('combat', () => {
  it('trains soldiers at the army camp, for plums and wood', () => {
    const world = battlefield();
    const camp = world.placeBuilding('tabara', 'ardeal', 6, 6, true);
    world.stock.ardeal.prune = 25;
    world.stock.ardeal.lemn = 10;
    world.issue({ type: 'train', faction: 'ardeal', buildingId: camp.id });
    run(world, 130);
    expect(world.unitCount('ardeal', 'ostas')).toBe(1);
    expect(world.stock.ardeal.prune).toBe(0);
    expect(world.stock.ardeal.lemn).toBe(0);
    world.issue({ type: 'train', faction: 'ardeal', buildingId: camp.id });
    run(world, 130);
    expect(world.unitCount('ardeal', 'ostas')).toBe(1);
  });

  it('a plăieș beats a răzeș one on one, but not two', () => {
    const duel = (razesi: number) => {
      const world = battlefield();
      world.spawnUnit('ardeal', 18, 8, 'ostas');
      for (let i = 0; i < razesi; i++) world.spawnUnit('moldova', 21, 7 + i, 'ostas');
      run(world, 600);
      return { ardeal: world.unitCount('ardeal'), moldova: world.unitCount('moldova') };
    };
    expect(duel(1)).toEqual({ ardeal: 1, moldova: 0 });
    expect(duel(2).ardeal).toBe(0);
  });

  it('idle soldiers notice enemies nearby, peasants and far-away soldiers do not', () => {
    const world = battlefield();
    const guard = world.spawnUnit('ardeal', 18, 8, 'ostas');
    const peasant = world.spawnUnit('ardeal', 18, 9);
    const farGuard = world.spawnUnit('ardeal', 8, 2, 'ostas');
    const victim = world.spawnUnit('moldova', 21, 8);
    run(world, 10);
    expect(guard.order.type).toBe('attack');
    expect(peasant.order.type).toBe('idle');
    expect(farGuard.order.type).toBe('idle');
    run(world, 200);
    expect(world.getUnit(victim.id)).toBeUndefined();
    expect(world.drainEvents().some((e) => e.type === 'died' && e.unitId === victim.id)).toBe(true);
    expect(guard.order.type).toBe('idle');
  });

  it('a soldier told to walk away does not stop to fight', () => {
    const world = battlefield();
    const runner = world.spawnUnit('ardeal', 18, 8, 'ostas');
    world.spawnUnit('moldova', 20, 8);
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [runner.id], tx: 10, ty: 8 });
    run(world, 30);
    expect(runner.order.type).toBe('move');
  });

  it('tearing down the court wins the game and frees the ground', () => {
    const world = battlefield();
    const ids = [0, 1, 2, 3].map((i) => world.spawnUnit('ardeal', 33, 5 + i, 'ostas').id);
    const court = world.courtOf('moldova')!;
    expect(world.describeTarget('ardeal', 37, 7)).toBe('attack');
    world.issue({ type: 'act', faction: 'ardeal', unitIds: ids, tx: 37, ty: 7 });
    run(world, 20);
    expect(court.hp).toBeLessThan(court.maxHp);
    expect(world.winner).toBeNull();
    run(world, 600);
    expect(world.winner).toBe('ardeal');
    expect(world.buildingAt(37, 7)).toBeUndefined();
    expect(world.map.isPassable(37, 7)).toBe(true);
    expect(world.drainEvents().filter((e) => e.type === 'won')).toHaveLength(1);
  });

  it('soldiers sent at a building deal with defenders first', () => {
    const world = battlefield();
    const attacker = world.spawnUnit('ardeal', 30, 7, 'ostas');
    const defender = world.spawnUnit('moldova', 33, 7, 'ostas');
    defender.drink = 1000; // he is not going to help
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [attacker.id], targetId: world.courtOf('moldova')!.id });
    run(world, 150);
    expect(world.getUnit(defender.id)).toBeUndefined();
    expect(attacker.order.type).toBe('attack');
    run(world, 100);
    expect(world.courtOf('moldova')!.hp).toBeLessThan(world.courtOf('moldova')!.maxHp);
  });

  it('an army sent at a building leaves the peasants alone', () => {
    const world = battlefield();
    const attacker = world.spawnUnit('ardeal', 30, 7, 'ostas');
    const peasant = world.spawnUnit('moldova', 33, 7);
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [attacker.id], targetId: world.courtOf('moldova')!.id });
    run(world, 250);
    expect(peasant.hp).toBe(peasant.maxHp);
    expect(world.courtOf('moldova')!.hp).toBeLessThan(world.courtOf('moldova')!.maxHp);
  });

  it('Ardeal builds tougher walls', () => {
    const world = battlefield();
    expect(world.courtOf('ardeal')!.maxHp).toBe(1800);
    expect(world.courtOf('moldova')!.maxHp).toBe(1200);
  });

  it('„Și vrei, wăi?” pulls enemies onto the taunter, who takes half damage', () => {
    const world = battlefield();
    const taunter = world.spawnUnit('moldova', 20, 8, 'ostas');
    const friend = world.spawnUnit('moldova', 20, 10, 'ostas');
    const a = world.spawnUnit('ardeal', 22, 10, 'ostas');
    const b = world.spawnUnit('ardeal', 23, 11, 'ostas');
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [a.id, b.id], targetId: friend.id });
    world.issue({ type: 'ability', faction: 'moldova', unitId: taunter.id });
    world.step();
    expect(world.abilityReady('moldova')).toBe(false);
    for (const u of [a, b]) {
      expect(u.order.type === 'attack' && u.order.current).toBe(taunter.id);
      expect(u.order.type === 'attack' && u.order.target).toBe(friend.id);
    }
    const friendHp = friend.hp;
    run(world, 40);
    expect(friend.hp).toBe(friendHp); // nobody touched him while the taunt held
    expect(taunter.hp).toBeLessThan(taunter.maxHp);
    // Halved: 10 → 5 per hit, so every loss is a multiple of 5.
    expect((taunter.maxHp - taunter.hp) % 5).toBe(0);
    world.issue({ type: 'ability', faction: 'moldova', unitId: taunter.id });
    world.step();
    expect(taunter.shield).toBeLessThan(50); // still cooling down: no second taunt
  });

  it('„Stai să bem o pălincă” stops the fight, and the enemy stands longer', () => {
    const world = battlefield();
    const mine = world.spawnUnit('ardeal', 20, 8, 'ostas');
    const near = world.spawnUnit('moldova', 22, 8, 'ostas');
    const far = world.spawnUnit('moldova', 30, 14, 'ostas');
    far.drink = 0;
    world.stock.ardeal.palinca = 2;
    world.issue({ type: 'ability', faction: 'ardeal' });
    world.step();
    expect(mine.drink).toBe(0); // not enough pălincă: nothing happens
    world.stock.ardeal.palinca = 3;
    world.issue({ type: 'ability', faction: 'ardeal' });
    world.step();
    expect(world.stock.ardeal.palinca).toBe(0);
    expect(mine.drink).toBeGreaterThan(0);
    expect(near.drink).toBeGreaterThan(mine.drink);
    expect(far.drink).toBe(0);
    const hp = { mine: mine.hp, near: near.hp };
    run(world, 25);
    expect({ mine: mine.hp, near: near.hp }).toEqual(hp); // everybody is drinking
    run(world, 20);
    expect(mine.hp).toBe(hp.mine); // he is back at it, the other one still has his glass up
    expect(near.hp).toBeLessThan(hp.near);
  });
});

describe('skirmish AI', () => {
  function play(ticks: number, factions: readonly ('ardeal' | 'moldova')[]) {
    const world = new World({ seed: 1600 });
    const ais = factions.map((f) => new SkirmishAi(f));
    const sums: number[] = [];
    for (let i = 0; i < ticks && world.winner === null; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) for (const ai of ais) ai.think(world);
      if (i % 50 === 0) sums.push(world.checksum());
    }
    return { world, sums };
  }

  it('builds an economy, a camp and an army for either faction', () => {
    const { world } = play(4000, ['ardeal', 'moldova']);
    for (const f of ['ardeal', 'moldova'] as const) {
      const kinds = world.buildings.filter((b) => b.faction === f && b.done).map((b) => b.kind);
      expect(kinds, f).toContain('livada');
      expect(kinds, f).toContain('tabara');
      expect(world.unitCount(f, 'taran'), f).toBeGreaterThanOrEqual(5);
    }
    expect(world.buildings.some((b) => b.faction === 'ardeal' && b.kind === 'cazan')).toBe(true);
    expect(world.buildings.some((b) => b.faction === 'moldova' && b.kind === 'cazan')).toBe(false);
  });

  it('marches on an idle opponent and takes the court', () => {
    const { world } = play(20000, ['moldova']);
    expect(world.winner).toBe('moldova');
  });

  it('plays the same match twice when left alone', () => {
    const a = play(6000, ['ardeal', 'moldova']);
    const b = play(6000, ['ardeal', 'moldova']);
    expect(a.sums).toEqual(b.sums);
  });
});

describe('eras', () => {
  it('moves to the next era for wood and plums — and Ardeal takes its time', () => {
    const world = battlefield();
    for (const f of ['ardeal', 'moldova'] as const) {
      world.stock[f].lemn = 80;
      world.stock[f].prune = 79;
    }
    expect(world.canAdvance('ardeal')).toBe(false);
    world.stock.ardeal.prune = 80;
    world.stock.moldova.prune = 80;
    world.issue({ type: 'advance', faction: 'ardeal' });
    world.issue({ type: 'advance', faction: 'moldova' });
    world.step();
    expect(world.stock.ardeal).toMatchObject({ lemn: 0, prune: 0 });
    expect(world.canAdvance('ardeal')).toBe(false); // already on its way
    run(world, 199);
    expect(world.era).toMatchObject({ ardeal: 0, moldova: 1 });
    run(world, 59);
    expect(world.era.ardeal).toBe(0);
    world.step();
    expect(world.era.ardeal).toBe(1);
    expect(world.drainEvents().filter((e) => e.type === 'era')).toHaveLength(2);
  });

  it('each era knows its own buildings', () => {
    const world = battlefield();
    const unlocked = () => (['gater', 'bloc', 'mall'] as const).filter((k) => world.canBuild('ardeal', k));
    expect(unlocked()).toEqual([]);
    world.era.ardeal = 2;
    expect(unlocked()).toEqual(['gater']);
    world.era.ardeal = 3;
    expect(unlocked()).toEqual(['gater', 'bloc']);
    world.era.ardeal = LAST_ERA;
    expect(unlocked()).toEqual(['gater', 'bloc', 'mall']);
    expect(world.canBuild('ardeal', 'curte')).toBe(false);

    // Moldova is still in 1600: a mall order is simply ignored.
    world.stock.moldova.lemn = 999;
    const builder = world.spawnUnit('moldova', 30, 8);
    world.issue({ type: 'build', faction: 'moldova', unitIds: [builder.id], kind: 'mall', tx: 28, ty: 10 });
    world.step();
    expect(world.buildingAt(28, 10)).toBeUndefined();
    expect(world.stock.moldova.lemn).toBe(999);
  });

  it('a bribe finishes a building site at once — most of the time', () => {
    const bribeTwenty = () => {
      const world = battlefield();
      world.era.ardeal = 1;
      world.stock.ardeal.prune = 20 * BRIBE_PRUNE;
      const results: boolean[] = [];
      for (let i = 0; i < 20; i++) {
        const site = world.placeBuilding('livada', 'ardeal', 6 + (i % 10) * 3, i < 10 ? 1 : 12, false);
        world.issue({ type: 'bribe', faction: 'ardeal', buildingId: site.id });
        world.step();
        results.push(site.done);
      }
      expect(world.stock.ardeal.prune).toBe(0); // paid every time, worked or not
      return results;
    };
    const first = bribeTwenty();
    const worked = first.filter(Boolean).length;
    expect(worked).toBeGreaterThanOrEqual(12);
    expect(worked).toBeLessThan(20);
    expect(bribeTwenty()).toEqual(first); // the luck is part of the game state
  });

  it('nobody takes bribes in 1600, and a bribe needs something to hurry', () => {
    const world = battlefield();
    world.stock.ardeal.prune = 100;
    const site = world.placeBuilding('livada', 'ardeal', 8, 1, false);
    world.issue({ type: 'bribe', faction: 'ardeal', buildingId: site.id });
    world.step();
    expect(site.done).toBe(false);
    world.era.ardeal = 1;
    world.issue({ type: 'bribe', faction: 'ardeal', buildingId: world.courtOf('ardeal')!.id });
    world.step();
    expect(world.stock.ardeal.prune).toBe(100);
  });

  it('the sawmill makes wood without anybody', () => {
    const world = battlefield();
    world.era.ardeal = 2;
    world.placeBuilding('gater', 'ardeal', 8, 1, true);
    world.stock.ardeal.lemn = 0;
    run(world, 200);
    expect(world.stock.ardeal.lemn).toBe(10);
  });

  it('apartment blocks make room for more people, up to a point', () => {
    const world = battlefield();
    world.stock.ardeal.prune = 1000;
    const court = world.courtOf('ardeal')!;
    expect(world.unitCap('ardeal')).toBe(24);
    for (let i = 0; i < 24; i++) world.spawnUnit('ardeal', 6 + (i % 12), 2 + (i > 11 ? 1 : 0));
    expect(world.canTrain('ardeal', court)).toBe(false);
    world.placeBuilding('bloc', 'ardeal', 6, 10, true);
    expect(world.unitCap('ardeal')).toBe(30);
    expect(world.canTrain('ardeal', court)).toBe(true);
    for (let i = 1; i < 9; i++) world.placeBuilding('bloc', 'ardeal', 6 + i * 3, 10, true);
    expect(world.unitCap('ardeal')).toBe(72);
    world.placeBuilding('casa', 'ardeal', 33, 10, true);
    world.placeBuilding('bloc', 'ardeal', 36, 10, true);
    expect(world.unitCap('ardeal')).toBe(84);
  });

  it('Epoca de Aur: half price, twice the queue', () => {
    const world = battlefield();
    world.era.moldova = 3;
    expect(ERAS[3]!.name).toBe('Epoca de Aur');
    // #4d: Moldova peasants come in packs of 3 for 36 prune (18 at half price), trained in 110 * 2 = 220 ticks.
    expect(world.unitCost('moldova', 'taran')).toEqual({ prune: 18, lemn: 0, credinta: 0, fier: 0, tabla: 0 });
    expect(world.buildingCost('moldova', 'livada')).toBe(15);
    expect(world.trainTime('moldova', 'taran')).toBe(220);
    world.stock.moldova.prune = 18;
    world.issue({ type: 'train', faction: 'moldova', buildingId: world.courtOf('moldova')!.id });
    run(world, 100);
    expect(world.stock.moldova.prune).toBe(0);
    expect(world.unitCount('moldova')).toBe(0);
    run(world, 125);
    expect(world.unitCount('moldova')).toBe(3);
  });

  it('today the court trains nobody: peasants and băieți de băieți come from the mall', () => {
    const world = battlefield();
    world.era.ardeal = LAST_ERA;
    world.stock.ardeal.prune = 500;
    const court = world.courtOf('ardeal')!;
    expect(world.trainable(court)).toEqual([]);
    world.issue({ type: 'train', faction: 'ardeal', buildingId: court.id });
    run(world, 200);
    expect(world.unitCount('ardeal')).toBe(0);

    const mall = world.placeBuilding('mall', 'ardeal', 8, 8, true);
    expect(world.unitCost('ardeal', 'taran').prune).toBe(33); // everything got dearer (#4d: ceil(22 * 1.5))
    expect(world.unitCost('ardeal', 'smecher').prune).toBe(120);
    world.issue({ type: 'train', faction: 'ardeal', buildingId: mall.id });
    world.issue({ type: 'train', faction: 'ardeal', buildingId: mall.id, kind: 'smecher' });
    run(world, 300);
    expect(world.unitCount('ardeal', 'taran')).toBe(1);
    expect(world.unitCount('ardeal', 'smecher')).toBe(1);
    expect(world.stock.ardeal.prune).toBe(500 - 33 - 120);
    const peasant = world.units.find((u) => u.kind === 'taran')!;
    const smecher = world.units.find((u) => u.kind === 'smecher')!;
    expect(smecher.speed).toBeGreaterThan(peasant.speed);
  });

  it('European funds arrive in the present, and only there', () => {
    const world = battlefield();
    world.era.ardeal = LAST_ERA;
    const before = { ardeal: { ...world.stock.ardeal }, moldova: { ...world.stock.moldova } };
    run(world, FUNDS_EVERY);
    expect(world.stock.ardeal.lemn).toBe(before.ardeal.lemn + FUNDS_AMOUNT);
    expect(world.stock.ardeal.prune).toBe(before.ardeal.prune + FUNDS_AMOUNT);
    expect(world.stock.moldova).toEqual(before.moldova);
    expect(world.drainEvents().filter((e) => e.type === 'funds')).toEqual([{ type: 'funds', faction: 'ardeal' }]);
  });

  it('a scandal stops everyone nearby, friend or foe — but not his own kind', () => {
    const world = battlefield();
    const loud = world.spawnUnit('ardeal', 20, 8, 'smecher');
    const mate = world.spawnUnit('ardeal', 20, 9, 'smecher');
    const friend = world.spawnUnit('ardeal', 21, 8);
    const foe = world.spawnUnit('moldova', 22, 9);
    const far = world.spawnUnit('ardeal', 6, 2);
    world.issue({ type: 'move', faction: 'ardeal', unitIds: [friend.id], tx: 26, ty: 8 });
    mate.scandalIn = 9999;
    loud.scandalIn = 2;
    run(world, 2);
    expect(friend.stun).toBeGreaterThan(0);
    expect(foe.stun).toBeGreaterThan(0);
    expect(mate.stun).toBe(0);
    expect(far.stun).toBe(0);
    expect(loud.scandalIn).toBeGreaterThanOrEqual(300);
    const scandals = world.drainEvents().filter((e) => e.type === 'scandal');
    expect(scandals).toHaveLength(1);
    expect(scandals[0]!.type === 'scandal' && [...scandals[0]!.onlookers].sort()).toEqual([friend.id, foe.id].sort());
    // The peasant was on his way somewhere; he stands and watches instead.
    const x = friend.x;
    run(world, 30);
    expect(friend.x).toBe(x);
    run(world, 60);
    expect(friend.x).toBeGreaterThan(x);
  });

  it('with nobody to impress, he tries again a little later', () => {
    const world = battlefield();
    const loud = world.spawnUnit('ardeal', 20, 2, 'smecher');
    loud.scandalIn = 1;
    world.step();
    expect(loud.scandalIn).toBe(50);
    expect(world.drainEvents().some((e) => e.type === 'scandal')).toBe(false);
  });

  it('a quiet AI neighbour walks through the eras, ends up with a mall and never marches', () => {
    const world = new World({ seed: 1600, haraci: false });
    const ai = new SkirmishAi('moldova', { attacks: false });
    const hasMall = () => world.buildings.some((b) => b.faction === 'moldova' && b.kind === 'mall' && b.done);
    for (let i = 0; i < 60000 && !hasMall(); i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) ai.think(world);
    }
    expect(world.era.moldova).toBe(LAST_ERA);
    expect(hasMall()).toBe(true);
    expect(world.buildings.some((b) => b.faction === 'moldova' && b.kind === 'gater')).toBe(true);
    const court = world.courtOf('ardeal')!;
    expect(court.hp).toBe(court.maxHp);
    expect(world.winner).toBeNull();
  });
});

describe('four principalities and the Porte', () => {
  /** The battlefield, with Țara Românească and Dobrogea holding court as well. */
  function fourWay(options: { haraci?: boolean } = {}): World {
    const map = mapFromRows([
      ...Array.from({ length: 16 }, () => '.'.repeat(40)),
      '~'.repeat(40), // a shore along the south
    ]);
    const world = new World({ seed: 1, map, haraci: options.haraci ?? false });
    world.placeBuilding('curte', 'ardeal', 1, 1, true);
    world.placeBuilding('curte', 'moldova', 36, 1, true);
    world.placeBuilding('curte', 'tara', 1, 11, true);
    world.placeBuilding('curte', 'dobrogea', 36, 11, true);
    return world;
  }

  it('the last court standing wins; a fallen principality goes home', () => {
    const world = fourWay();
    const lost = world.spawnUnit('moldova', 30, 3);
    world.placeBuilding('livada', 'moldova', 30, 5, true);
    world.courtOf('moldova')!.hp = 0;
    world.step();
    expect(world.alive()).toEqual(['ardeal', 'tara', 'dobrogea']);
    expect(world.winner).toBeNull();
    expect(world.getUnit(lost.id)).toBeUndefined();
    expect(world.buildings.some((b) => b.faction === 'moldova')).toBe(false);
    expect(world.drainEvents().some((e) => e.type === 'eliminated' && e.faction === 'moldova')).toBe(true);
    world.courtOf('tara')!.hp = 0;
    world.courtOf('dobrogea')!.hp = 0;
    world.step();
    expect(world.winner).toBe('ardeal');
  });

  it('hits land harder on the rival', () => {
    const firstHit = (victim: 'tara' | 'moldova') => {
      const world = fourWay();
      const attacker = world.spawnUnit('ardeal', 20, 6, 'ostas');
      const target = world.spawnUnit(victim, 21, 6, 'ostas');
      target.drink = 1000;
      world.issue({ type: 'attack', faction: 'ardeal', unitIds: [attacker.id], targetId: target.id });
      run(world, 3);
      return target.maxHp - target.hp;
    };
    expect(firstHit('moldova')).toBe(10);
    expect(firstHit('tara')).toBe(12);
  });

  it('only Dobrogea builds a fishery, only on the shore, and it feeds itself', () => {
    const world = fourWay();
    expect(world.canBuild('dobrogea', 'cherhana')).toBe(true);
    expect(world.canBuild('ardeal', 'cherhana')).toBe(false);
    expect(world.canPlace('cherhana', 20, 5)).toBe(false);
    expect(world.canPlace('cherhana', 20, 14)).toBe(true);
    world.placeBuilding('cherhana', 'dobrogea', 20, 14, true);
    const before = world.stock.dobrogea.prune;
    run(world, 150);
    expect(world.stock.dobrogea.prune).toBe(before + 10);
  });

  it('„Lasă, că se rezolvă” finishes everything in progress — three times out of four', () => {
    const tryIt = (seed: number) => {
      const map = mapFromRows(Array.from({ length: 16 }, () => '.'.repeat(40)));
      const world = new World({ seed, map });
      const court = world.placeBuilding('curte', 'tara', 1, 11, true);
      world.stock.tara.prune = 100;
      const site = world.placeBuilding('livada', 'tara', 10, 10, false);
      const camp = world.placeBuilding('tabara', 'tara', 14, 10, true);
      world.issue({ type: 'train', faction: 'tara', buildingId: court.id });
      world.issue({ type: 'train', faction: 'tara', buildingId: camp.id });
      world.step();
      const prune = world.stock.tara.prune;
      world.issue({ type: 'ability', faction: 'tara' });
      run(world, 2);
      return { done: site.done, units: world.unitCount('tara'), lost: prune - world.stock.tara.prune, ready: world.abilityReady('tara') };
    };
    const outcomes = Array.from({ length: 24 }, (_, seed) => tryIt(seed + 1));
    const worked = outcomes.filter((o) => o.done);
    const failed = outcomes.filter((o) => !o.done);
    expect(worked.length).toBeGreaterThan(12);
    expect(failed.length).toBeGreaterThan(0);
    for (const o of worked) expect(o).toEqual({ done: true, units: 2, lost: 0, ready: false });
    for (const o of failed) expect(o).toEqual({ done: false, units: 0, lost: 30, ready: false });
  });

  it('with nothing in progress there is nothing to sort out, and no cooldown', () => {
    const world = fourWay();
    world.issue({ type: 'ability', faction: 'tara' });
    world.step();
    expect(world.abilityReady('tara')).toBe(true);
  });

  it('„Hai la mare” sends enemy soldiers at the gates to the beach, for a fee', () => {
    const world = fourWay();
    const near = world.spawnUnit('ardeal', 33, 10, 'ostas');
    const peasant = world.spawnUnit('ardeal', 33, 12);
    const far = world.spawnUnit('ardeal', 10, 5, 'ostas');
    const before = world.stock.dobrogea.prune;
    world.issue({ type: 'ability', faction: 'dobrogea' });
    world.step();
    expect(near.stun).toBeGreaterThan(0);
    expect(peasant.stun).toBe(0);
    expect(far.stun).toBe(0);
    expect(world.stock.dobrogea.prune).toBe(before + 5);
    expect(world.abilityReady('dobrogea')).toBe(false);
  });

  it('the Porte asks for tribute — but not from Dobrogea, and not after independence', () => {
    const world = fourWay({ haraci: true });
    world.era.moldova = 2;
    run(world, HARACI_EVERY);
    const asked = world.drainEvents().filter((e) => e.type === 'haraci');
    expect(asked).toEqual([
      { type: 'haraci', faction: 'ardeal', amount: 30 },
      { type: 'haraci', faction: 'tara', amount: 30 },
    ]);
    expect(world.haraci.ardeal.due).toBe(HARACI_DEADLINE);
    expect(world.haraci.dobrogea.due).toBe(0);
    expect(world.haraci.moldova.due).toBe(0);
  });

  it('paying keeps the janissaries at home; the next demand is bigger', () => {
    const world = fourWay({ haraci: true });
    run(world, HARACI_EVERY);
    const prune = world.stock.ardeal.prune;
    world.issue({ type: 'haraci', faction: 'ardeal', pay: true });
    run(world, HARACI_DEADLINE + 5);
    expect(world.stock.ardeal.prune).toBe(prune - 30);
    expect(world.units.some((u) => u.faction === RAIDERS && u.order.type === 'attack' && u.order.target === world.courtOf('ardeal')!.id)).toBe(false);
    run(world, HARACI_EVERY - HARACI_DEADLINE - 5);
    expect(world.haraci.ardeal.amount).toBe(45);
  });

  it('not paying — or not answering — brings a raid that goes home after a while', () => {
    const world = fourWay({ haraci: true });
    world.era.moldova = 2; // past paying tribute, so only Ardeal and Țara Românească are asked
    run(world, HARACI_EVERY);
    world.drainEvents();
    world.issue({ type: 'haraci', faction: 'ardeal', pay: false });
    world.step();
    const raiders = () => world.units.filter((u) => u.faction === RAIDERS);
    expect(raiders()).toHaveLength(3); // Ardeal said no
    run(world, HARACI_DEADLINE);
    expect(raiders()).toHaveLength(3); // the first three left, three more came for Țara Românească's silence
    const events = world.drainEvents();
    expect(events.filter((e) => e.type === 'raid').map((e) => e.type === 'raid' && e.faction)).toEqual(['ardeal', 'tara']);
    expect(events.filter((e) => e.type === 'left')).toHaveLength(3);
    const court = world.courtOf('ardeal')!;
    expect(court.hp).toBeLessThan(court.maxHp);
    expect(court.hp).toBeGreaterThan(0);
    // Next time they come in greater numbers.
    run(world, HARACI_EVERY - HARACI_DEADLINE - 1);
    world.issue({ type: 'haraci', faction: 'ardeal', pay: false });
    world.step();
    expect(world.units.filter((u) => u.faction === RAIDERS && u.order.type === 'attack' && u.order.target === court.id)).toHaveLength(5);
  });

  it('once Țara Românească reaches the present, the capital takes its cut', () => {
    const world = fourWay();
    for (const f of ['ardeal', 'moldova', 'tara'] as const) world.era[f] = LAST_ERA;
    const before = { ardeal: world.stock.ardeal.lemn, tara: world.stock.tara.lemn, dobrogea: world.stock.dobrogea.lemn };
    run(world, FUNDS_EVERY);
    expect(world.stock.ardeal.lemn).toBe(before.ardeal + FUNDS_AMOUNT - CAPITAL_TAX);
    expect(world.stock.tara.lemn).toBe(before.tara + FUNDS_AMOUNT + 2 * CAPITAL_TAX);
    expect(world.stock.dobrogea.lemn).toBe(before.dobrogea); // still in 1600: no funds, no tax
    expect(world.drainEvents().filter((e) => e.type === 'tax')).toHaveLength(2);
  });

  it('in the present, Țara Românească is stuck in its own traffic near the court', () => {
    const walked = (era: number) => {
      const world = fourWay();
      world.era.tara = era;
      const unit = world.spawnUnit('tara', 5, 13);
      world.issue({ type: 'move', faction: 'tara', unitIds: [unit.id], tx: 30, ty: 13 });
      run(world, 20);
      return unit.x;
    };
    expect(walked(LAST_ERA)).toBeLessThan(walked(0));
  });

  it('summer on the coast: Dobrogea gets paid and the place gets worn', () => {
    const world = fourWay();
    world.era.dobrogea = LAST_ERA;
    const court = world.courtOf('dobrogea')!;
    const prune = world.stock.dobrogea.prune;
    run(world, SUMMER_EVERY);
    // Three visiting principalities at 15 each, plus one round of European funds (900 > 600).
    expect(world.stock.dobrogea.prune).toBe(prune + 45 + FUNDS_AMOUNT);
    expect(court.hp).toBe(court.maxHp - 36);
    expect(world.drainEvents().some((e) => e.type === 'summer' && e.visitors === 3)).toBe(true);
  });

  it('four AIs settle in, pay their tribute and play the same match twice', () => {
    const play = () => {
      const world = new World({ seed: 1600 });
      const ais = FACTION_IDS.map((f) => new SkirmishAi(f));
      const sums: number[] = [];
      let raids = 0;
      for (let i = 0; i < 2900; i++) {
        world.step();
        if (world.tick % AI_THINK_EVERY === 0) for (const ai of ais) ai.think(world);
        raids += world.drainEvents().filter((e) => e.type === 'raid').length;
        if (i % 50 === 0) sums.push(world.checksum());
      }
      return { world, sums, raids };
    };
    const a = play();
    expect(a.raids).toBe(0);
    for (const f of FACTION_IDS) {
      const kinds = a.world.buildings.filter((b) => b.faction === f && b.done).map((b) => b.kind);
      expect(kinds, f).toContain('tabara');
    }
    expect(a.world.buildings.some((b) => b.kind === 'cherhana' && b.faction === 'dobrogea')).toBe(true);
    expect(play().sums).toEqual(a.sums);
  });
});

describe('saves, crowd fan-out and voice hook', () => {
  it('saves and restores a full Romania match with identical future checksums', () => {
    const world = new World({ seed: 1600 });
    const ais = FACTION_IDS.map((f) => new SkirmishAi(f));
    for (let i = 0; i < 2000; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) for (const ai of ais) ai.think(world);
    }

    const snap = JSON.parse(JSON.stringify(world.toSnapshot()));
    const aiSnaps = JSON.parse(JSON.stringify(ais.map((a) => a.toSnapshot())));
    const restored = World.fromSnapshot(snap);
    const restoredAis = aiSnaps.map((s: ReturnType<SkirmishAi['toSnapshot']>) => SkirmishAi.fromSnapshot(s));

    expect(restored.checksum()).toBe(world.checksum());
    for (let i = 0; i < 1000; i++) {
      world.step();
      restored.step();
      if (world.tick % AI_THINK_EVERY === 0) {
        for (const ai of ais) ai.think(world);
        for (const ai of restoredAis) ai.think(restored);
      }
      if (i % 100 === 0) expect(restored.checksum()).toBe(world.checksum());
    }
    expect(restored.checksum()).toBe(world.checksum());
  });

  it('fans out moving crowds and avoids stationary bystanders', () => {
    const map = mapFromRows(Array.from({ length: 12 }, () => '.'.repeat(12)));
    const world = new World({ seed: 1, map });
    world.spawnUnit('ardeal', 6, 6); // bystander sitting on destination
    const group = [0, 1, 2, 3].map((i) => world.spawnUnit('ardeal', 1, 4 + i).id);
    world.issue({ type: 'move', faction: 'ardeal', unitIds: group, tx: 6, ty: 6 });
    run(world, 120);
    const tiles = new Set(world.units.map((u) => world.map.index(Math.floor(u.x / SUB), Math.floor(u.y / SUB))));
    expect(tiles.size).toBe(5);
  });

  it('spreads attackers around an enemy court instead of stacking on one tile', () => {
    const world = battlefield();
    const court = world.courtOf('moldova')!;
    const attackers = [0, 1, 2, 3].map((i) => world.spawnUnit('ardeal', 25, 5 + i, 'ostas'));
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: attackers.map((u) => u.id), targetId: court.id });
    run(world, 80);
    const tiles = new Set(attackers.map((u) => world.map.index(Math.floor(u.x / SUB), Math.floor(u.y / SUB))));
    expect(tiles.size).toBe(4);
  });

  it('invokes the voice-line hook at 2/4 unit chatter rate and avoids repeating clips', () => {
    const sound = new SoundEngine();
    const heard: VoiceLineContext[] = [];
    sound.setVoiceHook((ctx) => heard.push(ctx));
    sound.voice({ faction: 'ardeal', unitKind: 'taran', kind: 'select', text: 'No, ce-i?' }, () => 0.25);
    sound.voice({ faction: 'ardeal', unitKind: 'taran', kind: 'select', text: 'No, ce-i?' }, () => 0.75);
    expect(heard).toEqual([{ faction: 'ardeal', unitKind: 'taran', kind: 'select', text: 'No, ce-i?' }]);

    expect(shouldPlayVoice({ faction: 'ardeal', unitKind: 'taran', kind: 'move', text: 'x' }, () => 0.49)).toBe(true);
    expect(shouldPlayVoice({ faction: 'ardeal', unitKind: 'taran', kind: 'move', text: 'x' }, () => 0.5)).toBe(false);
    expect(shouldPlayVoice({ faction: 'moldova', unitKind: 'ostas', kind: 'taunt', text: 'x' }, () => 0.99)).toBe(true);

    const world = new World({ seed: 1600 });
    run(world, 650);
    const summary = formatSaveSummary({
      version: 1,
      savedAt: 0,
      player: 'moldova',
      peaceful: true,
      goalReached: false,
      lost: false,
      taxed: false,
      camera: { x: 0, y: 0, zoom: 2 },
      world: world.toSnapshot(),
      ais: [],
    });
    expect(summary).toContain('Moldova');
    expect(summary).toContain('Fără război');
    expect(loadGame()).toBeNull();

    const firstSiVrei = clipForLine({ faction: 'moldova', kind: 'select', text: 'Și vrei, wăi?' });
    expect(firstSiVrei).toMatch(/^moldova\/si-vrei-/);
    expect(
      clipForLine({ faction: 'moldova', kind: 'select', text: 'Și vrei, wăi?' }, firstSiVrei),
    ).not.toBe(firstSiVrei);
    expect(clipForLine({ faction: 'ardeal', kind: 'build', text: 'No, numai bine bem o pălincă…' })).toBe(
      'ardeal/palinca-hai.mp3',
    );
    expect(clipForLine({ faction: 'ardeal', kind: 'select', text: 'Nem tudom.' })).toBe('ardeal/nem-tudom.mp3');
    expect(clipForLine({ faction: 'ardeal', kind: 'select', text: 'Atunci ce cauți pe harta mea?!' })).toBe(
      'ardeal/ce-cauti.mp3',
    );
    expect(clipForLine({ faction: 'tara', kind: 'select', text: 'Da, boss!' })).toBe('tara/da-boss.mp3');
    expect(clipForLine({ faction: 'tara', kind: 'wood', text: 'Hai să producem ceva pentru societate!' })).toBe(
      'tara/hai-producem.mp3',
    );
    expect(clipForLine({ faction: 'moldova', kind: 'haraciRefuse', text: 'Muie Baiazid!' })).toBe(
      'common/muie-baiazid.mp3',
    );
    expect(clipForLine({ faction: 'oltenia', kind: 'attack', text: 'Oltenii cu toată lumea!' })).toBe(
      'oltenia/toata-lumea.mp3',
    );
    expect(clipForLine({ faction: 'oltenia', kind: 'move', text: 'Nu stăm patru ore pe câmp!' })).toBe(
      'oltenia/patru-ore.mp3',
    );
    expect(clipForLine({ faction: 'tara', kind: 'build', text: 'Avem mall, șefu’!' })).toBe('tara/mall-tarani.mp3');
    expect(clipForLine({ faction: 'dobrogea', kind: 'select', text: 'Zi, căpitane.' }, undefined, () => 0)).toBe(
      'dobrogea/modul-practice.mp3',
    );
    expect(clipForLine({ faction: 'moldova', unitKind: 'stegar', kind: 'move', text: 'Auraș cu steagul!' })).toBe(
      'moldova/auras-steag.mp3',
    );
    expect(clipForLine({ faction: 'ardeal', kind: 'move', text: 'Poate mâine ne apucăm!' })).toBe(
      'ardeal/maine-ne-apucam.mp3',
    );
    expect(shouldPlayVoice({ faction: 'ardeal', kind: 'haraciRefuse', text: 'Muie Baiazid!' }, () => 0.99)).toBe(true);
  });

  it('supports AI difficulty presets and preserves them in snapshots', () => {
    const easy = new SkirmishAi('moldova', { difficulty: 'usor' });
    const hard = new SkirmishAi('moldova', { difficulty: 'greu' });
    expect(SkirmishAi.fromSnapshot(easy.toSnapshot()).difficulty).toBe('usor');
    expect(SkirmishAi.fromSnapshot(hard.toSnapshot()).difficulty).toBe('greu');

    const playToFirstAttack = (diff: 'usor' | 'greu') => {
      const world = new World({ seed: 1600 });
      const ai = new SkirmishAi('moldova', { difficulty: diff });
      for (let i = 0; i < 6000; i++) {
        world.step();
        if (world.tick % AI_THINK_EVERY === 0) ai.think(world);
        if (ai.toSnapshot().wavesSent > 0) return world.tick;
      }
      return Infinity;
    };
    expect(playToFirstAttack('greu')).toBeLessThan(playToFirstAttack('usor'));
  });
});

describe('milestone 7 and extra features', () => {
  it('generates a 1.5x bigger map with 5 principalities including Oltenia', () => {
    const world = new World({ seed: 1600, mapScale: 1.5, includeOltenia: true });
    expect(world.map.width).toBe(216);
    expect(world.map.height).toBe(156);
    for (const id of PLAYABLE_FACTION_IDS) {
      const court = world.courtOf(id);
      expect(court).toBeDefined();
      expect(world.units.filter((u) => u.faction === id && u.kind === 'taran').length).toBeGreaterThanOrEqual(3);
    }

    // Oltenia is rival to everyone ("Oltenii cu toată lumea")
    for (const other of FACTION_IDS) {
      expect(isRival('oltenia', other)).toBe(true);
      expect(isRival(other, 'oltenia')).toBe(true);
    }

    // Oltenia's Iureș ability grants combat buff and goes on cooldown
    world.issue({ type: 'ability', faction: 'oltenia' });
    world.step();
    expect(world.buff.oltenia).toBeGreaterThan(0);
    expect(world.abilityCooldown.oltenia).toBeGreaterThan(0);
  });

  it('supports defensive buildings: casa, han passive healing, turn auto-fire, zid & poarta buildLine', () => {
    const map = mapFromRows([
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
    ]);
    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'ardeal', 1, 1, true);
    world.placeBuilding('curte', 'moldova', 15, 1, true);
    const builder = world.spawnUnit('ardeal', 4, 2, 'taran');
    const enemy = world.spawnUnit('moldova', 13, 3, 'ostas');
    world.stock.ardeal.lemn = 500;
    world.era.ardeal = 1;
    const baseCap = world.unitCap('ardeal');

    // Build a casa (+4 cap) and a han (+6 cap)
    world.issue({ type: 'build', faction: 'ardeal', unitIds: [builder.id], kind: 'casa', tx: 5, ty: 1 });
    for (let i = 0; i < 120; i++) world.step();
    expect(world.unitCap('ardeal')).toBe(baseCap + 4);

    world.issue({ type: 'build', faction: 'ardeal', unitIds: [builder.id], kind: 'han', tx: 8, ty: 1 });
    for (let i = 0; i < 160; i++) world.step();
    expect(world.unitCap('ardeal')).toBe(baseCap + 10);

    // Han passively heals damaged friendly units nearby
    builder.hp = builder.maxHp - 10;
    for (let i = 0; i < 30; i++) world.step();
    expect(builder.hp).toBeGreaterThan(builder.maxHp - 10);

    // Build a line of 2 walls + 1 gate
    world.issue({
      type: 'buildLine',
      faction: 'ardeal',
      unitIds: [builder.id],
      kind: 'zid',
      tiles: [
        [5, 5],
        [6, 5],
      ],
    });
    world.issue({
      type: 'build',
      faction: 'ardeal',
      unitIds: [],
      kind: 'poarta',
      tx: 7,
      ty: 5,
    });
    for (let i = 0; i < 150; i++) world.step();
    expect(world.buildings.filter((b) => b.kind === 'zid' && b.done).length).toBe(2);

    // Friendly unit can pass through its own poarta (tx=7, ty=5), enemy cannot
    expect(world.map.isPassable(7, 5, 1)).toBe(true); // 1 = ardeal
    expect(world.map.isPassable(7, 5, 2)).toBe(false); // 2 = moldova

    // Watchtower (turn) automatically fires at nearby enemy units
    world.issue({ type: 'build', faction: 'ardeal', unitIds: [builder.id], kind: 'turn', tx: 11, ty: 2 });
    for (let i = 0; i < 200; i++) world.step();
    const freshEnemy = world.spawnUnit('moldova', 13, 3, 'ostas');
    const hpBefore = freshEnemy.hp;
    for (let i = 0; i < 30; i++) world.step();
    expect(freshEnemy.hp).toBeLessThan(hpBefore);
    expect(enemy.hp).toBeLessThanOrEqual(0);
  });

  it('implements Stegar ("Ăla-i cu steagul!") zero-damage rule, aura buff, and Iscoadă speed', () => {
    const map = mapFromRows([
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
    ]);
    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'ardeal', 1, 1, true);
    world.placeBuilding('curte', 'moldova', 8, 1, true);
    const camp = world.placeBuilding('tabara', 'ardeal', 4, 1, true);
    world.stock.ardeal.lemn = 300;
    world.stock.ardeal.prune = 300;

    world.issue({ type: 'train', faction: 'ardeal', buildingId: camp.id, kind: 'stegar' });
    world.issue({ type: 'train', faction: 'ardeal', buildingId: camp.id, kind: 'iscoada' });
    for (let i = 0; i < 220; i++) world.step();
    world.issue({ type: 'train', faction: 'ardeal', buildingId: camp.id, kind: 'ostas' });
    for (let i = 0; i < 160; i++) world.step();

    const stegar = world.units.find((u) => u.faction === 'ardeal' && u.kind === 'stegar')!;
    const iscoada = world.units.find((u) => u.faction === 'ardeal' && u.kind === 'iscoada')!;
    const ostas = world.units.find((u) => u.faction === 'ardeal' && u.kind === 'ostas')!;
    expect(stegar).toBeDefined();
    expect(iscoada).toBeDefined();
    expect(iscoada.speed).toBeGreaterThan(ostas.speed);

    // Park iscoada far away so only ostas is near stegar
    iscoada.x = 1 * SUB;
    iscoada.y = 1 * SUB;

    // When friendly fighter (ostas) is nearby, stegar deals 0 damage ("Ăla-i cu steagul!")
    const enemy = world.spawnUnit('moldova', 10, 4, 'taran');
    stegar.x = enemy.x - SUB;
    stegar.y = enemy.y;
    ostas.x = stegar.x - 2 * SUB;
    ostas.y = stegar.y;
    ostas.order = { type: 'move' };
    const hpBefore = enemy.hp;
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [stegar.id], targetId: enemy.id });
    for (let i = 0; i < 12; i++) {
      ostas.x = stegar.x - 2 * SUB;
      ostas.y = stegar.y;
      ostas.order = { type: 'move' };
      iscoada.x = 1 * SUB;
      iscoada.y = 1 * SUB;
      iscoada.order = { type: 'move' };
      world.step();
    }
    expect(enemy.hp).toBe(hpBefore);

    // Move friendly fighters far away: cornered stegar swings his flagpole for 3 damage
    for (let i = 0; i < 15; i++) {
      ostas.x = 1 * SUB;
      ostas.y = 1 * SUB;
      ostas.order = { type: 'move' };
      iscoada.x = 1 * SUB;
      iscoada.y = 1 * SUB;
      iscoada.order = { type: 'move' };
      world.step();
    }
    expect(enemy.hp).toBeLessThan(hpBefore);
  });

  it('researches technologies and sabotage upgrades (topor, zidarie, dosar, para, pana_curent)', () => {
    const world = new World({ seed: 1600 });
    world.stock.ardeal.lemn = 500;
    world.stock.ardeal.prune = 500;
    world.era.ardeal = 1;
    const court = world.courtOf('ardeal')!;
    const maxHpBefore = court.maxHp;

    // Research zidarie (+25% building HP)
    world.issue({ type: 'research', faction: 'ardeal', buildingId: court.id, techId: 'zidarie' });
    for (let i = 0; i < 160; i++) world.step();
    expect(world.hasTech('ardeal', 'zidarie')).toBe(true);
    expect(court.maxHp).toBe(Math.floor((maxHpBefore * 125) / 100));

    // Research topor (+2 carry capacity)
    world.issue({ type: 'research', faction: 'ardeal', buildingId: court.id, techId: 'topor' });
    for (let i = 0; i < 140; i++) world.step();
    expect(world.hasTech('ardeal', 'topor')).toBe(true);

    // Advance era and test sabotage techs (para, dosar, pana_curent)
    world.era.ardeal = 4;
    world.issue({
      type: 'research',
      faction: 'ardeal',
      buildingId: court.id,
      techId: 'para',
      targetFaction: 'moldova',
    });
    for (let i = 0; i < 150; i++) world.step();
    expect(world.haraci.moldova.amount).toBeGreaterThanOrEqual(40);

    world.issue({
      type: 'research',
      faction: 'ardeal',
      buildingId: court.id,
      techId: 'dosar',
      targetFaction: 'moldova',
    });
    for (let i = 0; i < 150; i++) world.step();
    expect(world.debuffs.moldova.dosar).toBeGreaterThan(0);

    world.issue({
      type: 'research',
      faction: 'ardeal',
      buildingId: court.id,
      techId: 'pana_curent',
      targetFaction: 'moldova',
    });
    for (let i = 0; i < 150; i++) world.step();
    expect(world.debuffs.moldova.panaCurent).toBeGreaterThan(0);
  });

  it('supports rally points, cancelQueue refunds, attackMove, and peasant building repair', () => {
    const world = new World({ seed: 1600 });
    const court = world.courtOf('ardeal')!;
    world.stock.ardeal.prune = 200;
    world.stock.ardeal.lemn = 200;

    // Set rally point on court
    world.issue({ type: 'rally', faction: 'ardeal', buildingId: court.id, tx: court.tx + 4, ty: court.ty + 4 });
    world.step();
    expect(court.rally).toEqual({ tx: court.tx + 4, ty: court.ty + 4 });

    // Queue 2 peasants, then cancelQueue both and verify full refund
    const pruneBefore = world.stock.ardeal.prune;
    world.issue({ type: 'train', faction: 'ardeal', buildingId: court.id, kind: 'taran' });
    world.issue({ type: 'train', faction: 'ardeal', buildingId: court.id, kind: 'taran' });
    world.step();
    expect(court.queue.length).toBe(2);
    expect(world.stock.ardeal.prune).toBeLessThan(pruneBefore);

    world.issue({ type: 'cancelQueue', faction: 'ardeal', buildingId: court.id });
    world.issue({ type: 'cancelQueue', faction: 'ardeal', buildingId: court.id });
    world.step();
    expect(court.queue.length).toBe(0);
    expect(world.stock.ardeal.prune).toBe(pruneBefore);

    // Damage court and order peasant to repair it
    court.hp = court.maxHp - 50;
    const peasant = world.units.find((u) => u.faction === 'ardeal' && u.kind === 'taran')!;
    expect(world.describeTarget('ardeal', court.tx, court.ty)).toBe('build');
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [peasant.id], tx: court.tx, ty: court.ty });
    for (let i = 0; i < 60; i++) world.step();
    expect(court.hp).toBe(court.maxHp);
  });

  it('keeps two lockstep multiplayer worlds in bit-identical sync across turns', () => {
    const worldA = new World({ seed: 1600 });
    const worldB = new World({ seed: 1600 });
    const packetsA: RelayClientMsg[] = [];
    const packetsB: RelayClientMsg[] = [];
    const sinkA = new LockstepSink((msg) => packetsA.push(msg));
    const sinkB = new LockstepSink((msg) => packetsB.push(msg));

    const courtA = worldA.courtOf('ardeal')!;
    const courtB = worldB.courtOf('moldova')!;
    sinkA.send({ type: 'train', faction: 'ardeal', buildingId: courtA.id, kind: 'taran' });
    sinkB.send({ type: 'train', faction: 'moldova', buildingId: courtB.id, kind: 'taran' });

    for (let tick = 0; tick < TURN_TICKS * 10; tick++) {
      expect(sinkA.beforeStep(worldA)).toBe(true);
      expect(sinkB.beforeStep(worldB)).toBe(true);
      // Deliver any outbound turn packets submitted during beforeStep to the relay and broadcast back
      while (packetsA.length > 0 && packetsB.length > 0) {
        const pA = packetsA.shift()!;
        const pB = packetsB.shift()!;
        if (pA.type === 'turn' && pB.type === 'turn') {
          const merged = [...pA.cmds, ...pB.cmds];
          const desync = pA.hash !== undefined && pB.hash !== undefined && pA.hash !== pB.hash;
          sinkA.receive({ type: 'turn', turn: pA.turn, cmds: merged, desync });
          sinkB.receive({ type: 'turn', turn: pB.turn, cmds: merged, desync });
        }
      }
      worldA.step();
      worldB.step();
      sinkA.afterStep();
      sinkB.afterStep();
    }
    expect(sinkA.desynced).toBe(false);
    expect(sinkB.desynced).toBe(false);
    expect(worldA.checksum()).toBe(worldB.checksum());
  });

  it('allows villagers to garrison inside defensive buildings (turn and curte), boost firepower, and ungarrison back to work', () => {
    const map = mapFromRows([
      '..............ff',
      '..............ff',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
    ]);
    const world = new World({ seed: 1, map });
    const court = world.placeBuilding('curte', 'ardeal', 1, 1, true);
    const tower = world.placeBuilding('turn', 'ardeal', 6, 1, true);
    const p1 = world.spawnUnit('ardeal', 5, 3, 'taran');
    const p2 = world.spawnUnit('ardeal', 6, 3, 'taran');
    const p3 = world.spawnUnit('ardeal', 2, 4, 'taran');

    // Start p1 chopping wood and give p2 a load of plums so we verify resource drop-off & job resume
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [p1.id], tx: 14, ty: 0 });
    world.step();
    p2.carryKind = 'prune';
    p2.carryAmount = 5;
    const pruneBefore = world.stock.ardeal.prune;

    // Tapping a finished watchtower describes target as 'garrison'
    expect(world.describeTarget('ardeal', tower.tx, tower.ty)).toBe('garrison');
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [p1.id, p2.id], tx: tower.tx, ty: tower.ty });
    // Garrison p3 inside the court (Town Bell / shelter in curte)
    world.issue({ type: 'garrison', faction: 'ardeal', unitIds: [p3.id], buildingId: court.id });

    for (let i = 0; i < 60; i++) world.step();
    expect(world.garrisonCount(tower)).toBe(2);
    expect(world.garrisonCount(court)).toBe(1);
    // A tower is not a depot: the plums stay on p2's back instead of reaching the stock
    expect(world.stock.ardeal.prune).toBe(pruneBefore);
    // Garrisoned peasants still count toward faction unitCount
    expect(world.unitCount('ardeal', 'taran')).toBe(3);
    expect(world.units.filter((u) => u.faction === 'ardeal').length).toBe(0);

    // Court with a garrisoned villager now fires defensively at nearby enemies!
    const raiderNearCourt = world.spawnUnit('moldova', 2, 5, 'ostas');
    const courtTargetHp = raiderNearCourt.hp;
    for (let i = 0; i < 20; i++) world.step();
    expect(raiderNearCourt.hp).toBeLessThan(courtTargetHp);
    world.units.splice(world.units.indexOf(raiderNearCourt), 1);

    // Snapshot round-trip preserves garrisoned villagers
    const restored = World.fromSnapshot(world.toSnapshot());
    expect(restored.garrisonCount(restored.getBuilding(tower.id)!)).toBe(2);
    expect(restored.garrisonCount(restored.getBuilding(court.id)!)).toBe(1);

    // Ungarrison from tower: p1 and p2 come back out, and p1 resumes chopping wood
    world.issue({ type: 'ungarrison', faction: 'ardeal', buildingId: tower.id });
    world.step();
    expect(world.garrisonCount(tower)).toBe(0);
    expect(world.units.filter((u) => u.faction === 'ardeal').length).toBe(2);
    const restoredP1 = world.getUnit(p1.id)!;
    expect(restoredP1.order.type).toBe('gather');
    expect(world.getUnit(p2.id)!.carryAmount).toBe(5);
    expect(world.getUnit(p2.id)!.carryKind).toBe('prune');

    // If a defensive building with garrisoned villagers is destroyed, they survive and exit onto nearby tiles
    tower.hp = 1;
    world.issue({ type: 'garrison', faction: 'ardeal', unitIds: [p2.id], buildingId: tower.id });
    for (let i = 0; i < 30; i++) world.step();
    expect(world.garrisonCount(tower)).toBe(1);
    const attacker = world.spawnUnit('moldova', 6, 3, 'smecher');
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [attacker.id], targetId: tower.id });
    for (let i = 0; i < 5; i++) world.step();
    expect(world.getBuilding(tower.id)).toBeUndefined();
    expect(world.getUnit(p2.id)).toBeDefined();
  });

  it('delivers a carried load when sheltering in the court', () => {
    const map = mapFromRows(['........', '........', '........', '........', '........', '........']);
    const world = new World({ seed: 1, map });
    const court = world.placeBuilding('curte', 'ardeal', 1, 1, true);
    const p = world.spawnUnit('ardeal', 1, 4, 'taran');
    p.carryKind = 'lemn';
    p.carryAmount = 7;
    const before = world.stock.ardeal.lemn;
    world.issue({ type: 'garrison', faction: 'ardeal', unitIds: [p.id], buildingId: court.id });
    for (let i = 0; i < 40; i++) world.step();
    expect(world.garrisonCount(court)).toBe(1);
    expect(world.stock.ardeal.lemn).toBe(before + 7);
  });

  it('sends sheltered peasants home too when their principality falls', () => {
    const map = mapFromRows(Array.from({ length: 10 }, () => '..............'));
    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'ardeal', 10, 6, true);
    const court = world.placeBuilding('curte', 'moldova', 1, 1, true);
    const tower = world.placeBuilding('turn', 'moldova', 6, 1, true);
    const p = world.spawnUnit('moldova', 6, 3, 'taran');
    world.issue({ type: 'garrison', faction: 'moldova', unitIds: [p.id], buildingId: tower.id });
    for (let i = 0; i < 30; i++) world.step();
    expect(world.garrisonCount(tower)).toBe(1);
    court.hp = 0;
    world.step();
    expect(world.buildings.some((b) => b.faction === 'moldova')).toBe(false);
    expect(world.units.some((u) => u.faction === 'moldova')).toBe(false);
  });

  it('never loses sheltered peasants when a walled-in tower is destroyed', () => {
    const map = mapFromRows(['..........', '..........', '..........', '..........', '..........']);
    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'ardeal', 7, 2, true);
    const tower = world.placeBuilding('turn', 'ardeal', 2, 2, true);
    const ids = [0, 1, 2, 3].map((i) => world.spawnUnit('ardeal', i, 4, 'taran').id);
    world.issue({ type: 'garrison', faction: 'ardeal', unitIds: ids, buildingId: tower.id });
    for (let i = 0; i < 60; i++) world.step();
    expect(world.garrisonCount(tower)).toBe(4);
    // Crowd every free tile so nobody has an empty spot to step out onto.
    for (let ty = 0; ty < 5; ty++) {
      for (let tx = 0; tx < 10; tx++) {
        if (world.buildingAt(tx, ty)) continue;
        world.spawnUnit('ardeal', tx, ty, 'ostas');
      }
    }
    tower.hp = 0;
    world.step();
    expect(world.getBuilding(tower.id)).toBeUndefined();
    for (const id of ids) expect(world.getUnit(id)).toBeDefined();
  });

  it('supports player nickname with default fallback and deleting a solo saved game', () => {
    expect(sanitizeNickname('')).toBe(DEFAULT_NICKNAME);
    expect(sanitizeNickname('   ')).toBe(DEFAULT_NICKNAME);
    expect(sanitizeNickname('  Vlad   Țepeș  ')).toBe('Vlad Țepeș');

    // Mock window.localStorage to test saveNickname, loadNickname, saveGame, loadGame, and clearSave
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    };
    try {
      expect(loadNickname()).toBe(DEFAULT_NICKNAME);
      expect(saveNickname('Ștefan')).toBe('Ștefan');
      expect(loadNickname()).toBe('Ștefan');
      expect(saveNickname('')).toBe(DEFAULT_NICKNAME);
      expect(loadNickname()).toBe(DEFAULT_NICKNAME);

      const world = new World({ seed: 1600, includeOltenia: true });
      const savedOk = saveGame({
        version: 1,
        savedAt: 1000,
        player: 'oltenia',
        nickname: 'Tudor',
        peaceful: false,
        difficulty: 'greu',
        goalReached: false,
        lost: false,
        taxed: false,
        camera: { x: 100, y: 100, zoom: 2 },
        world: world.toSnapshot(),
        ais: [],
      });
      expect(savedOk).toBe(true);
      const loaded = loadGame();
      expect(loaded).not.toBeNull();
      expect(loaded!.player).toBe('oltenia');
      expect(loaded!.nickname).toBe('Tudor');
      expect(formatSaveSummary(loaded!)).toContain('Tudor · Oltenia');

      // Delete solo saved game explicitly
      clearSave();
      expect(loadGame()).toBeNull();
    } finally {
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window: unknown }).window = prevWindow;
    }
  });
});

describe('building categories', () => {
  it('assigns every building in BUILD_MENU and BUILDINGS a category in BUILDING_CATEGORIES', () => {
    const validIds = new Set(BUILDING_CATEGORIES.map((c) => c.id));
    expect(BUILDING_CATEGORIES.map((c) => [c.id, c.label])).toEqual([
      ['economie', 'Economie'],
      ['militar', 'Militar'],
      ['aparare', 'Apărare'],
      ['religie', 'Religie'],
      ['cultura', 'Cultură'],
    ]);
    for (const kind of BUILD_MENU) {
      expect(validIds.has(BUILDINGS[kind].category)).toBe(true);
    }
    for (const def of Object.values(BUILDINGS)) {
      expect(validIds.has(def.category)).toBe(true);
    }
  });

  it('shows religie category with biserica and cultura category with monument_0..4 for moldova', () => {
    expect(visibleBuildCategories('moldova', 0, true).map((c) => c.id)).toEqual([
      'economie',
      'militar',
      'aparare',
      'religie',
      'cultura',
    ]);
    expect(buildingsInCategory('religie', 'moldova', 0, true)).toEqual([
      { kind: 'biserica', locked: true, unlockEra: 1 },
    ]);
    expect(buildingsInCategory('religie', 'moldova', 1, true)).toEqual([
      { kind: 'biserica', locked: false, unlockEra: 1 },
    ]);
    expect(buildingsInCategory('cultura', 'moldova', 0, true)).toEqual([
      { kind: 'monument_0', locked: false, unlockEra: 0 },
      { kind: 'monument_1', locked: true, unlockEra: 1 },
      { kind: 'monument_2', locked: true, unlockEra: 2 },
      { kind: 'monument_3', locked: true, unlockEra: 3 },
      { kind: 'monument_4', locked: true, unlockEra: 4 },
    ]);
    expect(buildingsInCategory('cultura', 'moldova', 4, true)).toEqual([
      { kind: 'monument_0', locked: false, unlockEra: 0 },
      { kind: 'monument_1', locked: false, unlockEra: 1 },
      { kind: 'monument_2', locked: false, unlockEra: 2 },
      { kind: 'monument_3', locked: false, unlockEra: 3 },
      { kind: 'monument_4', locked: false, unlockEra: 4 },
    ]);
  });

  it('filters faction-exclusive buildings and marks future-era buildings as locked in Era 0 for moldova', () => {
    const entries = buildingsInCategory('economie', 'moldova', 0, true);
    expect(entries.map((e) => e.kind)).not.toContain('cherhana');
    expect(entries).toEqual([
      { kind: 'livada', locked: false, unlockEra: 0 },
      { kind: 'casa', locked: false, unlockEra: 0 },
      { kind: 'han', locked: true, unlockEra: 1 },
      { kind: 'cazan', locked: false, unlockEra: 0 },
      { kind: 'mina', locked: true, unlockEra: 1 },
      { kind: 'gater', locked: true, unlockEra: 2 },
      { kind: 'uzina', locked: true, unlockEra: 2 },
      { kind: 'bloc', locked: true, unlockEra: 3 },
      { kind: 'mall', locked: true, unlockEra: 4 },
    ]);
  });

  it('excludes cazan when drinks is false', () => {
    const entries = buildingsInCategory('economie', 'moldova', 0, false);
    expect(entries.map((e) => e.kind)).not.toContain('cazan');
  });

  it('includes cherhana unlocked for dobrogea in Era 0', () => {
    const entries = buildingsInCategory('economie', 'dobrogea', 0, true);
    expect(entries).toContainEqual({ kind: 'cherhana', locked: false, unlockEra: 0 });
  });

  it('unlocks all economie buildings for moldova in Era 4', () => {
    const entries = buildingsInCategory('economie', 'moldova', 4, true);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.locked === false)).toBe(true);
  });
});

describe('churches and faith data', () => {
  it('defines unique church profiles for every playable faction with exact modifiers and constants', () => {
    const names = new Set<string>();
    for (const f of PLAYABLE_FACTION_IDS) {
      const profile = CHURCHES[f];
      expect(profile.faction).toBe(f);
      expect(profile.name.length).toBeGreaterThan(0);
      expect(profile.quirk).not.toBe('none');
      expect(profile.joke.length).toBeGreaterThan(0);
      names.add(profile.name);
    }
    expect(names.size).toBe(PLAYABLE_FACTION_IDS.length);

    expect(CHURCHES.ardeal.garrisonCap).toBe(6);
    expect(CHURCHES.ardeal.buildTimePercent).toBe(130);
    expect(CHURCHES.ardeal.hpPercent).toBe(135);
    expect(CHURCHES.ardeal.quirk).toBe('biertan');

    expect(CHURCHES.tara.costPercent).toBe(120);
    expect(CHURCHES.tara.hpPercent).toBe(115);
    expect(CHURCHES.tara.quirk).toBe('brancoveanu');
    expect(churchNameForEra('tara', 1)).toBe('Biserică Brâncovenească');
    expect(churchNameForEra('tara', 4)).toBe('Catedrala Neamului');

    expect(CHURCHES.moldova.faithPercent).toBe(125);
    expect(CHURCHES.moldova.quirk).toBe('voronet');

    expect(CHURCHES.oltenia.convertTicks).toBe(28);
    expect(CHURCHES.oltenia.blessingDuration).toBe(200);
    expect(CHURCHES.oltenia.blessingDamageBonusPercent).toBe(15);
    expect(CHURCHES.oltenia.quirk).toBe('horezu');

    expect(CHURCHES.dobrogea.hpPercent).toBe(80);
    expect(CHURCHES.dobrogea.healAuraPercent).toBe(150);
    expect(CHURCHES.dobrogea.quirk).toBe('dervent');

    expect(CHURCHES.otomani.quirk).toBe('none');
    expect(CHURCHES.otomani.name).toBe('Geamie');

    expect(FAITH_VICTORY_GOAL).toBe(500);
    expect(FAITH_VICTORY_TICKS).toBe(600);
    expect(FAITH_CHURCH_LOSS).toBe(150);
    expect(CHURCH_FAITH_WEIGHTS).toEqual([100, 70, 50, 30]);
    expect(BLESSING_COST).toBe(40);
    expect(BLESSING_COOLDOWN_TICKS).toBe(450);
    expect(BLESSING_PAUSE_TICKS).toBe(20);
  });

  it('registers biserica and all 8 faith techs with costCredinta and exclusive faction perks', () => {
    expect(BUILD_MENU).toContain('biserica');
    expect(BUILDINGS.biserica).toMatchObject({
      kind: 'biserica',
      category: 'religie',
      era: 1,
      size: 2,
      costLemn: 75,
      costPrune: 25,
      buildTicks: 140,
      hp: 520,
      blocks: true,
      trains: ['preot'],
    });

    const faithTechIds: TechId[] = [
      'clopot_alarma',
      'acatist_recolta',
      'cutia_pos',
      'voronet_albastru',
      'camera_impacarii',
      'acatist_prioritar',
      'slujba_iute',
      'pelerinaj_mare',
    ];
    for (const id of faithTechIds) {
      const def = TECHS[id];
      expect(def.building).toBe('biserica');
      expect(def.costLemn).toBe(0);
      expect(def.costPrune).toBe(0);
      expect(def.costCredinta).toBeGreaterThan(0);
    }

    expect(TECHS.clopot_alarma).toMatchObject({ era: 1, costCredinta: 40 });
    expect(TECHS.acatist_recolta).toMatchObject({ era: 1, costCredinta: 50 });
    expect(TECHS.cutia_pos).toMatchObject({ era: 4, costCredinta: 80 });
    expect(TECHS.clopot_alarma.only).toBeUndefined();
    expect(TECHS.acatist_recolta.only).toBeUndefined();
    expect(TECHS.cutia_pos.only).toBeUndefined();

    for (const f of PLAYABLE_FACTION_IDS) {
      const exclusives = faithTechIds.filter((id) => TECHS[id].only === f);
      expect(exclusives).toHaveLength(1);
    }
    expect(TECHS.voronet_albastru).toMatchObject({ era: 1, only: 'moldova', costCredinta: 45 });
    expect(TECHS.camera_impacarii).toMatchObject({ era: 1, only: 'ardeal', costCredinta: 45 });
    expect(TECHS.acatist_prioritar).toMatchObject({ era: 1, only: 'tara', costCredinta: 50 });
    expect(TECHS.slujba_iute).toMatchObject({ era: 1, only: 'oltenia', costCredinta: 50 });
    expect(TECHS.pelerinaj_mare).toMatchObject({ era: 1, only: 'dobrogea', costCredinta: 45 });
  });

  it('registers PREOT on every faction and exports priest lines', () => {
    expect(PREOT).toEqual({
      name: 'Preot',
      hp: 35,
      damage: 0,
      cooldown: 10,
      costPrune: 20,
      costLemn: 0,
      costCredinta: 15,
      trainTicks: 100,
      speedPercent: 95,
    });
    expect(isFighter('preot')).toBe(true);
    for (const f of ALL_FACTION_IDS) {
      expect(FACTIONS[f].units.preot).toEqual(PREOT);
    }
    expect(PRIEST_LINES.select.length).toBeGreaterThan(0);
    expect(PRIEST_SPECIAL_LINES.heal.length).toBeGreaterThan(0);
    expect(PRIEST_SPECIAL_LINES.chant.length).toBeGreaterThan(0);
    expect(PRIEST_SPECIAL_LINES.convert.length).toBeGreaterThan(0);
    expect(PRIEST_SPECIAL_LINES.blessing.length).toBeGreaterThan(0);
  });
});

describe('churches, faith economy and faith victory', () => {
  function churchArena(options: { peaceful?: boolean; haraci?: boolean; seed?: number } = {}): World {
    const map = mapFromRows([
      '..............ff',
      '..............ff',
      ...Array.from({ length: 18 }, () => '.'.repeat(40)),
      '~'.repeat(40),
    ].map((r) => (r.length < 40 ? r + '.'.repeat(40 - r.length) : r)));
    const world = new World({ seed: options.seed ?? 1600, map, haraci: options.haraci ?? false, peaceful: options.peaceful });
    world.placeBuilding('curte', 'ardeal', 1, 2, true);
    world.placeBuilding('curte', 'moldova', 35, 2, true);
    world.placeBuilding('curte', 'tara', 1, 15, true);
    world.placeBuilding('curte', 'dobrogea', 35, 15, true);
    world.placeBuilding('curte', 'oltenia', 18, 15, true);
    for (const f of PLAYABLE_FACTION_IDS) world.era[f] = 1;
    return world;
  }

  it('applies church wood+food costs, HP/build-time modifiers, and Ardeal garrison firepower', () => {
    const world = churchArena();
    expect(world.buildingCost('moldova', 'biserica')).toBe(75);
    expect(world.buildingFoodCost('moldova', 'biserica')).toBe(25);
    expect(world.buildingCost('tara', 'biserica')).toBe(90);
    expect(world.buildingFoodCost('tara', 'biserica')).toBe(30);
    expect(world.buildingFoodCost('ardeal', 'livada')).toBe(0);

    // Requires BOTH wood and food
    const builder = world.spawnUnit('moldova', 28, 4, 'taran');
    world.stock.moldova.lemn = 75;
    world.stock.moldova.prune = 24;
    expect(world.canAfford('moldova', 'biserica')).toBe(false);
    world.issue({ type: 'build', faction: 'moldova', unitIds: [builder.id], kind: 'biserica', tx: 29, ty: 4 });
    world.step();
    expect(world.buildingAt(29, 4)).toBeUndefined();
    expect(world.stock.moldova.lemn).toBe(75);

    world.stock.moldova.prune = 25;
    expect(world.canAfford('moldova', 'biserica')).toBe(true);
    world.issue({ type: 'build', faction: 'moldova', unitIds: [builder.id], kind: 'biserica', tx: 29, ty: 4 });
    world.step();
    const mChurch = world.buildingAt(29, 4)!;
    expect(mChurch).toBeDefined();
    expect(mChurch.maxHp).toBe(520);
    // Builder was adjacent, so step() immediately did 1 tick of work (140 -> 139)
    expect(mChurch.buildLeft).toBe(139);
    expect(world.garrisonCap(mChurch)).toBe(0);
    expect(world.stock.moldova.lemn).toBe(0);
    expect(world.stock.moldova.prune).toBe(0);

    // buildLine also deducts wood + food per placed church
    world.stock.tara.lemn = 180;
    world.stock.tara.prune = 35; // only enough food for 1 Tara church (30), not 2
    world.issue({
      type: 'buildLine',
      faction: 'tara',
      unitIds: [],
      kind: 'biserica',
      tiles: [
        [6, 15],
        [9, 15],
      ],
    });
    world.step();
    expect(world.buildings.filter((b) => b.faction === 'tara' && b.kind === 'biserica')).toHaveLength(1);
    expect(world.stock.tara.lemn).toBe(90);
    expect(world.stock.tara.prune).toBe(5);
    expect(world.buildingAt(6, 15)!.maxHp).toBe(598);

    // Ardeal fortified church: +50% faction HP * 135% church HP = 1053, 236 build ticks, 6 garrison cap & fires defensively
    const aSite = world.placeBuilding('biserica', 'ardeal', 6, 2, false);
    expect(aSite.maxHp).toBe(1053);
    expect(aSite.buildLeft).toBe(236);
    const aChurch = world.placeBuilding('biserica', 'ardeal', 9, 2, true);
    expect(world.garrisonCap(aChurch)).toBe(6);
    expect(world.describeTarget('ardeal', aChurch.tx, aChurch.ty)).toBe('garrison');
    const p = world.spawnUnit('ardeal', 9, 4, 'taran');
    world.issue({ type: 'garrison', faction: 'ardeal', unitIds: [p.id], buildingId: aChurch.id });
    run(world, 25);
    expect(world.garrisonCount(aChurch)).toBe(1);
    const raider = world.spawnUnit('moldova', 11, 4, 'ostas');
    const hpBefore = raider.hp;
    run(world, 15);
    expect(raider.hp).toBeLessThan(hpBefore);

    const dChurch = world.placeBuilding('biserica', 'dobrogea', 30, 15, true);
    expect(dChurch.maxHp).toBe(416);
  });

  it('generates Faith passively with diminishing returns and integer faithFrac hundredths', () => {
    const world = churchArena();
    world.placeBuilding('biserica', 'ardeal', 6, 2, true);
    run(world, 200); // 10 pulses -> 10 Credință
    expect(world.stock.ardeal.credinta).toBe(10);
    expect(world.faithFrac.ardeal).toBe(0);

    // Diminishing returns across 5 churches: 100 + 70 + 50 + 30 + 30 = 280 hundredths / 20 ticks
    world.stock.ardeal.credinta = 0;
    for (let i = 0; i < 4; i++) world.placeBuilding('biserica', 'ardeal', 9 + i * 3, 2, true);
    run(world, 100); // 5 pulses * 280 = 1400 -> 14 Credință
    expect(world.stock.ardeal.credinta).toBe(14);
    expect(world.faithFrac.ardeal).toBe(0);

    // Moldova +25% (125 hundredths / 20 ticks) and voronet_albastru +20% (145 hundredths / 20 ticks)
    const mChurch = world.placeBuilding('biserica', 'moldova', 28, 2, true);
    run(world, 80); // 4 * 125 = 500 -> 5 Credință
    expect(world.stock.moldova.credinta).toBe(5);
    expect(world.faithFrac.moldova).toBe(0);

    world.researched.moldova.push('voronet_albastru');
    world.stock.moldova.credinta = 0;
    run(world, 40); // 2 * 145 = 290 -> +2 Credință, 90 hundredths remainder
    expect(world.stock.moldova.credinta).toBe(2);
    expect(world.faithFrac.moldova).toBe(90);
    expect(Number.isInteger(world.faithFrac.moldova)).toBe(true);
    expect(mChurch.faithTick).toBeGreaterThan(0);
  });

  it('triggers Moldova voronet bowPause and +20% workBoost on Church completion and Blessing', () => {
    const world = churchArena();
    const nearBuilder = world.spawnUnit('moldova', 31, 4, 'taran');
    const farPeasant = world.spawnUnit('moldova', 20, 4, 'taran');
    const site = world.placeBuilding('biserica', 'moldova', 29, 2, false);
    site.buildLeft = 2;
    world.issue({ type: 'act', faction: 'moldova', unitIds: [nearBuilder.id], tx: site.tx, ty: site.ty });
    run(world, 5);
    expect(site.done).toBe(true);
    expect(nearBuilder.bowPause).toBeGreaterThan(0);
    expect(nearBuilder.workBoost).toBeGreaterThan(0);
    expect(farPeasant.workBoost).toBe(0);
    expect(
      world.drainEvents().some((e) => e.type === 'churchQuirk' && e.faction === 'moldova' && e.quirk === 'voronet'),
    ).toBe(true);

    // Compare gathering speed with workBoost vs without workBoost
    const gatherTime = (boosted: boolean) => {
      const w = churchArena();
      const peasant = w.spawnUnit('moldova', 13, 0, 'taran');
      if (boosted) peasant.workBoost = 200;
      const before = w.stock.moldova.lemn;
      w.issue({ type: 'act', faction: 'moldova', unitIds: [peasant.id], tx: 14, ty: 0 });
      let ticks = 0;
      while (w.stock.moldova.lemn === before && ticks < 200) {
        w.step();
        ticks++;
      }
      return ticks;
    };
    expect(gatherTime(true)).toBeLessThan(gatherTime(false));

    // With voronet_albastru, blessing sets bowPause=20 and workBoost=300 (decremented by 1 on that tick)
    world.researched.moldova.push('voronet_albastru');
    world.stock.moldova.credinta = BLESSING_COST;
    nearBuilder.bowPause = 0;
    nearBuilder.workBoost = 0;
    world.issue({ type: 'blessing', faction: 'moldova', buildingId: site.id });
    world.step();
    expect(nearBuilder.bowPause).toBe(BLESSING_PAUSE_TICKS - 1);
    expect(nearBuilder.workBoost).toBe(299);
  });

  it('triggers Ardeal biertan reconciliation, scandal/drink immunity, and camera_impacarii', () => {
    const world = churchArena();
    const church = world.placeBuilding('biserica', 'ardeal', 6, 2, true);
    const troubled = world.spawnUnit('ardeal', 8, 5, 'ostas');
    troubled.stun = 40;
    troubled.drink = 25;
    troubled.hp = troubled.maxHp - 20;
    run(world, 10);
    expect(troubled.stun).toBe(0);
    expect(troubled.drink).toBe(0);
    expect(troubled.bowPause).toBe(20);
    expect(troubled.hp).toBe(troubled.maxHp - 5);
    expect(troubled.scandalImmune).toBe(300);
    expect(
      world.drainEvents().some((e) => e.type === 'churchQuirk' && e.faction === 'ardeal' && e.quirk === 'biertan'),
    ).toBe(true);

    // While scandalImmune > 0, unit ignores both scandal stuns and drink stuns
    const smecher = world.spawnUnit('moldova', 8, 6, 'smecher');
    smecher.scandalIn = 1;
    world.stock.ardeal.palinca = 3;
    world.step();
    expect(troubled.stun).toBe(0);
    world.issue({ type: 'ability', faction: 'ardeal' });
    world.step();
    expect(troubled.drink).toBe(0);

    // camera_impacarii: garrisoned peasants heal +2 HP/10 ticks & nearby fighters take -15% incoming damage
    world.researched.ardeal.push('camera_impacarii');
    const peasant = world.spawnUnit('ardeal', 6, 4, 'taran');
    peasant.hp = 10;
    world.issue({ type: 'garrison', faction: 'ardeal', unitIds: [peasant.id], buildingId: church.id });
    run(world, 25);
    expect(world.garrisonCount(church)).toBe(1);
    const hpGarrisoned = church.garrison![0]!.hp;
    run(world, 20);
    expect(church.garrison![0]!.hp).toBeGreaterThan(hpGarrisoned);

    // Fighter damage reduction near church (-15% on Moldova's 7 dmg -> 5)
    const hitNearChurch = (hasTech: boolean) => {
      const w = churchArena();
      w.placeBuilding('biserica', 'ardeal', 6, 2, true);
      if (hasTech) w.researched.ardeal.push('camera_impacarii');
      const defender = w.spawnUnit('ardeal', 7, 5, 'ostas');
      const attacker = w.spawnUnit('moldova', 8, 5, 'ostas');
      w.issue({ type: 'attack', faction: 'moldova', unitIds: [attacker.id], targetId: defender.id });
      run(w, 2);
      return defender.maxHp - defender.hp;
    };
    expect(hitNearChurch(false)).toBe(7);
    expect(hitNearChurch(true)).toBe(5);
  });

  it('triggers Tara brancoveanu enemy-only skimming (cap 3) and acatist_prioritar bribes', () => {
    const world = churchArena();
    const church = world.placeBuilding('biserica', 'tara', 10, 12, true);
    // Friendly unit near church must NEVER be skimmed (use taran so it doesn't attack test units)
    world.spawnUnit('tara', 11, 14, 'taran');
    world.stock.tara.credinta = 0;
    world.stock.moldova.credinta = 10;

    // 2 Moldova peasants + 2 Ottoman Hamali within 6 tiles (peasants don't fight each other; cap 3 per 60-tick pulse)
    world.spawnUnit('moldova', 11, 15, 'taran');
    world.spawnUnit('moldova', 12, 15, 'taran');
    world.spawnUnit(RAIDERS, 13, 15, 'taran');
    world.spawnUnit(RAIDERS, 14, 15, 'taran');
    // 1 Moldova unit at 7.5 tiles (out of 6-tile base radius)
    world.spawnUnit('moldova', 18, 13, 'taran');

    run(world, 60);
    // 3 passive pulses (20, 40, 60 -> +3) + capped 3 skimmed (2 from Moldova 10->8, 1 from Raider stays 0) = +6
    expect(world.stock.tara.credinta).toBe(6);
    expect(world.stock.moldova.credinta).toBe(8);
    expect(world.stock[RAIDERS].credinta).toBe(0);
    expect(
      world.drainEvents().some((e) => e.type === 'churchQuirk' && e.faction === 'tara' && e.quirk === 'brancoveanu'),
    ).toBe(true);

    // Clear close enemies; place 1 enemy at 7 tiles and verify acatist_prioritar expands radius 6 -> 8
    world.units.length = 0;
    world.spawnUnit('moldova', 18, 13, 'ostas'); // ~7 tiles from center (11, 13)
    world.stock.moldova.credinta = 5;
    const beforeNoTech = world.stock.tara.credinta;
    run(world, 60);
    expect(world.stock.moldova.credinta).toBe(5);
    expect(world.stock.tara.credinta).toBe(beforeNoTech + 3); // passive only

    world.researched.tara.push('acatist_prioritar');
    run(world, 60);
    expect(world.stock.moldova.credinta).toBe(4); // skimmed at 7 tiles!
    expect(world.stock.tara.credinta).toBe(beforeNoTech + 3 + 3 + 1);

    // acatist_prioritar grants +15 Credință on successful bribes
    const bribeWorld = churchArena({ seed: 1 });
    bribeWorld.researched.tara.push('acatist_prioritar');
    bribeWorld.stock.tara.prune = 200;
    const site = bribeWorld.placeBuilding('livada', 'tara', 6, 15, false);
    const credBeforeBribe = bribeWorld.stock.tara.credinta;
    bribeWorld.issue({ type: 'bribe', faction: 'tara', buildingId: site.id });
    bribeWorld.step();
    const bribeEv = bribeWorld.drainEvents().find((e) => e.type === 'bribe');
    expect(bribeEv?.type === 'bribe' && bribeEv.worked).toBe(true);
    expect(bribeWorld.stock.tara.credinta).toBe(credBeforeBribe + 15);
    expect(church.done).toBe(true);
  });

  it('triggers Dobrogea dervent pilgrimage food + speedBoost, and active Blessing + Oltenia horezu', () => {
    const world = churchArena();
    const dChurch = world.placeBuilding('biserica', 'dobrogea', 30, 15, true);
    const dPeasant = world.spawnUnit('dobrogea', 31, 17, 'taran');
    const pruneBefore = world.stock.dobrogea.prune;
    run(world, 40); // 2 pulses -> +1 Pește
    expect(world.stock.dobrogea.prune).toBe(pruneBefore + 1);
    world.researched.dobrogea.push('pelerinaj_mare');
    run(world, 40); // +2 Pește with pelerinaj_mare
    expect(world.stock.dobrogea.prune).toBe(pruneBefore + 3);

    // Dobrogea blessing gives bowPause=20 and speedBoost=200 to nearby peasants
    world.stock.dobrogea.credinta = BLESSING_COST;
    world.issue({ type: 'blessing', faction: 'dobrogea', buildingId: dChurch.id });
    world.step();
    expect(dPeasant.bowPause).toBe(19); // set to 20 in apply, decremented 1 in stepUnit
    expect(dPeasant.speedBoost).toBe(199);
    expect(dPeasant.blessedTicks).toBe(CHURCHES.dobrogea.blessingDuration - 1);
    expect(
      world.drainEvents().some((e) => e.type === 'churchQuirk' && e.faction === 'dobrogea' && e.quirk === 'dervent'),
    ).toBe(true);

    // speedBoost makes walking faster
    const walkDist = (boosted: boolean) => {
      const w = churchArena();
      const u = w.spawnUnit('dobrogea', 5, 10, 'taran');
      if (boosted) u.speedBoost = 50;
      w.issue({ type: 'move', faction: 'dobrogea', unitIds: [u.id], tx: 20, ty: 10 });
      run(w, 15);
      return u.x;
    };
    expect(walkDist(true)).toBeGreaterThan(walkDist(false));

    // Active blessing: 40 Credință, 450 cooldown, -30% dmg taken, +1 HP/10 ticks, scandal immunity, Oltenia 200t +15% dmg
    const oChurch = world.placeBuilding('biserica', 'oltenia', 18, 10, true);
    const oNear = world.spawnUnit('oltenia', 19, 12, 'ostas');
    const oFar = world.spawnUnit('oltenia', 5, 10, 'ostas');
    world.stock.oltenia.credinta = 39;
    expect(world.canBless('oltenia', oChurch)).toBe(false);
    world.stock.oltenia.credinta = 50;
    expect(world.canBless('oltenia', oChurch)).toBe(true);

    world.issue({ type: 'blessing', faction: 'oltenia', buildingId: oChurch.id });
    world.step();
    expect(world.stock.oltenia.credinta).toBe(10);
    expect(world.blessingCooldown.oltenia).toBe(BLESSING_COOLDOWN_TICKS - 1);
    expect(world.canBless('oltenia', oChurch)).toBe(false);
    expect(oNear.blessedTicks).toBe(199); // Oltenia blessingDuration = 200
    expect(oNear.bowPause).toBe(19);
    expect(oFar.blessedTicks).toBe(0);
    expect(world.drainEvents().some((e) => e.type === 'blessing' && e.faction === 'oltenia')).toBe(true);

    // Blessed regen (+1 HP every 10 ticks) & -30% incoming damage & +15% Oltenia damage
    oNear.bowPause = 0;
    oNear.hp = 30;
    run(world, 20);
    expect(oNear.hp).toBe(32);

    const vsBlessed = (blessed: boolean) => {
      const w = churchArena();
      const defender = w.spawnUnit('moldova', 20, 10, 'ostas');
      const attacker = w.spawnUnit('ardeal', 21, 10, 'ostas');
      attacker.drink = 0;
      if (blessed) defender.blessedTicks = 100;
      w.issue({ type: 'attack', faction: 'ardeal', unitIds: [attacker.id], targetId: defender.id });
      run(w, 2);
      return defender.maxHp - defender.hp;
    };
    expect(vsBlessed(false)).toBe(10);
    expect(vsBlessed(true)).toBe(7);

    const olteniaHit = (blessed: boolean) => {
      const w = churchArena();
      const attacker = w.spawnUnit('oltenia', 20, 10, 'ostas');
      const defender = w.spawnUnit('moldova', 21, 10, 'ostas');
      if (blessed) attacker.blessedTicks = 100;
      w.issue({ type: 'attack', faction: 'oltenia', unitIds: [attacker.id], targetId: defender.id });
      run(w, 2);
      return defender.maxHp - defender.hp;
    };
    expect(olteniaHit(true)).toBeGreaterThan(olteniaHit(false));
  });

  it('enforces faction-exclusive Faith techs, costCredinta, clopot_alarma, acatist_recolta, and cutia_pos', () => {
    const world = churchArena({ haraci: true });
    const mChurch = world.placeBuilding('biserica', 'moldova', 28, 2, true);
    const mTechs = world.availableTechs('moldova', mChurch);
    expect(mTechs).toContain('clopot_alarma');
    expect(mTechs).toContain('acatist_recolta');
    expect(mTechs).toContain('voronet_albastru');
    expect(mTechs).not.toContain('camera_impacarii');
    expect(mTechs).not.toContain('cutia_pos'); // Era 4
    expect(world.availableTechs(mChurch).map((t) => t.id)).toEqual(mTechs);

    // Rejects wrong-faction exclusive tech even if issued directly
    world.stock.moldova.credinta = 200;
    expect(world.canResearch('moldova', mChurch, 'camera_impacarii')).toBe(false);
    world.issue({ type: 'research', faction: 'moldova', buildingId: mChurch.id, techId: 'camera_impacarii' });
    world.step();
    expect(mChurch.researching).toBeNull();

    // Deducts & refunds costCredinta on research / cancelQueue
    world.issue({ type: 'research', faction: 'moldova', buildingId: mChurch.id, techId: 'clopot_alarma' });
    world.step();
    expect(world.stock.moldova.credinta).toBe(160);
    world.issue({ type: 'cancelQueue', faction: 'moldova', buildingId: mChurch.id });
    world.step();
    expect(world.stock.moldova.credinta).toBe(200);

    // Complete clopot_alarma -> +150 haraci.due and +30% faster garrisoned fire
    world.issue({ type: 'research', faction: 'moldova', buildingId: mChurch.id, techId: 'clopot_alarma' });
    run(world, 90);
    expect(world.hasTech('moldova', 'clopot_alarma')).toBe(true);

    const worldHaraci = churchArena({ haraci: true });
    worldHaraci.researched.ardeal.push('clopot_alarma');
    run(worldHaraci, HARACI_EVERY);
    expect(worldHaraci.haraci.ardeal.due).toBe(HARACI_DEADLINE + 150);
    expect(worldHaraci.haraci.moldova.due).toBe(HARACI_DEADLINE);

    // Garrisoned tower cooldown drops 30% with clopot_alarma
    const tower = worldHaraci.placeBuilding('turn', 'ardeal', 15, 5, true);
    const guard = worldHaraci.spawnUnit('ardeal', 15, 7, 'taran');
    worldHaraci.issue({ type: 'garrison', faction: 'ardeal', unitIds: [guard.id], buildingId: tower.id });
    run(worldHaraci, 20);
    const enemy = worldHaraci.spawnUnit('moldova', 17, 6, 'ostas');
    enemy.hp = 500;
    worldHaraci.step();
    expect(tower.sawLeft).toBe(7); // Math.floor(11 * 70 / 100) = 7

    // acatist_recolta speeds up gather & causes deterministic RNG bowPause
    const harvestTicks = (hasTech: boolean) => {
      const w = churchArena();
      if (hasTech) w.researched.moldova.push('acatist_recolta');
      const p = w.spawnUnit('moldova', 13, 0, 'taran');
      const before = w.stock.moldova.lemn;
      w.issue({ type: 'act', faction: 'moldova', unitIds: [p.id], tx: 14, ty: 0 });
      let t = 0;
      while (w.stock.moldova.lemn === before && t < 200) {
        w.step();
        t++;
      }
      return t;
    };
    expect(harvestTicks(true)).toBeLessThan(harvestTicks(false));

    // acatist_recolta deterministically triggers bowPause = 15 occasionally during active work
    const wAcatist = churchArena();
    wAcatist.researched.moldova.push('acatist_recolta');
    const orchard = wAcatist.placeBuilding('livada', 'moldova', 16, 4, true);
    const p1 = wAcatist.spawnUnit('moldova', 16, 4, 'taran');
    const p2 = wAcatist.spawnUnit('moldova', 17, 4, 'taran');
    const p3 = wAcatist.spawnUnit('moldova', 16, 5, 'taran');
    wAcatist.issue({ type: 'act', faction: 'moldova', unitIds: [p1.id, p2.id, p3.id], tx: orchard.tx, ty: orchard.ty });
    let sawBowPause = false;
    for (let i = 0; i < 1500 && !sawBowPause; i++) {
      wAcatist.step();
      if ([p1, p2, p3].some((p) => p.bowPause > 0)) sawBowPause = true;
    }
    expect(sawBowPause).toBe(true);

    // cutia_pos (Era 4): +2 lemn and +2 prune every 60 ticks when >= 2 friendly units within 6 * SUB
    world.era.moldova = 4;
    expect(world.availableTechs('moldova', mChurch)).toContain('cutia_pos');
    world.researched.moldova.push('cutia_pos');
    const lemn0 = world.stock.moldova.lemn;
    const prune0 = world.stock.moldova.prune;
    run(world, 60); // 0 friendly units near mChurch -> no cutia_pos bonus
    expect(world.stock.moldova.lemn).toBe(lemn0);
    expect(world.stock.moldova.prune).toBe(prune0);

    world.spawnUnit('moldova', 28, 4, 'taran');
    world.spawnUnit('moldova', 29, 4, 'taran');
    run(world, 60);
    expect(world.stock.moldova.lemn).toBe(lemn0 + 2);
    expect(world.stock.moldova.prune).toBe(prune0 + 2);
  });

  it('handles Faith Victory countdown, church destruction penalty, cancellation, and Peaceful mode', () => {
    const world = churchArena();
    // 500 Credință WITHOUT a finished church does not start countdown
    world.stock.moldova.credinta = FAITH_VICTORY_GOAL;
    run(world, 5);
    expect(world.faithCountdown.moldova).toBe(0);

    // Building 2 churches starts countdown once 1 finishes
    const church1 = world.placeBuilding('biserica', 'moldova', 28, 2, true);
    const church2 = world.placeBuilding('biserica', 'moldova', 31, 2, true);
    world.step();
    expect(world.faithCountdown.moldova).toBe(FAITH_VICTORY_TICKS);
    expect(
      world.drainEvents().some((e) => e.type === 'faithCountdown' && e.faction === 'moldova' && e.started === true),
    ).toBe(true);

    // Destroying 1 church deducts 150 Credință (500 -> 350), cancelling countdown
    church1.hp = 0;
    world.step();
    expect(world.stock.moldova.credinta).toBe(FAITH_VICTORY_GOAL - FAITH_CHURCH_LOSS);
    expect(world.faithCountdown.moldova).toBe(0);
    const evs = world.drainEvents();
    expect(evs.some((e) => e.type === 'churchDestroyed' && e.faction === 'moldova' && e.lostFaith === 150)).toBe(true);
    expect(evs.some((e) => e.type === 'faithCountdown' && e.faction === 'moldova' && e.started === false)).toBe(true);

    // Even with 700 Credință, losing the LAST church cancels countdown
    world.stock.moldova.credinta = 700;
    world.step();
    expect(world.faithCountdown.moldova).toBe(FAITH_VICTORY_TICKS);
    church2.hp = 0;
    world.step();
    expect(world.stock.moldova.credinta).toBe(700 - FAITH_CHURCH_LOSS);
    expect(world.faithCountdown.moldova).toBe(0);

    // Spending Faith voluntarily below 500 cancels countdown; holding >= 500 for 600 ticks wins with reason='faith'
    const church3 = world.placeBuilding('biserica', 'moldova', 28, 6, true);
    world.stock.moldova.credinta = 520;
    world.step();
    expect(world.faithCountdown.moldova).toBe(FAITH_VICTORY_TICKS);
    world.issue({ type: 'blessing', faction: 'moldova', buildingId: church3.id });
    world.step();
    expect(world.stock.moldova.credinta).toBe(480);
    expect(world.faithCountdown.moldova).toBe(0);

    world.stock.moldova.credinta = FAITH_VICTORY_GOAL;
    world.step(); // starts countdown at 600
    run(world, FAITH_VICTORY_TICKS - 1);
    expect(world.winner).toBeNull();
    world.step();
    expect(world.winner).toBe('moldova');
    expect(world.winReason).toBe('faith');
    expect(
      world.drainEvents().some((e) => e.type === 'won' && e.faction === 'moldova' && e.reason === 'faith'),
    ).toBe(true);

    // Peaceful mode NEVER triggers Faith Victory countdown or winner
    const peaceful = churchArena({ peaceful: true });
    peaceful.placeBuilding('biserica', 'moldova', 28, 2, true);
    peaceful.stock.moldova.credinta = 600;
    run(peaceful, FAITH_VICTORY_TICKS + 50);
    expect(peaceful.faithCountdown.moldova).toBe(0);
    expect(peaceful.winner).toBeNull();
  });

  it('restores both current and legacy v1 snapshots cleanly and keeps deterministic checksums', () => {
    const setupWorld = () => {
      const w = churchArena();
      const church = w.placeBuilding('biserica', 'moldova', 28, 2, true);
      const u = w.spawnUnit('moldova', 29, 4, 'ostas');
      w.stock.moldova.credinta = 510;
      w.issue({ type: 'blessing', faction: 'moldova', buildingId: church.id });
      run(w, 25);
      w.stock.moldova.credinta = 505;
      run(w, 15);
      return { w, u, church };
    };

    const { w: worldA } = setupWorld();
    const { w: worldB } = setupWorld();
    expect(worldA.checksum()).toBe(worldB.checksum());

    // Round-trip current snapshot
    const snap = JSON.parse(JSON.stringify(worldA.toSnapshot()));
    const restored = World.fromSnapshot(snap);
    expect(restored.checksum()).toBe(worldA.checksum());
    expect(restored.faithCountdown.moldova).toBe(worldA.faithCountdown.moldova);
    expect(restored.blessingCooldown.moldova).toBe(worldA.blessingCooldown.moldova);
    run(worldA, 100);
    run(restored, 100);
    expect(restored.checksum()).toBe(worldA.checksum());

    // Legacy v1 snapshot without any Faith fields restores safely with 0/false/null defaults
    const legacy = JSON.parse(JSON.stringify(worldB.toSnapshot()));
    delete legacy.peaceful;
    delete legacy.faithFrac;
    delete legacy.blessingCooldown;
    delete legacy.faithCountdown;
    delete legacy.winReason;
    for (const f of ALL_FACTION_IDS) delete legacy.stock[f].credinta;
    for (const u of legacy.units) {
      delete u.blessedTicks;
      delete u.scandalImmune;
      delete u.workBoost;
      delete u.speedBoost;
      delete u.bowPause;
    }
    for (const b of legacy.buildings) delete b.faithTick;

    const fromLegacy = World.fromSnapshot(legacy);
    expect(fromLegacy.peaceful).toBe(false);
    expect(fromLegacy.winReason).toBeNull();
    expect(fromLegacy.stock.moldova.credinta).toBe(0);
    expect(fromLegacy.faithFrac.moldova).toBe(0);
    expect(fromLegacy.blessingCooldown.moldova).toBe(0);
    expect(fromLegacy.faithCountdown.moldova).toBe(0);
    for (const u of fromLegacy.units) {
      expect(u.blessedTicks).toBe(0);
      expect(u.scandalImmune).toBe(0);
      expect(u.workBoost).toBe(0);
      expect(u.speedBoost).toBe(0);
      expect(u.bowPause).toBe(0);
    }
    expect(Number.isInteger(fromLegacy.checksum())).toBe(true);
    run(fromLegacy, 30);
    expect(Number.isInteger(fromLegacy.checksum())).toBe(true);
  });
});

describe('priest mechanics (heal, cleanse, wololo) and AI faith awareness', () => {
  function priestArena(options: { peaceful?: boolean } = {}): World {
    const map = mapFromRows(Array.from({ length: 22 }, () => '.'.repeat(40)));
    const world = new World({ seed: 1600, map, haraci: false, peaceful: options.peaceful });
    world.placeBuilding('curte', 'ardeal', 1, 2, true);
    world.placeBuilding('curte', 'moldova', 35, 2, true);
    world.placeBuilding('curte', 'oltenia', 18, 16, true);
    world.placeBuilding('curte', 'dobrogea', 35, 16, true);
    for (const f of PLAYABLE_FACTION_IDS) world.era[f] = 1;
    return world;
  }

  it('priest first-unit Faith waiver, accurate cancelQueue refund, and praying Faith generation', () => {
    const world = priestArena();
    const church = world.placeBuilding('biserica', 'ardeal', 6, 2, true);

    expect(world.unitCost('ardeal', 'taran')).toEqual({ prune: 22, lemn: 0, credinta: 0, fier: 0, tabla: 0 });
    expect(world.unitCost('ardeal', 'preot')).toEqual({ prune: 20, lemn: 0, credinta: 0, fier: 0, tabla: 0 });

    world.stock.ardeal.prune = 100;
    world.stock.ardeal.credinta = 0;
    expect(world.canTrain('ardeal', church, 'preot')).toBe(true);

    // Queue 1st Priest with 0 Credință; cost for 2nd becomes 15
    world.issue({ type: 'train', faction: 'ardeal', buildingId: church.id, kind: 'preot' });
    world.step();
    expect(church.queue).toEqual(['preot']);
    expect(world.stock.ardeal.credinta).toBe(0);
    expect(world.unitCost('ardeal', 'preot').credinta).toBe(15);
    expect(world.canTrain('ardeal', church, 'preot')).toBe(false);

    // Cancelling the waived 1st Priest MUST NOT mint free Faith
    world.issue({ type: 'cancelQueue', faction: 'ardeal', buildingId: church.id });
    world.step();
    expect(church.queue).toEqual([]);
    expect(world.stock.ardeal.credinta).toBe(0);

    // Queue 1st (free) + 2nd (15 Credință); cancelling 2nd refunds 15, cancelling 1st refunds 0
    world.stock.ardeal.credinta = 20;
    world.issue({ type: 'train', faction: 'ardeal', buildingId: church.id, kind: 'preot' });
    world.issue({ type: 'train', faction: 'ardeal', buildingId: church.id, kind: 'preot' });
    world.step();
    expect(church.queue).toEqual(['preot', 'preot']);
    expect(world.stock.ardeal.credinta).toBe(5);
    world.issue({ type: 'cancelQueue', faction: 'ardeal', buildingId: church.id });
    world.step();
    expect(world.stock.ardeal.credinta).toBe(20);
    world.issue({ type: 'cancelQueue', faction: 'ardeal', buildingId: church.id });
    world.step();
    expect(world.stock.ardeal.credinta).toBe(20);
    expect(church.queue).toEqual([]);

    // If 1st (waived) Priest spawns then dies while 2nd (15 Credință) is still queued, cancelling 2nd refunds 15
    world.issue({ type: 'train', faction: 'ardeal', buildingId: church.id, kind: 'preot' });
    world.issue({ type: 'train', faction: 'ardeal', buildingId: church.id, kind: 'preot' });
    run(world, 101); // 1st spawns, 2nd still in queue
    const spawnedPriest = world.units.find((u) => u.faction === 'ardeal' && u.kind === 'preot')!;
    expect(spawnedPriest).toBeDefined();
    expect(church.queue).toEqual(['preot']);
    expect(world.stock.ardeal.credinta).toBe(10); // 5 + 5 passive Church Faith over 101 ticks
    world.drainEvents();
    spawnedPriest.hp = 0;
    world.step(); // removes dead 1st Priest; 2nd still in queue
    expect(
      world.drainEvents().some((e) => e.type === 'died' && e.unitId === spawnedPriest.id && e.kind === 'preot'),
    ).toBe(true);
    world.issue({ type: 'cancelQueue', faction: 'ardeal', buildingId: church.id });
    world.step();
    expect(church.queue).toEqual([]);
    expect(world.stock.ardeal.credinta).toBe(25);
    world.stock.ardeal.credinta = 0;

    // Praying idle Priest within 4*SUB of a finished friendly Church adds +35 hundredths per 20 ticks (once, even near 2 Churches)
    world.stock.ardeal.credinta = 0;
    world.faithFrac.ardeal = 0;
    const priest = world.spawnUnit('ardeal', 8, 3, 'preot');
    run(world, 20); // 100 (Church 1) + 35 (Priest) = 135
    expect(world.stock.ardeal.credinta).toBe(1);
    expect(world.faithFrac.ardeal).toBe(35);

    world.placeBuilding('biserica', 'ardeal', 9, 2, true); // also within 4*SUB of priest
    run(world, 20); // 135 + 100 (Church 1) + 70 (Church 2) + 35 (Priest once) = 340
    expect(world.stock.ardeal.credinta).toBe(3);
    expect(world.faithFrac.ardeal).toBe(40);
    expect(priest.order.type).toBe('idle');
  });

  it('priest passive heal, cleanse (not bowPause), Dobrogea/pelerinaj_mare bonuses, and no melee suicide', () => {
    const world = priestArena();
    const priest = world.spawnUnit('ardeal', 10, 6, 'preot');
    const hurtMost = world.spawnUnit('ardeal', 11, 6, 'ostas');
    hurtMost.hp = 20;
    const hurtLess = world.spawnUnit('ardeal', 12, 6, 'ostas');
    hurtLess.hp = 35;
    const stunned = world.spawnUnit('ardeal', 10, 7, 'taran');
    stunned.stun = 40;
    stunned.drink = 20;
    const bowing = world.spawnUnit('ardeal', 11, 7, 'taran');
    bowing.bowPause = 20;
    const farHurt = world.spawnUnit('ardeal', 20, 6, 'ostas');
    farHurt.hp = 10;

    world.step(); // tick 0 % 10 === 0
    expect(hurtMost.hp).toBe(24);
    expect(hurtLess.hp).toBe(35);
    expect(farHurt.hp).toBe(10);
    expect(stunned.stun).toBe(0);
    expect(stunned.drink).toBe(0);
    expect(bowing.bowPause).toBe(19);
    expect(
      world
        .drainEvents()
        .some((e) => e.type === 'cleanse' && e.priestId === priest.id && e.targetId === stunned.id && e.faction === 'ardeal'),
    ).toBe(true);

    // Dobrogea Church +50% heal aura -> 6 HP, plus pelerinaj_mare (+2) -> 8 HP near church / 6 HP away
    const dChurch = world.placeBuilding('biserica', 'dobrogea', 25, 6, true);
    const dPriest = world.spawnUnit('dobrogea', 27, 7, 'preot');
    const dHurt = world.spawnUnit('dobrogea', 28, 7, 'ostas');
    dHurt.hp = 10;
    run(world, 10); // tick 10 % 10 === 0
    expect(dHurt.hp).toBe(16);

    world.researched.dobrogea.push('pelerinaj_mare');
    run(world, 10); // tick 20 % 10 === 0 -> +8 HP
    expect(dHurt.hp).toBe(24);

    dChurch.hp = 0; // destroy Church so away from Dobrogea aura, pelerinaj_mare still adds +2 -> 6 HP
    world.step();
    run(world, 9); // reaches tick 30
    expect(dHurt.hp).toBe(30);

    // No melee suicide on attack building / attackMove / idle priority over auto-convert when ally needs heal
    const mCourt = world.courtOf('moldova')!;
    const p2 = world.spawnUnit('ardeal', 15, 10, 'preot');
    const woundedAlly = world.spawnUnit('ardeal', 16, 10, 'ostas');
    woundedAlly.hp = 10;
    const enemy = world.spawnUnit('moldova', 18, 10, 'ostas');
    enemy.drink = 500;
    run(world, 15);
    expect(woundedAlly.hp).toBeGreaterThanOrEqual(14);
    expect(p2.chantLeft).toBe(0); // prioritized healing wounded ally over auto-convert

    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [p2.id], targetId: mCourt.id });
    run(world, 40);
    expect(p2.order.type).not.toBe('attack');
    expect(mCourt.hp).toBe(mCourt.maxHp);

    world.issue({ type: 'attackMove', faction: 'ardeal', unitIds: [p2.id], tx: mCourt.tx, ty: mCourt.ty });
    run(world, 60);
    expect(p2.order.type).not.toBe('attack');
    expect(mCourt.hp).toBe(mCourt.maxHp);
    expect(dPriest.hp).toBeGreaterThan(0);
  });

  it('wololo conversion flips faction, respects cooldowns/leash/cap overflow/slujba_iute, and round-trips snapshots', () => {
    const world = priestArena();
    const priest = world.spawnUnit('ardeal', 10, 6, 'preot');
    const foe = world.spawnUnit('moldova', 14, 6, 'ostas');
    foe.hp = 100;
    foe.drink = 500;
    const allyGuard = world.spawnUnit('ardeal', 13, 6, 'ostas');
    allyGuard.drink = 500;

    // Ally attacking foe stops hitting once foe converts
    allyGuard.drink = 0;
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [allyGuard.id], targetId: foe.id });
    world.issue({ type: 'convert', faction: 'ardeal', unitIds: [priest.id], targetId: foe.id });
    world.step();
    expect(priest.chantTargetId).toBe(foe.id);
    expect(priest.chantLeft).toBe(34);
    expect(priest.path).toHaveLength(0);

    // Fill Ardeal to unitCap to prove conversion ignores unitCap overflow
    while (world.unitCount('ardeal') < world.unitCap('ardeal')) {
      world.spawnUnit('ardeal', 5, 10, 'taran');
    }
    const capBefore = world.unitCap('ardeal');
    const preConvertChecksum = world.checksum();
    const midSnap = JSON.parse(JSON.stringify(world.toSnapshot()));
    const midRestored = World.fromSnapshot(midSnap);
    expect(midRestored.checksum()).toBe(preConvertChecksum);

    run(world, 34); // completes 35-tick chant
    expect(foe.faction).toBe('ardeal');
    expect(foe.order.type).toBe('idle');
    expect(foe.bowPause).toBeGreaterThanOrEqual(9);
    expect(priest.convertCooldown).toBe(120);
    expect(priest.chantLeft).toBe(0);
    expect(priest.chantTargetId).toBe(0);
    expect(priest.order.type).toBe('idle');
    expect(world.unitCount('ardeal')).toBe(capBefore + 1);
    expect(allyGuard.order.type).toBe('idle');
    expect(world.checksum()).not.toBe(preConvertChecksum);
    expect(
      world
        .drainEvents()
        .some(
          (e) =>
            e.type === 'converted' &&
            e.unitId === foe.id &&
            e.fromFaction === 'moldova' &&
            e.toFaction === 'ardeal' &&
            e.priestId === priest.id,
        ),
    ).toBe(true);

    // Snapshot round-trip after conversion keeps mutated faction and cooldowns
    const postSnap = JSON.parse(JSON.stringify(world.toSnapshot()));
    const postRestored = World.fromSnapshot(postSnap);
    expect(postRestored.checksum()).toBe(world.checksum());
    expect(postRestored.getUnit(foe.id)?.faction).toBe('ardeal');
    expect(postRestored.getUnit(priest.id)?.convertCooldown).toBe(120);

    // Legacy snapshot without Priest fields restores safely with 0 defaults
    const legacy = JSON.parse(JSON.stringify(world.toSnapshot()));
    for (const u of legacy.units) {
      delete u.convertCooldown;
      delete u.chantLeft;
      delete u.chantTargetId;
    }
    const fromLegacy = World.fromSnapshot(legacy);
    expect(fromLegacy.getUnit(priest.id)?.convertCooldown).toBe(0);
    expect(fromLegacy.getUnit(priest.id)?.chantLeft).toBe(0);
    expect(fromLegacy.getUnit(priest.id)?.chantTargetId).toBe(0);

    // Manual convert during cooldown holds at 5*SUB without chanting until cooldown reaches 0
    foe.bowPause = 500;
    allyGuard.bowPause = 500;
    const foe2 = world.spawnUnit('moldova', 14, 7, 'ostas');
    foe2.drink = 500;
    world.issue({ type: 'convert', faction: 'ardeal', unitIds: [priest.id], targetId: foe2.id });
    run(world, 60);
    expect(priest.chantLeft).toBe(0);
    expect(foe2.faction).toBe('moldova');
    run(world, 60); // cooldown reaches 0
    expect(priest.convertCooldown).toBe(0);
    expect(priest.chantLeft).toBeGreaterThan(0);

    // Leash cancel > 7*SUB resets chant WITHOUT consuming cooldown
    const runner = world.spawnUnit('moldova', 22, 12, 'iscoada');
    const cPriest = world.spawnUnit('ardeal', 18, 12, 'preot');
    world.issue({ type: 'convert', faction: 'ardeal', unitIds: [cPriest.id], targetId: runner.id });
    world.step();
    expect(cPriest.chantLeft).toBeGreaterThan(0);
    world.issue({ type: 'move', faction: 'moldova', unitIds: [runner.id], tx: 33, ty: 12 });
    run(world, 25);
    expect(cPriest.chantLeft).toBe(0);
    expect(cPriest.chantTargetId).toBe(0);
    expect(cPriest.order.type).toBe('idle');
    expect(cPriest.convertCooldown).toBe(0);

    // Oltenia 28 ticks (56 vs enemy Priest) + slujba_iute (80 cooldown + 100 blessedTicks)
    const oPriest = world.spawnUnit('oltenia', 10, 14, 'preot');
    const mPriest = world.spawnUnit('moldova', 13, 14, 'preot');
    world.researched.oltenia.push('slujba_iute');
    world.issue({ type: 'convert', faction: 'oltenia', unitIds: [oPriest.id], targetId: mPriest.id });
    run(world, 55);
    expect(mPriest.faction).toBe('moldova');
    world.step(); // tick 56 completes 2 * 28 = 56
    expect(mPriest.faction).toBe('oltenia');
    expect(oPriest.convertCooldown).toBe(80);
    expect(mPriest.blessedTicks).toBeGreaterThanOrEqual(99);
    expect(mPriest.speedBoost).toBeGreaterThanOrEqual(99);
  });

  it('AI faith awareness: builds biserica in Era 1+, trains priests safely, and rallies vs faithCountdown only when attacks=true', () => {
    // Aggressive AI in Era 1 builds biserica and trains up to 2 priests
    const world = new World({ seed: 1600, haraci: false });
    const ai = new SkirmishAi('moldova', { attacks: true });
    world.era.moldova = 1;
    world.stock.moldova.lemn = 300;
    world.stock.moldova.prune = 300;
    world.stock.moldova.credinta = 30;
    for (let i = 0; i < 1500; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) ai.think(world);
    }
    const mChurch = world.buildings.find((b) => b.faction === 'moldova' && b.kind === 'biserica' && b.done);
    expect(mChurch).toBeDefined();
    expect(world.unitCount('moldova', 'preot')).toBeGreaterThanOrEqual(1);
    expect(world.unitCount('moldova', 'preot')).toBeLessThanOrEqual(2);

    // Aggressive AI rallies army to rival's nearest finished biserica when faithCountdown[rival] > 0, keeping preot out of building melee
    const arena = priestArena();
    const aChurch = arena.placeBuilding('biserica', 'ardeal', 6, 2, true);
    arena.stock.ardeal.credinta = FAITH_VICTORY_GOAL;
    const aggroAi = new SkirmishAi('moldova', { attacks: true });
    const mFighters = [0, 1, 2, 3].map((i) => arena.spawnUnit('moldova', 30, 5 + i, 'ostas'));
    const mPriest = arena.spawnUnit('moldova', 31, 6, 'preot');
    arena.step(); // starts faithCountdown.ardeal = 600
    expect(arena.faithCountdown.ardeal).toBe(FAITH_VICTORY_TICKS);
    for (let i = 0; i < 30; i++) {
      arena.step();
      if (arena.tick % AI_THINK_EVERY === 0) aggroAi.think(arena);
    }
    expect(
      mFighters.some((u) => u.order.type === 'attack' && u.order.target === aChurch.id),
    ).toBe(true);
    expect(mPriest.order.type).not.toBe('attack');

    // Lone Priest with NO idle fighters stays put instead of suiciding across the map
    const loneArena = priestArena();
    loneArena.placeBuilding('biserica', 'ardeal', 6, 2, true);
    loneArena.stock.ardeal.credinta = FAITH_VICTORY_GOAL;
    const loneAi = new SkirmishAi('moldova', { attacks: true });
    const lonePriest = loneArena.spawnUnit('moldova', 31, 6, 'preot');
    loneArena.step();
    expect(loneArena.faithCountdown.ardeal).toBe(FAITH_VICTORY_TICKS);
    for (let i = 0; i < 30; i++) {
      loneArena.step();
      if (loneArena.tick % AI_THINK_EVERY === 0) loneAi.think(loneArena);
    }
    expect(lonePriest.order.type).toBe('idle');

    // Quiet AI (attacks: false) NEVER attacks rival Churches even when faithCountdown > 0
    const quietArena = priestArena();
    const qTargetChurch = quietArena.placeBuilding('biserica', 'ardeal', 6, 2, true);
    quietArena.stock.ardeal.credinta = FAITH_VICTORY_GOAL;
    const quietAi = new SkirmishAi('moldova', { attacks: false });
    const qSoldiers = [0, 1, 2, 3].map((i) => quietArena.spawnUnit('moldova', 30, 5 + i, 'ostas'));
    quietArena.step();
    expect(quietArena.faithCountdown.ardeal).toBe(FAITH_VICTORY_TICKS);
    for (let i = 0; i < 100; i++) {
      quietArena.step();
      if (quietArena.tick % AI_THINK_EVERY === 0) quietAi.think(quietArena);
    }
    expect(qSoldiers.some((u) => u.order.type === 'attack')).toBe(false);
    expect(qTargetChurch.hp).toBe(qTargetChurch.maxHp);
  });

  it('priest review fixes: clears stale path on convert, preserves siege target on intercept conversion, and lets lone damaged priest auto-convert', () => {
    // 1. Redirecting a moving Priest via convert immediately clears old path & repaths toward target
    const w1 = priestArena();
    const movingPriest = w1.spawnUnit('ardeal', 15, 6, 'preot');
    w1.issue({ type: 'move', faction: 'ardeal', unitIds: [movingPriest.id], tx: 5, ty: 6 });
    w1.step();
    expect(movingPriest.path.length).toBeGreaterThan(0);
    const xBeforeRedirect = movingPriest.x;

    const eastFoe = w1.spawnUnit('moldova', 25, 6, 'ostas');
    eastFoe.drink = 500;
    w1.issue({ type: 'convert', faction: 'ardeal', unitIds: [movingPriest.id], targetId: eastFoe.id });
    w1.step();
    expect(movingPriest.x).toBeGreaterThan(xBeforeRedirect);
    expect(movingPriest.facing).toBe(1);

    // 2. Converting an interceptor restores friendly fighter's siege order.target instead of wiping it to idle
    const w2 = priestArena();
    const mCourt = w2.courtOf('moldova')!;
    const sieger = w2.spawnUnit('ardeal', 20, 6, 'ostas');
    const interceptor = w2.spawnUnit('moldova', 23, 6, 'ostas');
    interceptor.hp = 300;
    interceptor.drink = 500;
    const supportPriest = w2.spawnUnit('ardeal', 23, 10, 'preot');
    w2.issue({ type: 'attack', faction: 'ardeal', unitIds: [sieger.id], targetId: mCourt.id });
    run(w2, 6);
    expect(sieger.order).toMatchObject({ type: 'attack', target: mCourt.id, current: interceptor.id });

    w2.issue({ type: 'convert', faction: 'ardeal', unitIds: [supportPriest.id], targetId: interceptor.id });
    run(w2, 35);
    expect(interceptor.faction).toBe('ardeal');
    expect(sieger.order.type).toBe('attack');
    if (sieger.order.type === 'attack') {
      expect(sieger.order.target).toBe(mCourt.id);
      expect(sieger.order.current).toBe(mCourt.id);
    }

    // 3. Lone damaged Priest still self-heals on 10-tick aura yet auto-converts nearby enemy instead of stalling
    const w3 = priestArena();
    const lonePriest = w3.spawnUnit('ardeal', 15, 6, 'preot');
    lonePriest.hp = 10;
    const foe = w3.spawnUnit('moldova', 19, 6, 'ostas');
    foe.drink = 500;
    w3.step();
    expect(lonePriest.hp).toBe(14);
    expect(lonePriest.chantLeft).toBe(34);
    run(w3, 34);
    expect(foe.faction).toBe('ardeal');

    // Verify attackMove lone damaged Priest also auto-converts immediately
    const w4 = priestArena();
    const movePriest = w4.spawnUnit('ardeal', 15, 6, 'preot');
    movePriest.hp = 10;
    const foe4 = w4.spawnUnit('moldova', 19, 6, 'ostas');
    foe4.drink = 500;
    w4.issue({ type: 'attackMove', faction: 'ardeal', unitIds: [movePriest.id], tx: 22, ty: 6 });
    run(w4, 35);
    expect(foe4.faction).toBe('ardeal');
  });
});

describe('era monuments data', () => {
  it('defines 25 unique Monument names across all 5 playable factions and 5 eras plus otomani fallback', () => {
    const names = new Set<string>();
    for (const faction of PLAYABLE_FACTION_IDS) {
      const roster = MONUMENTS[faction];
      expect(roster).toHaveLength(5);
      for (const era of [0, 1, 2, 3, 4] as const) {
        const profile = roster[era];
        expect(profile.faction).toBe(faction);
        expect(profile.era).toBe(era);
        expect(profile.name.length).toBeGreaterThan(0);
        expect(profile.description.length).toBeGreaterThan(0);
        expect(profile.joke.length).toBeGreaterThan(0);
        expect(profile.civBonus.length).toBeGreaterThan(0);
        names.add(profile.name);
      }
    }
    expect(names.size).toBe(25);
    expect(MONUMENTS.otomani).toHaveLength(5);
    for (const era of [0, 1, 2, 3, 4] as const) {
      expect(MONUMENTS.otomani[era].faction).toBe('otomani');
      expect(MONUMENTS.otomani[era].era).toBe(era);
    }
  });

  it('registers monument_0..4 in BUILDINGS and BUILD_MENU with exact base stats', () => {
    const expected = [
      { kind: 'monument_0', era: 0, costLemn: 90, costPrune: 40, buildTicks: 150, hp: 700 },
      { kind: 'monument_1', era: 1, costLemn: 120, costPrune: 60, buildTicks: 180, hp: 850 },
      { kind: 'monument_2', era: 2, costLemn: 160, costPrune: 80, buildTicks: 210, hp: 1000 },
      { kind: 'monument_3', era: 3, costLemn: 200, costPrune: 100, buildTicks: 250, hp: 1250 },
      { kind: 'monument_4', era: 4, costLemn: 260, costPrune: 130, buildTicks: 280, hp: 1400 },
    ] as const;

    for (const row of expected) {
      expect(BUILD_MENU).toContain(row.kind);
      expect(BUILDINGS[row.kind]).toMatchObject({
        kind: row.kind,
        category: 'cultura',
        size: 3,
        blocks: true,
        trains: [],
        era: row.era,
        costLemn: row.costLemn,
        costPrune: row.costPrune,
        buildTicks: row.buildTicks,
        hp: row.hp,
      });
    }
  });

  it('matches exact key landmark names and modifiers', () => {
    expect(MONUMENTS.moldova[1]).toMatchObject({
      name: 'Bojdeuca lui Creangă',
      techTimeDiscountPercent: 20,
      trickleLemn: 15,
      tricklePrune: 15,
      trickleIntervalTicks: 500,
      periodicPauseTicks: 20,
      periodicPauseIntervalTicks: 600,
    });
    expect(MONUMENTS.ardeal[1]).toMatchObject({
      name: 'Cetatea Alba Carolina',
      hpOverride: 1200,
      buildTimePercent: 130,
      buildSpeedBonusPercent: 20,
    });
    expect(MONUMENTS.tara[3]).toMatchObject({
      name: 'Casa Poporului',
      hpOverride: 2200,
      popCapBonus: 12,
      costPercent: 140,
      buildTimePercent: 140,
      nearbyFighterArmorPercent: 15,
    });
    expect(MONUMENTS.oltenia[2]).toMatchObject({
      name: 'Coloana Infinitului',
      armyDamageBonusPercent: 15,
      faithBonusPercent: 15,
      periodicPauseTicks: 15,
      periodicPauseIntervalTicks: 550,
    });
    expect(MONUMENTS.dobrogea[2]).toMatchObject({
      name: 'Cazinoul din Constanța',
      periodicWearHp: 6,
      periodicWearIntervalTicks: 80,
      trickleLemn: 10,
      tricklePrune: 25,
      trickleIntervalTicks: 450,
    });
    expect(MONUMENTS.moldova[2]).toMatchObject({
      name: 'Palatul Culturii (Iași)',
      costPercent: 110,
      pruneCostPercent: 115,
      faithBonusPercent: 15,
      gatherBonusPercent: 15,
    });
  });

  it('provides monument lookup helpers and display names', () => {
    expect(isMonumentKind('monument_0')).toBe(true);
    expect(isMonumentKind('monument_4')).toBe(true);
    expect(isMonumentKind('biserica')).toBe(false);

    expect(monumentEraIndex('monument_0')).toBe(0);
    expect(monumentEraIndex('monument_4')).toBe(4);
    expect(monumentEraIndex('curte')).toBeNull();

    expect(monumentProfile('moldova', 'monument_1')?.name).toBe('Bojdeuca lui Creangă');
    expect(monumentProfile('moldova', 'biserica')).toBeUndefined();

    expect(monumentDisplayName('moldova', 'monument_4', true)).toContain('Autostrada A8');
    expect(monumentDisplayName('moldova', 'monument_4', true)).toBe(
      'Autostrada A8 (Șantier etern · 12%)',
    );
    expect(monumentDisplayName('moldova', 'monument_4', false)).toBe('Autostrada A8');
  });
});

describe('era monuments simulation mechanics, quirks, saves and AI', () => {
  function monumentArena(options: { haraci?: boolean; rows?: string[] } = {}): World {
    const map = mapFromRows(
      options.rows ?? [
        ...Array.from({ length: 24 }, () => '.'.repeat(42)),
        '~'.repeat(42),
      ],
    );
    const world = new World({ seed: 1600, map, haraci: options.haraci ?? false });
    world.placeBuilding('curte', 'ardeal', 1, 1, true);
    world.placeBuilding('curte', 'moldova', 36, 1, true);
    world.placeBuilding('curte', 'tara', 1, 17, true);
    world.placeBuilding('curte', 'oltenia', 18, 10, true);
    world.placeBuilding('curte', 'dobrogea', 36, 17, true);
    return world;
  }

  it('enforces limit-1 per faction per monument kind, allows rebuilding after destruction, and allows skipping earlier eras', () => {
    const world = monumentArena();
    const peasant = world.spawnUnit('moldova', 33, 5, 'taran');
    world.stock.moldova.lemn = 500;
    world.stock.moldova.prune = 500;

    expect(world.canBuild('moldova', 'monument_0')).toBe(true);
    expect(world.canPlace('monument_0', 30, 5, 'moldova')).toBe(true);

    // Building monument_0 succeeds once and immediately locks canBuild + canPlace even while unfinished
    world.issue({ type: 'build', faction: 'moldova', unitIds: [peasant.id], kind: 'monument_0', tx: 30, ty: 5 });
    world.step();
    const m0 = world.buildings.find((b) => b.faction === 'moldova' && b.kind === 'monument_0');
    expect(m0).toBeDefined();
    expect(m0!.done).toBe(false);
    expect(world.finishedMonuments('moldova')).toHaveLength(0);
    expect(world.canBuild('moldova', 'monument_0')).toBe(false);
    expect(world.canPlace('monument_0', 25, 5, 'moldova')).toBe(false);
    expect(world.drainEvents().some((e) => e.type === 'monumentStarted' && e.faction === 'moldova' && e.kind === 'monument_0')).toBe(true);

    // Duplicate build command is rejected cleanly without deducting resources
    const lemnBefore = world.stock.moldova.lemn;
    const pruneBefore = world.stock.moldova.prune;
    world.issue({ type: 'build', faction: 'moldova', unitIds: [peasant.id], kind: 'monument_0', tx: 25, ty: 5 });
    world.step();
    expect(world.buildings.filter((b) => b.faction === 'moldova' && b.kind === 'monument_0')).toHaveLength(1);
    expect(world.stock.moldova.lemn).toBe(lemnBefore);
    expect(world.stock.moldova.prune).toBe(pruneBefore);

    // Another faction (ardeal) CAN still build its own monument_0
    expect(world.canBuild('ardeal', 'monument_0')).toBe(true);

    // Destroying moldova's monument_0 unlocks the slot so it can be rebuilt
    m0!.hp = 0;
    world.step();
    expect(world.canBuild('moldova', 'monument_0')).toBe(true);
    expect(world.canPlace('monument_0', 30, 5, 'moldova')).toBe(true);

    // Advancing to Era 1 allows building monument_1 even with monument_0 unbuilt (catch-up friendly)
    world.era.moldova = 1;
    expect(world.canBuild('moldova', 'monument_1')).toBe(true);
  });

  it('applies monument costs, onStartPruneFee, pre-faction HP, buildTimePercent, garrison, arrows, and towerRangeFor', () => {
    const world = monumentArena();

    // Moldova Cetatea Neamțului: +15% cost (90->104, 40->46)
    expect(world.buildingCost('moldova', 'monument_0')).toBe(104);
    expect(world.buildingFoodCost('moldova', 'monument_0')).toBe(46);

    // Moldova Palatul Culturii: +10% lemn (160->176), +15% prune (80->92)
    world.era.moldova = 2;
    expect(world.buildingCost('moldova', 'monument_2')).toBe(176);
    expect(world.buildingFoodCost('moldova', 'monument_2')).toBe(92);

    // Țara Ateneul Român: onStartPruneFee 15 included in buildingFoodCost (80 + 15 = 95)
    world.era.tara = 2;
    expect(world.buildingFoodCost('tara', 'monument_2')).toBe(95);
    const tPeasant = world.spawnUnit('tara', 6, 15, 'taran');
    world.stock.tara.lemn = 200;
    world.stock.tara.prune = 94;
    expect(world.canAfford('tara', 'monument_2')).toBe(false);
    world.issue({ type: 'build', faction: 'tara', unitIds: [tPeasant.id], kind: 'monument_2', tx: 8, ty: 15 });
    world.step();
    expect(world.buildings.some((b) => b.faction === 'tara' && b.kind === 'monument_2')).toBe(false);
    expect(world.stock.tara.prune).toBe(94);

    // Invalid placement does NOT deduct fee
    world.stock.tara.prune = 95;
    expect(world.canAfford('tara', 'monument_2')).toBe(true);
    world.issue({ type: 'build', faction: 'tara', unitIds: [tPeasant.id], kind: 'monument_2', tx: 1, ty: 17 }); // overlaps curte
    world.step();
    expect(world.stock.tara.prune).toBe(95);

    // Valid placement deducts 95 prune and emits monumentStarted + monumentQuirk 'fee'
    world.issue({ type: 'build', faction: 'tara', unitIds: [tPeasant.id], kind: 'monument_2', tx: 8, ty: 15 });
    world.step();
    expect(world.stock.tara.prune).toBe(0);
    const evs = world.drainEvents();
    expect(evs.some((e) => e.type === 'monumentStarted' && e.faction === 'tara' && e.kind === 'monument_2')).toBe(true);
    expect(
      evs.some((e) => e.type === 'monumentQuirk' && e.faction === 'tara' && e.kind === 'monument_2' && e.kindTag === 'fee'),
    ).toBe(true);

    // Pre-faction HP & buildTimePercent
    world.era.ardeal = 1;
    const alba = world.placeBuilding('monument_1', 'ardeal', 6, 1, false);
    expect(alba.maxHp).toBe(1800); // 1200 * 1.5
    expect(alba.buildLeft).toBe(304); // floor(floor(180 * 1.3) * 1.3)

    world.era.tara = 3;
    expect(world.buildingCost('tara', 'monument_3')).toBe(140); // floor(280 * 0.5)
    expect(world.buildingFoodCost('tara', 'monument_3')).toBe(70); // floor(140 * 0.5)
    const casaPop = world.placeBuilding('monument_3', 'tara', 13, 15, false);
    expect(casaPop.maxHp).toBe(2200);
    expect(casaPop.buildLeft).toBe(350);

    // Cetatea Neamțului garrisonCap=4, describeTarget='garrison', firesArrows without & with garrison
    const cetatea = world.placeBuilding('monument_0', 'moldova', 25, 2, true);
    expect(world.garrisonCap(cetatea)).toBe(4);
    expect(world.describeTarget('moldova', cetatea.tx, cetatea.ty)).toBe('garrison');
    const foe = world.spawnUnit('ardeal', 26, 6, 'ostas');
    const foeHpBefore = foe.hp;
    world.step();
    expect(foe.hp).toBeLessThan(foeHpBefore);

    // Țara Turnul Chindiei: hpPercent=85 (595 HP), towerRangeBonus=+2 (6*SUB -> 8*SUB)
    expect(world.towerRangeFor('tara')).toBe(6 * SUB);
    const tTower = world.placeBuilding('turn', 'tara', 20, 17, true);
    const farFoe = world.spawnUnit('moldova', 28, 17, 'ostas'); // center of tower (21, 18) to (28.5, 17.5) is ~7.52 tiles (>6, <8)
    farFoe.drink = 200;
    run(world, 15);
    expect(farFoe.hp).toBe(farFoe.maxHp); // out of 6-tile range before Turnul Chindiei finishes

    const chindia = world.placeBuilding('monument_0', 'tara', 20, 13, true);
    expect(chindia.maxHp).toBe(595);
    expect(world.towerRangeFor('tara')).toBe(8 * SUB);
    tTower.sawLeft = 0;
    run(world, 15);
    expect(farFoe.hp).toBeLessThan(farFoe.maxHp);
  });

  it('applies wall/tower armor, nearby building/fighter armor, army damage, build speed, and movement bonuses', () => {
    const world = monumentArena({
      rows: [
        '..........................................',
        '..........................................',
        '..........~~~~............................', // river north bank
        '..........====............................', // row 3: ford along x=10..13
        '..........~~~~............................', // river south bank
        ...Array.from({ length: 19 }, () => '.'.repeat(42)),
        '~'.repeat(42),
      ],
    });
    // Patch row 3 '=' to Ford manually
    for (let x = 10; x <= 13; x++) world.map.tiles[world.map.index(x, 3)] = Terrain.Ford;

    // 1. Moldova wallTowerHpPercent (+20%): zid/turn take floor(dmg * 100 / 120), reversed if monument destroyed
    const cetatea = world.placeBuilding('monument_0', 'moldova', 28, 1, true);
    const mWall = world.placeBuilding('zid', 'moldova', 24, 5, true);
    const mHouse = world.placeBuilding('casa', 'moldova', 24, 7, true);
    const attacker = world.spawnUnit('ardeal', 24, 6, 'ostas'); // Ardeal Plăieș 10 dmg, non-rival to Moldova -> 10
    const wallHp0 = mWall.hp;
    const houseHp0 = mHouse.hp;
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [attacker.id], targetId: mWall.id });
    run(world, 2);
    expect(wallHp0 - mWall.hp).toBe(8); // floor(10 * 100 / 120) = 8
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [attacker.id], targetId: mHouse.id });
    run(world, 14);
    expect(houseHp0 - mHouse.hp).toBe(10); // casa unaffected

    cetatea.hp = 0;
    world.step(); // Cetatea destroyed -> wall takes full 10 dmg again
    const wallHp1 = mWall.hp;
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [attacker.id], targetId: mWall.id });
    run(world, 15);
    expect(wallHp1 - mWall.hp).toBe(10);

    // 2. Oltenia Cula de la Măldărești: nearbyBuildingArmorPercent (-15% within 6*SUB)
    attacker.hp = 0; // remove Ardeal fighter from aggro range before Oltenia building test
    world.step();
    world.placeBuilding('monument_0', 'oltenia', 16, 6, true);
    const nearB = world.placeBuilding('casa', 'oltenia', 19, 6, true);
    const farB = world.placeBuilding('casa', 'oltenia', 30, 6, true);
    const hitNear = world.spawnUnit('moldova', 21, 6, 'ostas'); // 7 dmg * 1.2 (vs oltenia) = 8 -> floor(8 * 85 / 100) = 6
    const hitFar = world.spawnUnit('moldova', 32, 6, 'ostas'); // 8
    const nearB0 = nearB.hp;
    const farB0 = farB.hp;
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [hitNear.id], targetId: nearB.id });
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [hitFar.id], targetId: farB.id });
    run(world, 2);
    expect(nearB0 - nearB.hp).toBe(6);
    expect(farB0 - farB.hp).toBe(8);
    hitNear.hp = 0;
    hitFar.hp = 0;
    world.step();

    // 3. Ardeal Castelul Corvinilor: nearbyFighterArmorPercent (-15% within 6*SUB for fighters only)
    world.placeBuilding('monument_0', 'ardeal', 6, 1, true);
    const nearF = world.spawnUnit('ardeal', 9, 2, 'ostas');
    const farF = world.spawnUnit('ardeal', 15, 2, 'ostas');
    const nearP = world.spawnUnit('ardeal', 9, 3, 'taran');
    nearF.drink = 100;
    farF.drink = 100;
    nearP.drink = 100;
    const mHit1 = world.spawnUnit('moldova', 9, 1, 'ostas'); // 7 dmg -> floor(7 * 85 / 100) = 5
    const mHit2 = world.spawnUnit('moldova', 15, 1, 'ostas'); // 7 dmg
    const mHit3 = world.spawnUnit('moldova', 9, 4, 'ostas'); // 7 dmg vs peasant (unprotected)
    const nf0 = nearF.hp;
    const ff0 = farF.hp;
    const np0 = nearP.hp;
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mHit1.id], targetId: nearF.id });
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mHit2.id], targetId: farF.id });
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mHit3.id], targetId: nearP.id });
    run(world, 2);
    expect(nf0 - nearF.hp).toBe(5);
    expect(ff0 - farF.hp).toBe(7);
    expect(np0 - nearP.hp).toBe(7);

    // 4. Oltenia Coloana Infinitului: armyDamageBonusPercent (+15% -> Pandur 8 -> 9 even vs raiders)
    world.placeBuilding('monument_2', 'oltenia', 18, 14, true);
    const pandur = world.spawnUnit('oltenia', 22, 14, 'ostas');
    const raider = world.spawnUnit('otomani', 23, 14, 'ostas');
    raider.drink = 100;
    const raiderHp0 = raider.hp;
    world.issue({ type: 'attack', faction: 'oltenia', unitIds: [pandur.id], targetId: raider.id });
    run(world, 2);
    expect(raiderHp0 - raider.hp).toBe(9);

    // 5. Ardeal Cetatea Alba Carolina: +20% buildSpeedBonusPercent
    const siteNoBuff = world.placeBuilding('casa', 'moldova', 34, 6, false);
    const siteBuff = world.placeBuilding('casa', 'ardeal', 2, 6, false);
    siteNoBuff.buildLeft = 50;
    siteBuff.buildLeft = 50;
    world.placeBuilding('monument_1', 'ardeal', 1, 9, true);
    const bNo = world.spawnUnit('moldova', 33, 6, 'taran');
    const bYes = world.spawnUnit('ardeal', 1, 6, 'taran');
    world.issue({ type: 'act', faction: 'moldova', unitIds: [bNo.id], tx: siteNoBuff.tx, ty: siteNoBuff.ty });
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [bYes.id], tx: siteBuff.tx, ty: siteBuff.ty });
    run(world, 45);
    expect(siteBuff.done).toBe(true);
    expect(siteNoBuff.done).toBe(false);

    // 6. Podul lui Dumnezeu: fordFullSpeed, Stadionul Ion Oblemenco: fighterSpeedBonusPercent (fighters only), Pasajul Basarab: removeTraffic
    const oPeasant = world.spawnUnit('oltenia', 10, 3, 'taran');
    const oFighter = world.spawnUnit('oltenia', 10, 5, 'ostas');
    const xPeasantBefore = oPeasant.x;
    const xFighterBefore = oFighter.x;
    world.issue({ type: 'move', faction: 'oltenia', unitIds: [oPeasant.id], tx: 13, ty: 3 });
    world.issue({ type: 'move', faction: 'oltenia', unitIds: [oFighter.id], tx: 13, ty: 5 });
    world.step();
    const fordStepWithout = oPeasant.x - xPeasantBefore;
    const fighterStepWithout = oFighter.x - xFighterBefore;

    world.placeBuilding('monument_1', 'oltenia', 10, 14, true); // Podul lui Dumnezeu
    world.placeBuilding('monument_4', 'oltenia', 14, 14, true); // Stadionul Ion Oblemenco (+15% fighters only)
    const oPeasant2 = world.spawnUnit('oltenia', 10, 3, 'taran');
    const oFighter2 = world.spawnUnit('oltenia', 10, 5, 'ostas');
    const oPeasantGrass = world.spawnUnit('oltenia', 10, 6, 'taran');
    const xP2 = oPeasant2.x;
    const xF2 = oFighter2.x;
    const xPG = oPeasantGrass.x;
    world.issue({ type: 'move', faction: 'oltenia', unitIds: [oPeasant2.id], tx: 13, ty: 3 });
    world.issue({ type: 'move', faction: 'oltenia', unitIds: [oFighter2.id], tx: 13, ty: 5 });
    world.issue({ type: 'move', faction: 'oltenia', unitIds: [oPeasantGrass.id], tx: 13, ty: 6 });
    world.step();
    expect(oPeasant2.x - xP2).toBeGreaterThan(fordStepWithout);
    expect(oPeasant2.x - xP2).toBe(oPeasantGrass.x - xPG); // full grass speed across ford
    expect(oFighter2.x - xF2).toBeGreaterThan(fighterStepWithout); // +15% fighter speed
    expect(oPeasantGrass.x - xPG).toBe(oPeasantGrass.speed); // peasants did NOT get fighterSpeedBonusPercent

    // Moldova Autostrada A8: +20% moveSpeedBonusPercent applies to ALL units (peasants & fighters)
    const mPeasantBase = world.spawnUnit('moldova', 2, 12, 'taran');
    mPeasantBase.factionQuirkTick = 1_000_000; // #4d: pin stubborn immunity; this test measures A8 speed
    const mp0 = mPeasantBase.x;
    world.issue({ type: 'move', faction: 'moldova', unitIds: [mPeasantBase.id], tx: 6, ty: 12 });
    world.step();
    const mStepNoA8 = mPeasantBase.x - mp0;
    world.placeBuilding('monument_4', 'moldova', 26, 12, true);
    const mPeasantFast = world.spawnUnit('moldova', 2, 13, 'taran');
    mPeasantFast.factionQuirkTick = 1_000_000; // #4d: pin stubborn immunity; this test measures A8 speed
    const mpf0 = mPeasantFast.x;
    world.issue({ type: 'move', faction: 'moldova', unitIds: [mPeasantFast.id], tx: 6, ty: 13 });
    world.step();
    expect(mPeasantFast.x - mpf0).toBeGreaterThan(mStepNoA8);
    expect(world.finishedMonuments('moldova').length).toBeGreaterThanOrEqual(1);

    // Pasajul Basarab removes Era 4 Bucharest traffic near tara court
    world.era.tara = LAST_ERA;
    const tWalker = world.spawnUnit('tara', 4, 18, 'taran');
    const tx0 = tWalker.x;
    world.issue({ type: 'move', faction: 'tara', unitIds: [tWalker.id], tx: 8, ty: 18 });
    world.step();
    const slowStep = tWalker.x - tx0;
    expect(slowStep).toBeLessThan(tWalker.speed);

    world.placeBuilding('monument_4', 'tara', 6, 19, true);
    const tWalkerFast = world.spawnUnit('tara', 4, 18, 'taran');
    const txf0 = tWalkerFast.x;
    world.issue({ type: 'move', faction: 'tara', unitIds: [tWalkerFast.id], tx: 8, ty: 18 });
    world.step();
    expect(tWalkerFast.x - txf0).toBe(tWalkerFast.speed);
  });

  it('applies gather/carry, faith, tech/era discounts, bribe overrides, industry speed, EU funds, popCap, smecher/iures/plaja, and healAura', () => {
    const world = monumentArena();

    // 1. Gather & carry: Palatul Culturii (+15% gather), Catedrala Încoronării (+2 carry)
    const orchardM = world.placeBuilding('livada', 'moldova', 33, 2, true);
    const pickerM = world.spawnUnit('moldova', 33, 2, 'taran');
    world.placeBuilding('monument_2', 'moldova', 28, 2, true); // Palatul Culturii
    world.issue({ type: 'act', faction: 'moldova', unitIds: [pickerM.id], tx: orchardM.tx, ty: orchardM.ty });
    run(world, 39);
    expect(pickerM.carryAmount).toBe(5); // 400 / 11 = 37 ticks (< 40 base!)

    const orchardA = world.placeBuilding('livada', 'ardeal', 4, 2, true);
    const pickerA = world.spawnUnit('ardeal', 4, 2, 'taran');
    world.placeBuilding('monument_2', 'ardeal', 6, 2, true); // Catedrala Încoronării (+2 carry, +20% faith)
    const aPrune0 = world.stock.ardeal.prune;
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [pickerA.id], tx: orchardA.tx, ty: orchardA.ty });
    run(world, 43); // adjacent to curte, completes pick (7) and drops it off
    expect(world.stock.ardeal.prune - aPrune0).toBe(9); // #4d: 5 base + 2 Gospodar + 2 Catedrala

    // 2. Faith bonus: Catedrala Încoronării (+20%) -> 120 frac per 20 ticks
    world.placeBuilding('biserica', 'ardeal', 1, 5, true);
    world.faithFrac.ardeal = 0;
    world.stock.ardeal.credinta = 0;
    run(world, 20);
    expect(world.stock.ardeal.credinta).toBe(1);
    expect(world.faithFrac.ardeal).toBe(20);

    // 3. Bojdeuca techTimeDiscountPercent (20%): 80 -> 64 ticks (1 decremented on start tick)
    world.placeBuilding('monument_1', 'moldova', 28, 6, true);
    world.stock.moldova.lemn = 200;
    world.stock.moldova.prune = 200;
    const mCourt = world.courtOf('moldova')!;
    world.issue({ type: 'research', faction: 'moldova', buildingId: mCourt.id, techId: 'topor' });
    world.step();
    expect(mCourt.researchLeft).toBe(63);
    run(world, 63);
    expect(world.hasTech('moldova', 'topor')).toBe(true);

    // 4. Ateneul Român eraTechCostDiscountPercent (20%): eraCost & researchCost (not credinta)
    world.era.tara = 2;
    expect(world.eraCost('tara')).toEqual({ lemn: 150, prune: 150 });
    expect(world.researchCost('tara', 'zidarie')).toEqual({ lemn: 40, prune: 30, credinta: 0, fier: 0, tabla: 0 });
    expect(world.researchCost('tara', 'clopot_alarma')).toEqual({ lemn: 0, prune: 0, credinta: 40, fier: 0, tabla: 0 });
    world.placeBuilding('monument_2', 'tara', 6, 17, true);
    expect(world.eraCost('tara')).toEqual({ lemn: 120, prune: 120 });
    expect(world.researchCost('tara', 'zidarie')).toEqual({ lemn: 32, prune: 24, credinta: 0, fier: 0, tabla: 0 });
    expect(world.researchCost('tara', 'clopot_alarma')).toEqual({ lemn: 0, prune: 0, credinta: 40, fier: 0, tabla: 0 });
    world.stock.tara.lemn = 120;
    world.stock.tara.prune = 120;
    expect(world.canAdvance('tara')).toBe(true);
    world.issue({ type: 'advance', faction: 'tara' });
    world.step();
    expect(world.courtOf('tara')!.advanceLeft).toBeGreaterThan(0);
    expect(world.stock.tara.lemn).toBe(0);

    // Discounted research + cancelQueue refund matches discounted cost (no free resource exploit)
    const tCourt = world.courtOf('tara')!;
    world.stock.tara.lemn = 100;
    world.stock.tara.prune = 100;
    world.issue({ type: 'research', faction: 'tara', buildingId: tCourt.id, techId: 'zidarie' });
    world.step();
    expect(world.stock.tara.lemn).toBe(68);
    expect(world.stock.tara.prune).toBe(76);
    world.issue({ type: 'cancelQueue', faction: 'tara', buildingId: tCourt.id });
    world.step();
    expect(world.stock.tara.lemn).toBe(100);
    expect(world.stock.tara.prune).toBe(100);

    // 5. Palatul Mogoșoaia: bribeCost 20->15, bribeSuccessOverride=9 (9/10), onFinishPruneFee=10 capped at 0
    expect(world.bribeCost('tara')).toBe(20);
    const mogosoaia = world.placeBuilding('monument_1', 'tara', 10, 17, false);
    mogosoaia.buildLeft = 1;
    world.stock.tara.prune = 4; // less than 10 -> capped cleanly at 0
    const tBuilder = world.spawnUnit('tara', 9, 17, 'taran');
    world.issue({ type: 'act', faction: 'tara', unitIds: [tBuilder.id], tx: mogosoaia.tx, ty: mogosoaia.ty });
    world.step();
    expect(mogosoaia.done).toBe(true);
    expect(world.stock.tara.prune).toBe(0);
    expect(
      world.drainEvents().some((e) => e.type === 'monumentQuirk' && e.faction === 'tara' && e.kind === 'monument_1' && e.kindTag === 'fee'),
    ).toBe(true);
    expect(world.bribeCost('tara')).toBe(15);

    // Verify 9/10 bribe success rate vs default 4/5 deterministically
    const countBribeSuccess = (withMogosoaia: boolean) => {
      const w = monumentArena();
      w.era.tara = 1;
      if (withMogosoaia) w.placeBuilding('monument_1', 'tara', 6, 17, true);
      w.stock.tara.prune = 5000;
      let ok = 0;
      for (let i = 0; i < 40; i++) {
        const s = w.placeBuilding('casa', 'tara', 10, 17, false);
        w.issue({ type: 'bribe', faction: 'tara', buildingId: s.id });
        w.step();
        if (s.done) ok++;
        s.hp = 0;
        w.step();
      }
      return ok;
    };
    expect(countBribeSuccess(true)).toBeGreaterThan(countBribeSuccess(false));

    // 6. Industry speeds: Cetatea Enisala (+20% cherhana), Barajul Bicaz (+35% gater/cazan)
    const cherhana = world.placeBuilding('cherhana', 'dobrogea', 36, 22, true);
    world.stock.dobrogea.prune = 0;
    run(world, 15);
    const fishBase = world.stock.dobrogea.prune; // 1 tick triggers immediately, next at 16 -> 1 fish
    world.placeBuilding('monument_0', 'dobrogea', 32, 17, true);
    cherhana.sawLeft = 1;
    world.stock.dobrogea.prune = 0;
    run(world, 61);
    expect(world.stock.dobrogea.prune).toBeGreaterThan(4); // 60 / 12 = 5 (+1 initial) > 60 / 15 = 4
    expect(fishBase).toBeGreaterThanOrEqual(1);

    world.placeBuilding('monument_3', 'moldova', 22, 10, true); // Barajul Bicaz (+35% gater/cazan, +10 popCap)
    const gater = world.placeBuilding('gater', 'moldova', 22, 14, true);
    gater.sawLeft = 1;
    const cazan = world.placeBuilding('cazan', 'moldova', 25, 14, true);
    world.stock.moldova.prune = 50;
    world.stock.moldova.lemn = 50;
    const gaterLemn0 = world.stock.moldova.lemn;
    world.step(); // gater +1 lemn, cazan consumes 1 lemn and starts 59-tick batch (vs 80 base)
    expect(cazan.distillLeft).toBe(59);
    run(world, 60); // 1 batch finishes at tick 59 (-1 lemn for 2nd batch) + 4 more gater ticks -> net +3/+4
    expect(world.stock.moldova.lemn - gaterLemn0).toBeGreaterThanOrEqual(3); // 5 gater wood minus 2 cazan wood
    expect(world.stock.moldova.palinca).toBeGreaterThanOrEqual(1);

    // 7. Pop cap expansion above ceiling: Barajul Bicaz (+10), Casa Poporului (+12)
    expect(world.unitCap('moldova')).toBe(24 + 10);
    world.placeBuilding('monument_3', 'tara', 14, 17, true);
    for (let i = 0; i < 8; i++) {
      world.placeBuilding('bloc', 'tara', 20 + (i % 5) * 2, 19 + Math.floor(i / 5) * 2, true);
    }
    expect(world.unitCap('tara')).toBe(72 + 12); // expands above MAX_UNIT_CAP=72!

    // 8. EU Funds: Ardeal Metroul din Cluj (+35% -> 60 -> 81), and 71 after Bucharest tax
    world.era.ardeal = LAST_ERA;
    world.era.tara = 3;
    tCourt.advanceLeft = 0; // cancel earlier pending advance so tara stays Era 3 for pure 81 check
    world.placeBuilding('monument_4', 'ardeal', 10, 1, true);
    const aLemnBefore = world.stock.ardeal.lemn;
    const ticksToFunds = FUNDS_EVERY - (world.tick % FUNDS_EVERY);
    run(world, ticksToFunds);
    expect(world.stock.ardeal.lemn - aLemnBefore).toBe(81);

    world.era.tara = LAST_ERA;
    const aLemnTaxed = world.stock.ardeal.lemn;
    run(world, FUNDS_EVERY);
    expect(world.stock.ardeal.lemn - aLemnTaxed).toBe(81 - CAPITAL_TAX);

    // 9. Pasajul Basarab (smecher trainTime 90 -> 67), Oblemenco (iures cooldown 360 -> 234), Vama Veche (plaja radius & fee*2), Farul Genovez (healAuraPer10)
    expect(world.trainTime('tara', 'smecher')).toBe(90);
    world.placeBuilding('monument_4', 'tara', 6, 13, true);
    expect(world.trainTime('tara', 'smecher')).toBe(67);

    world.placeBuilding('monument_4', 'oltenia', 22, 14, true);
    world.spawnUnit('oltenia', 18, 12, 'ostas');
    world.issue({ type: 'ability', faction: 'oltenia' });
    world.step();
    expect(world.abilityCooldown.oltenia).toBe(233); // floor(360 * 65 / 100) = 234, minus 1 on step tick

    // Vama Veche: enemy soldier at 10*SUB from dobrogea court gets stunned and pays 10 fish
    world.placeBuilding('monument_4', 'dobrogea', 30, 17, true);
    const farIntruder = world.spawnUnit('moldova', 26, 17, 'ostas'); // ~10.5 tiles from court center (37.5, 18.5)
    farIntruder.drink = 200;
    const dFish0 = world.stock.dobrogea.prune;
    world.issue({ type: 'ability', faction: 'dobrogea' });
    world.step();
    expect(farIntruder.stun).toBeGreaterThan(0);
    expect(world.stock.dobrogea.prune - dFish0).toBe(10);

    // Farul Genovez: +2 HP per 10 ticks within 5*SUB
    world.placeBuilding('monument_1', 'dobrogea', 32, 20, true);
    const woundedD = world.spawnUnit('dobrogea', 33, 21, 'ostas');
    woundedD.hp = 10;
    run(world, 10);
    expect(woundedD.hp).toBe(12);
  });

  it('runs periodic quirks (trickle, pause, Casino wear floor 150 HP), preserves monumentTick in snapshots & checksum, and restores legacy v1 saves', () => {
    const world = monumentArena();
    const bojdeuca = world.placeBuilding('monument_1', 'moldova', 30, 2, true);
    const cazinou = world.placeBuilding('monument_2', 'dobrogea', 30, 18, true);
    const nearM = world.spawnUnit('moldova', 31, 5, 'taran');

    // Bojdeuca trickle at 500t (+15L/+15P) and pause at 600t (bowPause=20)
    const mLemn0 = world.stock.moldova.lemn;
    const mPrune0 = world.stock.moldova.prune;
    run(world, 500);
    expect(world.stock.moldova.lemn - mLemn0).toBe(15);
    expect(world.stock.moldova.prune - mPrune0).toBe(15);
    expect(
      world.drainEvents().some((e) => e.type === 'monumentQuirk' && e.faction === 'moldova' && e.kind === 'monument_1' && e.kindTag === 'trickle'),
    ).toBe(true);

    // Cazinou also trickled at 450t (+10L/+25P) and wore -6 HP every 80t (6 times -> -36 HP)
    expect(cazinou.hp).toBe(cazinou.maxHp - 36);

    run(world, 100); // reaches monumentTick 600 for Bojdeuca -> pauses nearM
    expect(nearM.bowPause).toBeGreaterThanOrEqual(19);
    expect(
      world.drainEvents().some((e) => e.type === 'monumentQuirk' && e.faction === 'moldova' && e.kind === 'monument_1' && e.kindTag === 'pause'),
    ).toBe(true);

    // Cazinou wear NEVER drops below 150 HP and never heals if already below 150 HP
    cazinou.hp = 152;
    cazinou.monumentTick = 79;
    world.step();
    expect(cazinou.hp).toBe(150);
    cazinou.monumentTick = 79;
    world.step();
    expect(cazinou.hp).toBe(150);
    cazinou.hp = 120;
    cazinou.monumentTick = 79;
    world.step();
    expect(cazinou.hp).toBe(120);

    // Snapshot round-trip keeps monumentTick and checksum identical across future ticks
    const snap = JSON.parse(JSON.stringify(world.toSnapshot()));
    const restored = World.fromSnapshot(snap);
    expect(restored.checksum()).toBe(world.checksum());
    expect(restored.getBuilding(bojdeuca.id)?.monumentTick).toBe(bojdeuca.monumentTick);
    run(world, 100);
    run(restored, 100);
    expect(restored.checksum()).toBe(world.checksum());

    // Legacy v1 snapshot missing monumentTick restores cleanly with 0 default and integer checksum
    const legacy = JSON.parse(JSON.stringify(world.toSnapshot()));
    for (const b of legacy.buildings) delete b.monumentTick;
    const fromLegacy = World.fromSnapshot(legacy);
    expect(fromLegacy.getBuilding(bojdeuca.id)?.monumentTick).toBe(0);
    expect(Number.isInteger(fromLegacy.checksum())).toBe(true);
    run(fromLegacy, 20);
    expect(Number.isInteger(fromLegacy.checksum())).toBe(true);

    // onFinishPauseTicks: Catedrala Încoronării pauses nearby friendly units 25 ticks & emits monumentFinished + pause
    const ardealNear = world.spawnUnit('ardeal', 6, 4, 'taran');
    const catedrala = world.placeBuilding('monument_2', 'ardeal', 6, 1, false);
    catedrala.buildLeft = 1;
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [ardealNear.id], tx: catedrala.tx, ty: catedrala.ty });
    world.step();
    expect(catedrala.done).toBe(true);
    expect(ardealNear.bowPause).toBeGreaterThanOrEqual(24);
    const finEvs = world.drainEvents();
    expect(finEvs.some((e) => e.type === 'monumentFinished' && e.faction === 'ardeal' && e.kind === 'monument_2')).toBe(true);
    expect(finEvs.some((e) => e.type === 'monumentQuirk' && e.faction === 'ardeal' && e.kind === 'monument_2' && e.kindTag === 'pause')).toBe(true);
  });

  it('SkirmishAi builds its current-era Monument once core camp/economy and surplus thresholds are met without duplicates', () => {
    const world = new World({ seed: 1600, haraci: false });
    const ai = new SkirmishAi('moldova', { attacks: true });
    world.stock.moldova.lemn = 300;
    world.stock.moldova.prune = 250;

    for (let i = 0; i < 4500; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) ai.think(world);
    }

    const builtMonuments = world.buildings.filter((b) => b.faction === 'moldova' && isMonumentKind(b.kind));
    expect(builtMonuments.length).toBeGreaterThanOrEqual(1);
    const kindCounts = new Map<string, number>();
    for (const m of builtMonuments) kindCounts.set(m.kind, (kindCounts.get(m.kind) ?? 0) + 1);
    for (const count of kindCounts.values()) expect(count).toBe(1);
  });
});

describe('432x312 big map, extended water margin, and zero-alloc pathfinding', () => {
  it('generates 432x312 map with extended eastern Black Sea margin, richer plain timber, and connected 5 towns while keeping scale=1 bit-identical', () => {
    const small = generateRomania(1600, 1);
    expect(small.width).toBe(144);
    expect(small.height).toBe(104);

    const big = generateRomania(1600, 3);
    expect(big.width).toBe(432);
    expect(big.height).toBe(312);

    // Eastern Black Sea shoulder extends north of the Danube Delta along the east border,
    // while inland Bugeac remains Terrain.Abroad.
    const eastSeaX = Math.min(big.width - 1, Math.floor(lonToX(30.0, 3)));
    const eastSeaY = Math.floor(latToY(46.0, 3));
    expect(big.terrainAt(eastSeaX, eastSeaY)).toBe(Terrain.Water);
    expect(big.terrainAt(Math.floor(lonToX(28.86, 3)), Math.floor(latToY(46.5, 3)))).toBe(Terrain.Abroad);

    // Dobrogea coast still has wide Black Sea water frontage east of Constanța.
    const constX = Math.floor(lonToX(29.0, 3));
    const constY = Math.floor(latToY(44.18, 3));
    expect(big.terrainAt(constX, constY)).toBe(Terrain.Water);

    // Richer plain forest groves on scale >= 2.5 without breaking WOOD_PER_FOREST invariant.
    let smallPlainForest = 0;
    let smallPlainLand = 0;
    for (let y = Math.floor(latToY(44.8, 1)); y < Math.floor(latToY(44.0, 1)); y++) {
      for (let x = Math.floor(lonToX(24.8, 1)); x < Math.floor(lonToX(27.0, 1)); x++) {
        const t = small.terrainAt(x, y);
        if (t === Terrain.Grass || t === Terrain.Forest) smallPlainLand++;
        if (t === Terrain.Forest) smallPlainForest++;
      }
    }
    let bigPlainForest = 0;
    let bigPlainLand = 0;
    for (let y = Math.floor(latToY(44.8, 3)); y < Math.floor(latToY(44.0, 3)); y++) {
      for (let x = Math.floor(lonToX(24.8, 3)); x < Math.floor(lonToX(27.0, 3)); x++) {
        const i = big.index(x, y);
        const t = big.terrainAt(x, y);
        if (t === Terrain.Grass || t === Terrain.Forest) bigPlainLand++;
        if (t === Terrain.Forest) {
          bigPlainForest++;
          expect(big.wood[i]).toBe(WOOD_PER_FOREST);
        }
      }
    }
    expect(bigPlainForest / bigPlainLand).toBeGreaterThan((smallPlainForest / smallPlainLand) * 1.15);

    // All 5 principalities' towns (and every landmark place) are passable and mutually reachable.
    const from = placeTile(PLACES.albaIulia, 3);
    expect(big.isPassable(from.x, from.y)).toBe(true);
    for (const place of Object.values(PLACES)) {
      const to = placeTile(place, 3);
      expect(big.isPassable(to.x, to.y), place.name).toBe(true);
      if (to.x === from.x && to.y === from.y) continue;
      const path = findPath(big, from.x, from.y, to.x, to.y);
      expect(path[path.length - 1], place.name).toBe(big.index(to.x, to.y));
    }

    // Full 5-principality World + SkirmishAi boots and runs deterministically on 432x312.
    const worldA = new World({ seed: 1600, mapScale: 3, includeOltenia: true });
    const worldB = new World({ seed: 1600, mapScale: 3, includeOltenia: true });
    expect(worldA.map.width).toBe(432);
    expect(worldA.map.height).toBe(312);
    for (const f of PLAYABLE_FACTION_IDS) expect(worldA.courtOf(f)).toBeDefined();

    const aisA = PLAYABLE_FACTION_IDS.map((f) => new SkirmishAi(f));
    const aisB = PLAYABLE_FACTION_IDS.map((f) => new SkirmishAi(f));
    for (let t = 0; t < 100; t++) {
      worldA.step();
      worldB.step();
      if (worldA.tick % AI_THINK_EVERY === 0) {
        for (const ai of aisA) ai.think(worldA);
        for (const ai of aisB) ai.think(worldB);
      }
    }
    expect(worldA.checksum()).toBe(worldB.checksum());
  });

  it('findPath returns identical paths across consecutive mixed-size calls without stale scratch state', () => {
    const big = generateRomania(1600, 3);
    const medium = generateRomania(1600, 1.5);
    const tiny = mapFromRows(['.......', '.####..', '....#..', '....#..', '.......']);
    const cutOff = mapFromRows(['...~.', '...~.', '...~.']);

    const aBig = placeTile(PLACES.albaIulia, 3);
    const bBig = placeTile(PLACES.constanta, 3);
    const aMed = placeTile(PLACES.cluj, 1.5);
    const bMed = placeTile(PLACES.bucuresti, 1.5);

    const refBig = findPath(big, aBig.x, aBig.y, bBig.x, bBig.y);
    const refTiny = findPath(tiny, 1, 2, 5, 2);
    const refCut = findPath(cutOff, 0, 1, 4, 1);
    const refMed = findPath(medium, aMed.x, aMed.y, bMed.x, bMed.y);

    expect(refBig.length).toBeGreaterThan(200);
    expect(refTiny[refTiny.length - 1]).toBe(tiny.index(5, 2));
    expect(refCut[refCut.length - 1]).toBe(cutOff.index(2, 1));
    expect(refMed[refMed.length - 1]).toBe(medium.index(bMed.x, bMed.y));

    // Repeat in interleaved order, including early-return queries (OOB, start===goal) and dynamic block/unblock.
    for (let round = 0; round < 3; round++) {
      expect(findPath(tiny, 0, 0, 0, 0)).toEqual([]);
      expect(findPath(tiny, -1, 0, 2, 2)).toEqual([]);
      expect(findPath(tiny, 1, 2, 5, 2)).toEqual(refTiny);
      expect(findPath(big, aBig.x, aBig.y, bBig.x, bBig.y)).toEqual(refBig);
      expect(findPath(cutOff, 0, 1, 4, 1)).toEqual(refCut);
      expect(findPath(medium, aMed.x, aMed.y, bMed.x, bMed.y)).toEqual(refMed);
    }

    // Mutate tiny obstacle dynamically and verify scratch buffers do not cache stale blocked/cost state.
    tiny.blocked[tiny.index(5, 3)] = 1;
    tiny.blocked[tiny.index(4, 3)] = 1;
    const detoured = findPath(tiny, 1, 2, 5, 2);
    expect(detoured).not.toEqual(refTiny);
    expect(detoured[detoured.length - 1]).toBe(tiny.index(5, 2));
    tiny.blocked[tiny.index(5, 3)] = 0;
    tiny.blocked[tiny.index(4, 3)] = 0;
    expect(findPath(tiny, 1, 2, 5, 2)).toEqual(refTiny);
  });
});

describe('buildable era-tiered bridges (pod) over fords and rivers', () => {
  it('registers pod in BUILDINGS and BUILD_MENU under aparare unlocked in Era 0', () => {
    expect(BUILDINGS.pod).toMatchObject({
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
    });
    expect(BUILD_MENU).toContain('pod');
    expect(buildingsInCategory('aparare', 'moldova', 0, true)).toContainEqual({
      kind: 'pod',
      locked: false,
      unlockEra: 0,
    });
  });

  it('enforces water/ford and 4-way shore/pod/pendingExtras adjacency in canPlace', () => {
    const map = mapFromRows([
      '....~~~~~....',
      '....~~~~~....',
      '....~~~~~....',
      '....~~~~~....',
      '....~~~~~....',
      '....~~~~~....',
    ]);
    // Place a ford on (4..8, 4) and mountain / abroad edges for negative checks
    for (let x = 4; x <= 8; x++) map.tiles[map.index(x, 4)] = Terrain.Ford;
    map.tiles[map.index(1, 1)] = Terrain.Mountain;
    map.tiles[map.index(0, 0)] = Terrain.Abroad;
    map.tiles[map.index(2, 1)] = Terrain.Forest;

    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'moldova', 0, 2, true);

    // Rejects Grass, Forest, Mountain, Abroad
    expect(world.canPlace('pod', 3, 2, 'moldova')).toBe(false);
    expect(world.canPlace('pod', 2, 1, 'moldova')).toBe(false);
    expect(world.canPlace('pod', 1, 1, 'moldova')).toBe(false);
    expect(world.canPlace('pod', 0, 0, 'moldova')).toBe(false);

    // Accepts Water adjacent (4-way) to Grass
    expect(world.canPlace('pod', 4, 2, 'moldova')).toBe(true);
    expect(world.canPlace('pod', 8, 2, 'moldova')).toBe(true);

    // Accepts Ford (adjacent to Grass and Ford)
    expect(world.canPlace('pod', 4, 4, 'moldova')).toBe(true);
    expect(world.canPlace('pod', 6, 4, 'moldova')).toBe(true);

    // Rejects deep mid-river Water with no adjacent land/ford/pod/pendingExtras
    expect(world.canPlace('pod', 6, 1, 'moldova')).toBe(false);

    // Accepts mid-river Water when chaining via pendingExtras or existing pod
    expect(world.canPlace('pod', 5, 2, 'moldova', [{ tx: 4, ty: 2 }])).toBe(true);
    expect(world.canPlace('pod', 4, 2, 'moldova', [{ tx: 4, ty: 2 }])).toBe(false); // duplicate

    const existing = world.placeBuilding('pod', 'moldova', 4, 2, false);
    expect(existing.kind).toBe('pod');
    expect(world.canPlace('pod', 4, 2, 'moldova')).toBe(false); // already occupied
    expect(world.canPlace('pod', 5, 2, 'moldova')).toBe(true); // adjacent to blueprint pod
  });

  it('builds a river bridge span via buildLine, grants full grass speed over water & ford, and chains builders', () => {
    const map = mapFromRows([
      '....~~~....',
      '....~~~....',
      '....~~~....',
      '....~~~....',
      '....~~~....',
      '....~~~....',
    ]);
    // Also place a ford on row 5 for speed comparison
    for (let x = 4; x <= 6; x++) map.tiles[map.index(x, 5)] = Terrain.Ford;

    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'moldova', 0, 0, true);
    world.placeBuilding('curte', 'ardeal', 8, 0, true);
    world.stock.moldova.lemn = 200;
    const peasant = world.spawnUnit('moldova', 3, 2, 'taran');

    // Before bridge: river is impassable, ford costs 3
    expect(world.map.costAt(4, 2)).toBe(0);
    expect(world.map.costAt(4, 5)).toBe(3);

    // Issue buildLine across river (filtering out invalid land tile [3,2] while validating [4,2] -> [5,2] -> [6,2])
    world.issue({
      type: 'buildLine',
      faction: 'moldova',
      unitIds: [peasant.id],
      kind: 'pod',
      tiles: [
        [3, 2],
        [4, 2],
        [5, 2],
        [6, 2],
      ],
    });
    world.step();

    // Only 3 valid river tiles placed (60 wood deducted), blueprints still impassable on water
    expect(world.stock.moldova.lemn).toBe(140);
    const span = world.buildings.filter((b) => b.kind === 'pod');
    expect(span).toHaveLength(3);
    expect(world.map.costAt(4, 2)).toBe(0);
    expect(world.map.bridge[map.index(4, 2)]).toBe(0);

    // One peasant chains through all 3 bridge tiles across the river
    run(world, 250);
    expect(span.every((b) => b.done)).toBe(true);
    for (const x of [4, 5, 6]) {
      expect(world.map.bridge[map.index(x, 2)]).toBe(1);
      expect(world.map.costAt(x, 2)).toBe(1);
      expect(world.map.isPassable(x, 2)).toBe(true);
    }

    // Unit crosses the river over the finished bridge
    const walker = world.spawnUnit('moldova', 2, 2, 'ostas');
    world.issue({ type: 'act', faction: 'moldova', unitIds: [walker.id], tx: 8, ty: 3 });
    run(world, 120);
    expect(Math.floor(walker.x / SUB)).toBe(8);
    expect(Math.floor(walker.y / SUB)).toBe(3);

    // Bridge over Ford gives full grass speed (costAt === 1 and faster than wading ford)
    const fordWalker = world.spawnUnit('moldova', 3, 5, 'taran');
    world.issue({ type: 'act', faction: 'moldova', unitIds: [fordWalker.id], tx: 7, ty: 5 });
    run(world, 20);
    const fordProgressX = fordWalker.x;

    world.placeBuilding('pod', 'moldova', 4, 5, true);
    world.placeBuilding('pod', 'moldova', 5, 5, true);
    world.placeBuilding('pod', 'moldova', 6, 5, true);
    expect(world.map.costAt(5, 5)).toBe(1);
    const bridgeWalker = world.spawnUnit('moldova', 3, 5, 'taran');
    world.issue({ type: 'act', faction: 'moldova', unitIds: [bridgeWalker.id], tx: 7, ty: 5 });
    run(world, 20);
    expect(bridgeWalker.x).toBeGreaterThan(fordProgressX);
  });

  it('allows repairing and attacking pods, nudges stranded units on destruction, and reconstructs map.bridge from snapshot', () => {
    const map = mapFromRows([
      '....~~~....',
      '....~~~....',
      '....~~~....',
      '....~~~....',
    ]);
    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'moldova', 0, 0, true);
    world.placeBuilding('curte', 'ardeal', 8, 0, true);
    world.stock.moldova.lemn = 100;

    const b1 = world.placeBuilding('pod', 'moldova', 4, 2, true);
    const b2 = world.placeBuilding('pod', 'moldova', 5, 2, true);
    const bUnfinished = world.placeBuilding('pod', 'moldova', 6, 2, false);
    b1.hp = 100;

    // Repair target & builder reach from shore
    expect(world.describeTarget('moldova', 4, 2)).toBe('build');
    expect(world.describeTarget('moldova', 5, 2)).toBe('move');
    expect(world.describeTarget('ardeal', 5, 2)).toBe('attack');
    const peasant = world.spawnUnit('moldova', 3, 2, 'taran');
    world.issue({ type: 'act', faction: 'moldova', unitIds: [peasant.id], tx: 4, ty: 2 });
    run(world, 60);
    expect(b1.hp).toBe(b1.maxHp);

    // Snapshot & restore preserves map.bridge ONLY for finished pods and identical checksum
    const snap = world.toSnapshot();
    const restored = World.fromSnapshot(snap);
    expect(restored.map.bridge[map.index(4, 2)]).toBe(1);
    expect(restored.map.bridge[map.index(5, 2)]).toBe(1);
    expect(restored.map.bridge[map.index(6, 2)]).toBe(0);
    expect(restored.checksum()).toBe(world.checksum());
    expect(bUnfinished.done).toBe(false);

    // Enemy melee unit attacks finished pod b2 from shore/adjacent pod; unit standing on b2 is nudged safely on collapse
    const victim = world.spawnUnit('moldova', 5, 2, 'taran');
    world.issue({ type: 'act', faction: 'moldova', unitIds: [victim.id], tx: 4, ty: 2 });
    b2.hp = 1;
    const raider = world.spawnUnit('ardeal', 4, 2, 'ostas');
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [raider.id], targetId: b2.id });
    run(world, 5);

    expect(world.getBuilding(b2.id)).toBeUndefined();
    expect(world.map.bridge[map.index(5, 2)]).toBe(0);
    expect(world.map.isPassable(5, 2)).toBe(false);

    // Stranded unit was nudged onto a passable tile with clean path/order
    const vx = Math.floor(victim.x / SUB);
    const vy = Math.floor(victim.y / SUB);
    expect(world.map.isPassable(vx, vy, 2)).toBe(true);
    expect(victim.path).toHaveLength(0);
    expect(victim.order.type).toBe('idle');
  });

  it('prevents units with in-flight paths from walking into water when a pod collapses and reroutes if an alternate bridge exists', () => {
    const map = mapFromRows([
      '....~~~......',
      '....~~~......',
      '....~~~......',
      '....~~~......',
    ]);
    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'moldova', 0, 0, true);
    world.placeBuilding('curte', 'ardeal', 10, 0, true);

    // Primary bridge across row 2; no alternate bridge
    const p4 = world.placeBuilding('pod', 'moldova', 4, 2, true);
    world.placeBuilding('pod', 'moldova', 5, 2, true);
    world.placeBuilding('pod', 'moldova', 6, 2, true);

    const walker = world.spawnUnit('moldova', 1, 2, 'taran');
    world.issue({ type: 'act', faction: 'moldova', unitIds: [walker.id], tx: 8, ty: 2 });
    world.step();
    expect(walker.path.length).toBeGreaterThan(3);

    // Advance partway across the grass approach, then destroy p4 while walker still has [4,2]..[8,2] in path
    run(world, 10);
    expect(Math.floor(walker.x / SUB)).toBeLessThan(4);
    p4.hp = 0;
    for (let t = 0; t < 40; t++) {
      world.step();
      const ux = Math.floor(walker.x / SUB);
      const uy = Math.floor(walker.y / SUB);
      expect(world.map.isPassable(ux, uy, 2)).toBe(true);
      expect(world.map.terrainAt(ux, uy)).not.toBe(Terrain.Water);
    }
    expect(walker.path).toHaveLength(0);
    expect(walker.order.type).toBe('idle');

    // Now test rerouting when an alternate bridge exists on row 0
    world.placeBuilding('pod', 'moldova', 4, 0, true);
    world.placeBuilding('pod', 'moldova', 5, 0, true);
    world.placeBuilding('pod', 'moldova', 6, 0, true);
    const b4 = world.placeBuilding('pod', 'moldova', 4, 2, true);

    const rerouter = world.spawnUnit('moldova', 1, 2, 'taran');
    world.issue({ type: 'act', faction: 'moldova', unitIds: [rerouter.id], tx: 8, ty: 2 });
    world.step();
    run(world, 6);
    expect(Math.floor(rerouter.x / SUB)).toBeLessThan(4);
    b4.hp = 0;

    for (let t = 0; t < 160; t++) {
      world.step();
      const ux = Math.floor(rerouter.x / SUB);
      const uy = Math.floor(rerouter.y / SUB);
      expect(world.map.isPassable(ux, uy, 2)).toBe(true);
    }
    expect(Math.floor(rerouter.x / SUB)).toBe(8);
    expect(Math.floor(rerouter.y / SUB)).toBe(2);
  });

  it('builds far-bank to near-bank pod buildLine spans by starting from the reachable shore tile and chaining across', () => {
    const map = mapFromRows([
      '....~~~....',
      '....~~~....',
      '....~~~....',
      '....~~~....',
    ]);
    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'moldova', 0, 0, true);
    world.placeBuilding('curte', 'ardeal', 8, 0, true);
    world.stock.moldova.lemn = 200;

    const peasant = world.spawnUnit('moldova', 2, 2, 'taran');
    // Dragged from far bank [6,2] -> [5,2] -> near bank [4,2]
    world.issue({
      type: 'buildLine',
      faction: 'moldova',
      unitIds: [peasant.id],
      kind: 'pod',
      tiles: [
        [6, 2],
        [5, 2],
        [4, 2],
      ],
    });
    world.step();

    const span = world.buildings.filter((b) => b.kind === 'pod');
    expect(span).toHaveLength(3);
    expect(peasant.order.type).toBe('build');

    run(world, 250);
    expect(span.every((b) => b.done)).toBe(true);
    for (const x of [4, 5, 6]) {
      expect(world.map.bridge[map.index(x, 2)]).toBe(1);
      expect(world.map.isPassable(x, 2)).toBe(true);
    }
  });
});

describe('expanded military data definitions (#4a)', () => {
  it('registers poligon, grajd, and asediu under militar in BUILDINGS, BUILD_MENU, and buildingsInCategory', () => {
    expect(BUILDINGS.poligon).toMatchObject({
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
    });
    expect(BUILDINGS.poligon.costPrune ?? 0).toBe(0);

    expect(BUILDINGS.grajd).toMatchObject({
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
    });
    expect(BUILDINGS.grajd.costPrune ?? 0).toBe(0);

    expect(BUILDINGS.asediu).toMatchObject({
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
    });

    const tabaraIdx = BUILD_MENU.indexOf('tabara');
    expect(tabaraIdx).toBeGreaterThanOrEqual(0);
    expect(BUILD_MENU.slice(tabaraIdx, tabaraIdx + 4)).toEqual(['tabara', 'poligon', 'grajd', 'asediu']);

    expect(buildingsInCategory('militar', 'moldova', 0, true)).toEqual([
      { kind: 'tabara', locked: false, unlockEra: 0 },
      { kind: 'poligon', locked: false, unlockEra: 0 },
      { kind: 'grajd', locked: false, unlockEra: 0 },
      { kind: 'asediu', locked: true, unlockEra: 1 },
    ]);
    expect(buildingsInCategory('militar', 'moldova', 1, true)).toEqual([
      { kind: 'tabara', locked: false, unlockEra: 0 },
      { kind: 'poligon', locked: false, unlockEra: 0 },
      { kind: 'grajd', locked: false, unlockEra: 0 },
      { kind: 'asediu', locked: false, unlockEra: 1 },
    ]);
  });

  it('registers tinta_sticla, potcoave_foc, and fara_autorizatie in TECHS and TECH_IDS', () => {
    expect(TECH_IDS).toContain('tinta_sticla');
    expect(TECH_IDS).toContain('potcoave_foc');
    expect(TECH_IDS).toContain('fara_autorizatie');

    expect(TECHS.tinta_sticla).toMatchObject({
      id: 'tinta_sticla',
      name: 'Țintă la sticlă',
      building: 'poligon',
      era: 1,
      costLemn: 35,
      costPrune: 35,
      researchTicks: 85,
    });
    expect(TECHS.potcoave_foc).toMatchObject({
      id: 'potcoave_foc',
      name: 'Potcoave de foc',
      building: 'grajd',
      era: 1,
      costLemn: 30,
      costPrune: 45,
      researchTicks: 85,
    });
    expect(TECHS.fara_autorizatie).toMatchObject({
      id: 'fara_autorizatie',
      name: 'Fără autorizație',
      building: 'asediu',
      era: 2,
      costLemn: 50,
      costPrune: 40,
      researchTicks: 100,
    });
  });

  it('defines all 4 new military units across all 6 factions and rebalances smecher', () => {
    const newKinds: readonly UnitKind[] = ['arcas', 'calaras', 'berbec', 'tun'];
    for (const k of newKinds) expect(isFighter(k)).toBe(true);

    for (const f of ALL_FACTION_IDS) {
      for (const k of newKinds) {
        const def = FACTIONS[f].units[k];
        expect(def.name.length).toBeGreaterThan(0);
        expect(def.hp).toBeGreaterThan(0);
        expect(def.damage).toBeGreaterThan(0);
        expect(def.cooldown).toBeGreaterThan(0);
        expect(def.trainTicks).toBeGreaterThan(0);
      }
      expect(FACTIONS[f].units.smecher.hp).toBe(95);
      expect(FACTIONS[f].units.smecher.damage).toBe(16);
      expect(FACTIONS[f].units.smecher.cooldown).toBe(8);
    }

    // smecher regional costs & trainTicks (preserving Pasajul Basarab 90 -> 67)
    expect(FACTIONS.ardeal.units.smecher).toMatchObject({ costPrune: 80, trainTicks: 120 });
    expect(FACTIONS.moldova.units.smecher).toMatchObject({ costPrune: 80, trainTicks: 120 });
    expect(FACTIONS.dobrogea.units.smecher).toMatchObject({ costPrune: 80, trainTicks: 120 });
    expect(FACTIONS.tara.units.smecher).toMatchObject({ costPrune: 45, trainTicks: 90 });
    expect(FACTIONS.oltenia.units.smecher).toMatchObject({ costPrune: 55, trainTicks: 100 });

    // Spec §4.2B per-faction stats spot-checks across all 6 factions
    expect(FACTIONS.ardeal.units.arcas).toMatchObject({
      name: 'Vânător de munte',
      hp: 46,
      damage: 9,
      cooldown: 14,
      costPrune: 25,
      costLemn: 15,
      trainTicks: 95,
      speedPercent: 80,
    });
    expect(FACTIONS.moldova.units.arcas).toMatchObject({
      name: 'Arcaș de codru',
      hp: 28, // #4d: 2x pack
      damage: 7,
      cooldown: 11,
      costPrune: 36,
      costLemn: 24,
      trainTicks: 105,
      speedPercent: 115,
      batchSize: 2,
    });
    expect(FACTIONS.tara.units.arcas).toMatchObject({
      name: 'Arcaș de curte',
      hp: 34, // #4d
      damage: 6,
      cooldown: 10,
      costPrune: 25,
      costLemn: 15,
      trainTicks: 85,
    });
    expect(FACTIONS.tara.units.arcas.speedPercent).toBeUndefined();
    expect(FACTIONS.oltenia.units.arcas).toMatchObject({
      name: 'Prăștier',
      hp: 36,
      damage: 7,
      cooldown: 9,
      costPrune: 22,
      costLemn: 12,
      trainTicks: 75,
      speedPercent: 115,
    });
    expect(FACTIONS.dobrogea.units.arcas).toMatchObject({
      name: 'Arbaletier',
      hp: 38,
      damage: 6,
      cooldown: 11,
      costPrune: 22,
      costLemn: 15,
      trainTicks: 80,
    });
    expect(FACTIONS.dobrogea.units.arcas.speedPercent).toBeUndefined();
    expect(FACTIONS.otomani.units.arcas).toMatchObject({
      name: 'Arcaș ienicer',
      hp: 40,
      damage: 7,
      cooldown: 11,
      costPrune: 0,
      costLemn: 0,
      trainTicks: 1,
    });

    expect(FACTIONS.ardeal.units.calaras).toMatchObject({ name: 'Husar', hp: 108, damage: 11, cooldown: 12, costPrune: 45, costLemn: 15, trainTicks: 115, speedPercent: 135 });
    expect(FACTIONS.moldova.units.calaras).toMatchObject({ name: 'Călăraș', hp: 85, damage: 10, cooldown: 9, costPrune: 38, costLemn: 15, trainTicks: 95, speedPercent: 155 });
    expect(FACTIONS.tara.units.calaras).toMatchObject({ name: 'Călăraș', hp: 85, damage: 10, cooldown: 10, costPrune: 40, costLemn: 15, trainTicks: 100, speedPercent: 150 });
    expect(FACTIONS.oltenia.units.calaras).toMatchObject({ name: 'Haiduc călare', hp: 72, damage: 10, cooldown: 9, costPrune: 64, costLemn: 24, trainTicks: 115, speedPercent: 160, batchSize: 2 } /* #4d: 2x pack */);
    expect(FACTIONS.dobrogea.units.calaras).toMatchObject({ name: 'Călăreț de stepă', hp: 88, damage: 10, cooldown: 10, costPrune: 38, costLemn: 15, trainTicks: 100, speedPercent: 150 });
    expect(FACTIONS.otomani.units.calaras).toMatchObject({ name: 'Sipahiu', hp: 95, damage: 11, cooldown: 10, costPrune: 0, costLemn: 0, trainTicks: 1, speedPercent: 145 });

    expect(FACTIONS.ardeal.units.berbec).toMatchObject({ name: 'Berbec de fier', hp: 215, damage: 16, cooldown: 18, costPrune: 35, costLemn: 65, trainTicks: 145, speedPercent: 60 });
    expect(FACTIONS.moldova.units.berbec).toMatchObject({ name: 'Berbec', hp: 180, damage: 15, cooldown: 16, costPrune: 35, costLemn: 60, trainTicks: 130, speedPercent: 68 });
    expect(FACTIONS.tara.units.berbec).toMatchObject({ name: 'Berbec', hp: 180, damage: 15, cooldown: 16, costPrune: 35, costLemn: 60, trainTicks: 130, speedPercent: 68 });
    expect(FACTIONS.oltenia.units.berbec).toMatchObject({ name: 'Berbec iute', hp: 165, damage: 16, cooldown: 14, costPrune: 35, costLemn: 55, trainTicks: 120, speedPercent: 75 });
    expect(FACTIONS.dobrogea.units.berbec).toMatchObject({ name: 'Berbec', hp: 180, damage: 15, cooldown: 16, costPrune: 35, costLemn: 60, trainTicks: 130, speedPercent: 68 });
    expect(FACTIONS.otomani.units.berbec).toMatchObject({ name: 'Berbec', hp: 180, damage: 15, cooldown: 16, speedPercent: 68 });

    expect(FACTIONS.ardeal.units.tun).toMatchObject({ name: 'Tun de cetate', hp: 115, damage: 18, cooldown: 24, costPrune: 45, costLemn: 85, trainTicks: 165, speedPercent: 58 });
    expect(FACTIONS.moldova.units.tun).toMatchObject({ name: 'Tun', hp: 95, damage: 18, cooldown: 22, costPrune: 45, costLemn: 80, trainTicks: 150, speedPercent: 62 });
    expect(FACTIONS.tara.units.tun).toMatchObject({ name: 'Tun', hp: 95, damage: 18, cooldown: 22, costPrune: 45, costLemn: 80, trainTicks: 150, speedPercent: 62 });
    expect(FACTIONS.oltenia.units.tun).toMatchObject({ name: 'Tun cu fitil scurt', hp: 90, damage: 18, cooldown: 18, costPrune: 45, costLemn: 75, trainTicks: 140, speedPercent: 66 });
    expect(FACTIONS.dobrogea.units.tun).toMatchObject({ name: 'Tun de coastă', hp: 95, damage: 18, cooldown: 22, costPrune: 45, costLemn: 80, trainTicks: 150, speedPercent: 62 });
    expect(FACTIONS.otomani.units.tun).toMatchObject({ name: 'Bombardă', hp: 110, damage: 18, cooldown: 24, costPrune: 0, costLemn: 0, trainTicks: 1, speedPercent: 60 });
  });

  it('resolves era tiers, regional names, projectiles, speech lines, and class combat profiles in src/data/military.ts', () => {
    expect(unitEraTier('arcas', 0)).toBe(0);
    expect(unitEraTier('arcas', 2)).toBe(1);
    expect(unitEraTier('arcas', 4)).toBe(2);
    expect(unitEraTier('calaras', 1)).toBe(0);
    expect(unitEraTier('calaras', 3)).toBe(1);
    expect(unitEraTier('calaras', 4)).toBe(2);
    expect(unitEraTier('berbec', 2)).toBe(0);
    expect(unitEraTier('berbec', 3)).toBe(2);
    expect(unitEraTier('tun', 2)).toBe(1);
    expect(unitEraTier('tun', 4)).toBe(2);
    expect(unitEraTier('ostas', 4)).toBe(0);

    // Era evolutions for unitDisplayName
    expect(unitDisplayName('moldova', 'arcas', 0)).toBe('Arcaș de codru');
    expect(unitDisplayName('moldova', 'arcas', 2)).toBe('Pușcaș');
    expect(unitDisplayName('ardeal', 'arcas', 2)).toBe('Carabinier');
    expect(unitDisplayName('tara', 'arcas', 2)).toBe('Pușcaș de gardă');
    expect(unitDisplayName('oltenia', 'arcas', 2)).toBe('Pușcaș de Craiova');
    expect(unitDisplayName('dobrogea', 'arcas', 2)).toBe('Matelot cu flintă');
    expect(unitDisplayName('otomani', 'arcas', 2)).toBe('Pușcaș');

    expect(unitDisplayName('moldova', 'calaras', 4)).toBe('Golf 4 TDI');
    expect(unitDisplayName('ardeal', 'calaras', 4)).toBe('SUV de Cluj');
    expect(unitDisplayName('tara', 'calaras', 4)).toBe('Bemveu de Bulgaria');
    expect(unitDisplayName('oltenia', 'calaras', 4)).toBe('Dacia 1300 tunată');
    expect(unitDisplayName('dobrogea', 'calaras', 4)).toBe('ATV de plajă');
    expect(unitDisplayName('otomani', 'calaras', 4)).toBe('Sipahiu'); // stays medieval

    expect(unitDisplayName('ardeal', 'berbec', 2)).toBe('Berbec de fier');
    expect(unitDisplayName('ardeal', 'berbec', 3)).toBe('Buldozer');
    expect(unitDisplayName('moldova', 'berbec', 3)).toBe('Buldozer');
    expect(unitDisplayName('dobrogea', 'tun', 4)).toBe('Tun de coastă');

    expect(militaryBuildingName('grajd', 0)).toBeUndefined();
    expect(militaryBuildingName('grajd', 3)).toBeUndefined();
    expect(militaryBuildingName('grajd', 4)).toBe('Service Auto');
    expect(militaryBuildingName('poligon', 4)).toBeUndefined();

    expect(projectileStyleFor('arcas', 0)).toBe('arrow');
    expect(projectileStyleFor('arcas', 1)).toBe('arrow');
    expect(projectileStyleFor('arcas', 2)).toBe('bullet');
    expect(projectileStyleFor('arcas', 4)).toBe('bullet');
    expect(projectileStyleFor('tun', 2)).toBe('cannonball');
    expect(projectileStyleFor('ostas', 4)).toBeNull();
    expect(projectileStyleFor('calaras', 4)).toBeNull();
    expect(projectileStyleFor('berbec', 3)).toBeNull();

    const tags: readonly MilitaryQuirkTag[] = ['misfire', 'avarii', 'smoke', 'charge', 'metal'];
    for (const tag of tags) {
      expect(MILITARY_QUIRK_LINES[tag].length).toBeGreaterThan(0);
    }
    expect(MILITARY_QUIRK_LINES.metal).toContain('Ștefan! Ăștia au metal!');

    for (const f of ALL_FACTION_IDS) {
      for (const k of ['arcas', 'calaras', 'berbec', 'tun'] as const) {
        for (const ev of ['select', 'move', 'attack'] as const) {
          expect(militaryUnitSpeech(f, k, 4, ev)?.length).toBeGreaterThan(0);
        }
      }
      expect(militaryUnitSpeech(f, 'ostas', 0, 'select')).toBeUndefined();
    }

    expect(MILITARY_CLASS_PROFILE.arcas.baseRangeSub).toBe(5 * SUB);
    expect(MILITARY_CLASS_PROFILE.arcas.splashSub).toBe(0);
    expect(MILITARY_CLASS_PROFILE.berbec.rangedArmorPercent).toBe(50);
    expect(MILITARY_CLASS_PROFILE.berbec.buildingMultiplierPercent).toBe(350);
    expect(MILITARY_CLASS_PROFILE.tun.baseRangeSub).toBe(Math.floor(7.5 * SUB));
    expect(MILITARY_CLASS_PROFILE.tun.splashSub).toBe(Math.floor(1.2 * SUB));
    expect(MILITARY_CLASS_PROFILE.tun.buildingMultiplierPercent).toBe(300);

    expect(counterMultiplierPercent('ostas', 'calaras')).toBe(135);
    expect(counterMultiplierPercent('arcas', 'ostas')).toBe(135);
    expect(counterMultiplierPercent('arcas', 'taran')).toBe(135);
    expect(counterMultiplierPercent('calaras', 'arcas', false)).toBe(140);
    expect(counterMultiplierPercent('calaras', 'arcas', true)).toBe(160);
    expect(counterMultiplierPercent('calaras', 'tun', true)).toBe(160);
    expect(counterMultiplierPercent('calaras', 'ostas', true)).toBe(100);
    expect(buildingMultiplierPercent('berbec', false)).toBe(350);
    expect(buildingMultiplierPercent('berbec', true)).toBe(455);
    expect(buildingMultiplierPercent('tun', false)).toBe(300);
    expect(buildingMultiplierPercent('tun', true)).toBe(390);
  });
});

describe('combat triangle, ranged/splash siege, regional quirks, pop cap 72, raids & AI (#4a Task 2)', () => {
  function combatArena(rows?: string[]): World {
    const map = mapFromRows(
      rows ?? [
        ...Array.from({ length: 24 }, () => '.'.repeat(42)),
        '~'.repeat(42),
      ],
    );
    const world = new World({ seed: 1600, map, haraci: false });
    world.placeBuilding('curte', 'ardeal', 1, 1, true);
    world.placeBuilding('curte', 'moldova', 36, 1, true);
    world.placeBuilding('curte', 'tara', 1, 17, true);
    world.placeBuilding('curte', 'oltenia', 18, 10, true);
    world.placeBuilding('curte', 'dobrogea', 36, 17, true);
    return world;
  }

  it('applies combat triangle counters, berbec ranged armor, and siege target preference', () => {
    const world = combatArena();

    // 1. ostas deals 135% vs calaras (moldova ostas 7 dmg -> floor(7*135/100) = 9 vs non-rival dobrogea calaras)
    const mOstas = world.spawnUnit('moldova', 10, 6, 'ostas');
    const dCalaras = world.spawnUnit('dobrogea', 11, 6, 'calaras');
    dCalaras.drink = 100;
    const calHp0 = dCalaras.hp;
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mOstas.id], targetId: dCalaras.id });
    world.step();
    expect(calHp0 - dCalaras.hp).toBe(9);

    // 2. arcas deals 135% vs ostas & taran at 5*SUB range and emits typed arrow/bullet hit event
    const mArcas = world.spawnUnit('moldova', 10, 14, 'arcas');
    expect(world.attackRangeFor(mArcas)).toBe(5 * SUB);
    const aOstas = world.spawnUnit('ardeal', 15, 14, 'ostas'); // distance 5*SUB -> hits immediately without stepping
    aOstas.drink = 100;
    const aOstasHp0 = aOstas.hp;
    const mArcasX0 = mArcas.x;
    world.drainEvents();
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mArcas.id], targetId: aOstas.id });
    world.step();
    expect(mArcas.x).toBe(mArcasX0);
    expect(aOstasHp0 - aOstas.hp).toBe(9); // moldova arcas 7 * 135% = 9
    const arrowHit = world.drainEvents().find((e) => e.type === 'hit' && e.x === aOstas.x && e.y === aOstas.y);
    expect(arrowHit).toMatchObject({ type: 'hit', fromX: mArcas.x, fromY: mArcas.y, projectile: 'arrow' });

    // Era 2+ arcas emits projectile: 'bullet'
    world.era.moldova = 2;
    mArcas.cooldown = 0;
    world.step();
    const bulletHit = world.drainEvents().find((e) => e.type === 'hit' && e.x === aOstas.x && e.y === aOstas.y);
    expect(bulletHit).toMatchObject({ type: 'hit', fromX: mArcas.x, fromY: mArcas.y, projectile: 'bullet' });

    // 3. calaras deals 140% vs arcas/berbec/tun/preot, escalating to 160% with potcoave_foc
    const dCal2 = world.spawnUnit('dobrogea', 25, 6, 'calaras');
    const mArcas2 = world.spawnUnit('moldova', 26, 6, 'arcas');
    mArcas2.drink = 100;
    const mArc2Hp0 = mArcas2.hp;
    world.issue({ type: 'attack', faction: 'dobrogea', unitIds: [dCal2.id], targetId: mArcas2.id });
    world.step();
    expect(mArc2Hp0 - mArcas2.hp).toBe(12); // #4d: inland floor(10*90/100)=9, then 9*140% = 12

    world.researched.dobrogea.push('potcoave_foc');
    dCal2.cooldown = 0;
    const mArc2Hp1 = mArcas2.hp;
    world.step();
    expect(mArc2Hp1 - mArcas2.hp).toBe(14); // #4d: inland floor(10*90/100)=9, then 9*160% = 14

    // 4. berbec 50% ranged armor vs arcas and watchtower arrows, plus 350% vs buildings
    const mBerbec = world.spawnUnit('moldova', 30, 8, 'berbec');
    const aArcas = world.spawnUnit('ardeal', 33, 8, 'arcas'); // 9 dmg vs berbec -> ranged halved = 4
    const bHp0 = mBerbec.hp;
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [aArcas.id], targetId: mBerbec.id });
    world.step();
    expect(bHp0 - mBerbec.hp).toBe(4);

    // Watchtower arrow (7 base + 0 era = 7) also halved by berbec -> 3
    const aTurn = world.placeBuilding('turn', 'ardeal', 30, 12, true);
    const dBerbec = world.spawnUnit('dobrogea', 31, 15, 'berbec');
    dBerbec.drink = 100;
    const dbHp0 = dBerbec.hp;
    world.step();
    expect(dbHp0 - dBerbec.hp).toBe(3);

    // berbec 350% vs buildings (15 * 350% = 52) and prefers buildings over closer soldiers on attackMove
    const aCasa = world.placeBuilding('casa', 'ardeal', 14, 4, true);
    const aSoldier = world.spawnUnit('ardeal', 12, 4, 'ostas');
    aSoldier.drink = 100;
    const ram = world.spawnUnit('moldova', 11, 4, 'berbec');
    world.issue({ type: 'attackMove', faction: 'moldova', unitIds: [ram.id], tx: 16, ty: 4 });
    run(world, 6);
    expect(ram.order.type).toBe('attack');
    if (ram.order.type === 'attack') expect(ram.order.target).toBe(aCasa.id);
    const casaHp0 = aCasa.hp;
    run(world, 30);
    expect(casaHp0 - aCasa.hp).toBeGreaterThanOrEqual(52);
    expect(aSoldier.hp).toBe(aSoldier.maxHp);
    expect(aTurn.hp).toBeGreaterThan(0);
  });

  it('tun outranges watchtower and applies 1.2-tile splash without friendly fire or cascade', () => {
    const world = combatArena();

    // Watchtower at (24, 6) size 2 -> center (25, 7), left edge x=24.
    // tun at (16, 6) -> x = 16.5*SUB, distance to left edge = 7.5*SUB (in tun range), distance to center ~8.5*SUB (> 6*SUB tower range).
    const tower = world.placeBuilding('turn', 'ardeal', 24, 6, true);
    const tun = world.spawnUnit('moldova', 16, 6, 'tun');
    expect(world.attackRangeFor(tun)).toBe(Math.floor(7.5 * SUB));
    const towerHp0 = tower.hp;
    const tunHp0 = tun.hp;
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [tun.id], targetId: tower.id });
    world.step();
    expect(towerHp0 - tower.hp).toBe(54); // 18 * 300% = 54
    expect(tun.hp).toBe(tunHp0); // outranges watchtower (no return fire)

    // Splash check vs unarmed enemy casa at (24, 15) size 2 -> impact (24*SUB, 15.5*SUB) from tun2 at (17, 15):
    // - enemy ostas at (24, 14) -> dist 1.118*SUB <= 1.2*SUB -> hit by 50% unit splash (18 >> 1 = 9)
    // - enemy berbec at (23, 15) -> dist 0.5*SUB <= 1.2*SUB -> hit by 50% unit splash HALVED by ranged armor (9 >> 1 = 4)
    // - friendly moldova ostas at (23, 16) -> dist 1.118*SUB -> ZERO friendly fire
    // - secondary enemy building at (24, 13) size 2 (y=13..15) -> edge dist 0.5*SUB <= 1.2*SUB -> hit by 50% of 300% building dmg (27)
    // - tertiary enemy building at (27, 13) size 2 -> edge dist 3.04*SUB > 1.2*SUB -> ZERO cascade
    const tun2 = world.spawnUnit('moldova', 17, 15, 'tun');
    const primaryCasa = world.placeBuilding('casa', 'ardeal', 24, 15, true);
    const foeOstas = world.spawnUnit('ardeal', 24, 14, 'ostas');
    const foeBerbec = world.spawnUnit('ardeal', 23, 15, 'berbec');
    const allyOstas = world.spawnUnit('moldova', 23, 16, 'ostas');
    foeOstas.drink = 100;
    foeBerbec.drink = 100;
    allyOstas.drink = 100;
    const secondaryCasa = world.placeBuilding('casa', 'ardeal', 24, 13, true);
    const cascadeCasa = world.placeBuilding('casa', 'ardeal', 27, 13, true);

    const primaryHp0 = primaryCasa.hp;
    const foeOstasHp0 = foeOstas.hp;
    const foeBerbecHp0 = foeBerbec.hp;
    const allyOstasHp0 = allyOstas.hp;
    const secondaryHp0 = secondaryCasa.hp;
    const cascadeHp0 = cascadeCasa.hp;

    world.drainEvents();
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [tun2.id], targetId: primaryCasa.id });
    world.step();

    expect(primaryHp0 - primaryCasa.hp).toBe(54);
    expect(foeOstasHp0 - foeOstas.hp).toBe(9);
    expect(foeBerbecHp0 - foeBerbec.hp).toBe(4);
    expect(allyOstas.hp).toBe(allyOstasHp0); // zero friendly fire
    expect(secondaryHp0 - secondaryCasa.hp).toBe(27); // 50% of 54
    expect(cascadeCasa.hp).toBe(cascadeHp0); // zero cascade

    const events = world.drainEvents();
    const cannonHits = events.filter((e) => e.type === 'hit' && e.projectile === 'cannonball');
    expect(cannonHits).toHaveLength(1); // primary only, no extra streaks from splash
    expect(cannonHits[0]).toMatchObject({ fromX: tun2.x, fromY: tun2.y, projectile: 'cannonball' });
  });

  it('enforces Era 2 tun gate, rejects forged Era 1 tun train commands, and applies all military techs', () => {
    const world = combatArena();
    world.era.moldova = 1;
    world.stock.moldova.lemn = 500;
    world.stock.moldova.prune = 500;
    world.stock.moldova.fier = 100;
    world.stock.moldova.tabla = 100;

    const asediu = world.placeBuilding('asediu', 'moldova', 30, 4, true);
    expect(world.trainable(asediu)).toEqual(['berbec']);
    expect(world.canTrain('moldova', asediu, 'tun')).toBe(false);

    // Forged Era 1 train command for 'tun' must be rejected cleanly with zero resource spent
    world.issue({ type: 'train', faction: 'moldova', buildingId: asediu.id, kind: 'tun' });
    world.step();
    expect(asediu.queue).toHaveLength(0);
    expect(world.stock.moldova.lemn).toBe(500);
    expect(world.stock.moldova.prune).toBe(500);

    // Era 2 unlocks tun training
    world.era.moldova = 2;
    expect(world.trainable(asediu)).toEqual(['berbec', 'tun']);
    expect(world.canTrain('moldova', asediu, 'tun')).toBe(true);

    // instructie applies +2 only to ostas, smecher, calaras (NOT arcas, berbec, tun, stegar)
    const poligon = world.placeBuilding('poligon', 'moldova', 27, 4, true);
    const grajd = world.placeBuilding('grajd', 'moldova', 27, 7, true);
    const mOstas = world.spawnUnit('moldova', 10, 8, 'ostas');
    const mSmecher = world.spawnUnit('moldova', 10, 9, 'smecher');
    const mCalaras = world.spawnUnit('moldova', 10, 10, 'calaras');
    const mArcas = world.spawnUnit('moldova', 10, 11, 'arcas');
    const mBerbec = world.spawnUnit('moldova', 10, 12, 'berbec');
    const mTun = world.spawnUnit('moldova', 10, 13, 'tun');
    const mStegar = world.spawnUnit('moldova', 10, 14, 'stegar');
    const calSpeedBefore = mCalaras.speed;
    const berbecHpBefore = mBerbec.maxHp;
    const tunHpBefore = mTun.maxHp;

    world.researched.moldova.push('instructie');
    const dummy1 = world.spawnUnit('ardeal', 11, 8, 'calaras');
    const dummy2 = world.spawnUnit('ardeal', 11, 9, 'calaras');
    const dummy3 = world.spawnUnit('ardeal', 11, 10, 'calaras');
    const dummy4 = world.spawnUnit('ardeal', 15, 11, 'calaras');
    const dummy5 = world.spawnUnit('ardeal', 11, 12, 'calaras');
    const dummy6 = world.spawnUnit('ardeal', 17, 13, 'calaras');
    const dummy7 = world.spawnUnit('ardeal', 11, 14, 'calaras');
    for (const d of [dummy1, dummy2, dummy3, dummy4, dummy5, dummy6, dummy7]) {
      d.hp = 500;
      d.drink = 500;
    }
    // Keep stegar alone without nearby fighters? Wait, fighters are within 4 tiles, so move dummy7 + stegar far
    mStegar.x = 20 * SUB;
    mStegar.y = 20 * SUB;
    dummy7.x = 21 * SUB;
    dummy7.y = 20 * SUB;

    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mOstas.id], targetId: dummy1.id });
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mSmecher.id], targetId: dummy2.id });
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mCalaras.id], targetId: dummy3.id });
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mArcas.id], targetId: dummy4.id });
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mBerbec.id], targetId: dummy5.id });
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mTun.id], targetId: dummy6.id });
    world.issue({ type: 'attack', faction: 'moldova', unitIds: [mStegar.id], targetId: dummy7.id });
    world.step();

    // ostas (7 + 2) * 135% = 12; smecher 16 + 2 = 18; calaras 10 + 2 = 12
    expect(500 - dummy1.hp).toBe(12);
    expect(500 - dummy2.hp).toBe(18);
    expect(500 - dummy3.hp).toBe(12);
    // arcas 7 (unchanged by instructie), berbec 15, tun 18, stegar 3
    expect(500 - dummy4.hp).toBe(7);
    expect(500 - dummy5.hp).toBe(15);
    expect(500 - dummy6.hp).toBe(18);
    expect(500 - dummy7.hp).toBe(3);

    // Research tinta_sticla (+1 range & +2 dmg on arcas)
    world.issue({ type: 'research', faction: 'moldova', buildingId: poligon.id, techId: 'tinta_sticla' });
    run(world, 90);
    expect(world.hasTech('moldova', 'tinta_sticla')).toBe(true);
    expect(world.attackRangeFor(mArcas)).toBe(6 * SUB);
    mArcas.cooldown = 0;
    const d4Hp = dummy4.hp;
    world.step();
    expect(d4Hp - dummy4.hp).toBe(9); // 7 + 2 = 9

    // Research potcoave_foc (+15% speed on existing + newly spawned calaras)
    world.issue({ type: 'research', faction: 'moldova', buildingId: grajd.id, techId: 'potcoave_foc' });
    run(world, 90);
    expect(world.hasTech('moldova', 'potcoave_foc')).toBe(true);
    expect(mCalaras.speed).toBe(Math.floor((calSpeedBefore * 115) / 100));
    expect(world.spawnUnit('moldova', 10, 15, 'calaras').speed).toBe(mCalaras.speed);

    // Research fara_autorizatie (+20% maxHp & hp on existing + new berbec/tun, and 455%/390% building dmg)
    mBerbec.order = { type: 'idle' };
    dummy5.hp = 0;
    mBerbec.hp = 100;
    world.issue({ type: 'research', faction: 'moldova', buildingId: asediu.id, techId: 'fara_autorizatie' });
    run(world, 105);
    expect(world.hasTech('moldova', 'fara_autorizatie')).toBe(true);
    expect(mBerbec.maxHp).toBe(berbecHpBefore + Math.floor((berbecHpBefore * 20) / 100));
    expect(mBerbec.hp).toBe(100 + Math.floor((berbecHpBefore * 20) / 100));
    expect(mTun.maxHp).toBe(tunHpBefore + Math.floor((tunHpBefore * 20) / 100));
    expect(world.spawnUnit('moldova', 10, 16, 'tun').maxHp).toBe(mTun.maxHp);
  });

  it('triggers all regional military quirks deterministically (Moldova, Tara, Oltenia, Dobrogea, Stegar)', () => {
    const rows = [
      '......f...~~~~............................',
      '..........====............................',
      '..........~~~~............................',
      ...Array.from({ length: 21 }, () => '.'.repeat(42)),
      '~'.repeat(42),
    ];
    const world = combatArena(rows);
    for (let x = 10; x <= 13; x++) world.map.tiles[world.map.index(x, 1)] = Terrain.Ford;

    // 1. Moldova forest archer (+1*SUB range near forest with wood > 0)
    const mArcas = world.spawnUnit('moldova', 5, 1, 'arcas');
    expect(world.attackRangeFor(mArcas)).toBe(6 * SUB);
    const forestIdx = world.map.index(6, 0);
    world.map.wood[forestIdx] = 0;
    world.map.tiles[forestIdx] = Terrain.Grass;
    expect(world.attackRangeFor(mArcas)).toBe(5 * SUB);

    // 2. Moldova Era 4 calaras emits 'smoke' every 140 moving ticks
    world.era.moldova = LAST_ERA;
    const mCar = world.spawnUnit('moldova', 2, 20, 'calaras');
    world.drainEvents();
    world.issue({ type: 'move', faction: 'moldova', unitIds: [mCar.id], tx: 40, ty: 20 });
    run(world, 139);
    expect(world.drainEvents().some((e) => e.type === 'militaryQuirk' && e.tag === 'smoke')).toBe(false);
    world.step();
    expect(
      world.drainEvents().some((e) => e.type === 'militaryQuirk' && e.faction === 'moldova' && e.unitId === mCar.id && e.tag === 'smoke'),
    ).toBe(true);
    expect(mCar.quirkTick).toBe(0);

    // 3. Tara arcas 1/8 misfire quirk deals 0 damage and emits 'misfire'
    const tArcas = world.spawnUnit('tara', 10, 15, 'arcas');
    const targetFoe = world.spawnUnit('dobrogea', 13, 15, 'calaras');
    targetFoe.hp = 500;
    targetFoe.drink = 500;
    world.drainEvents();
    world.issue({ type: 'attack', faction: 'tara', unitIds: [tArcas.id], targetId: targetFoe.id });
    let misfires = 0;
    for (let t = 0; t < 300; t++) {
      world.step();
      for (const e of world.drainEvents()) {
        if (e.type === 'militaryQuirk' && e.unitId === tArcas.id && e.tag === 'misfire') misfires++;
      }
    }
    expect(misfires).toBeGreaterThanOrEqual(1);

    // 4. Tara Era 4 calaras: -25% base cost, +15% speed, avarii (bowPause=15, respects scandalImmune, NOT cleared by Priest aura, resumes after 15 ticks)
    world.era.tara = LAST_ERA;
    const tCarCost = world.unitCost('tara', 'calaras');
    expect(tCarCost.prune).toBe(45);
    expect(tCarCost.lemn).toBe(17); // ceil(floor(15*0.75) * 1.5) = ceil(11 * 1.5) = 17

    const tCar = world.spawnUnit('tara', 5, 19, 'calaras');
    expect(tCar.speed).toBe(69); // floor(floor(40 * 150/100) * 115/100) = 69
    const tPreot = world.spawnUnit('tara', 12, 19, 'preot');
    tCar.hp = 40; // damaged so Priest aura actively triggers nearby
    tCar.scandalImmune = 2;
    tCar.quirkTick = 179;
    world.issue({ type: 'move', faction: 'tara', unitIds: [tCar.id], tx: 30, ty: 19 });
    world.step();
    // scandalImmune > 0 blocks avarii on tick 1
    expect(tCar.bowPause).toBe(0);
    expect(tCar.quirkTick).toBe(180);

    // Next tick scandalImmune reaches 0 -> avarii sets bowPause = 15, emits event, and nearby Priest aura does NOT clear it
    world.drainEvents();
    world.step();
    expect(tCar.scandalImmune).toBe(0);
    expect(tCar.bowPause).toBe(15);
    expect(tCar.quirkTick).toBe(0);
    expect(
      world.drainEvents().some((e) => e.type === 'militaryQuirk' && e.faction === 'tara' && e.unitId === tCar.id && e.tag === 'avarii'),
    ).toBe(true);

    // Keep Priest right beside parked Bemveu across tick % 10 === 0 aura ticks
    tPreot.x = tCar.x;
    tPreot.y = tCar.y;
    const parkedX = tCar.x;
    run(world, 15);
    expect(tCar.x).toBe(parkedX); // stayed paused full 15 ticks (Priest did NOT cleanse bowPause)
    expect(tCar.bowPause).toBe(0);
    world.step();
    expect(tCar.x).toBeGreaterThan(parkedX); // resumed moving cleanly!

    // 5. Oltenia calaras chargeCooldown=80 (+40% first strike)
    const oCal = world.spawnUnit('oltenia', 20, 12, 'calaras');
    const oVictim = world.spawnUnit('otomani', 21, 12, 'ostas'); // otomani avoids isRival 120%
    oVictim.hp = 200;
    oVictim.drink = 500;
    world.drainEvents();
    world.issue({ type: 'attack', faction: 'oltenia', unitIds: [oCal.id], targetId: oVictim.id });
    world.step();
    expect(200 - oVictim.hp).toBe(14); // 10 * 140% = 14
    expect(oCal.chargeCooldown).toBe(80);
    expect(
      world.drainEvents().some((e) => e.type === 'militaryQuirk' && e.faction === 'oltenia' && e.unitId === oCal.id && e.tag === 'charge'),
    ).toBe(true);
    run(world, 9);
    expect(oCal.chargeCooldown).toBe(71);
    expect(200 - 14 - oVictim.hp).toBe(10); // second strike without charge is base 10

    // 6. Dobrogea coastal arcas (+20% near water/ford/bridge), Ford full speed calaras, and 8.0*SUB tun
    const dArcCoast = world.spawnUnit('dobrogea', 11, 3, 'arcas'); // Chebyshev 1 from Ford/Water
    const dArcInland = world.spawnUnit('dobrogea', 11, 10, 'arcas');
    const fCoast = world.spawnUnit('otomani', 15, 3, 'calaras');
    const fInland = world.spawnUnit('otomani', 15, 10, 'calaras');
    fCoast.drink = 200;
    fInland.drink = 200;
    const fcHp0 = fCoast.hp;
    const fiHp0 = fInland.hp;
    world.issue({ type: 'attack', faction: 'dobrogea', unitIds: [dArcCoast.id], targetId: fCoast.id });
    world.issue({ type: 'attack', faction: 'dobrogea', unitIds: [dArcInland.id], targetId: fInland.id });
    world.step();
    expect(fcHp0 - fCoast.hp).toBe(7); // floor(6 * 120 / 100) = 7
    expect(fiHp0 - fInland.hp).toBe(5); // #4d: inland -10%: floor(6*90/100) = 5

    const dCalFord = world.spawnUnit('dobrogea', 10, 1, 'calaras');
    const mCalFord = world.spawnUnit('moldova', 11, 1, 'calaras');
    const dStartX = dCalFord.x;
    const mStartX = mCalFord.x;
    world.issue({ type: 'move', faction: 'dobrogea', unitIds: [dCalFord.id], tx: 13, ty: 1 });
    world.issue({ type: 'move', faction: 'moldova', unitIds: [mCalFord.id], tx: 13, ty: 1 });
    world.step();
    expect(dCalFord.x - dStartX).toBe(dCalFord.speed); // full speed across Ford!
    expect(mCalFord.x - mStartX).toBe(Math.floor(mCalFord.speed / 3)); // Moldova slowed by Ford
    expect(world.attackRangeFor(world.spawnUnit('dobrogea', 30, 18, 'tun'))).toBe(8 * SUB);

    // 7. Stegar Auras 'metal' reaction within 8*SUB with 180-tick cooldown
    const stegar = world.spawnUnit('moldova', 22, 20, 'stegar');
    const ramHit = world.spawnUnit('ardeal', 25, 20, 'berbec');
    const mTargetB = world.placeBuilding('casa', 'moldova', 26, 20, true);
    world.drainEvents();
    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [ramHit.id], targetId: mTargetB.id });
    world.step();
    expect(stegar.quirkTick).toBe(180);
    expect(
      world.drainEvents().some((e) => e.type === 'militaryQuirk' && e.unitId === stegar.id && e.tag === 'metal'),
    ).toBe(true);
    // Second hit during cooldown does NOT re-emit
    run(world, 20);
    expect(
      world.drainEvents().some((e) => e.type === 'militaryQuirk' && e.unitId === stegar.id && e.tag === 'metal'),
    ).toBe(false);
    expect(stegar.quirkTick).toBe(160);
  });

  it('mixes Sipahiu cavalry into Era 1 / repeat haraci raids while preserving Era 2 independence', () => {
    const world = new World({
      seed: 1600,
      map: mapFromRows(Array.from({ length: 24 }, () => '.'.repeat(42))),
      haraci: true,
    });
    world.placeBuilding('curte', 'ardeal', 10, 4, true);
    world.placeBuilding('curte', 'moldova', 25, 4, true);
    world.placeBuilding('curte', 'tara', 10, 12, true);
    world.era.tara = 2; // independent -> no haraci

    // First Era 0 refusal on ardeal -> pure ostas (Ieniceri), 3 units; moldova pays first demand cleanly
    run(world, HARACI_EVERY);
    world.drainEvents();
    world.issue({ type: 'haraci', faction: 'ardeal', pay: false });
    world.issue({ type: 'haraci', faction: 'moldova', pay: true });
    world.step();
    const ardealRaiders0 = world.units.filter((u) => u.faction === RAIDERS);
    expect(ardealRaiders0).toHaveLength(3);
    expect(ardealRaiders0.every((u) => u.kind === 'ostas')).toBe(true);
    expect(world.haraci.tara.due).toBe(0);

    // Wait for first raid to depart
    run(world, HARACI_DEADLINE + 20);
    world.drainEvents();

    // Era 1 first refusal on moldova -> mixes calaras (Sipahiu) at n % 3 === 2
    world.era.moldova = 1;
    run(world, HARACI_EVERY - HARACI_DEADLINE - 20);
    world.issue({ type: 'haraci', faction: 'moldova', pay: false });
    // Second refusal on ardeal (count = 5) -> also mixes calaras (Sipahiu)
    world.issue({ type: 'haraci', faction: 'ardeal', pay: false });
    world.step();

    const mRaiders = world.units.filter((u) => u.faction === RAIDERS && u.order.type === 'attack' && u.order.target === world.courtOf('moldova')!.id);
    const aRaiders = world.units.filter((u) => u.faction === RAIDERS && u.order.type === 'attack' && u.order.target === world.courtOf('ardeal')!.id);
    expect(mRaiders).toHaveLength(3);
    expect(mRaiders.filter((u) => u.kind === 'calaras')).toHaveLength(1);
    expect(aRaiders).toHaveLength(5);
    expect(aRaiders.filter((u) => u.kind === 'calaras')).toHaveLength(1);
    expect(world.haraci.tara.due).toBe(0);
  });

  it('restores legacy UnitSnapshot omitting chargeCooldown/quirkTick with 0 defaults and identical checksum, and converts new units cleanly', () => {
    const world = combatArena();
    const oCal = world.spawnUnit('oltenia', 10, 6, 'calaras');
    const tCar = world.spawnUnit('tara', 12, 6, 'calaras');
    const aStegar = world.spawnUnit('ardeal', 14, 6, 'stegar');
    oCal.chargeCooldown = 42;
    tCar.quirkTick = 111;
    aStegar.quirkTick = 99;

    const snap = JSON.parse(JSON.stringify(world.toSnapshot()));
    const restored = World.fromSnapshot(snap);
    expect(restored.checksum()).toBe(world.checksum());
    expect(restored.getUnit(oCal.id)?.chargeCooldown).toBe(42);
    expect(restored.getUnit(tCar.id)?.quirkTick).toBe(111);
    expect(restored.getUnit(aStegar.id)?.quirkTick).toBe(99);

    // Legacy snapshot omitting chargeCooldown/quirkTick on zero-initialized units restores 0 and identical checksum
    const baseWorld = combatArena();
    baseWorld.spawnUnit('ardeal', 8, 6, 'arcas');
    baseWorld.spawnUnit('moldova', 9, 6, 'calaras');
    const legacy = JSON.parse(JSON.stringify(baseWorld.toSnapshot()));
    for (const u of legacy.units) {
      delete u.chargeCooldown;
      delete u.quirkTick;
    }
    const fromLegacy = World.fromSnapshot(legacy);
    for (const u of fromLegacy.units) {
      expect(u.chargeCooldown).toBe(0);
      expect(u.quirkTick).toBe(0);
    }
    expect(fromLegacy.checksum()).toBe(baseWorld.checksum());

    // Priest conversion of calaras / arcas / berbec / tun updates faction and applies new owner's Era, techs & quirks
    const convWorld = combatArena();
    convWorld.era.tara = LAST_ERA;
    convWorld.researched.tara.push('potcoave_foc', 'tinta_sticla', 'fara_autorizatie');
    const taraPriest = convWorld.spawnUnit('tara', 10, 14, 'preot');
    const foeCal = convWorld.spawnUnit('moldova', 13, 14, 'calaras');
    const foeArc = convWorld.spawnUnit('oltenia', 13, 15, 'arcas');
    const foeRam = convWorld.spawnUnit('moldova', 13, 16, 'berbec');
    const foeTun = convWorld.spawnUnit('moldova', 13, 17, 'tun');
    foeCal.quirkTick = 135;
    foeCal.bowPause = 500;
    foeArc.bowPause = 500;
    foeRam.bowPause = 500;
    foeTun.bowPause = 500;

    convWorld.issue({ type: 'convert', faction: 'tara', unitIds: [taraPriest.id], targetId: foeCal.id });
    run(convWorld, 40);
    expect(foeCal.faction).toBe('tara');
    expect(foeCal.quirkTick).toBe(0);
    expect(foeCal.speed).toBe(convWorld.effectiveSpeedFor('tara', 'calaras'));
    // Move converted calaras away so it doesn't auto-attack remaining test targets during subsequent conversions
    convWorld.issue({ type: 'move', faction: 'tara', unitIds: [foeCal.id], tx: 2, ty: 14 });

    // Wait cooldown, convert Oltenia arcas -> gets Tara Era 4 'bullet' + tinta_sticla range (5 -> 6*SUB)
    taraPriest.convertCooldown = 0;
    convWorld.issue({ type: 'convert', faction: 'tara', unitIds: [taraPriest.id], targetId: foeArc.id });
    run(convWorld, 40);
    expect(foeArc.faction).toBe('tara');
    expect(convWorld.attackRangeFor(foeArc)).toBe(6 * SUB);

    // Convert berbec and tun -> apply Tara fara_autorizatie (455% / 390%) building multipliers
    taraPriest.convertCooldown = 0;
    convWorld.issue({ type: 'convert', faction: 'tara', unitIds: [taraPriest.id], targetId: foeRam.id });
    run(convWorld, 40);
    expect(foeRam.faction).toBe('tara');

    taraPriest.convertCooldown = 0;
    convWorld.issue({ type: 'convert', faction: 'tara', unitIds: [taraPriest.id], targetId: foeTun.id });
    run(convWorld, 40);
    expect(foeTun.faction).toBe('tara');

    foeRam.bowPause = 0;

    const enemyCasa = convWorld.placeBuilding('casa', 'dobrogea', 15, 16, true);
    const enemyCasaHp0 = enemyCasa.hp;
    convWorld.issue({ type: 'attack', faction: 'tara', unitIds: [foeRam.id], targetId: enemyCasa.id });
    run(convWorld, 4);
    expect(enemyCasaHp0 - enemyCasa.hp).toBe(Math.floor((15 * 455) / 100)); // 68 (fara_autorizatie applied to converted berbec)

    foeTun.bowPause = 0;
    const enemyCasaHp1 = enemyCasa.hp;
    convWorld.issue({ type: 'attack', faction: 'tara', unitIds: [foeTun.id], targetId: enemyCasa.id });
    run(convWorld, 2);
    expect(enemyCasaHp1 - enemyCasa.hp).toBe(Math.floor((18 * 390) / 100)); // 70 (fara_autorizatie applied to converted tun)
  });

  it('SkirmishAi builds poligon, grajd, and Era 1+ asediu and trains combined-arms armies', () => {
    const world = new World({ seed: 1600, haraci: false });
    const ai = new SkirmishAi('moldova', { attacks: true });
    world.stock.moldova.lemn = 500;
    world.stock.moldova.prune = 500;
    const trainedKinds = new Set<UnitKind>();

    for (let i = 0; i < 3200; i++) {
      world.step();
      if (world.tick % AI_THINK_EVERY === 0) ai.think(world);
      for (const e of world.drainEvents()) {
        if (e.type === 'trained') {
          const u = world.getUnit(e.unitId);
          if (u && u.faction === 'moldova') trainedKinds.add(u.kind);
        }
      }
    }

    const mBuildings = world.buildings.filter((b) => b.faction === 'moldova' && b.done);
    expect(mBuildings.some((b) => b.kind === 'poligon')).toBe(true);
    expect(mBuildings.some((b) => b.kind === 'grajd')).toBe(true);
    expect(world.era.moldova).toBeGreaterThanOrEqual(1);
    expect(mBuildings.some((b) => b.kind === 'asediu')).toBe(true);
    expect(trainedKinds.has('ostas')).toBe(true);
    expect(trainedKinds.has('arcas')).toBe(true);
    expect(trainedKinds.has('calaras')).toBe(true);
  });
});

describe('fog of war, church vedenie, explored placement & RLE snapshots', () => {
  it('computes unit & building circular sight radii, tinta_sticla upgrade, and 0 -> 2 -> 1 fog of war transitions', () => {
    expect(unitSightRadius('iscoada', false)).toBe(11);
    expect(unitSightRadius('calaras', false)).toBe(8);
    expect(unitSightRadius('tun', false)).toBe(8);
    expect(unitSightRadius('arcas', false)).toBe(7);
    expect(unitSightRadius('arcas', true)).toBe(8);
    expect(unitSightRadius('ostas', false)).toBe(7);
    expect(unitSightRadius('preot', false)).toBe(7);
    expect(unitSightRadius('stegar', false)).toBe(7);
    expect(unitSightRadius('smecher', false)).toBe(7);
    expect(unitSightRadius('berbec', false)).toBe(6);
    expect(unitSightRadius('taran', false)).toBe(6);

    expect(buildingSightRadius('turn', false)).toBe(4);
    expect(buildingSightRadius('turn', true)).toBe(12);
    expect(buildingSightRadius('curte', true)).toBe(9);
    expect(buildingSightRadius('monument_0', true)).toBe(9);
    expect(buildingSightRadius('monument_4', true)).toBe(9);
    expect(buildingSightRadius('biserica', true)).toBe(8);
    expect(buildingSightRadius('mall', true)).toBe(8);
    expect(buildingSightRadius('tabara', true)).toBe(7);
    expect(buildingSightRadius('poligon', true)).toBe(7);
    expect(buildingSightRadius('grajd', true)).toBe(7);
    expect(buildingSightRadius('asediu', true)).toBe(7);
    expect(buildingSightRadius('han', true)).toBe(6);
    expect(buildingSightRadius('bloc', true)).toBe(6);
    expect(buildingSightRadius('casa', true)).toBe(6);
    expect(buildingSightRadius('cazan', true)).toBe(6);
    expect(buildingSightRadius('gater', true)).toBe(6);
    expect(buildingSightRadius('cherhana', true)).toBe(6);
    expect(buildingSightRadius('livada', true)).toBe(6);
    expect(buildingSightRadius('zid', true)).toBe(4);
    expect(buildingSightRadius('poarta', true)).toBe(4);
    expect(buildingSightRadius('pod', true)).toBe(4);

    expect(diskOffsets(0)).toEqual([[0, 0]]);
    expect(diskOffsets(4)).toBe(diskOffsets(4)); // cached reference

    const map = mapFromRows(Array.from({ length: 40 }, () => '.'.repeat(60)));
    const world = new World({ seed: 1, map });
    expect(world.fogState('moldova', 20, 20)).toBe(0);

    const scout = world.spawnUnit('moldova', 20, 20, 'iscoada');
    const foeNear = world.spawnUnit('ardeal', 25, 20, 'taran');
    const foeFar = world.spawnUnit('ardeal', 33, 20, 'taran');
    const foeBuildingOverlap = world.placeBuilding('casa', 'ardeal', 30, 22, true);
    const foeBuildingFar = world.placeBuilding('casa', 'ardeal', 53, 20, true);

    // Circular radius 11: cardinal +11 in, +12 out, diagonal (7,7) in (98 <= 121), (8,8) out (128 > 121)
    expect(world.fogState('moldova', 20, 20)).toBe(2);
    expect(world.fogState('moldova', 31, 20)).toBe(2);
    expect(world.fogState('moldova', 32, 20)).toBe(0);
    expect(world.fogState('moldova', 27, 27)).toBe(2);
    expect(world.fogState('moldova', 28, 28)).toBe(0);
    expect(world.fogState('ardeal', 17, 20)).toBe(0); // 8 tiles west of ardeal foeNear (radius 7)
    expect(world.fogState('tara', 20, 20)).toBe(0);

    expect(world.isUnitVisibleTo('moldova', foeNear)).toBe(true);
    expect(world.isUnitVisibleTo('moldova', foeFar)).toBe(false);
    expect(world.isBuildingVisibleTo('moldova', foeBuildingOverlap)).toBe(true);
    expect(world.isBuildingVisibleTo('moldova', foeBuildingFar)).toBe(false);

    // Walking scout far away downgrades previous sight 2 -> 1 and hides stationary enemy unit
    world.issue({ type: 'move', faction: 'moldova', unitIds: [scout.id], tx: 45, ty: 20 });
    run(world, 150);
    expect(Math.floor(scout.x / SUB)).toBe(45);
    expect(world.fogState('moldova', 20, 20)).toBe(1);
    expect(world.isTileExploredOrVisible('moldova', 20, 20)).toBe(true);
    expect(world.isUnitVisibleTo('moldova', foeNear)).toBe(false);
    expect(world.isBuildingVisibleTo('moldova', foeBuildingOverlap)).toBe(false);
    expect(world.fogState('moldova', 45, 20)).toBe(2);
    expect(world.isBuildingVisibleTo('moldova', foeBuildingFar)).toBe(true);

    // Building blueprint starts at radius 4 and expands to 12 when finished (turn)
    const site = world.placeBuilding('turn', 'ardeal', 5, 5, false);
    expect(world.fogState('ardeal', 6 + 4, 6)).toBe(2); // center (5+1, 5+1) = (6,6)
    expect(world.fogState('ardeal', 6 + 5, 6)).toBe(0);
    world.era.ardeal = 2;
    world.stock.ardeal.prune = 200;
    world.issue({ type: 'bribe', faction: 'ardeal', buildingId: site.id });
    // Guarantee finish via peasant builder if bribe pockets
    const builder = world.spawnUnit('ardeal', 4, 5, 'taran');
    world.issue({ type: 'act', faction: 'ardeal', unitIds: [builder.id], tx: 5, ty: 5 });
    run(world, 90);
    expect(site.done).toBe(true);
    expect(world.fogState('ardeal', 6 + 12, 6)).toBe(2);
    expect(world.fogState('ardeal', 6 + 13, 6)).toBe(0);

    // tinta_sticla research expands arcas vision 7 -> 8
    world.era.tara = 1;
    const poligon = world.placeBuilding('poligon', 'tara', 10, 30, true);
    const arc = world.spawnUnit('tara', 10, 34, 'arcas');
    expect(world.fogState('tara', 10 + 8, 34)).toBe(0);
    world.stock.tara.lemn = 500;
    world.stock.tara.prune = 500;
    world.issue({ type: 'research', faction: 'tara', buildingId: poligon.id, techId: 'tinta_sticla' });
    run(world, 200);
    expect(world.hasTech('tara', 'tinta_sticla')).toBe(true);
    expect(world.fogState('tara', 10 + 8, 34)).toBe(2);
    expect(arc.hp).toBeGreaterThan(0);

    // Converting an enemy unit transfers vision on stepConvert
    const priest = world.spawnUnit('moldova', 46, 20, 'preot');
    const victim = world.spawnUnit('ardeal', 47, 20, 'taran');
    victim.bowPause = 200;
    world.issue({ type: 'convert', faction: 'moldova', unitIds: [priest.id], targetId: victim.id });
    run(world, 60);
    expect(victim.faction).toBe('moldova');
    expect(world.fogState('ardeal', 47, 20)).toBe(1);
  });

  it('enforces Explored-only placement in 4-arg canPlace while preserving 3-arg calls and movement orders', () => {
    const map = mapFromRows(Array.from({ length: 24 }, () => '.'.repeat(42)));
    const world = new World({ seed: 1, map });
    world.placeBuilding('curte', 'moldova', 1, 1, true);
    world.stock.moldova.lemn = 200;
    world.stock.moldova.prune = 200;

    // Far tile (30, 10) is Unexplored: 3-arg passes, 4-arg fails
    expect(world.fogState('moldova', 30, 10)).toBe(0);
    expect(world.canPlace('casa', 30, 10)).toBe(true);
    expect(world.canPlace('casa', 30, 10, 'moldova')).toBe(false);

    // Build command onto Unexplored tile is ignored without spending wood
    const peasant = world.spawnUnit('moldova', 3, 5, 'taran');
    world.issue({ type: 'build', faction: 'moldova', unitIds: [peasant.id], kind: 'casa', tx: 30, ty: 10 });
    world.step();
    expect(world.stock.moldova.lemn).toBe(200);
    expect(world.buildings.some((b) => b.kind === 'casa')).toBe(false);

    // Partial footprint explored: only (30, 10) within radius 6 of temporary unit at (24, 10), (31, 11) still 0
    const temp = world.spawnUnit('moldova', 24, 10, 'taran');
    expect(world.fogState('moldova', 30, 10)).toBe(2);
    expect(world.fogState('moldova', 31, 11)).toBe(0);
    expect(world.canPlace('casa', 30, 10, 'moldova')).toBe(false);
    temp.hp = 0;
    world.step();

    // Moving a scout over (31, 11) then back far away leaves (30..31, 10..11) Explored (1) -> 4-arg canPlace succeeds
    const scout = world.spawnUnit('moldova', 31, 11, 'iscoada');
    expect(world.fogState('moldova', 30, 10)).toBe(2);
    expect(world.fogState('moldova', 31, 11)).toBe(2);
    world.issue({ type: 'move', faction: 'moldova', unitIds: [scout.id], tx: 1, ty: 22 });
    run(world, 150);
    expect(world.fogState('moldova', 30, 10)).toBe(1);
    expect(world.fogState('moldova', 31, 11)).toBe(1);
    expect(world.canPlace('casa', 30, 10, 'moldova')).toBe(true);

    // Movement & attackMove onto completely Unexplored tile (40, 22) remain allowed
    expect(world.fogState('moldova', 40, 22)).toBe(0);
    world.issue({ type: 'attackMove', faction: 'moldova', unitIds: [scout.id], tx: 40, ty: 22 });
    run(world, 200);
    expect(Math.floor(scout.x / SUB)).toBe(40);
    expect(Math.floor(scout.y / SUB)).toBe(22);
    expect(world.fogState('moldova', 40, 22)).toBe(2);
  });

  it('activates church Vedenie charm (35 Credinta, 150 ticks, 900 cooldown) and restores unexplored tiles to 0 on expiry', () => {
    expect(VEDENIE_COST).toBe(35);
    expect(VEDENIE_DURATION_TICKS).toBe(150);
    expect(VEDENIE_COOLDOWN_TICKS).toBe(900);

    const map = mapFromRows(Array.from({ length: 30 }, () => '.'.repeat(50)));
    const world = new World({ seed: 1, map });
    const church = world.placeBuilding('biserica', 'moldova', 2, 2, true);
    const unfinished = world.placeBuilding('biserica', 'ardeal', 2, 10, false);
    const enemyUnit = world.spawnUnit('ardeal', 45, 25, 'ostas');
    const enemyBld = world.placeBuilding('casa', 'ardeal', 44, 22, true);

    world.stock.ardeal.credinta = 100;
    expect(world.canVedenie('ardeal', unfinished)).toBe(false);
    expect(world.canVedenie('ardeal', church)).toBe(false);
    world.stock.moldova.credinta = VEDENIE_COST - 1;
    expect(world.canVedenie('moldova', church)).toBe(false);

    world.stock.moldova.credinta = 40;
    expect(world.canVedenie('moldova', church)).toBe(true);
    expect(world.fogState('moldova', 45, 25)).toBe(0);
    expect(world.isUnitVisibleTo('moldova', enemyUnit)).toBe(false);
    expect(world.isBuildingVisibleTo('moldova', enemyBld)).toBe(false);
    expect(world.canPlace('casa', 42, 22, 'moldova')).toBe(false);

    const v0 = world.fogVersion();
    world.drainEvents();
    world.issue({ type: 'vedenie', faction: 'moldova', buildingId: church.id });
    world.step();

    expect(world.stock.moldova.credinta).toBe(40 - VEDENIE_COST);
    expect(world.vedenieTicks.moldova).toBe(VEDENIE_DURATION_TICKS - 1);
    expect(world.vedenieCooldown.moldova).toBe(VEDENIE_COOLDOWN_TICKS - 1);
    expect(world.canVedenie('moldova', church)).toBe(false);
    expect(world.fogVersion()).toBeGreaterThan(v0);
    expect(world.drainEvents()).toContainEqual({ type: 'vedenie', faction: 'moldova', buildingId: church.id });

    // Entire in-bounds map visible for moldova (not ardeal!), out-of-bounds remains 0
    expect(world.fogState('moldova', 45, 25)).toBe(2);
    expect(world.fogState('moldova', -1, 0)).toBe(0);
    expect(world.fogState('ardeal', 45, 25)).toBe(2); // ardeal owns enemyUnit there
    expect(world.fogState('tara', 45, 25)).toBe(0);
    expect(world.isUnitVisibleTo('moldova', enemyUnit)).toBe(true);
    expect(world.isBuildingVisibleTo('moldova', enemyBld)).toBe(true);
    expect(world.canPlace('casa', 42, 22, 'moldova')).toBe(true);

    // Step to last active tick (149 - 148 = 1)
    run(world, VEDENIE_DURATION_TICKS - 2);
    expect(world.vedenieTicks.moldova).toBe(1);
    expect(world.fogState('moldova', 45, 25)).toBe(2);
    const vBeforeExpire = world.fogVersion();

    // Expiry tick: drops unseen tiles back to Unexplored (0), NOT Explored (1), and bumps fogVersion()
    world.step();
    expect(world.vedenieTicks.moldova).toBe(0);
    expect(world.fogVersion()).toBeGreaterThan(vBeforeExpire);
    expect(world.fogState('moldova', 45, 25)).toBe(0);
    expect(world.isTileExploredOrVisible('moldova', 45, 25)).toBe(false);
    expect(world.isUnitVisibleTo('moldova', enemyUnit)).toBe(false);
    expect(world.isBuildingVisibleTo('moldova', enemyBld)).toBe(false);
    expect(world.canPlace('casa', 42, 22, 'moldova')).toBe(false);

    // Remaining cooldown counts down cleanly and allows recast once 0
    expect(world.vedenieCooldown.moldova).toBe(VEDENIE_COOLDOWN_TICKS - VEDENIE_DURATION_TICKS);
    world.stock.moldova.credinta = 40;
    run(world, VEDENIE_COOLDOWN_TICKS - VEDENIE_DURATION_TICKS);
    expect(world.vedenieCooldown.moldova).toBe(0);
    expect(world.canVedenie('moldova', church)).toBe(true);
  });

  it('round-trips explored RLE, handles corrupt/truncated RLE safely, restores legacy pre-#4b-1 snapshots cleanly, and hashes fog in checksum()', () => {
    const bigFog = new FogOfWar(432, 312);
    bigFog.recompute(
      [
        { faction: 'ardeal', kind: 'iscoada', x: 50 * SUB, y: 50 * SUB, hp: 60 },
        { faction: 'moldova', kind: 'calaras', x: 250 * SUB, y: 120 * SUB, hp: 80 },
      ],
      [{ faction: 'tara', kind: 'curte', tx: 180, ty: 220, hp: 1200, done: true }],
      () => false,
    );
    const rle = encodeExploredRle(bigFog.cells);
    expect(rle.length).toBeLessThan(8000);
    const copy = new FogOfWar(432, 312);
    decodeExploredRle(rle, copy.cells);
    expect(exploredChecksum(copy.cells)).toBe(exploredChecksum(bigFog.cells));
    expect(copy.stateOf('ardeal', 50, 50)).toBe(1); // low explored bits preserved

    // Truncated / negative / overflow RLE inputs never throw or hang
    const dirtyCells = new Uint16Array(16).fill(0x3f);
    decodeExploredRle([1, 4, 2, -3, 7, 0, 4, 999999, 5], dirtyCells);
    expect(dirtyCells[0]).toBe(1);
    expect(dirtyCells[3]).toBe(1);
    expect(dirtyCells[4]).toBe(4);
    expect(dirtyCells[15]).toBe(4);

    // Checksum sensitivity to explored fog and vedenie timers
    const map = mapFromRows(Array.from({ length: 30 }, () => '.'.repeat(50)));
    const wA = new World({ seed: 7, map });
    const wB = new World({ seed: 7, map });
    const sA = wA.spawnUnit('moldova', 5, 5, 'iscoada');
    const sB = wB.spawnUnit('moldova', 5, 5, 'iscoada');
    expect(wA.checksum()).toBe(wB.checksum());
    // Move sA out and back so positions match at end, only explored trail differs
    wA.issue({ type: 'move', faction: 'moldova', unitIds: [sA.id], tx: 25, ty: 5 });
    run(wA, 90);
    wA.issue({ type: 'move', faction: 'moldova', unitIds: [sA.id], tx: 5, ty: 5 });
    run(wA, 90);
    run(wB, 180);
    expect(Math.floor(sA.x / SUB)).toBe(Math.floor(sB.x / SUB));
    expect(wA.fogState('moldova', 34, 5)).toBe(1);
    expect(wB.fogState('moldova', 34, 5)).toBe(0);
    expect(wA.checksum()).not.toBe(wB.checksum());

    // Snapshot with explored trail + active vedenie + cooldown preserves everything across round-trip
    const church = wA.placeBuilding('biserica', 'moldova', 2, 2, true);
    wA.stock.moldova.credinta = 40;
    wA.issue({ type: 'vedenie', faction: 'moldova', buildingId: church.id });
    wA.step();
    const snap = JSON.parse(JSON.stringify(wA.toSnapshot()));
    const restored = World.fromSnapshot(snap);
    expect(restored.checksum()).toBe(wA.checksum());
    expect(restored.vedenieTicks.moldova).toBe(wA.vedenieTicks.moldova);
    expect(restored.vedenieCooldown.moldova).toBe(wA.vedenieCooldown.moldova);
    expect(restored.fogState('moldova', 45, 25)).toBe(2);
    run(wA, 160);
    run(restored, 160);
    expect(restored.checksum()).toBe(wA.checksum());
    expect(restored.fogState('moldova', 45, 25)).toBe(0);
    expect(restored.fogState('moldova', 34, 5)).toBe(1);

    // Review Focus #1: Legacy pre-#4b-1 snapshot omitting exploredRle, vedenieTicks, vedenieCooldown
    const legacyBase = new World({ seed: 1600 });
    const legacyJson = JSON.parse(JSON.stringify(legacyBase.toSnapshot()));
    delete legacyJson.exploredRle;
    delete legacyJson.vedenieTicks;
    delete legacyJson.vedenieCooldown;
    const fromLegacy = World.fromSnapshot(legacyJson);
    for (const f of ALL_FACTION_IDS) {
      expect(fromLegacy.vedenieTicks[f]).toBe(0);
      expect(fromLegacy.vedenieCooldown[f]).toBe(0);
    }
    const mCourt = fromLegacy.courtOf('moldova')!;
    expect(fromLegacy.fogState('moldova', mCourt.tx + 1, mCourt.ty + 1)).toBe(2);
    expect(fromLegacy.fogState('moldova', 0, 0)).toBe(0);
    expect(fromLegacy.checksum()).toBe(legacyBase.checksum());
    const secondRoundTrip = World.fromSnapshot(JSON.parse(JSON.stringify(fromLegacy.toSnapshot())));
    expect(secondRoundTrip.checksum()).toBe(fromLegacy.checksum());
  });
});
