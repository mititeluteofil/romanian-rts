import { describe, expect, it } from 'vitest';
import { assignFactions, LockstepSink, TURN_TICKS, type RelayClientMsg } from '../src/net/lockstep';
import { generateRoomCode, generateSeed, normalizeRoomCode, relayUrl, ROOM_CODE_LENGTH } from '../src/net/relay';
import { nearestPassable } from '../src/sim/pathfinding';
import { World, type Command } from '../src/sim/world';

describe('relay helpers', () => {
  it('builds the relay URL from the page origin, wss on https and ws on http', () => {
    expect(relayUrl('ABCDE', undefined, 'https://unirea.example')).toBe('wss://unirea.example/relay?room=ABCDE');
    expect(relayUrl('ABCDE', '', 'http://localhost:8787')).toBe('ws://localhost:8787/relay?room=ABCDE');
  });

  it('prefers a configured relay base (Android build) in any of its spellings', () => {
    const page = 'https://localhost';
    expect(relayUrl('XY234', 'https://unirea.example', page)).toBe('wss://unirea.example/relay?room=XY234');
    expect(relayUrl('XY234', 'https://unirea.example/', page)).toBe('wss://unirea.example/relay?room=XY234');
    expect(relayUrl('XY234', 'wss://unirea.example/relay', page)).toBe('wss://unirea.example/relay?room=XY234');
  });

  it('makes short, readable room codes and normalizes typed ones', () => {
    let n = 0;
    const code = generateRoomCode(() => n++ * 7);
    expect(code).toHaveLength(ROOM_CODE_LENGTH);
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]+$/);
    expect(normalizeRoomCode(' ab-c d1o9xyz ')).toBe('ABCD9');
    expect(normalizeRoomCode('')).toBe('');
  });

  it('never hands out a zero seed', () => {
    expect(generateSeed(() => 0)).toBe(1600);
    expect(generateSeed(() => 0xdeadbeef)).toBe(0xdeadbeef);
  });

  it('seats players in join order and leaves extras without a principality', () => {
    expect(assignFactions(['Ana', 'Ion'])).toEqual({ Ana: 'ardeal', Ion: 'moldova' });
    const six = assignFactions(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(Object.values(six)).toEqual(['ardeal', 'moldova', 'tara', 'dobrogea', 'oltenia']);
    expect(six.f).toBeUndefined();
  });
});

