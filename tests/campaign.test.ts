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

import {
  CAMPAIGN_MISSIONS,
  getCampaignMission,
  nextCampaignMission,
  scaleWaveForDifficulty,
  type CampaignMissionId,
} from '../src/data/campaign';
import { TECHS } from '../src/data/buildings';
import { FACTIONS, isFighter, PLAYABLE_FACTION_IDS } from '../src/data/factions';
import { findPath } from '../src/sim/pathfinding';
import { CampaignRunner, createCampaignMatch, type CampaignEvent } from '../src/sim/campaign';

function stepCampaign(
  world: World,
  campaign: CampaignRunner,
  ais: SkirmishAi[],
  ticks: number,
): CampaignEvent[] {
  const all: CampaignEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    world.step();
    if (world.tick % 10 === 0) {
      for (const ai of ais) ai.think(world);
    }
    const simEvents = world.drainEvents();
    all.push(...campaign.afterStep(world, simEvents));
    world.drainEvents();
  }
  return all;
}

describe('Task 2: 7-Mission Satirical Catalog (src/data/campaign.ts)', () => {
  it('satisfies all structural invariants, valid refs, unique IDs, and §4.2 historical satire lore', () => {
    expect(CAMPAIGN_MISSIONS).toHaveLength(7);
    const expectedIds: CampaignMissionId[] = [
      'm1_dobrogea',
      'm2_moldova',
      'm3_ardeal',
      'm4_oltenia',
      'm5_tara',
      'm6_unirea',
      'm7_prezent',
    ];
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual(expectedIds);
    expect(CAMPAIGN_MISSIONS.map((m) => m.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);

    const waveIds = new Set<string>();
    const beatIds = new Set<string>();

    for (const m of CAMPAIGN_MISSIONS) {
      expect(PLAYABLE_FACTION_IDS).toContain(m.player);
      expect(m.activeFactions).toContain(m.player);
      expect(m.title.trim().length).toBeGreaterThan(0);
      expect(m.subtitle.trim().length).toBeGreaterThan(0);
      expect(m.briefing.trim().length).toBeGreaterThan(0);
      expect(m.winPunchline.trim().length).toBeGreaterThan(0);
      expect(m.losePunchline.trim().length).toBeGreaterThan(0);
      expect(m.primaryObjectives.length).toBeGreaterThanOrEqual(1);
      expect(m.beats.length).toBeGreaterThanOrEqual(3);
      expect(m.beats.length).toBeLessThanOrEqual(4);

      if (m.startPlaces) {
        for (const place of Object.values(m.startPlaces)) {
          expect(PLACES[place!]).toBeDefined();
        }
      }
      for (const p of m.prebuilt) {
        expect(BUILDINGS[p.kind]).toBeDefined();
      }
      for (const u of m.startUnits) {
        expect(FACTIONS[m.player].units[u.kind]).toBeDefined();
      }
      for (const r of m.rivals) {
        expect(m.activeFactions).toContain(r.faction);
        for (const p of r.prebuilt ?? []) expect(BUILDINGS[p.kind]).toBeDefined();
        for (const u of r.startUnits ?? []) expect(FACTIONS[r.faction].units[u.kind]).toBeDefined();
      }
      for (const w of m.waves) {
        expect(waveIds.has(w.id)).toBe(false);
        waveIds.add(w.id);
        expect(FACTIONS[w.faction]).toBeDefined();
        if (w.origin.kind === 'place') {
          expect(PLACES[w.origin.place]).toBeDefined();
        }
        for (const stack of w.units) {
          expect(FACTIONS[w.faction].units[stack.kind]).toBeDefined();
          expect(stack.count).toBeGreaterThan(0);
        }
      }
      for (const b of m.beats) {
        expect(beatIds.has(b.id)).toBe(false);
        beatIds.add(b.id);
        expect(b.title.trim().length).toBeGreaterThan(0);
        expect(b.joke.trim().length).toBeGreaterThan(0);
        // No beat may duplicate a wave alert's title or joke in the same mission
        for (const w of m.waves) {
          expect(b.title).not.toBe(w.alertTitle);
          expect(b.joke).not.toBe(w.alertJoke);
        }
      }
      if (m.id === 'm3_ardeal') {
        const w3Beat = m.beats.find((b) => b.id === 'm3_wave3_beat');
        expect(w3Beat?.speakerFaction).toBe('ardeal');
      }
      for (const obj of [...m.primaryObjectives, m.bonusObjective]) {
        if (obj.check.type === 'buildCount') {
          for (const k of obj.check.kinds) expect(BUILDINGS[k]).toBeDefined();
        } else if (obj.check.type === 'researchTech') {
          expect(TECHS[obj.check.techId]).toBeDefined();
        }
      }
    }

    expect(getCampaignMission('m5_tara')?.faithLosePunchline).toBeTruthy();
    expect(getCampaignMission('nonexistent')).toBeUndefined();
    expect(nextCampaignMission('m1_dobrogea')?.id).toBe('m2_moldova');
    expect(nextCampaignMission('m7_prezent')).toBeNull();

    // §4.2 historical & mythical references across the 7-mission script
    const allLore = CAMPAIGN_MISSIONS.map((m) =>
      [
        m.briefing,
        m.winPunchline,
        m.losePunchline,
        m.faithLosePunchline ?? '',
        ...m.beats.map((b) => `${b.title} ${b.joke}`),
        ...m.waves.map((w) => `${w.alertTitle} ${w.alertJoke}`),
      ].join(' '),
    ).join('\n');

    for (const figure of [
      'Ovidiu',
      'Mircea',
      'Păcală',
      'Ștefan',
      'Creangă',
      'Corvin',
      'Manole',
      'Tudor',
      'Mihai',
      'Caragiale',
      'Țepeș',
      'Ferdinand',
      'Teodoroiu',
      'Decebal',
      'Burebista',
    ]) {
      expect(allLore).toContain(figure);
    }
  });

  it('scales scripted waves deterministically across usor, normal, and greu', () => {
    const m2 = getCampaignMission('m2_moldova')!;
    const w3 = m2.waves.find((w) => w.id === 'm2_wave_3')!;

    const easy = scaleWaveForDifficulty(w3, 'usor');
    expect(easy.spawnTick).toBe(Math.round(w3.atTick * 1.15));
    expect(easy.units.find((u) => u.kind === 'tun')?.count).toBe(1); // siege untouched
    expect(easy.units.find((u) => u.kind === 'ostas')?.count).toBe(3); // 4 - 1 = 3

    const norm = scaleWaveForDifficulty(w3, 'normal');
    expect(norm.spawnTick).toBe(w3.atTick);
    expect(norm.units).toEqual(w3.units);

    const hard = scaleWaveForDifficulty(w3, 'greu');
    expect(hard.spawnTick).toBe(Math.round(w3.atTick * 0.9));
    expect(hard.units.find((u) => u.kind === 'tun')?.count).toBe(1); // siege untouched
    expect(hard.units.find((u) => u.kind === 'ostas')?.count).toBe(5); // 4 + 1 = 5
  });
});

describe('Task 2: All-7 Boot, Determinism, Wave Pathability & Wall Breach', () => {
  it('boots all 7 missions with exact mapScale, heroes, coalitions, and deterministic checksums', () => {
    for (const m of CAMPAIGN_MISSIONS) {
      const a = createCampaignMatch(m.id, 'normal');
      const b = createCampaignMatch(m.id, 'normal');

      expect(a.world.map.width).toBe(m.mapScale === 1 ? 144 : 216);
      expect(a.world.map.height).toBe(m.mapScale === 1 ? 104 : 156);
      expect(a.world.era[m.player]).toBe(m.era);
      expect(a.world.courtOf(m.player)).toBeDefined();

      // Prebuilt buildings placed
      for (const p of m.prebuilt) {
        expect(a.world.buildings.some((bldg) => bldg.faction === m.player && bldg.kind === p.kind)).toBe(true);
      }

      // Determinism across 150 ticks
      stepCampaign(a.world, a.campaign, a.ais, 150);
      stepCampaign(b.world, b.campaign, b.ais, 150);
      expect(a.world.checksum()).toBe(b.world.checksum());
      expect(a.campaign.campaignChecksum()).toBe(b.campaign.campaignChecksum());
    }

    // M2 Auraș hero check
    const m2 = createCampaignMatch('m2_moldova', 'normal');
    const auras = m2.world.units.find((u) => u.faction === 'moldova' && u.kind === 'stegar');
    expect(auras).toBeDefined();
    expect(auras!.hp).toBe(85);
    expect(auras!.maxHp).toBe(85);
    expect(m2.campaign.toSnapshot().trackedUnitIds.auras).toBe(auras!.id);

    // M7 București placement check
    const m7 = createCampaignMatch('m7_prezent', 'normal');
    const buc = placeTile(PLACES.bucuresti, m7.world.mapScale);
    const taraCourt = m7.world.courtOf('tara')!;
    expect(Math.hypot(taraCourt.tx - buc.x, taraCourt.ty - buc.y)).toBeLessThan(12);

    // Coalition symmetry checks (M4, M6, M7)
    const m4 = createCampaignMatch('m4_oltenia', 'normal');
    expect(m4.world.areAllies('tara', 'dobrogea')).toBe(true);
    expect(m4.world.areHostile('oltenia', 'tara')).toBe(true);

    const m6 = createCampaignMatch('m6_unirea', 'normal');
    expect(m6.world.areAllies('moldova', 'tara')).toBe(true);
    expect(m6.world.areAllies('tara', 'oltenia')).toBe(true);
    expect(m6.world.areAllies('moldova', 'oltenia')).toBe(true);
    expect(m6.world.areHostile('ardeal', 'tara')).toBe(true);

    const m7Match = m7;
    expect(m7Match.world.areAllies('ardeal', 'moldova')).toBe(true);
    expect(m7Match.world.areAllies('ardeal', 'dobrogea')).toBe(true);
    expect(m7Match.world.areAllies('moldova', 'dobrogea')).toBe(true);
    expect(m7Match.world.areHostile('tara', 'ardeal')).toBe(true);
  });

  it('places all 7 missions on generateRomania with zero overlapping/impassable footprints and initializes M6/M7 metal stocks & prebuilts (Review Focus #5)', () => {
    for (const m of CAMPAIGN_MISSIONS) {
      const { world } = createCampaignMatch(m.id, 'normal');

      // Exact expected building counts (court + prebuilts) per faction
      const playerExpected = 1 + m.prebuilt.length;
      const playerActual = world.buildings.filter((b) => b.faction === m.player).length;
      expect(playerActual, `${m.id} player prebuilts`).toBe(playerExpected);
      for (const r of m.rivals) {
        const rivalExpected = 1 + (r.prebuilt?.length ?? 0);
        const rivalActual = world.buildings.filter((b) => b.faction === r.faction).length;
        expect(rivalActual, `${m.id} rival ${r.faction} prebuilts`).toBe(rivalExpected);
      }

      // Every placed building footprint must be in-bounds, valid terrain, and non-overlapping
      const occupiedTiles = new Set<number>();
      for (const b of world.buildings) {
        const def = BUILDINGS[b.kind];
        for (let dy = 0; dy < def.size; dy++) {
          for (let dx = 0; dx < def.size; dx++) {
            const x = b.tx + dx;
            const y = b.ty + dy;
            expect(world.map.inBounds(x, y), `${m.id}:${b.kind} inBounds`).toBe(true);
            const t = world.map.terrainAt(x, y);
            if (def.needsWaterOrFord) {
              expect(t === Terrain.Water || t === Terrain.Ford, `${m.id}:${b.kind} water/ford`).toBe(true);
            } else {
              expect(t, `${m.id}:${b.kind} grass at (${x},${y})`).toBe(Terrain.Grass);
            }
            const idx = world.map.index(x, y);
            expect(occupiedTiles.has(idx), `${m.id}:${b.kind} overlap at (${x},${y})`).toBe(false);
            occupiedTiles.add(idx);
            expect(world.buildingAt(x, y)?.id, `${m.id}:${b.kind} buildingAt(${x},${y})`).toBe(b.id);
          }
        }
      }
    }

    const assertExactMetalPrebuilts = (missionId: CampaignMissionId) => {
      const match = createCampaignMatch(missionId, 'normal');
      const m = match.mission;
      const groups = [
        { faction: m.player, defs: m.prebuilt },
        ...m.rivals.map((r) => ({ faction: r.faction, defs: r.prebuilt ?? [] })),
      ];
      for (const { faction, defs } of groups) {
        const court = match.world.courtOf(faction)!;
        const metalDefs = defs.filter((d) => d.kind === 'mina' || d.kind === 'uzina');
        for (const p of metalDefs) {
          const size = BUILDINGS[p.kind].size;
          // 1-tile clearance against raw curte (0..2, 0..2) and every other raw prebuilt offset of this faction
          const others = [
            { kind: 'curte' as const, dx: 0, dy: 0 },
            ...defs.filter((d) => d !== p),
          ];
          for (const o of others) {
            const oSize = BUILDINGS[o.kind].size;
            const touches =
              p.dx <= o.dx + oSize &&
              p.dx + size >= o.dx &&
              p.dy <= o.dy + oSize &&
              p.dy + size >= o.dy;
            expect(
              touches,
              `${missionId}:${faction}:${p.kind}(${p.dx},${p.dy}) raw clearance vs ${o.kind}(${o.dx},${o.dy})`,
            ).toBe(false);
          }
          // Placed at exact target offset without silent relocation by placeCampaignBuilding
          const placed = match.world.buildings.find((b) => b.faction === faction && b.kind === p.kind && b.done);
          expect(placed, `${missionId}:${faction}:${p.kind} placed`).toBeDefined();
          expect(
            { tx: placed!.tx, ty: placed!.ty },
            `${missionId}:${faction}:${p.kind} exact offset (${p.dx},${p.dy})`,
          ).toEqual({ tx: court.tx + p.dx, ty: court.ty + p.dy });
        }
      }
    };

    assertExactMetalPrebuilts('m6_unirea');
    assertExactMetalPrebuilts('m7_prezent');

    // M6 starting metal stocks & prebuilt mina
    const m6 = createCampaignMatch('m6_unirea', 'normal');
    expect(m6.world.stock.ardeal).toMatchObject({ fier: 20, tabla: 6 });
    const m6Mine = m6.world.buildings.find((b) => b.faction === 'ardeal' && b.kind === 'mina' && b.done);
    expect(m6Mine).toBeDefined();
    expect(Math.hypot(m6Mine!.tx - m6.world.courtOf('ardeal')!.tx, m6Mine!.ty - m6.world.courtOf('ardeal')!.ty)).toBeLessThanOrEqual(10);
    for (const rival of ['moldova', 'tara', 'oltenia'] as const) {
      expect(m6.world.stock[rival]).toMatchObject({ fier: 12, tabla: 4 });
    }

    // M7 starting metal stocks & prebuilt mina + uzina
    const m7Match2 = createCampaignMatch('m7_prezent', 'normal');
    expect(m7Match2.world.stock.tara).toMatchObject({ fier: 25, tabla: 12 });
    const m7Mine = m7Match2.world.buildings.find((b) => b.faction === 'tara' && b.kind === 'mina' && b.done);
    const m7Uzina = m7Match2.world.buildings.find((b) => b.faction === 'tara' && b.kind === 'uzina' && b.done);
    expect(m7Mine).toBeDefined();
    expect(m7Uzina).toBeDefined();
    expect(Math.hypot(m7Mine!.tx - m7Match2.world.courtOf('tara')!.tx, m7Mine!.ty - m7Match2.world.courtOf('tara')!.ty)).toBeLessThanOrEqual(10);
    expect(Math.hypot(m7Uzina!.tx - m7Match2.world.courtOf('tara')!.tx, m7Uzina!.ty - m7Match2.world.courtOf('tara')!.ty)).toBeLessThanOrEqual(10);
    for (const rival of ['ardeal', 'moldova', 'dobrogea'] as const) {
      expect(m7Match2.world.stock[rival]).toMatchObject({ fier: 15, tabla: 8 });
      const rMine = m7Match2.world.buildings.find((b) => b.faction === rival && b.kind === 'mina' && b.done);
      expect(rMine).toBeDefined();
      expect(Math.hypot(rMine!.tx - m7Match2.world.courtOf(rival)!.tx, rMine!.ty - m7Match2.world.courtOf(rival)!.ty)).toBeLessThanOrEqual(10);
    }
  });

  it('spawns every wave of every mission on passable tiles with a valid path to the player court', () => {
    for (const m of CAMPAIGN_MISSIONS) {
      if (m.waves.length === 0) continue;
      const { world, campaign } = createCampaignMatch(m.id, 'normal');
      const court = world.courtOf(m.player)!;
      // Keep player's court alive while checking all wave spawn paths
      court.maxHp = 99999;
      court.hp = 99999;
      const maxWaveTick = Math.max(...m.waves.map((w) => w.atTick));

      // Step cleanly with no AIs interfering so every wave spawns at its scheduled tick
      const events = stepCampaign(world, campaign, [], maxWaveTick + 2);
      const waveEvents = events.filter((e) => e.type === 'wave');
      expect(waveEvents).toHaveLength(m.waves.length);

      const snap = campaign.toSnapshot();
      for (const w of m.waves) {
        const ids = snap.waveUnitIds[w.id] ?? [];
        expect(ids.length).toBeGreaterThan(0);
        for (const uid of ids) {
          const u = world.getUnit(uid);
          if (!u || u.hp <= 0) continue;
          const utx = Math.floor(u.x / 256);
          const uty = Math.floor(u.y / 256);
          const fCode = ALL_FACTION_IDS.indexOf(u.faction) + 1;
          expect(world.map.isPassable(utx, uty, fCode)).toBe(true);
          const path = findPath(world.map, utx, uty, court.tx, court.ty, fCode);
          const last = path.length > 0 ? path[path.length - 1]! : world.map.index(utx, uty);
          const lx = last % world.map.width;
          const ly = (last - lx) / world.map.width;
          expect(Math.hypot(lx - court.tx, ly - court.ty)).toBeLessThanOrEqual(8);
        }
      }
    }
  });

  it('breaches a closed player wall in M3 via attackMove and the 30-tick idle wave rally', () => {
    const { world, campaign } = createCampaignMatch('m3_ardeal', 'normal');
    const court = world.courtOf('ardeal')!;
    court.maxHp = 99999;
    court.hp = 99999;

    // Remove starter Ardeal units inside the ring so melee wave units focus on breaching the wall
    for (const u of world.units) {
      if (u.faction === 'ardeal') u.hp = 0;
    }

    // Ring Ardeal's 3x3 court completely with walls at offset -1..+3
    const wallIds: number[] = [];
    for (let x = court.tx - 1; x <= court.tx + 3; x++) {
      for (const y of [court.ty - 1, court.ty + 3]) {
        if (world.canPlace('zid', x, y)) {
          wallIds.push(world.placeBuilding('zid', 'ardeal', x, y, true).id);
        }
      }
    }
    for (let y = court.ty; y <= court.ty + 2; y++) {
      for (const x of [court.tx - 1, court.tx + 3]) {
        if (world.canPlace('zid', x, y)) {
          wallIds.push(world.placeBuilding('zid', 'ardeal', x, y, true).id);
        }
      }
    }
    expect(wallIds.length).toBeGreaterThanOrEqual(14);

    // Step past Wave 2 (t=1550 with berbec) + rally time for siege to march & breach
    stepCampaign(world, campaign, [], 1900);
    const destroyedWalls = wallIds.filter((id) => !world.getBuilding(id) || world.getBuilding(id)!.hp <= 0);
    expect(destroyedWalls.length).toBeGreaterThan(0);
  });

  it('spawns all 3 M3 waves strictly outside a spacious radius-10 walled perimeter and breaches from outside', () => {
    const { world, campaign } = createCampaignMatch('m3_ardeal', 'normal');
    const court = world.courtOf('ardeal')!;
    const cx = court.tx;
    const cy = court.ty;
    court.maxHp = 99999;
    court.hp = 99999;

    // Remove starter Ardeal units so hostile wave units focus on the wall from outside
    for (const u of world.units) {
      if (u.faction === 'ardeal') u.hp = 0;
    }

    // Build a complete Chebyshev radius-10 ring of finished zid & poarta around (cx, cy), leaving open grass inside
    const wallIds: number[] = [];
    const ringCoords: [number, number][] = [];
    for (let x = cx - 10; x <= cx + 10; x++) {
      ringCoords.push([x, cy - 10], [x, cy + 10]);
    }
    for (let y = cy - 9; y <= cy + 9; y++) {
      ringCoords.push([cx - 10, y], [cx + 10, y]);
    }
    for (let idx = 0; idx < ringCoords.length; idx++) {
      const [x, y] = ringCoords[idx]!;
      const mi = world.map.index(x, y);
      if (world.map.tiles[mi] !== Terrain.Grass) {
        world.map.tiles[mi] = Terrain.Grass;
        world.map.wood[mi] = 0;
      }
      const kind = idx % 15 === 0 ? 'poarta' : 'zid';
      if (world.canPlace(kind, x, y)) {
        wallIds.push(world.placeBuilding(kind, 'ardeal', x, y, true).id);
      }
    }
    expect(wallIds.length).toBe(ringCoords.length);

    // Advance through all 3 M3 waves (800, 1550, 2250), capturing exact spawn tiles on the tick each wave spawns
    const waveSpawnTiles = new Map<string, Array<{ tx: number; ty: number }>>();
    for (let t = 0; t < 2550; t++) {
      const evs = stepCampaign(world, campaign, [], 1);
      for (const ev of evs) {
        if (ev.type === 'wave') {
          const ids = campaign.toSnapshot().waveUnitIds[ev.waveId] ?? [];
          const tiles = ids.map((uid) => {
            const u = world.getUnit(uid)!;
            return { tx: Math.floor(u.x / 256), ty: Math.floor(u.y / 256) };
          });
          waveSpawnTiles.set(ev.waveId, tiles);
        }
      }
    }

    for (const wId of ['m3_wave_1', 'm3_wave_2', 'm3_wave_3']) {
      const tiles = waveSpawnTiles.get(wId) ?? [];
      expect(tiles.length).toBeGreaterThan(0);
      for (const { tx, ty } of tiles) {
        expect(Math.max(Math.abs(tx - cx), Math.abs(ty - cy))).toBeGreaterThan(10);
      }
    }

    const damagedOrBrokenWalls = wallIds.filter((id) => {
      const b = world.getBuilding(id);
      return !b || b.hp < b.maxHp;
    });
    expect(damagedOrBrokenWalls.length).toBeGreaterThan(0);
  });

  it('Preot converting an active M1 Wave 1 unit keeps it friendly across 30-tick rallies and completes repelWaves', () => {
    const { world, campaign } = createCampaignMatch('m1_dobrogea', 'normal');
    const court = world.courtOf('dobrogea')!;
    court.maxHp = 99999;
    court.hp = 99999;

    // Fulfill the non-wave primary objectives up front so repelWaves is the gating check
    world.placeCampaignBuilding('cherhana', 'dobrogea', court.tx + 2, court.ty, true);
    world.placeCampaignBuilding('poligon', 'dobrogea', court.tx - 4, court.ty - 2, true);
    world.placeCampaignBuilding('pod', 'dobrogea', court.tx - 7, court.ty - 3, true);
    for (let i = 0; i < 6; i++) {
      world.spawnUnit('dobrogea', court.tx + 1, court.ty + 4, 'arcas');
    }

    // Advance to Wave 1 spawn (t=900)
    stepCampaign(world, campaign, [], 905);
    const wave1Ids = campaign.toSnapshot().waveUnitIds.m1_wave_1 ?? [];
    expect(wave1Ids.length).toBe(4);

    // Isolate the first wave unit next to a player Preot and push other wave units away so conversion finishes cleanly
    const target = world.getUnit(wave1Ids[0]!)!;
    target.maxHp = 400;
    target.hp = 400;
    target.x = (court.tx + 4) * 256;
    target.y = (court.ty + 1) * 256;
    target.order = { type: 'idle' };
    target.path.length = 0;

    // Freeze other wave 1 units far away so they don't kill the preot or die prematurely
    for (const id of wave1Ids.slice(1)) {
      const u = world.getUnit(id);
      if (u) {
        u.x = (court.tx - 15) * 256;
        u.y = (court.ty - 15) * 256;
        u.order = { type: 'idle' };
        u.path.length = 0;
      }
    }

    const preot = world.spawnUnit('dobrogea', court.tx + 5, court.ty + 1, 'preot');
    world.issue({ type: 'convert', faction: 'dobrogea', unitIds: [preot.id], targetId: target.id });
    stepCampaign(world, campaign, [], 80);

    expect(target.faction).toBe('dobrogea');
    expect(target.hp).toBeGreaterThan(0);

    // Clear remaining hostile wave 1 units, then step 40+ ticks across a 30-tick rally modulo
    for (const id of wave1Ids.slice(1)) {
      const u = world.getUnit(id);
      if (u) u.hp = 0;
    }
    stepCampaign(world, campaign, [], 45);

    // (a) Converted unit keeps faction 'dobrogea'
    expect(target.faction).toBe('dobrogea');
    // (b) Converted unit does NOT receive attackMove toward the player's court
    expect(target.order.type).not.toBe('attackMove');
    expect(target.order.type).toBe('idle');

    // (c) Advance just past Wave 2 (t=1800) and kill all remaining hostile Wave 2 units; repelWaves completes with converted unit alive
    stepCampaign(world, campaign, [], 775);
    for (const id of campaign.toSnapshot().waveUnitIds.m1_wave_2 ?? []) {
      const u = world.getUnit(id);
      if (u) u.hp = 0;
    }
    const endEvents = stepCampaign(world, campaign, [], 2);
    expect(target.hp).toBeGreaterThan(0);
    expect(target.faction).toBe('dobrogea');
    expect(campaign.getStatus(world).primary.find((o) => o.id === 'm1_repel')?.done).toBe(true);
    expect(endEvents.some((e) => e.type === 'missionEnded' && e.won)).toBe(true);
  });
});

describe('Task 2: All-7 Objectives, Bonus Stars & Mid-Mission Snapshot Parity', () => {
  it('M1: requires cherhana, poligon, pod, 6 fighters, and 2 waves repelled; plaja earns Bonus Star', () => {
    const { world, campaign } = createCampaignMatch('m1_dobrogea', 'normal');
    const court = world.courtOf('dobrogea')!;
    world.placeCampaignBuilding('cherhana', 'dobrogea', court.tx + 2, court.ty, true);
    world.placeCampaignBuilding('poligon', 'dobrogea', court.tx - 4, court.ty - 2, true);
    // Place a pod on nearest water/ford tile
    const podSpot = world.placeCampaignBuilding('pod', 'dobrogea', court.tx - 7, court.ty - 3, true);
    expect(podSpot).not.toBeNull();
    for (let i = 0; i < 6; i++) world.spawnUnit('dobrogea', court.tx + 1, court.ty + 4, 'arcas');

    // Step to spawn wave 1 (t=900) and catch an enemy with Hai la mare
    stepCampaign(world, campaign, [], 905);
    world.issue({ type: 'ability', faction: 'dobrogea' });
    // Move wave 1 enemies close to court or trigger ability near court if within range; ensure enemiesAffected works
    const wave1Ids = campaign.toSnapshot().waveUnitIds.m1_wave_1 ?? [];
    for (const id of wave1Ids) {
      const u = world.getUnit(id);
      if (u) {
        u.x = (court.tx + 2) * 256;
        u.y = (court.ty + 2) * 256;
      }
    }
    world.issue({ type: 'ability', faction: 'dobrogea' });
    stepCampaign(world, campaign, [], 2);
    expect(campaign.toSnapshot().beachSentTotal).toBeGreaterThanOrEqual(1);

    // Clear wave 1 & wave 2 after t=1800
    stepCampaign(world, campaign, [], 910);
    for (const id of [
      ...(campaign.toSnapshot().waveUnitIds.m1_wave_1 ?? []),
      ...(campaign.toSnapshot().waveUnitIds.m1_wave_2 ?? []),
    ]) {
      const u = world.getUnit(id);
      if (u) u.hp = 0;
    }
    const endEvents = stepCampaign(world, campaign, [], 2);
    const ended = endEvents.find((e) => e.type === 'missionEnded');
    expect(ended).toMatchObject({ type: 'missionEnded', missionId: 'm1_dobrogea', won: true, bonusAchieved: true });
    expect(world.winner).toBe('dobrogea');
    expect(world.winReason).toBe('campaign');
  });

  it('M2: tracks Auraș survival accurately for Bonus Star', () => {
    const setupM2Win = (killAuras: boolean) => {
      const { world, campaign } = createCampaignMatch('m2_moldova', 'normal');
      const court = world.courtOf('moldova')!;
      court.maxHp = 99999;
      court.hp = 99999;
      const auras = world.getUnit(campaign.toSnapshot().trackedUnitIds.auras!)!;
      // Keep Auraș safe behind the court until the test explicitly checks survival/death
      auras.maxHp = 99999;
      auras.hp = 99999;
      world.setFactionEra('moldova', 1);
      stepCampaign(world, campaign, [], 2505);
      for (const wId of ['m2_wave_1', 'm2_wave_2', 'm2_wave_3']) {
        for (const uid of campaign.toSnapshot().waveUnitIds[wId] ?? []) {
          const u = world.getUnit(uid);
          if (u) u.hp = 0;
        }
      }
      world.placeCampaignBuilding('monument_1', 'moldova', court.tx + 4, court.ty + 2, true);
      if (killAuras) {
        auras.hp = 0;
      }
      return stepCampaign(world, campaign, [], 2).find((e) => e.type === 'missionEnded');
    };

    expect(setupM2Win(false)).toMatchObject({ won: true, bonusAchieved: true });
    expect(setupM2Win(true)).toMatchObject({ won: true, bonusAchieved: false });
  });

  it('M3: requires 2 turn, biserica, 6 zid/poarta, 2400 ticks + waves; cumulative palinca >= 4 earns ★', () => {
    const { world, campaign } = createCampaignMatch('m3_ardeal', 'normal');
    const court = world.courtOf('ardeal')!;
    court.maxHp = 99999;
    court.hp = 99999;

    // Cast palinca twice catching 2 enemies each time (cumulative = 4)
    const ardealFighter = world.units.find((u) => u.faction === 'ardeal' && isFighter(u.kind))!;
    const fx = Math.floor(ardealFighter.x / 256);
    const fy = Math.floor(ardealFighter.y / 256);
    world.setFactionStock('ardeal', { palinca: 10 });
    const e1 = world.spawnUnit('otomani', fx + 1, fy, 'ostas');
    const e2 = world.spawnUnit('otomani', fx + 1, fy + 1, 'arcas');
    world.issue({ type: 'ability', faction: 'ardeal' });
    stepCampaign(world, campaign, [], 2);
    expect(campaign.toSnapshot().palincaEnemiesCaught).toBe(2);

    e1.hp = 0;
    e2.hp = 0;
    stepCampaign(world, campaign, [], 1);
    world.abilityCooldown.ardeal = 0;
    world.spawnUnit('otomani', fx - 1, fy, 'ostas');
    world.spawnUnit('otomani', fx - 1, fy + 1, 'arcas');
    world.issue({ type: 'ability', faction: 'ardeal' });
    stepCampaign(world, campaign, [], 2);
    expect(campaign.toSnapshot().palincaEnemiesCaught).toBe(4);
    expect(campaign.toSnapshot().bonusLatched).toBe(true);

    // Step to 2405, place defenses, and wipe waves
    stepCampaign(world, campaign, [], 2405);
    world.placeCampaignBuilding('turn', 'ardeal', court.tx + 4, court.ty, true);
    world.placeCampaignBuilding('turn', 'ardeal', court.tx - 4, court.ty, true);
    world.placeCampaignBuilding('biserica', 'ardeal', court.tx, court.ty + 4, true);
    for (let i = 0; i < 6; i++) {
      world.placeCampaignBuilding(i === 0 ? 'poarta' : 'zid', 'ardeal', court.tx - 3 + i, court.ty - 3, true);
    }
    for (const wId of ['m3_wave_1', 'm3_wave_2', 'm3_wave_3']) {
      for (const uid of campaign.toSnapshot().waveUnitIds[wId] ?? []) {
        const u = world.getUnit(uid);
        if (u) u.hp = 0;
      }
    }
    const ended = stepCampaign(world, campaign, [], 2).find((e) => e.type === 'missionEnded');
    expect(ended).toMatchObject({ won: true, bonusAchieved: true });
  });

  it('M4: rewards speedrun <= 3600 ticks with ★ and > 3600 ticks with ☆', () => {
    const fast = createCampaignMatch('m4_oltenia', 'normal');
    fast.world.courtOf('tara')!.hp = 0;
    fast.world.courtOf('dobrogea')!.hp = 0;
    const fastEnd = stepCampaign(fast.world, fast.campaign, [], 2).find((e) => e.type === 'missionEnded');
    expect(fastEnd).toMatchObject({ won: true, bonusAchieved: true });

    const slow = createCampaignMatch('m4_oltenia', 'normal');
    slow.world.tick = 3650;
    slow.world.courtOf('tara')!.hp = 0;
    slow.world.courtOf('dobrogea')!.hp = 0;
    const slowEnd = stepCampaign(slow.world, slow.campaign, [], 2).find((e) => e.type === 'missionEnded');
    expect(slowEnd).toMatchObject({ won: true, bonusAchieved: false });
  });

  it('M5: triggers earlyHaraciTick=450, supports Faith & Conquest paths, No-Haraci bonus, and rival Faith defeat', () => {
    // 1. Early haraci + Faith victory without paying haraci -> ★
    const m5Faith = createCampaignMatch('m5_tara', 'normal');
    stepCampaign(m5Faith.world, m5Faith.campaign, [], 455);
    expect(m5Faith.world.haraci.tara.due).toBeGreaterThan(0);
    m5Faith.world.issue({ type: 'haraci', faction: 'tara', pay: false });
    stepCampaign(m5Faith.world, m5Faith.campaign, [], 2);
    // Clear spawned Haraci raiders so Faith countdown completes undisturbed
    for (const u of m5Faith.world.units) {
      if (u.faction === 'otomani') u.hp = 0;
    }

    const church = m5Faith.world.buildings.find((b) => b.faction === 'tara' && b.kind === 'biserica')!;
    m5Faith.world.issue({ type: 'vedenie', faction: 'tara', buildingId: church.id });
    m5Faith.world.setFactionEra('tara', 2);
    m5Faith.world.researched.tara.push('dosar');
    m5Faith.world.setFactionStock('tara', { credinta: 550 });
    const faithEvents = stepCampaign(m5Faith.world, m5Faith.campaign, [], 620);
    const faithWin = faithEvents.find((e) => e.type === 'missionEnded');
    expect(faithWin).toMatchObject({ won: true, bonusAchieved: true });
    expect(m5Faith.world.winReason).toBe('faith');

    // 2. Conquest victory after paying Haraci -> wins with 'campaign' and bonusAchieved: false
    const m5Conq = createCampaignMatch('m5_tara', 'normal');
    stepCampaign(m5Conq.world, m5Conq.campaign, [], 455);
    m5Conq.world.setFactionStock('tara', { prune: 200 });
    m5Conq.world.issue({ type: 'haraci', faction: 'tara', pay: true });
    const conqChurch = m5Conq.world.buildings.find((b) => b.faction === 'tara' && b.kind === 'biserica')!;
    m5Conq.world.issue({ type: 'vedenie', faction: 'tara', buildingId: conqChurch.id });
    m5Conq.world.researched.tara.push('dosar');
    m5Conq.world.courtOf('moldova')!.hp = 0;
    const conqEnd = stepCampaign(m5Conq.world, m5Conq.campaign, [], 5).find((e) => e.type === 'missionEnded');
    expect(conqEnd).toMatchObject({ won: true, bonusAchieved: false });
    expect(m5Conq.world.winReason).toBe('campaign');

    // 3. Rival (Moldova) completing Faith first -> immediate Mission Defeat with faithLosePunchline
    const m5Lose = createCampaignMatch('m5_tara', 'normal');
    m5Lose.world.setFactionStock('moldova', { credinta: 500 });
    const loseEvents = stepCampaign(m5Lose.world, m5Lose.campaign, [], 620);
    const faithLose = loseEvents.find((e) => e.type === 'missionEnded');
    expect(faithLose).toMatchObject({
      won: false,
      bonusAchieved: false,
      punchline: m5Lose.mission.faithLosePunchline,
    });
    expect(m5Lose.world.winner).toBe('moldova');
    expect(m5Lose.world.winReason).toBe('faith');
  });

  it('M6: defeats 3 coalition courts to win and latches ★ on Catedrala Încoronării', () => {
    const { world, campaign } = createCampaignMatch('m6_unirea', 'normal');
    const court = world.courtOf('ardeal')!;
    world.placeCampaignBuilding('monument_2', 'ardeal', court.tx + 5, court.ty + 2, true);
    const monEvents = stepCampaign(world, campaign, [], 1);
    expect(monEvents.some((e) => e.type === 'bonusDone')).toBe(true);

    world.courtOf('moldova')!.hp = 0;
    world.courtOf('tara')!.hp = 0;
    world.courtOf('oltenia')!.hp = 0;
    const end = stepCampaign(world, campaign, [], 2).find((e) => e.type === 'missionEnded');
    expect(end).toMatchObject({ won: true, bonusAchieved: true });
  });

  it('M7: does not soft-lock if courts fall before Mall & Pasajul Basarab; latches Brigade bonus permanently', () => {
    const { world, campaign } = createCampaignMatch('m7_prezent', 'normal');
    const court = world.courtOf('tara')!;

    // Destroy all 3 coalition courts BEFORE building mall & monument_4 -> match must stay alive!
    world.courtOf('ardeal')!.hp = 0;
    world.courtOf('moldova')!.hp = 0;
    world.courtOf('dobrogea')!.hp = 0;
    const midEvents = stepCampaign(world, campaign, [], 5);
    expect(midEvents.some((e) => e.type === 'missionEnded')).toBe(false);
    expect(world.winner).toBeNull();
    expect(campaign.getStatus(world).outcome).toBe('playing');

    // Field 4 calaras + 2 smecher simultaneously (starts with 2 calaras, add 2 more + 2 smecher)
    const c1 = world.spawnUnit('tara', court.tx + 1, court.ty + 4, 'calaras');
    world.spawnUnit('tara', court.tx + 2, court.ty + 4, 'calaras');
    world.spawnUnit('tara', court.tx + 3, court.ty + 4, 'smecher');
    world.spawnUnit('tara', court.tx + 4, court.ty + 4, 'smecher');
    const bonusEvs = stepCampaign(world, campaign, [], 1);
    expect(bonusEvs.some((e) => e.type === 'bonusDone')).toBe(true);
    expect(campaign.toSnapshot().bonusLatched).toBe(true);

    // Kill one calaras later -> bonus stays latched!
    c1.hp = 0;
    world.placeCampaignBuilding('mall', 'tara', court.tx - 5, court.ty, true);
    world.placeCampaignBuilding('monument_4', 'tara', court.tx + 5, court.ty + 1, true);
    const end = stepCampaign(world, campaign, [], 2).find((e) => e.type === 'missionEnded');
    expect(end).toMatchObject({ won: true, bonusAchieved: true });
  });

  it('preserves exact World & CampaignRunner checksums across mid-mission snapshot round-trip', () => {
    const ref = createCampaignMatch('m6_unirea', 'normal');
    stepCampaign(ref.world, ref.campaign, ref.ais, 1000);

    // Snapshot mid-mission (after m6_tara_vanguard spawned at t=950)
    const worldSnap = JSON.parse(JSON.stringify(ref.world.toSnapshot()));
    const campSnap = JSON.parse(JSON.stringify(ref.campaign.toSnapshot()));
    const aiSnaps = ref.ais.map((ai) => JSON.parse(JSON.stringify(ai.toSnapshot())));

    const restoredWorld = World.fromSnapshot(worldSnap);
    const restoredCamp = CampaignRunner.fromSnapshot(campSnap);
    const restoredAis = aiSnaps.map((s) => SkirmishAi.fromSnapshot(s));

    expect(restoredWorld.checksum()).toBe(ref.world.checksum());
    expect(restoredCamp.campaignChecksum()).toBe(ref.campaign.campaignChecksum());

    // Advance 100 more ticks on both and compare
    stepCampaign(ref.world, ref.campaign, ref.ais, 100);
    stepCampaign(restoredWorld, restoredCamp, restoredAis, 100);

    expect(restoredWorld.checksum()).toBe(ref.world.checksum());
    expect(restoredCamp.campaignChecksum()).toBe(ref.campaign.campaignChecksum());
  });

  it('formats getStatus() checklist/bonus/wave-ETA accurately and enforces attacksOnlyAboveEasy on M4', () => {
    const m4Easy = createCampaignMatch('m4_oltenia', 'usor');
    const taraAiEasy = m4Easy.ais.find((a) => a.faction === 'tara')!;
    const dobAiEasy = m4Easy.ais.find((a) => a.faction === 'dobrogea')!;
    expect(taraAiEasy.toSnapshot().attacks).toBe(false);
    expect(dobAiEasy.toSnapshot().attacks).toBe(true);

    const status0 = m4Easy.campaign.getStatus(m4Easy.world);
    expect(status0.outcome).toBe('playing');
    expect(status0.primary[0]?.progressText).toBe('0/2');
    expect(status0.nextWaveTicks).toBe(Math.round(900 * 1.15));
    expect(status0.nextWaveTitle).toBe('Raidul de la Constanța');

    // M2 bonus failed flag flips when Auraș dies; M5 bonus failed flag flips when Haraci is paid
    const m2 = createCampaignMatch('m2_moldova', 'normal');
    expect(m2.campaign.getStatus(m2.world).bonus.failed).toBe(false);
    const auras = m2.world.getUnit(m2.campaign.toSnapshot().trackedUnitIds.auras!)!;
    auras.hp = 0;
    stepCampaign(m2.world, m2.campaign, [], 1);
    expect(m2.campaign.getStatus(m2.world).bonus.failed).toBe(true);
    expect(m2.campaign.getStatus(m2.world).bonus.done).toBe(false);
  });
});

import {
  CAMPAIGN_PROGRESS_KEY,
  SAVE_KEY,
  formatSaveSummary,
  loadCampaignProgress,
  loadGame,
  nextRecommendedMissionId,
  recordMissionResult,
  saveGame,
  type SaveGame,
} from '../src/save';

function installLocalStorageStub(): {
  store: Map<string, string>;
  cleanup: () => void;
} {
  const store = new Map<string, string>();
  const origWindow = (globalThis as { window?: unknown }).window;
  const fakeStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: fakeStorage },
    configurable: true,
    writable: true,
  });
  return {
    store,
    cleanup: () => {
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
    },
  };
}

