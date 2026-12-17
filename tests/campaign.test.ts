import { describe, expect, it } from 'vitest';
import { SkirmishAi } from '../src/ai/skirmish';
import { BUILDINGS } from '../src/data/buildings';
import { FAITH_VICTORY_GOAL, FAITH_VICTORY_TICKS } from '../src/data/churches';
import { LAST_ERA } from '../src/data/eras';
import { ALL_FACTION_IDS } from '../src/data/factions';
import { PLACES } from '../src/data/romania';
import { GameMap, placeTile, Terrain } from '../src/sim/map';
import { World, type SimEvent } from '../src/sim/world';

function grassMap(w = 32, h = 32): GameMap {
  const map = new GameMap(w, h);
  map.tiles.fill(Terrain.Grass);
  return map;
}

function run(world: World, ticks: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    world.step();
    events.push(...world.drainEvents());
  }
  return events;
}

describe('Task 1: Symmetric Diplomacy (World.allyMask + SkirmishAi)', () => {
  it('initializes symmetric allyMask from WorldOptions.allies and updates checksum + snapshot parity', () => {
    const map = grassMap();
    const allied = new World({ seed: 1, map, haraci: false, allies: [['tara', 'moldova']] });
    const hostile = new World({ seed: 1, map: grassMap(), haraci: false });

    expect(allied.areAllies('tara', 'tara')).toBe(true);
    expect(allied.areAllies('tara', 'moldova')).toBe(true);
    expect(allied.areAllies('moldova', 'tara')).toBe(true);
    expect(allied.areHostile('tara', 'moldova')).toBe(false);
    expect(allied.areHostile('moldova', 'tara')).toBe(false);
    expect(allied.areAllies('tara', 'oltenia')).toBe(false);
    expect(allied.areHostile('tara', 'oltenia')).toBe(true);

    expect(allied.checksum()).not.toBe(hostile.checksum());

    const snap = allied.toSnapshot();
    const restored = World.fromSnapshot(snap);
    expect(restored.areAllies('tara', 'moldova')).toBe(true);
    expect(restored.areAllies('moldova', 'tara')).toBe(true);
    expect(restored.checksum()).toBe(allied.checksum());

    allied.setAllied('tara', 'tara', false);
    expect(allied.areAllies('tara', 'tara')).toBe(true);

    allied.setAllied('tara', 'moldova', false);
    expect(allied.areAllies('tara', 'moldova')).toBe(false);
    expect(allied.areHostile('tara', 'moldova')).toBe(true);
    expect(allied.checksum()).toBe(hostile.checksum());
  });

  it('preserves legacy WorldSnapshot checksum parity when campaign/diplomacy fields are omitted', () => {
    const base = new World({ seed: 1600 });
    const legacy = JSON.parse(JSON.stringify(base.toSnapshot()));
    delete legacy.campaignMode;
    delete legacy.activeFactions;
    delete legacy.startPlaces;
    delete legacy.allyMask;
    delete legacy.allowFaithVictory;
    delete legacy.faithCompletedFired;

    const fromLegacy = World.fromSnapshot(legacy);
    expect(fromLegacy.campaignMode).toBe(false);
    expect(fromLegacy.allowFaithVictory).toBe(true);
    for (const f of ALL_FACTION_IDS) {
      expect(fromLegacy.allyMask[f]).toBe(0);
    }
    expect(fromLegacy.checksum()).toBe(base.checksum());
  });

  it('prevents allied combat, tower fire, tun splash, priest conversion, acatist skim, sabotage, and abilities', () => {
    const world = new World({
      seed: 42,
      map: grassMap(40, 40),
      haraci: false,
      allies: [
        ['tara', 'moldova'],
        ['tara', 'ardeal'],
      ],
    });

    // Courts so factions are alive
    const taraCourt = world.placeBuilding('curte', 'tara', 4, 4, true);
    const moldovaCourt = world.placeBuilding('curte', 'moldova', 10, 4, true);
    const ardealCourt = world.placeBuilding('curte', 'ardeal', 16, 4, true);
    const olteniaCourt = world.placeBuilding('curte', 'oltenia', 28, 28, true);

    expect(world.describeTarget('tara', moldovaCourt.tx, moldovaCourt.ty)).toBe('move');
    expect(world.describeTarget('tara', olteniaCourt.tx, olteniaCourt.ty)).toBe('attack');

    // Allied tower & units next to each other must not fight
    world.placeBuilding('turn', 'tara', 6, 10, true);
    const moldovaOstas = world.spawnUnit('moldova', 7, 10, 'ostas');
    const taraTun = world.spawnUnit('tara', 6, 12, 'tun');
    const olteniaHostile = world.spawnUnit('oltenia', 7, 12, 'ostas');
    const moldovaNearSplash = world.spawnUnit('moldova', 7, 13, 'ostas');

    // Issue explicit attack/convert on allies -> ignored
    world.issue({ type: 'attack', faction: 'tara', unitIds: [taraTun.id], targetId: moldovaOstas.id });
    const taraPreot = world.spawnUnit('tara', 8, 10, 'preot');
    world.issue({ type: 'convert', faction: 'tara', unitIds: [taraPreot.id], targetId: moldovaOstas.id });

    // Brancoveanu church (tara) near allied unit vs hostile unit
    world.placeBuilding('biserica', 'tara', 12, 12, true);
    world.setFactionStock('moldova', { credinta: 50 });
    world.setFactionStock('oltenia', { credinta: 50 });
    world.spawnUnit('moldova', 14, 13, 'taran');
    world.spawnUnit('oltenia', 14, 12, 'taran');

    // Sabotage research (dosar) must pick hostile oltenia, never allied moldova/ardeal
    world.setFactionEra('tara', 2);
    world.setFactionStock('tara', { lemn: 1000, prune: 1000, palinca: 10, credinta: 0 });
    world.issue({ type: 'research', faction: 'tara', buildingId: taraCourt.id, techId: 'dosar' });

    // Tun fires at olteniaHostile, splashing next to moldovaNearSplash (must NOT hurt allied moldovaNearSplash)
    world.issue({ type: 'attack', faction: 'tara', unitIds: [taraTun.id], targetId: olteniaHostile.id });

    run(world, 65);

    expect(moldovaOstas.hp).toBe(moldovaOstas.maxHp);
    expect(moldovaOstas.faction).toBe('moldova');
    expect(moldovaNearSplash.hp).toBe(moldovaNearSplash.maxHp);
    expect(world.stock.moldova.credinta).toBe(50);
    expect(world.stock.oltenia.credinta).toBeLessThan(50);
    expect(taraPreot.order.type).toBe('idle');
    expect(world.debuffs.moldova.dosar).toBe(0);
    expect(world.debuffs.ardeal.dosar).toBe(0);
    expect(ardealCourt.hp).toBe(ardealCourt.maxHp);

    // Palinca: allied units next to ardeal soldiers must NOT drink, hostile oltenia MUST drink and count in enemiesAffected
    world.setFactionStock('ardeal', { palinca: 10 });
    const ardealOstas = world.spawnUnit('ardeal', 20, 20, 'ostas');
    const taraAllyNear = world.spawnUnit('tara', 21, 20, 'ostas');
    const olteniaFoeNear1 = world.spawnUnit('oltenia', 20, 21, 'ostas');
    const olteniaFoeNear2 = world.spawnUnit('oltenia', 21, 21, 'arcas');
    world.issue({ type: 'ability', faction: 'ardeal' });
    const palincaEvents = run(world, 2).filter((e) => e.type === 'ability' && e.ability === 'palinca');
    expect(palincaEvents).toHaveLength(1);
    if (palincaEvents[0]?.type === 'ability') {
      expect(palincaEvents[0].enemiesAffected).toBe(2);
    }
    expect(ardealOstas.drink).toBeGreaterThan(0);
    expect(taraAllyNear.drink).toBe(0);
    expect(olteniaFoeNear1.drink).toBeGreaterThan(0);
    expect(olteniaFoeNear2.drink).toBeGreaterThan(0);

    // Plaja: Dobrogea allied with Tara does NOT stun Tara soldiers, DOES stun hostile Oltenia
    world.setAllied('dobrogea', 'tara', true);
    world.placeBuilding('curte', 'dobrogea', 2, 24, true);
    world.setFactionStock('dobrogea', { palinca: 10 });
    const taraAtGate = world.spawnUnit('tara', 5, 25, 'ostas');
    const olteniaAtGate = world.spawnUnit('oltenia', 6, 25, 'ostas');
    world.issue({ type: 'ability', faction: 'dobrogea' });
    const plajaEvents = run(world, 2).filter((e) => e.type === 'ability' && e.ability === 'plaja');
    expect(plajaEvents).toHaveLength(1);
    if (plajaEvents[0]?.type === 'ability') {
      expect(plajaEvents[0].count).toBe(1);
    }
    expect(taraAtGate.stun).toBe(0);
    expect(olteniaAtGate.stun).toBeGreaterThan(0);

    // Taunt: Moldova allied with Tara does NOT aggro Tara soldier, DOES aggro hostile Oltenia soldier
    world.setFactionStock('moldova', { palinca: 10 });
    const moldovaTaunter = world.spawnUnit('moldova', 24, 6, 'ostas');
    const taraBystander = world.spawnUnit('tara', 25, 6, 'ostas');
    const olteniaBystander = world.spawnUnit('oltenia', 24, 7, 'ostas');
    world.issue({ type: 'ability', faction: 'moldova', unitId: moldovaTaunter.id });
    run(world, 1);
    expect(taraBystander.order.type).toBe('idle');
    expect(olteniaBystander.order.type).toBe('attack');

    // StepScandal & gateOwner stay local/owner-only per spec
    const gate = world.placeBuilding('poarta', 'tara', 2, 2, true);
    expect(world.map.gateOwner[world.map.index(gate.tx, gate.ty)]).toBe(3); // Tara code only
    expect(world.map.isPassable(gate.tx, gate.ty, 3)).toBe(true); // Tara passes
    expect(world.map.isPassable(gate.tx, gate.ty, 2)).toBe(false); // Allied Moldova cannot pass owner-only gate

    // Allied smecher does NOT apply intimidation damage penalty, while hostile smecher does (-20%), and stepScandal still stuns allied onlookers
    const smecherSpotWorld = new World({
      seed: 19,
      map: grassMap(24, 24),
      haraci: false,
      allies: [['tara', 'moldova']],
    });
    const attackerWithAllySmecher = smecherSpotWorld.spawnUnit('tara', 10, 10, 'ostas');
    const alliedSmecher = smecherSpotWorld.spawnUnit('moldova', 11, 10, 'smecher');
    alliedSmecher.scandalIn = 999;
    const victimWithAlly = smecherSpotWorld.spawnUnit('oltenia', 10, 11, 'taran');
    victimWithAlly.maxHp = 200;
    victimWithAlly.hp = 200;
    smecherSpotWorld.issue({ type: 'attack', faction: 'tara', unitIds: [attackerWithAllySmecher.id], targetId: victimWithAlly.id });
    run(smecherSpotWorld, 2);
    const dmgWithAlliedSmecher = victimWithAlly.maxHp - victimWithAlly.hp;
    expect(dmgWithAlliedSmecher).toBeGreaterThanOrEqual(attackerWithAllySmecher.damage);

    // Now make Moldova hostile -> smecher intimidation reduces damage by 20%
    smecherSpotWorld.setAllied('tara', 'moldova', false);
    attackerWithAllySmecher.cooldown = 0;
    const hpBeforeHostile = victimWithAlly.hp;
    run(smecherSpotWorld, 1);
    const dmgWithHostileSmecher = hpBeforeHostile - victimWithAlly.hp;
    expect(dmgWithHostileSmecher).toBeLessThan(dmgWithAlliedSmecher);

    alliedSmecher.scandalIn = 1;
    run(smecherSpotWorld, 1);
    expect(attackerWithAllySmecher.stun).toBeGreaterThan(0);
  });

  it('setAllied(a, b, true) mid-battle cancels active attack and convert orders and post-conversion stops allied fire', () => {
    const world = new World({ seed: 7, map: grassMap(32, 32), haraci: false });
    world.placeBuilding('curte', 'tara', 2, 2, true);
    world.placeBuilding('curte', 'moldova', 24, 24, true);

    const taraOstas = world.spawnUnit('tara', 10, 10, 'ostas');
    const moldovaOstas = world.spawnUnit('moldova', 18, 10, 'ostas');
    const taraPreot = world.spawnUnit('tara', 10, 12, 'preot');
    const moldovaTaran = world.spawnUnit('moldova', 11, 12, 'taran');

    world.issue({ type: 'attack', faction: 'tara', unitIds: [taraOstas.id], targetId: moldovaOstas.id });
    world.issue({ type: 'convert', faction: 'tara', unitIds: [taraPreot.id], targetId: moldovaTaran.id });
    run(world, 2);

    expect(taraOstas.order.type).toBe('attack');
    expect(taraPreot.order.type).toBe('convert');

    world.setAllied('tara', 'moldova', true);
    expect(taraOstas.order.type).toBe('idle');
    expect(taraOstas.path).toHaveLength(0);
    expect(taraPreot.order.type).toBe('idle');
    expect(taraPreot.path).toHaveLength(0);
    expect(taraPreot.chantLeft).toBe(0);
    expect(taraPreot.chantTargetId).toBe(0);

    // Post-conversion cleanup with allies: Ardeal attacks Oltenia unit while allied Tara priest converts it
    world.setAllied('tara', 'ardeal', true);
    const olteniaTarget = world.spawnUnit('oltenia', 14, 20, 'taran');
    olteniaTarget.maxHp = 500;
    olteniaTarget.hp = 500;
    const ardealAttacker = world.spawnUnit('ardeal', 19, 20, 'arcas');
    const taraConverter = world.spawnUnit('tara', 14, 21, 'preot');

    world.issue({ type: 'attack', faction: 'ardeal', unitIds: [ardealAttacker.id], targetId: olteniaTarget.id });
    world.issue({ type: 'convert', faction: 'tara', unitIds: [taraConverter.id], targetId: olteniaTarget.id });
    run(world, 200);

    expect(olteniaTarget.hp).toBeGreaterThan(0);
    expect(olteniaTarget.faction).toBe('tara');
    expect(ardealAttacker.order.type).not.toBe('attack');
  });

  it('SkirmishAi respects firstAttackTick override, snapshot round-trip, and coalition alliances', () => {
    const world = new World({
      seed: 9,
      map: grassMap(40, 40),
      haraci: false,
      allies: [['tara', 'moldova']],
    });
    const taraCourt = world.placeBuilding('curte', 'tara', 4, 4, true);
    const moldovaCourt = world.placeBuilding('curte', 'moldova', 10, 4, true);
    const olteniaCourt = world.placeBuilding('curte', 'oltenia', 30, 30, true);

    const taraAi = new SkirmishAi('tara', { difficulty: 'normal', firstAttackTick: 20 });
    const aiSnap = taraAi.toSnapshot();
    expect(aiSnap.firstAttackTick).toBe(20);
    const restoredAi = SkirmishAi.fromSnapshot(aiSnap);
    expect(restoredAi.toSnapshot().firstAttackTick).toBe(20);

    // Moldova has Faith countdown active — allied Tara AI must NOT pick Moldova's church as Faith target!
    world.placeBuilding('biserica', 'moldova', moldovaCourt.tx + 4, moldovaCourt.ty, true);
    world.setFactionStock('moldova', { credinta: FAITH_VICTORY_GOAL });

    // Spawn 4 idle Tara fighters + an allied Moldova unit near Tara's court (must not trigger intruder defense!)
    const taraSoldiers = [
      world.spawnUnit('tara', 6, 8, 'ostas'),
      world.spawnUnit('tara', 7, 8, 'ostas'),
      world.spawnUnit('tara', 8, 8, 'ostas'),
      world.spawnUnit('tara', 9, 8, 'ostas'),
    ];
    world.spawnUnit('moldova', taraCourt.tx + 2, taraCourt.ty + 2, 'ostas');

    // Step past firstAttackTick=20 so Tara AI launches a wave
    for (let t = 0; t < 30; t++) {
      world.step();
      if (t % 10 === 0) restoredAi.think(world);
    }

    expect(restoredAi.toSnapshot().wavesSent).toBeGreaterThanOrEqual(1);
    const attacking = taraSoldiers.filter((u) => u.order.type === 'attack');
    expect(attacking.length).toBeGreaterThan(0);
    for (const u of attacking) {
      if (u.order.type === 'attack') {
        expect(u.order.target).toBe(olteniaCourt.id);
      }
    }

    // SkirmishAi.useAbility ignores allied fighters near Dobrogea's court (no wasted plaja)
    const dobWorld = new World({
      seed: 15,
      map: grassMap(32, 32),
      haraci: false,
      allies: [['dobrogea', 'tara']],
    });
    const dobCourt = dobWorld.placeBuilding('curte', 'dobrogea', 10, 10, true);
    dobWorld.setFactionStock('dobrogea', { palinca: 5 });
    dobWorld.spawnUnit('tara', dobCourt.tx + 3, dobCourt.ty + 1, 'ostas');
    dobWorld.spawnUnit('tara', dobCourt.tx + 3, dobCourt.ty + 2, 'ostas');
    const dobAi = new SkirmishAi('dobrogea');
    dobAi.think(dobWorld);
    const dobEvents = run(dobWorld, 2);
    expect(dobEvents.some((e) => e.type === 'ability')).toBe(false);
  });
});