describe('LockstepSink', () => {
  it('holds early commands for the first relayed turn and ignores packets for pre-agreed turns', () => {
    const world = new World({ seed: 1600 });
    const sent: RelayClientMsg[] = [];
    const sink = new LockstepSink((msg) => sent.push(msg));
    const court = world.courtOf('ardeal')!;
    sink.send({ type: 'train', faction: 'ardeal', buildingId: court.id, kind: 'taran' });

    // Turn 0 is pre-agreed: nothing goes to the relay yet, the command waits.
    expect(sink.beforeStep(world)).toBe(true);
    expect(sent).toHaveLength(0);
    // A (late or stray) packet for pre-agreed turn 1 must not inject commands on one peer only.
    sink.receive({ type: 'turn', turn: 1, cmds: [{ type: 'advance', faction: 'ardeal' }] });
    for (let i = 0; i < TURN_TICKS; i++) {
      if (i > 0) expect(sink.beforeStep(world)).toBe(true);
      world.step();
    }

    // Turn 1 boundary: the held command goes out for turn 2.
    expect(sink.beforeStep(world)).toBe(true);
    expect(sent).toEqual([
      { type: 'turn', turn: 2, cmds: [{ type: 'train', faction: 'ardeal', buildingId: court.id, kind: 'taran' }], hash: undefined },
    ]);
    for (let i = 0; i < TURN_TICKS; i++) {
      if (i > 0) expect(sink.beforeStep(world)).toBe(true);
      world.step();
    }

    // Turn 2 waits for the relay.
    expect(sink.beforeStep(world)).toBe(false);
    sink.receive({ type: 'turn', turn: 2, cmds: [], desync: true });
    expect(sink.beforeStep(world)).toBe(true);
    expect(sink.desynced).toBe(true);
  });

  it('keeps 2 peers bit-identical across biserica build, preot train, blessing, and wololo convert', () => {
    const makeWorld = () => {
      const world = new World({ seed: 1600, haraci: false });
      world.era.ardeal = 1;
      world.stock.ardeal.lemn = 300;
      world.stock.ardeal.prune = 300;
      world.stock.ardeal.credinta = 60;
      const court = world.courtOf('ardeal')!;
      const spot = nearestPassable(world.map, court.tx + 4, court.ty + 2);
      const sx = spot % world.map.width;
      const sy = (spot - sx) / world.map.width;
      const foe = world.spawnUnit('moldova', sx, sy, 'ostas');
      foe.drink = 2000;
      return { world, court, foeId: foe.id };
    };

    const a = makeWorld();
    const b = makeWorld();

    const pending = new Map<number, Map<string, { cmds: readonly Command[]; hash?: number }>>();
    const flush = (turn: number) => {
      const bucket = pending.get(turn);
      if (!bucket || bucket.size < 2) return;
      const merged: Command[] = [];
      let refHash: number | undefined;
      let desync = false;
      for (const peer of [...bucket.keys()].sort()) {
        const sub = bucket.get(peer)!;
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
    const submit = (peer: string) => (msg: RelayClientMsg) => {
      if (msg.type !== 'turn') return;
      let bucket = pending.get(msg.turn);
      if (!bucket) {
        bucket = new Map();
        pending.set(msg.turn, bucket);
      }
      bucket.set(peer, { cmds: msg.cmds, hash: msg.hash });
      flush(msg.turn);
    };

    const sinkA = new LockstepSink(submit('HostA'));
    const sinkB = new LockstepSink(submit('GuestB'));

    const peasantA = a.world.units.find((u) => u.faction === 'ardeal' && u.kind === 'taran')!;
    let buildSite: { tx: number; ty: number } | undefined;
    for (let dy = -3; dy <= 5 && !buildSite; dy++) {
      for (let dx = -3; dx <= 5 && !buildSite; dx++) {
        const tx = a.court.tx + dx;
        const ty = a.court.ty + dy;
        if (a.world.canPlace('biserica', tx, ty)) buildSite = { tx, ty };
      }
    }
    expect(buildSite).toBeDefined();

    let churchId = 0;
    let priestId = 0;
    let trainedIssued = false;
    let blessingIssued = false;
    let convertIssued = false;

    for (let turn = 0; turn < 180; turn++) {
      if (turn === 1) {
        sinkA.send({
          type: 'build',
          faction: 'ardeal',
          unitIds: [peasantA.id],
          kind: 'biserica',
          tx: buildSite!.tx,
          ty: buildSite!.ty,
        });
      }

      const church = a.world.buildings.find((bld) => bld.faction === 'ardeal' && bld.kind === 'biserica' && bld.done);
      if (church && !trainedIssued) {
        churchId = church.id;
        sinkA.send({ type: 'train', faction: 'ardeal', buildingId: church.id, kind: 'preot' });
        trainedIssued = true;
      }
      if (church && trainedIssued && !blessingIssued && a.world.canBless('ardeal', church)) {
        sinkA.send({ type: 'blessing', faction: 'ardeal', buildingId: church.id });
        blessingIssued = true;
      }
      const priest = a.world.units.find((u) => u.faction === 'ardeal' && u.kind === 'preot');
      if (priest && !convertIssued) {
        priestId = priest.id;
        sinkA.send({ type: 'convert', faction: 'ardeal', unitIds: [priest.id], targetId: a.foeId });
        convertIssued = true;
      }

      for (let sub = 0; sub < TURN_TICKS; sub++) {
        const rA = sinkA.beforeStep(a.world);
        const rB = sinkB.beforeStep(b.world);
        expect(rA || sinkA.beforeStep(a.world)).toBe(true);
        expect(rB || sinkB.beforeStep(b.world)).toBe(true);
        a.world.step();
        b.world.step();
        sinkA.afterStep();
        sinkB.afterStep();
      }
      expect(a.world.checksum()).toBe(b.world.checksum());
    }

    expect(churchId).toBeGreaterThan(0);
    expect(priestId).toBeGreaterThan(0);
    expect(blessingIssued).toBe(true);
    expect(convertIssued).toBe(true);
    expect(sinkA.desynced).toBe(false);
    expect(sinkB.desynced).toBe(false);
    expect(a.world.getUnit(a.foeId)?.faction).toBe('ardeal');
    expect(b.world.getUnit(b.foeId)?.faction).toBe('ardeal');
    expect(a.world.stock).toEqual(b.world.stock);
    expect(a.world.checksum()).toBe(b.world.checksum());
  });

  it('keeps 2 peers bit-identical across Monument build, duplicate rejection, and Bojdeuca quirks', () => {
    const makeWorld = () => {
      const world = new World({ seed: 1600, haraci: false });
      world.era.moldova = 1;
      world.stock.moldova.lemn = 400;
      world.stock.moldova.prune = 400;
      return world;
    };

    const worldA = makeWorld();
    const worldB = makeWorld();

    const pending = new Map<number, Map<string, { cmds: readonly Command[]; hash?: number }>>();
    const flush = (turn: number) => {
      const bucket = pending.get(turn);
      if (!bucket || bucket.size < 2) return;
      const merged: Command[] = [];
      let refHash: number | undefined;
      let desync = false;
      for (const peer of [...bucket.keys()].sort()) {
        const sub = bucket.get(peer)!;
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
    const submit = (peer: string) => (msg: RelayClientMsg) => {
      if (msg.type !== 'turn') return;
      let bucket = pending.get(msg.turn);
      if (!bucket) {
        bucket = new Map();
        pending.set(msg.turn, bucket);
      }
      bucket.set(peer, { cmds: msg.cmds, hash: msg.hash });
      flush(msg.turn);
    };

    const sinkA = new LockstepSink(submit('HostA'));
    const sinkB = new LockstepSink(submit('GuestB'));

    const court = worldA.courtOf('moldova')!;
    const peasant = worldA.units.find((u) => u.faction === 'moldova' && u.kind === 'taran')!;
    const sites: { tx: number; ty: number }[] = [];
    for (let dy = -4; dy <= 6 && sites.length < 2; dy++) {
      for (let dx = -4; dx <= 6 && sites.length < 2; dx++) {
        const tx = court.tx + dx;
        const ty = court.ty + dy;
        if (
          worldA.canPlace('monument_1', tx, ty) &&
          sites.every((s) => Math.abs(s.tx - tx) >= 4 || Math.abs(s.ty - ty) >= 4)
        ) {
          sites.push({ tx, ty });
        }
      }
    }
    expect(sites).toHaveLength(2);

    // Both peers simultaneously try to build Bojdeuca (monument_1) — only the first must succeed, both stay bit-identical
    for (let turn = 0; turn < 260; turn++) {
      if (turn === 1) {
        sinkA.send({
          type: 'build',
          faction: 'moldova',
          unitIds: [peasant.id],
          kind: 'monument_1',
          tx: sites[0]!.tx,
          ty: sites[0]!.ty,
        });
        sinkB.send({
          type: 'build',
          faction: 'moldova',
          unitIds: [peasant.id],
          kind: 'monument_1',
          tx: sites[1]!.tx,
          ty: sites[1]!.ty,
        });
      }

      for (let sub = 0; sub < TURN_TICKS; sub++) {
        const rA = sinkA.beforeStep(worldA);
        const rB = sinkB.beforeStep(worldB);
        expect(rA || sinkA.beforeStep(worldA)).toBe(true);
        expect(rB || sinkB.beforeStep(worldB)).toBe(true);
        worldA.step();
        worldB.step();
        sinkA.afterStep();
        sinkB.afterStep();
      }
      expect(worldA.checksum()).toBe(worldB.checksum());
    }

    const builtA = worldA.buildings.filter((b) => b.faction === 'moldova' && b.kind === 'monument_1');
    expect(builtA).toHaveLength(1);
    expect(builtA[0]!.done).toBe(true);
    expect(builtA[0]!.monumentTick).toBeGreaterThan(500); // passed trickle (500t)
    expect(sinkA.desynced).toBe(false);
    expect(sinkB.desynced).toBe(false);
    expect(worldA.stock).toEqual(worldB.stock);
    expect(worldA.checksum()).toBe(worldB.checksum());
  });

  it('keeps 2 peers bit-identical across military roster training, ranged/splash combat, Era 4 quirks, and calaras/arcas conversion', () => {
    const makeWorld = () => {
      const world = new World({ seed: 1600, haraci: false });
      world.era.tara = 4;
      world.era.moldova = 2;
      world.stock.tara.lemn = 1200;
      world.stock.tara.prune = 1200;
      world.stock.tara.credinta = 120;
      world.stock.tara.fier = 120;
      world.stock.tara.tabla = 120;
      const court = world.courtOf('tara')!;
      const findSpot = (tx0: number, ty0: number) => {
        const idx = nearestPassable(world.map, tx0, ty0);
        const x = idx % world.map.width;
        return { x, y: (idx - x) / world.map.width };
      };
      const foeCalPos = findSpot(court.tx + 5, court.ty + 1);
      const foeArcPos = findSpot(court.tx + 6, court.ty + 2);
      const foeCal = world.spawnUnit('moldova', foeCalPos.x, foeCalPos.y, 'calaras');
      const foeArc = world.spawnUnit('moldova', foeArcPos.x, foeArcPos.y, 'arcas');
      foeCal.drink = 3000;
      foeArc.drink = 3000;

      // Place enemy moldova casa near enough for tun siege + splash test
      let enemyCasaSite: { tx: number; ty: number } | undefined;
      for (let dy = -6; dy <= 8 && !enemyCasaSite; dy++) {
        for (let dx = 7; dx <= 12 && !enemyCasaSite; dx++) {
          const tx = court.tx + dx;
          const ty = court.ty + dy;
          if (world.canPlace('casa', tx, ty)) enemyCasaSite = { tx, ty };
        }
      }
      const enemyCasa = world.placeBuilding('casa', 'moldova', enemyCasaSite!.tx, enemyCasaSite!.ty, true);
      const priestPos = findSpot(court.tx + 3, court.ty + 1);
      const priest = world.spawnUnit('tara', priestPos.x, priestPos.y, 'preot');
      return { world, court, foeCalId: foeCal.id, foeArcId: foeArc.id, enemyCasaId: enemyCasa.id, priestId: priest.id };
    };

    const a = makeWorld();
    const b = makeWorld();

    const pending = new Map<number, Map<string, { cmds: readonly Command[]; hash?: number }>>();
    const flush = (turn: number) => {
      const bucket = pending.get(turn);
      if (!bucket || bucket.size < 2) return;
      const merged: Command[] = [];
      let refHash: number | undefined;
      let desync = false;
      for (const peer of [...bucket.keys()].sort()) {
        const sub = bucket.get(peer)!;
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
    const submit = (peer: string) => (msg: RelayClientMsg) => {
      if (msg.type !== 'turn') return;
      let bucket = pending.get(msg.turn);
      if (!bucket) {
        bucket = new Map();
        pending.set(msg.turn, bucket);
      }
      bucket.set(peer, { cmds: msg.cmds, hash: msg.hash });
      flush(msg.turn);
    };

    const sinkA = new LockstepSink(submit('HostA'));
    const sinkB = new LockstepSink(submit('GuestB'));

    const peasant = a.world.units.find((u) => u.faction === 'tara' && u.kind === 'taran')!;
    const sites: { tx: number; ty: number }[] = [];
    for (let dy = -6; dy <= 6 && sites.length < 3; dy++) {
      for (let dx = -6; dx <= 4 && sites.length < 3; dx++) {
        const tx = a.court.tx + dx;
        const ty = a.court.ty + dy;
        if (
          a.world.canPlace('poligon', tx, ty, 'tara') &&
          sites.every((s) => Math.abs(s.tx - tx) >= 3 || Math.abs(s.ty - ty) >= 3)
        ) {
          sites.push({ tx, ty });
        }
      }
    }
    expect(sites).toHaveLength(3);

    let trainedPoligon = false;
    let trainedGrajd = false;
    let trainedAsediu = false;
    let orderedSiege = false;
    let orderedCarWalk = false;
    let convertSecond = false;

    for (let turn = 0; turn < 280; turn++) {
      if (turn === 1) {
        sinkA.send({ type: 'build', faction: 'tara', unitIds: [peasant.id], kind: 'poligon', tx: sites[0]!.tx, ty: sites[0]!.ty });
        sinkA.send({ type: 'convert', faction: 'tara', unitIds: [a.priestId], targetId: a.foeCalId });
      }
      const poligon = a.world.buildings.find((bld) => bld.faction === 'tara' && bld.kind === 'poligon' && bld.done);
      if (poligon && !trainedPoligon) {
        trainedPoligon = true;
        sinkA.send({ type: 'train', faction: 'tara', buildingId: poligon.id, kind: 'arcas' });
        sinkB.send({ type: 'build', faction: 'tara', unitIds: [peasant.id], kind: 'grajd', tx: sites[1]!.tx, ty: sites[1]!.ty });
      }
      const grajd = a.world.buildings.find((bld) => bld.faction === 'tara' && bld.kind === 'grajd' && bld.done);
      if (grajd && !trainedGrajd) {
        trainedGrajd = true;
        sinkB.send({ type: 'train', faction: 'tara', buildingId: grajd.id, kind: 'calaras' });
        sinkA.send({ type: 'build', faction: 'tara', unitIds: [peasant.id], kind: 'asediu', tx: sites[2]!.tx, ty: sites[2]!.ty });
      }
      const asediu = a.world.buildings.find((bld) => bld.faction === 'tara' && bld.kind === 'asediu' && bld.done);
      if (asediu && !trainedAsediu) {
        trainedAsediu = true;
        sinkA.send({ type: 'train', faction: 'tara', buildingId: asediu.id, kind: 'tun' });
      }
      const taraTun = a.world.units.find((u) => u.faction === 'tara' && u.kind === 'tun');
      const taraArc = a.world.units.find((u) => u.faction === 'tara' && u.kind === 'arcas');
      if (taraTun && !orderedSiege) {
        orderedSiege = true;
        const units = taraArc ? [taraTun.id, taraArc.id] : [taraTun.id];
        sinkB.send({ type: 'attack', faction: 'tara', unitIds: units, targetId: a.enemyCasaId });
      }
      const taraCars = a.world.units.filter((u) => u.faction === 'tara' && u.kind === 'calaras');
      if (taraCars.length > 0 && !orderedCarWalk) {
        orderedCarWalk = true;
        sinkA.send({ type: 'move', faction: 'tara', unitIds: [taraCars[0]!.id], tx: a.court.tx - 10, ty: a.court.ty });
      }
      const priest = a.world.getUnit(a.priestId);
      if (
        priest &&
        !convertSecond &&
        a.world.getUnit(a.foeCalId)?.faction === 'tara' &&
        priest.convertCooldown === 0
      ) {
        convertSecond = true;
        sinkB.send({ type: 'convert', faction: 'tara', unitIds: [a.priestId], targetId: a.foeArcId });
      }

      for (let sub = 0; sub < TURN_TICKS; sub++) {
        const rA = sinkA.beforeStep(a.world);
        const rB = sinkB.beforeStep(b.world);
        expect(rA || sinkA.beforeStep(a.world)).toBe(true);
        expect(rB || sinkB.beforeStep(b.world)).toBe(true);
        a.world.step();
        b.world.step();
        sinkA.afterStep();
        sinkB.afterStep();
      }
      expect(a.world.checksum()).toBe(b.world.checksum());
    }

    expect(trainedPoligon).toBe(true);
    expect(trainedGrajd).toBe(true);
    expect(trainedAsediu).toBe(true);
    expect(orderedSiege).toBe(true);
    expect(a.world.getUnit(a.foeCalId)?.faction).toBe('tara');
    expect(a.world.getUnit(a.foeArcId)?.faction).toBe('tara');
    expect(a.world.getUnit(a.foeCalId)?.speed).toBe(a.world.effectiveSpeedFor('tara', 'calaras'));
    expect(a.world.getBuilding(a.enemyCasaId)?.hp ?? 0).toBeLessThan(a.world.getBuilding(a.enemyCasaId)?.maxHp ?? 1);
    expect(sinkA.desynced).toBe(false);
    expect(sinkB.desynced).toBe(false);
    expect(a.world.stock).toEqual(b.world.stock);
    expect(a.world.checksum()).toBe(b.world.checksum());
  });

  it('keeps 2 peers bit-identical across fog of war scouting and church vedenie charm', () => {
    const makeWorld = () => {
      const world = new World({ seed: 1600, haraci: false });
      world.era.ardeal = 1;
      world.stock.ardeal.lemn = 300;
      world.stock.ardeal.prune = 300;
      world.stock.ardeal.credinta = 80;
      const court = world.courtOf('ardeal')!;
      let churchSite: { tx: number; ty: number } | undefined;
      for (let dy = -4; dy <= 5 && !churchSite; dy++) {
        for (let dx = -4; dx <= 5 && !churchSite; dx++) {
          const tx = court.tx + dx;
          const ty = court.ty + dy;
          if (world.canPlace('biserica', tx, ty)) churchSite = { tx, ty };
        }
      }
      const church = world.placeBuilding('biserica', 'ardeal', churchSite!.tx, churchSite!.ty, true);
      const scoutPos = nearestPassable(world.map, court.tx + 2, court.ty + 3);
      const sx = scoutPos % world.map.width;
      const scout = world.spawnUnit('ardeal', sx, (scoutPos - sx) / world.map.width, 'iscoada');
      return { world, court, churchId: church.id, scoutId: scout.id };
    };

    const a = makeWorld();
    const b = makeWorld();

    const pending = new Map<number, Map<string, { cmds: readonly Command[]; hash?: number }>>();
    const flush = (turn: number) => {
      const bucket = pending.get(turn);
      if (!bucket || bucket.size < 2) return;
      const merged: Command[] = [];
      let refHash: number | undefined;
      let desync = false;
      for (const peer of [...bucket.keys()].sort()) {
        const sub = bucket.get(peer)!;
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
    const submit = (peer: string) => (msg: RelayClientMsg) => {
      if (msg.type !== 'turn') return;
      let bucket = pending.get(msg.turn);
      if (!bucket) {
        bucket = new Map();
        pending.set(msg.turn, bucket);
      }
      bucket.set(peer, { cmds: msg.cmds, hash: msg.hash });
      flush(msg.turn);
    };

    const sinkA = new LockstepSink(submit('HostA'));
    const sinkB = new LockstepSink(submit('GuestB'));
    const farCourt = a.world.courtOf('dobrogea')!;
    const scoutDest = nearestPassable(a.world.map, a.court.tx + 18, a.court.ty + 6);
    const dx = scoutDest % a.world.map.width;
    const dy = (scoutDest - dx) / a.world.map.width;

    for (let turn = 0; turn < 70; turn++) {
      if (turn === 1) {
        sinkA.send({ type: 'move', faction: 'ardeal', unitIds: [a.scoutId], tx: dx, ty: dy });
        sinkB.send({ type: 'vedenie', faction: 'ardeal', buildingId: a.churchId });
      }
      for (let sub = 0; sub < TURN_TICKS; sub++) {
        const rA = sinkA.beforeStep(a.world);
        const rB = sinkB.beforeStep(b.world);
        expect(rA || sinkA.beforeStep(a.world)).toBe(true);
        expect(rB || sinkB.beforeStep(b.world)).toBe(true);
        a.world.step();
        b.world.step();
        sinkA.afterStep();
        sinkB.afterStep();
      }
      expect(a.world.checksum()).toBe(b.world.checksum());
      expect(a.world.fogVersion()).toBe(b.world.fogVersion());
    }

    expect(sinkA.desynced).toBe(false);
    expect(sinkB.desynced).toBe(false);
    expect(a.world.vedenieTicks.ardeal).toBe(0);
    expect(a.world.vedenieCooldown.ardeal).toBeGreaterThan(0);
    expect(a.world.fog.exploredChecksum()).toBe(b.world.fog.exploredChecksum());
    expect(a.world.fogState('ardeal', farCourt.tx + 1, farCourt.ty + 1)).toBe(0);
    expect(b.world.fogState('ardeal', farCourt.tx + 1, farCourt.ty + 1)).toBe(0);
  });
});