describe('Task 3: Campaign Progress Store & SaveGame.campaign Persistence', () => {
  it('safely handles headless Node (no window) and recovers from missing/corrupt/invalid unirea.campaign.v1 JSON', () => {
    // Headless Node without window
    expect(typeof (globalThis as { window?: unknown }).window).toBe('undefined');
    expect(loadCampaignProgress()).toEqual({ version: 1, missions: {} });
    expect(CAMPAIGN_PROGRESS_KEY).toBe('unirea.campaign.v1');

    const stub = installLocalStorageStub();
    try {
      // Missing storage
      expect(loadCampaignProgress()).toEqual({ version: 1, missions: {} });

      // Corrupt JSON
      stub.store.set(CAMPAIGN_PROGRESS_KEY, 'not-valid-json{{{');
      expect(loadCampaignProgress()).toEqual({ version: 1, missions: {} });

      // Wrong version
      stub.store.set(CAMPAIGN_PROGRESS_KEY, JSON.stringify({ version: 2, missions: {} }));
      expect(loadCampaignProgress()).toEqual({ version: 1, missions: {} });

      // Filters unknown mission IDs & invalid lastPlayedId while preserving valid entries
      stub.store.set(
        CAMPAIGN_PROGRESS_KEY,
        JSON.stringify({
          version: 1,
          lastPlayedId: 'm99_fake',
          missions: {
            m1_dobrogea: { completed: true, bonusStar: true, bestDifficulty: 'normal' },
            m99_fake: { completed: true, bonusStar: true, bestDifficulty: 'greu' },
            m2_moldova: { completed: 'bad', bonusStar: false },
          },
        }),
      );
      const cleaned = loadCampaignProgress();
      expect(cleaned.version).toBe(1);
      expect(cleaned.lastPlayedId).toBeUndefined();
      expect(Object.keys(cleaned.missions)).toEqual(['m1_dobrogea']);
      expect(cleaned.missions.m1_dobrogea).toEqual({
        completed: true,
        bonusStar: true,
        bestDifficulty: 'normal',
      });
    } finally {
      stub.cleanup();
    }
  });

  it('recordMissionResult enforces monotonic completion, bonusStar latch, and highest bestDifficulty', () => {
    const stub = installLocalStorageStub();
    try {
      // Loss on unplayed mission sets lastPlayedId without marking completed or bonusStar
      const afterLoss0 = recordMissionResult('m1_dobrogea', 'normal', false, true);
      expect(afterLoss0.lastPlayedId).toBe('m1_dobrogea');
      expect(afterLoss0.missions.m1_dobrogea).toBeUndefined();

      // Win on usor without bonus
      const afterEasyWin = recordMissionResult('m1_dobrogea', 'usor', true, false);
      expect(afterEasyWin.lastPlayedId).toBe('m1_dobrogea');
      expect(afterEasyWin.missions.m1_dobrogea).toEqual({
        completed: true,
        bonusStar: false,
        bestDifficulty: 'usor',
      });

      // Win on normal with bonus -> upgrades both difficulty & bonusStar
      const afterNormStar = recordMissionResult('m1_dobrogea', 'normal', true, true);
      expect(afterNormStar.missions.m1_dobrogea).toEqual({
        completed: true,
        bonusStar: true,
        bestDifficulty: 'normal',
      });

      // Win on greu without bonus -> upgrades difficulty to greu AND keeps bonusStar latched true
      const afterHardNoStar = recordMissionResult('m1_dobrogea', 'greu', true, false);
      expect(afterHardNoStar.missions.m1_dobrogea).toEqual({
        completed: true,
        bonusStar: true,
        bestDifficulty: 'greu',
      });

      // Replay win on usor without bonus -> NEVER downgrades bestDifficulty or bonusStar
      const afterEasyReplay = recordMissionResult('m1_dobrogea', 'usor', true, false);
      expect(afterEasyReplay.missions.m1_dobrogea).toEqual({
        completed: true,
        bonusStar: true,
        bestDifficulty: 'greu',
      });

      // Subsequent loss on same mission -> updates lastPlayedId and preserves completed/bonusStar/bestDifficulty
      recordMissionResult('m2_moldova', 'normal', false, false);
      const afterLaterLoss = recordMissionResult('m1_dobrogea', 'usor', false, false);
      expect(afterLaterLoss.lastPlayedId).toBe('m1_dobrogea');
      expect(afterLaterLoss.missions.m1_dobrogea).toEqual({
        completed: true,
        bonusStar: true,
        bestDifficulty: 'greu',
      });

      // Persisted round-trip matches returned progress
      expect(loadCampaignProgress()).toEqual(afterLaterLoss);
    } finally {
      stub.cleanup();
    }
  });

  it('nextRecommendedMissionId returns first incomplete mission 1..7 and wraps to m1_dobrogea when all 7 are done', () => {
    expect(nextRecommendedMissionId({ version: 1, missions: {} })).toBe('m1_dobrogea');
    expect(
      nextRecommendedMissionId({
        version: 1,
        missions: {
          m1_dobrogea: { completed: true, bonusStar: false, bestDifficulty: 'normal' },
          m3_ardeal: { completed: true, bonusStar: true, bestDifficulty: 'greu' },
        },
      }),
    ).toBe('m2_moldova');

    const allDone: Record<string, { completed: boolean; bonusStar: boolean }> = {};
    for (const m of CAMPAIGN_MISSIONS) {
      allDone[m.id] = { completed: true, bonusStar: false };
    }
    expect(nextRecommendedMissionId({ version: 1, missions: allDone })).toBe('m1_dobrogea');
  });

  it('round-trips SaveGame.campaign, validates corrupt campaign snapshots, preserves legacy skirmish saves, and formats campaign summaries', () => {
    const stub = installLocalStorageStub();
    try {
      const match = createCampaignMatch('m2_moldova', 'greu');
      stepCampaign(match.world, match.campaign, match.ais, 125);

      const campSave: SaveGame = {
        version: 1,
        savedAt: 1_700_000_000_000,
        player: match.mission.player,
        nickname: 'Ștefan',
        peaceful: false,
        difficulty: 'greu',
        goalReached: false,
        lost: false,
        taxed: false,
        camera: { x: 100, y: 200, zoom: 1 },
        world: match.world.toSnapshot(),
        ais: match.ais.map((ai) => ai.toSnapshot()),
        campaign: match.campaign.toSnapshot(),
      };

      expect(saveGame(campSave)).toBe(true);
      const loaded = loadGame();
      expect(loaded).not.toBeNull();
      expect(loaded!.campaign).toEqual(campSave.campaign);

      // Restored campaign matches uninterrupted simulation 100 ticks later
      const restoredWorld = World.fromSnapshot(loaded!.world);
      const restoredCamp = CampaignRunner.fromSnapshot(loaded!.campaign!);
      const restoredAis = loaded!.ais.map((s) => SkirmishAi.fromSnapshot(s));
      stepCampaign(match.world, match.campaign, match.ais, 100);
      stepCampaign(restoredWorld, restoredCamp, restoredAis, 100);
      expect(restoredWorld.checksum()).toBe(match.world.checksum());
      expect(restoredCamp.campaignChecksum()).toBe(match.campaign.campaignChecksum());

      // Campaign save summary prefix & details
      const campSummary = formatSaveSummary(loaded!);
      expect(campSummary).toContain('Campanie M2 · Fără metal, wăi!');
      expect(campSummary).toContain('Moldova');
      expect(campSummary).toContain('Greu');
      expect(campSummary).toContain('12s');

      // Invalid campaign payload inside SaveGame -> loadGame returns null safely
      stub.store.set(
        SAVE_KEY,
        JSON.stringify({ ...campSave, campaign: { ...campSave.campaign, version: 2 } }),
      );
      expect(loadGame()).toBeNull();

      stub.store.set(
        SAVE_KEY,
        JSON.stringify({ ...campSave, campaign: { ...campSave.campaign, missionId: 'm99_missing' } }),
      );
      expect(loadGame()).toBeNull();

      stub.store.set(
        SAVE_KEY,
        JSON.stringify({ ...campSave, campaign: { ...campSave.campaign, outcome: 42 } }),
      );
      expect(loadGame()).toBeNull();

      // Truncated / malformed campaign payloads (missing required arrays, bad difficulty, non-object maps) -> null
      stub.store.set(
        SAVE_KEY,
        JSON.stringify({
          ...campSave,
          campaign: { version: 1, missionId: 'm2_moldova', difficulty: 'greu', outcome: 'playing' },
        }),
      );
      expect(loadGame()).toBeNull();

      stub.store.set(
        SAVE_KEY,
        JSON.stringify({ ...campSave, campaign: { ...campSave.campaign, difficulty: 'imposibil' } }),
      );
      expect(loadGame()).toBeNull();

      stub.store.set(
        SAVE_KEY,
        JSON.stringify({ ...campSave, campaign: { ...campSave.campaign, spawnedWaves: null } }),
      );
      expect(loadGame()).toBeNull();

      stub.store.set(
        SAVE_KEY,
        JSON.stringify({ ...campSave, campaign: { ...campSave.campaign, waveUnitIds: [] } }),
      );
      expect(loadGame()).toBeNull();

      stub.store.set(
        SAVE_KEY,
        JSON.stringify({ ...campSave, campaign: { ...campSave.campaign, firedBeats: 'bad' } }),
      );
      expect(loadGame()).toBeNull();

      stub.store.set(
        SAVE_KEY,
        JSON.stringify({ ...campSave, campaign: { ...campSave.campaign, announcedObjectives: {} } }),
      );
      expect(loadGame()).toBeNull();

      stub.store.set(
        SAVE_KEY,
        JSON.stringify({ ...campSave, campaign: { ...campSave.campaign, trackedUnitIds: [] } }),
      );
      expect(loadGame()).toBeNull();

      // Legacy skirmish SaveGame without `campaign` field loads cleanly and keeps existing summary format
      const legacySkirmish = new World({ seed: 1600 });
      const skirmishSave: SaveGame = {
        version: 1,
        savedAt: 1_700_000_000_000,
        player: 'ardeal',
        nickname: 'Ion',
        peaceful: false,
        difficulty: 'normal',
        goalReached: false,
        lost: false,
        taxed: false,
        camera: { x: 0, y: 0, zoom: 1 },
        world: legacySkirmish.toSnapshot(),
        ais: [],
      };
      expect(saveGame(skirmishSave)).toBe(true);
      const loadedSkirmish = loadGame();
      expect(loadedSkirmish).not.toBeNull();
      expect(loadedSkirmish!.campaign).toBeUndefined();
      const skirmishSummary = formatSaveSummary(loadedSkirmish!);
      expect(skirmishSummary).not.toContain('Campanie');
      expect(skirmishSummary).toContain('Ion · Ardeal');
    } finally {
      stub.cleanup();
    }
  });
});