describe('Task 1: Campaign Engine Hooks & Deterministic Helpers on World', () => {
  it('filters activeFactions (including oltenia) and honors startPlaces in setupRomania()', () => {
    const soloDobrogea = new World({
      seed: 1601,
      haraci: false,
      campaignMode: true,
      activeFactions: ['dobrogea'],
    });
    expect(soloDobrogea.alive()).toEqual(['dobrogea']);

    const taraBucuresti = new World({
      seed: 1607,
      haraci: false,
      campaignMode: true,
      activeFactions: ['tara', 'oltenia'],
      startPlaces: { tara: 'bucuresti' },
    });
    expect(new Set(taraBucuresti.alive())).toEqual(new Set(['tara', 'oltenia']));

    const bucTile = placeTile(PLACES.bucuresti, taraBucuresti.mapScale);
    const taraCourt = taraBucuresti.courtOf('tara')!;
    const dist = Math.hypot(taraCourt.tx - bucTile.x, taraCourt.ty - bucTile.y);
    expect(dist).toBeLessThan(12);
  });

  it('skips auto-Conquest in campaignMode while still emitting eliminated on fallen courts', () => {
    const world = new World({
      seed: 1601,
      haraci: false,
      campaignMode: true,
      activeFactions: ['dobrogea', 'moldova'],
    });
    const mCourt = world.courtOf('moldova')!;
    mCourt.hp = 0;
    const events = run(world, 1);
    expect(events.some((e) => e.type === 'eliminated' && e.faction === 'moldova')).toBe(true);
    expect(world.alive()).toEqual(['dobrogea']);
    expect(world.winner).toBeNull();
    expect(world.winReason).toBeNull();
  });

  it('respects allowFaithVictory: false and emits faithCompleted once in campaignMode without infinite countdown loop', () => {
    const map = grassMap(32, 32);
    const blocked = new World({
      seed: 10,
      map,
      haraci: false,
      campaignMode: true,
      allowFaithVictory: false,
    });
    blocked.placeBuilding('curte', 'tara', 4, 4, true);
    blocked.placeBuilding('biserica', 'tara', 8, 4, true);
    blocked.setFactionStock('tara', { credinta: FAITH_VICTORY_GOAL });
    run(blocked, 10);
    expect(blocked.faithCountdown.tara).toBe(0);

    const campFaith = new World({
      seed: 10,
      map: grassMap(32, 32),
      haraci: false,
      campaignMode: true,
      allowFaithVictory: true,
    });
    campFaith.placeBuilding('curte', 'tara', 4, 4, true);
    const church = campFaith.placeBuilding('biserica', 'tara', 8, 4, true);
    campFaith.setFactionStock('tara', { credinta: FAITH_VICTORY_GOAL });

    const events = run(campFaith, FAITH_VICTORY_TICKS + 25);
    const completed = events.filter((e) => e.type === 'faithCompleted' && e.faction === 'tara');
    expect(completed).toHaveLength(1);
    expect(campFaith.winner).toBeNull();
    expect(campFaith.faithCountdown.tara).toBe(0);
    expect(campFaith.faithCompletedFired.tara).toBe(true);

    // Round-trip preserves faithCompletedFired and still does not restart countdown
    const restored = World.fromSnapshot(campFaith.toSnapshot());
    expect(restored.faithCompletedFired.tara).toBe(true);
    const moreEvents = run(restored, 10);
    expect(moreEvents.some((e) => e.type === 'faithCompleted' || e.type === 'faithCountdown')).toBe(false);

    // Dropping below threshold (e.g. church destroyed) resets faithCompletedFired
    restored.getBuilding(church.id)!.hp = 0;
    run(restored, 2);
    expect(restored.faithCompletedFired.tara).toBe(false);
  });

  it('provides setFactionEra, setFactionStock, placeCampaignBuilding, spawnCampaignWave, demandHaraci, and setCampaignOutcome', () => {
    const world = new World({
      seed: 1603,
      haraci: false,
      campaignMode: true,
      activeFactions: ['ardeal'],
    });
    const court = world.courtOf('ardeal')!;

    world.setFactionEra('ardeal', 99);
    expect(world.era.ardeal).toBe(LAST_ERA);
    world.setFactionEra('ardeal', 1);
    expect(world.era.ardeal).toBe(1);

    world.setFactionStock('ardeal', { lemn: 333, palinca: 4 });
    expect(world.stock.ardeal.lemn).toBe(333);
    expect(world.stock.ardeal.palinca).toBe(4);

    // Place prebuilt building on a tile far from court (unexplored fog if checked, ignored by placeCampaignBuilding)
    const distantX = court.tx > 40 ? court.tx - 20 : court.tx + 20;
    const placed = world.placeCampaignBuilding('tabara', 'ardeal', distantX, court.ty, true);
    expect(placed).not.toBeNull();
    expect(placed!.done).toBe(true);

    // Monument limit-1 enforced
    const m1 = world.placeCampaignBuilding('monument_1', 'ardeal', court.tx + 4, court.ty, true);
    const m1Dup = world.placeCampaignBuilding('monument_1', 'ardeal', court.tx + 8, court.ty, true);
    expect(m1).not.toBeNull();
    expect(m1Dup).toBeNull();

    // Haraci demand respects paysHaraci
    expect(world.demandHaraci('ardeal', 10)).toBe(true);
    expect(world.haraci.ardeal.due).toBeGreaterThan(0);
    expect(world.demandHaraci('ardeal')).toBe(false);
    expect(world.demandHaraci('dobrogea')).toBe(false);

    // Outcome helper updates winner, winReason, event, and checksum
    const preWinSum = world.checksum();
    world.setCampaignOutcome('ardeal', 'campaign');
    const wonEvents = world.drainEvents().filter((e) => e.type === 'won');
    expect(wonEvents).toEqual([{ type: 'won', faction: 'ardeal', reason: 'campaign' }]);
    expect(world.winner).toBe('ardeal');
    expect(world.winReason).toBe('campaign');
    expect(world.checksum()).not.toBe(preWinSum);
  });

  it('spawnCampaignWave issues attackMove so berbec rams breach blocking zid walls toward target court', () => {
    const world = new World({
      seed: 12,
      map: grassMap(32, 32),
      haraci: false,
      campaignMode: true,
    });
    const court = world.placeBuilding('curte', 'ardeal', 14, 14, true);

    // Ring Ardeal's court completely with walls at radius 2..3
    const wallPositions: [number, number][] = [];
    for (let x = 12; x <= 18; x++) {
      wallPositions.push([x, 12], [x, 18]);
    }
    for (let y = 13; y <= 17; y++) {
      wallPositions.push([12, y], [18, y]);
    }
    const walls = wallPositions.map(([x, y]) => world.placeBuilding('zid', 'ardeal', x, y, true));

    const wave = world.spawnCampaignWave(
      'otomani',
      [{ kind: 'berbec', count: 2 }],
      4,
      15,
      court.tx,
      court.ty,
      'ardeal',
    );
    expect(wave).toHaveLength(2);
    for (const u of wave) {
      expect(u.expires).toBe(0);
      expect(u.order.type).toBe('attackMove');
    }

    run(world, 250);
    const brokenWalls = walls.filter((w) => w.hp <= 0 || !world.getBuilding(w.id));
    expect(brokenWalls.length).toBeGreaterThan(0);
    // Ensure building size constant is used cleanly
    expect(BUILDINGS.curte.size).toBe(3);
  });
});
