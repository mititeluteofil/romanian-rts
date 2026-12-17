import { SkirmishAi, type Difficulty } from '../ai/skirmish';
import {
  getCampaignMission,
  scaleWaveForDifficulty,
  type CampaignMissionDef,
  type CampaignMissionId,
  type CampaignWaveDef,
  type ObjectivePredicate,
  type PrebuiltBuildingDef,
  type StartUnitDef,
} from '../data/campaign';
import { ALL_FACTION_IDS, isFighter, type FactionId } from '../data/factions';
import { PLACES } from '../data/romania';
import { GameMap, placeTile } from './map';
import { findPath, nearestPassable } from './pathfinding';
import { fnv1a } from './rng';
import { SUB, World, type Building, type SimEvent } from './world';

/** Serializable mid-mission state of `CampaignRunner` (persisted in `SaveGame.campaign`). */
export interface CampaignSnapshot {
  readonly version: 1;
  readonly missionId: CampaignMissionId;
  readonly difficulty: Difficulty;
  readonly outcome: 'playing' | 'won' | 'lost';
  readonly spawnedWaves: readonly string[];
  readonly waveUnitIds: Readonly<Record<string, readonly number[]>>;
  readonly firedBeats: readonly string[];
  readonly announcedObjectives: readonly string[];
  readonly trackedUnitIds: Readonly<Partial<Record<'auras', number>>>;
  readonly bonusLatched: boolean;
  readonly beachSentTotal: number;
  readonly palincaEnemiesCaught: number;
  readonly haraciPaidCount: number;
  readonly vedenieCastCount: number;
  readonly faithCompleted: boolean;
  readonly earlyHaraciTriggered: boolean;
}

/** UI/chronicle/audio events emitted deterministically by `CampaignRunner.afterStep`. */
export type CampaignEvent =
  | {
      readonly type: 'beat';
      readonly beatId: string;
      readonly faction: FactionId;
      readonly title: string;
      readonly joke: string;
    }
  | {
      readonly type: 'wave';
      readonly waveId: string;
      readonly faction: FactionId;
      readonly title: string;
      readonly joke: string;
    }
  | {
      readonly type: 'objectiveDone';
      readonly objectiveId: string;
      readonly label: string;
    }
  | {
      readonly type: 'bonusDone';
      readonly label: string;
    }
  | {
      readonly type: 'missionEnded';
      readonly missionId: CampaignMissionId;
      readonly won: boolean;
      readonly bonusAchieved: boolean;
      readonly punchline: string;
    };

export interface CampaignObjectiveStatus {
  readonly id: string;
  readonly label: string;
  readonly done: boolean;
  readonly progressText?: string;
}

export interface CampaignHudStatus {
  readonly missionId: CampaignMissionId;
  readonly outcome: 'playing' | 'won' | 'lost';
  readonly primary: readonly CampaignObjectiveStatus[];
  readonly bonus: {
    readonly id: string;
    readonly label: string;
    readonly done: boolean;
    readonly failed: boolean;
    readonly progressText?: string;
  };
  readonly nextWaveTicks: number | null;
  readonly nextWaveTitle: string | null;
}

const DIFFICULTY_CODE: Readonly<Record<Difficulty, number>> = {
  usor: 0,
  normal: 1,
  greu: 2,
};

const OUTCOME_CODE: Readonly<Record<CampaignSnapshot['outcome'], number>> = {
  playing: 0,
  won: 1,
  lost: 2,
};

function defaultPlaceForFaction(faction: FactionId): keyof typeof PLACES {
  switch (faction) {
    case 'ardeal':
      return 'albaIulia';
    case 'moldova':
      return 'iasi';
    case 'tara':
      return 'targoviste';
    case 'dobrogea':
      return 'constanta';
    case 'oltenia':
      return 'craiova';
    case 'otomani':
      return 'constanta';
  }
}

function isLatchableBonus(check: ObjectivePredicate): boolean {
  switch (check.type) {
    case 'unitAlive':
    case 'winUnderTicks':
    case 'noHaraciPaid':
      return false;
    default:
      return true;
  }
}

function pushStringHash(values: number[], text: string): void {
  values.push(text.length);
  for (let i = 0; i < text.length; i++) values.push(text.charCodeAt(i));
}

/**
 * Pure deterministic campaign scenario runner layered on top of `World`.
 * Evaluates scripted waves, idle wave wall-breach rallies, story beats,
 * primary objectives, and satirical bonus stars without DOM or wall-clock APIs.
 */
export class CampaignRunner {
  private outcome: 'playing' | 'won' | 'lost' = 'playing';
  private readonly spawnedWaves: string[] = [];
  private readonly waveUnitIds: Record<string, number[]> = {};
  private readonly firedBeats: string[] = [];
  private readonly announcedObjectives: string[] = [];
  private readonly trackedUnitIds: Partial<Record<'auras', number>> = {};
  private bonusLatched = false;
  private beachSentTotal = 0;
  private palincaEnemiesCaught = 0;
  private haraciPaidCount = 0;
  private vedenieCastCount = 0;
  private faithCompleted = false;
  private earlyHaraciTriggered = false;

  constructor(
    readonly mission: CampaignMissionDef,
    readonly difficulty: Difficulty,
  ) {}

  /** Configure player & rival starting eras, techs, stocks, prebuilt buildings, and starter units. */
  setup(world: World): void {
    const player = this.mission.player;
    world.setFactionEra(player, this.mission.era);
    for (const techId of this.mission.researched ?? []) {
      if (!world.hasTech(player, techId)) world.researched[player].push(techId);
    }
    world.setFactionStock(player, this.mission.stock);

    const taken = new Set<number>();
    for (const u of world.units) {
      taken.add(world.map.index(Math.floor(u.x / SUB), Math.floor(u.y / SUB)));
    }

    const playerCourt = world.courtOf(player);
    if (playerCourt) {
      this.placePrebuiltList(world, player, playerCourt, this.mission.prebuilt);
      this.spawnExtraPeasants(world, player, playerCourt, this.mission.extraPeasants ?? 0, taken);
      this.spawnUnitDefs(world, player, playerCourt, this.mission.startUnits, taken, true);
    }

    for (const rival of this.mission.rivals) {
      world.setFactionEra(rival.faction, rival.era);
      if (rival.stock) world.setFactionStock(rival.faction, rival.stock);
      const rivalCourt = world.courtOf(rival.faction);
      if (!rivalCourt) continue;
      this.placePrebuiltList(world, rival.faction, rivalCourt, rival.prebuilt ?? []);
      this.spawnUnitDefs(world, rival.faction, rivalCourt, rival.startUnits ?? [], taken, false);
    }

    world.ensureFog();
  }

  private placePrebuiltList(
    world: World,
    faction: FactionId,
    court: Building,
    defs: readonly PrebuiltBuildingDef[],
  ): void {
    for (const p of defs) {
      world.placeCampaignBuilding(p.kind, faction, court.tx + p.dx, court.ty + p.dy, p.done ?? true);
    }
  }

  private spawnExtraPeasants(
    world: World,
    faction: FactionId,
    court: Building,
    count: number,
    taken: Set<number>,
  ): void {
    const fCode = ALL_FACTION_IDS.indexOf(faction) + 1;
    for (let i = 0; i < count; i++) {
      const spot = nearestPassable(world.map, court.tx + 1, court.ty + 3, taken, fCode);
      if (spot === -1) break;
      taken.add(spot);
      const sx = spot % world.map.width;
      const sy = (spot - sx) / world.map.width;
      world.spawnUnit(faction, sx, sy, 'taran');
    }
  }

  private spawnUnitDefs(
    world: World,
    faction: FactionId,
    court: Building,
    defs: readonly StartUnitDef[],
    taken: Set<number>,
    trackRoles: boolean,
  ): void {
    const fCode = ALL_FACTION_IDS.indexOf(faction) + 1;
    for (const def of defs) {
      const ax = court.tx + (def.dx ?? 2);
      const ay = court.ty + (def.dy ?? 4);
      for (let i = 0; i < def.count; i++) {
        const spot = nearestPassable(world.map, ax, ay, taken, fCode);
        if (spot === -1) break;
        taken.add(spot);
        const sx = spot % world.map.width;
        const sy = (spot - sx) / world.map.width;
        const unit = world.spawnUnit(faction, sx, sy, def.kind);
        if (def.hpOverride !== undefined) {
          unit.maxHp = def.hpOverride;
          unit.hp = def.hpOverride;
        }
        if (trackRoles && def.role) {
          this.trackedUnitIds[def.role] = unit.id;
        }
      }
    }
  }

  /** Advance campaign state after a `world.step()` tick and emit deterministic campaign events. */
  afterStep(world: World, events: readonly SimEvent[]): CampaignEvent[] {
    if (this.outcome !== 'playing') return [];

    const player = this.mission.player;
    const out: CampaignEvent[] = [];

    for (const ev of events) {
      if (ev.type === 'vedenie' && ev.faction === player) {
        this.vedenieCastCount++;
      } else if (ev.type === 'haraciPaid' && ev.faction === player) {
        this.haraciPaidCount++;
      } else if (ev.type === 'ability' && ev.faction === player) {
        if (ev.ability === 'plaja') {
          this.beachSentTotal += ev.count;
        } else if (ev.ability === 'palinca') {
          this.palincaEnemiesCaught += ev.enemiesAffected ?? 0;
        }
      } else if (ev.type === 'faithCompleted') {
        if (ev.faction === player) {
          this.faithCompleted = true;
        } else {
          this.outcome = 'lost';
          world.setCampaignOutcome(ev.faction, 'faith');
          out.push({
            type: 'missionEnded',
            missionId: this.mission.id,
            won: false,
            bonusAchieved: false,
            punchline: this.mission.faithLosePunchline ?? this.mission.losePunchline,
          });
          return out;
        }
      } else if (ev.type === 'eliminated' && ev.faction === player) {
        this.outcome = 'lost';
        out.push({
          type: 'missionEnded',
          missionId: this.mission.id,
          won: false,
          bonusAchieved: false,
          punchline: this.mission.losePunchline,
        });
        return out;
      }
    }

    const playerCourt = world.courtOf(player);
    if (!playerCourt) {
      this.outcome = 'lost';
      out.push({
        type: 'missionEnded',
        missionId: this.mission.id,
        won: false,
        bonusAchieved: false,
        punchline: this.mission.losePunchline,
      });
      return out;
    }

    if (
      this.mission.earlyHaraciTick !== undefined &&
      !this.earlyHaraciTriggered &&
      world.tick >= this.mission.earlyHaraciTick
    ) {
      world.demandHaraci(player);
      this.earlyHaraciTriggered = true;
    }

    // Spawn scheduled waves whose difficulty-scaled tick has arrived.
    for (const wave of this.mission.waves) {
      if (this.spawnedWaves.includes(wave.id)) continue;
      const scaled = scaleWaveForDifficulty(wave, this.difficulty);
      if (world.tick < scaled.spawnTick) continue;

      const [ox, oy] = this.resolveWaveOrigin(world, wave, playerCourt);
      const spawned = world.spawnCampaignWave(
        wave.faction,
        scaled.units,
        ox,
        oy,
        playerCourt.tx,
        playerCourt.ty,
        wave.attackPlayerCourt === false ? undefined : player,
      );
      this.waveUnitIds[wave.id] = spawned.map((u) => u.id);
      this.spawnedWaves.push(wave.id);
      out.push({
        type: 'wave',
        waveId: wave.id,
        faction: wave.faction,
        title: wave.alertTitle,
        joke: wave.alertJoke,
      });
    }

    // Wall-breach rally: re-march idle living wave units toward player's court every 30 ticks.
    if (world.tick % 30 === 0) {
      this.rallyIdleWaveUnits(world, playerCourt);
    }

    // Evaluate primary objectives and latchable bonus star.
    for (const obj of this.mission.primaryObjectives) {
      if (!this.announcedObjectives.includes(obj.id) && this.evalPredicate(world, obj.check)) {
        this.announcedObjectives.push(obj.id);
        out.push({ type: 'objectiveDone', objectiveId: obj.id, label: obj.label });
      }
    }

    const bonus = this.mission.bonusObjective;
    if (!this.bonusLatched && isLatchableBonus(bonus.check) && this.evalPredicate(world, bonus.check)) {
      this.bonusLatched = true;
      out.push({ type: 'bonusDone', label: bonus.label });
    }

    // Fire scripted Chronicle beats at most once.
    for (const beat of this.mission.beats) {
      if (this.firedBeats.includes(beat.id)) continue;
      if (!this.isBeatTriggered(world, beat.trigger)) continue;
      this.firedBeats.push(beat.id);
      out.push({
        type: 'beat',
        beatId: beat.id,
        faction: beat.speakerFaction,
        title: beat.title,
        joke: beat.joke,
      });
    }

    // Resolve Victory when all primary objectives are simultaneously satisfied.
    if (this.mission.primaryObjectives.every((obj) => this.evalPredicate(world, obj.check))) {
      const finalBonus = this.bonusLatched || this.evalPredicate(world, bonus.check);
      this.outcome = 'won';
      const winReason = this.mission.allowFaithVictory && this.faithCompleted ? 'faith' : 'campaign';
      world.setCampaignOutcome(player, winReason);
      out.push({
        type: 'missionEnded',
        missionId: this.mission.id,
        won: true,
        bonusAchieved: finalBonus,
        punchline: this.mission.winPunchline,
      });
    }

    return out;
  }

  private resolveWaveOrigin(
    world: World,
    wave: CampaignWaveDef,
    playerCourt: Building,
  ): readonly [number, number] {
    const map = world.map;
    let rawX: number;
    let rawY: number;

    if (wave.origin.kind === 'place') {
      const tile = placeTile(PLACES[wave.origin.place], world.mapScale);
      rawX = tile.x + (wave.origin.dx ?? 0);
      rawY = tile.y + (wave.origin.dy ?? 0);
    } else {
      const anchorCourt = world.courtOf(wave.origin.faction);
      const fallbackPlace = world.startPlaces?.[wave.origin.faction] ?? defaultPlaceForFaction(wave.origin.faction);
      const fallback = placeTile(PLACES[fallbackPlace], world.mapScale);
      rawX = (anchorCourt ? anchorCourt.tx : fallback.x) + wave.origin.dx;
      rawY = (anchorCourt ? anchorCourt.ty : fallback.y) + wave.origin.dy;
    }

    const ox = Math.max(1, Math.min(map.width - 2, Math.round(rawX)));
    const oy = Math.max(1, Math.min(map.height - 2, Math.round(rawY)));
    const fCode = ALL_FACTION_IDS.indexOf(wave.faction) + 1;

    // Check terrain-only reachability (ignoring player walls/gates) so walled perimeters >= 9 tiles
    // never force waves to teleport inside the player's base.
    const terrainMap = new GameMap(map.width, map.height);
    terrainMap.tiles.set(map.tiles);
    terrainMap.bridge.set(map.bridge);

    const canReachCourt = (cx: number, cy: number): boolean => {
      const spot = nearestPassable(terrainMap, cx, cy);
      if (spot === -1) return false;
      const sx = spot % terrainMap.width;
      const sy = (spot - sx) / terrainMap.width;
      const path = findPath(terrainMap, sx, sy, playerCourt.tx, playerCourt.ty);
      const end = path.length > 0 ? path[path.length - 1]! : spot;
      const ex = end % terrainMap.width;
      const ey = (end - ex) / terrainMap.width;
      const dx = ex - playerCourt.tx;
      const dy = ey - playerCourt.ty;
      return dx * dx + dy * dy <= 64;
    };

    const freeTileOnWorld = (tx: number, ty: number): readonly [number, number] => {
      const spot = nearestPassable(map, tx, ty, undefined, fCode);
      if (spot === -1) return [tx, ty];
      const fx = spot % map.width;
      const fy = (spot - fx) / map.width;
      return [fx, fy];
    };

    if (canReachCourt(ox, oy)) return freeTileOnWorld(ox, oy);

    // Step along the vector toward the player's court so raiders never strand on an island or across sea.
    for (let step = 1; step <= 8; step++) {
      const tx = Math.round(ox + ((playerCourt.tx - ox) * step) / 8);
      const ty = Math.round(oy + ((playerCourt.ty - oy) * step) / 8);
      if (canReachCourt(tx, ty)) return freeTileOnWorld(tx, ty);
    }

    return freeTileOnWorld(playerCourt.tx, playerCourt.ty);
  }

  private rallyIdleWaveUnits(world: World, playerCourt: Building): void {
    const byFaction = new Map<FactionId, number[]>();
    for (const waveId of this.spawnedWaves) {
      for (const uid of this.waveUnitIds[waveId] ?? []) {
        const u = world.getUnit(uid);
        if (!u || u.hp <= 0 || u.order.type !== 'idle') continue;
        if (!world.areHostile(u.faction, this.mission.player)) continue;
        let list = byFaction.get(u.faction);
        if (!list) {
          list = [];
          byFaction.set(u.faction, list);
        }
        list.push(u.id);
      }
    }
    for (const faction of ALL_FACTION_IDS) {
      const ids = byFaction.get(faction);
      if (!ids || ids.length === 0) continue;
      ids.sort((a, b) => a - b);
      world.issue({
        type: 'attackMove',
        faction,
        unitIds: ids,
        tx: playerCourt.tx,
        ty: playerCourt.ty,
      });
    }
  }

  private isBeatTriggered(world: World, trigger: CampaignMissionDef['beats'][number]['trigger']): boolean {
    switch (trigger.type) {
      case 'tick':
        return world.tick >= trigger.tick;
      case 'waveSpawned':
        return this.spawnedWaves.includes(trigger.waveId);
      case 'objectiveDone':
        return (
          this.announcedObjectives.includes(trigger.objectiveId) ||
          (trigger.objectiveId === this.mission.bonusObjective.id && this.bonusLatched)
        );
    }
  }

  private isWaveRepelled(world: World, waveId: string): boolean {
    if (!this.spawnedWaves.includes(waveId)) return false;
    const player = this.mission.player;
    for (const uid of this.waveUnitIds[waveId] ?? []) {
      const u = world.getUnit(uid);
      if (u && u.hp > 0 && world.areHostile(player, u.faction)) return false;
    }
    return true;
  }

  private isAurasAlive(world: World): boolean {
    const id = this.trackedUnitIds.auras;
    if (id === undefined) return false;
    const u = world.getUnit(id);
    return Boolean(u && u.hp > 0 && u.faction === this.mission.player);
  }

  private evalPredicate(world: World, check: ObjectivePredicate): boolean {
    const player = this.mission.player;
    switch (check.type) {
      case 'buildCount': {
        let n = 0;
        for (const b of world.buildings) {
          if (b.done && b.hp > 0 && b.faction === player && check.kinds.includes(b.kind)) n++;
        }
        return n >= check.count;
      }
      case 'unitCount': {
        if (check.kind === 'fighter') {
          let n = 0;
          for (const u of world.units) {
            if (u.hp > 0 && u.faction === player && isFighter(u.kind)) n++;
          }
          return n >= check.count;
        }
        return world.unitCount(player, check.kind) >= check.count;
      }
      case 'advanceEra':
        return world.era[player] >= check.minEra;
      case 'repelWaves':
        return check.waveIds.every((id) => this.isWaveRepelled(world, id));
      case 'surviveTicks':
        return (
          world.tick >= check.ticks &&
          Boolean(world.courtOf(player)) &&
          (check.requireWaves ?? []).every((id) => this.isWaveRepelled(world, id))
        );
      case 'destroyCourts':
        return check.factions.every((f) => !world.courtOf(f));
      case 'castVedenie':
        return this.vedenieCastCount > 0;
      case 'researchTech':
        return world.hasTech(player, check.techId);
      case 'faithOrConquest':
        return (
          (this.mission.allowFaithVictory && this.faithCompleted) ||
          check.rivalFactions.every((f) => !world.courtOf(f))
        );
      case 'unitAlive':
        return check.role === 'auras' ? this.isAurasAlive(world) : false;
      case 'abilityEnemies':
        return check.ability === 'plaja'
          ? this.beachSentTotal >= check.minTotal
          : this.palincaEnemiesCaught >= check.minTotal;
      case 'winUnderTicks':
        return world.tick <= check.maxTicks;
      case 'noHaraciPaid':
        return this.haraciPaidCount === 0;
      case 'simultaneousUnits':
        return check.requirements.every((r) => world.unitCount(player, r.kind) >= r.count);
    }
  }

  private progressTextFor(world: World, check: ObjectivePredicate): string | undefined {
    const player = this.mission.player;
    switch (check.type) {
      case 'buildCount': {
        let n = 0;
        for (const b of world.buildings) {
          if (b.done && b.hp > 0 && b.faction === player && check.kinds.includes(b.kind)) n++;
        }
        return `${Math.min(n, check.count)}/${check.count}`;
      }
      case 'unitCount': {
        const n =
          check.kind === 'fighter'
            ? world.units.filter((u) => u.hp > 0 && u.faction === player && isFighter(u.kind)).length
            : world.unitCount(player, check.kind);
        return `${Math.min(n, check.count)}/${check.count}`;
      }
      case 'advanceEra':
        return `Ep. ${world.era[player]}/${check.minEra}`;
      case 'repelWaves': {
        const done = check.waveIds.filter((id) => this.isWaveRepelled(world, id)).length;
        return `${done}/${check.waveIds.length} valuri`;
      }
      case 'surviveTicks': {
        const curSec = Math.min(Math.floor(world.tick / 10), Math.floor(check.ticks / 10));
        const goalSec = Math.floor(check.ticks / 10);
        return `${curSec}s/${goalSec}s`;
      }
      case 'destroyCourts': {
        const done = check.factions.filter((f) => !world.courtOf(f)).length;
        return `${done}/${check.factions.length}`;
      }
      case 'abilityEnemies': {
        const cur = check.ability === 'plaja' ? this.beachSentTotal : this.palincaEnemiesCaught;
        return `${Math.min(cur, check.minTotal)}/${check.minTotal}`;
      }
      default:
        return undefined;
    }
  }

  /** Build live HUD checklist & wave countdown status for the current mission tick. */
  getStatus(world: World): CampaignHudStatus {
    const primary: CampaignObjectiveStatus[] = this.mission.primaryObjectives.map((obj) => ({
      id: obj.id,
      label: obj.label,
      done: this.evalPredicate(world, obj.check),
      progressText: this.progressTextFor(world, obj.check),
    }));

    const bonusDef = this.mission.bonusObjective;
    const latchable = isLatchableBonus(bonusDef.check);
    const bonusMet = this.bonusLatched || this.evalPredicate(world, bonusDef.check);
    let bonusFailed = false;
    if (!latchable) {
      bonusFailed = !bonusMet;
    } else if (this.outcome === 'won' && !this.bonusLatched) {
      bonusFailed = true;
    }

    let nextWaveTicks: number | null = null;
    let nextWaveTitle: string | null = null;
    for (const wave of this.mission.waves) {
      if (this.spawnedWaves.includes(wave.id)) continue;
      const scaled = scaleWaveForDifficulty(wave, this.difficulty);
      const remaining = Math.max(0, scaled.spawnTick - world.tick);
      if (nextWaveTicks === null || remaining < nextWaveTicks) {
        nextWaveTicks = remaining;
        nextWaveTitle = wave.alertTitle;
      }
    }

    return {
      missionId: this.mission.id,
      outcome: this.outcome,
      primary,
      bonus: {
        id: bonusDef.id,
        label: bonusDef.label,
        done: bonusMet,
        failed: bonusFailed,
        progressText: this.progressTextFor(world, bonusDef.check),
      },
      nextWaveTicks,
      nextWaveTitle,
    };
  }

  /** Snapshot all mutable campaign runner counters and wave/beat state. */
  toSnapshot(): CampaignSnapshot {
    const waveUnitIds: Record<string, readonly number[]> = {};
    for (const key of Object.keys(this.waveUnitIds)) {
      waveUnitIds[key] = [...(this.waveUnitIds[key] ?? [])];
    }
    return {
      version: 1,
      missionId: this.mission.id,
      difficulty: this.difficulty,
      outcome: this.outcome,
      spawnedWaves: [...this.spawnedWaves],
      waveUnitIds,
      firedBeats: [...this.firedBeats],
      announcedObjectives: [...this.announcedObjectives],
      trackedUnitIds: { ...this.trackedUnitIds },
      bonusLatched: this.bonusLatched,
      beachSentTotal: this.beachSentTotal,
      palincaEnemiesCaught: this.palincaEnemiesCaught,
      haraciPaidCount: this.haraciPaidCount,
      vedenieCastCount: this.vedenieCastCount,
      faithCompleted: this.faithCompleted,
      earlyHaraciTriggered: this.earlyHaraciTriggered,
    };
  }

  /** Rehydrate a `CampaignRunner` from a serialized `CampaignSnapshot`. */
  static fromSnapshot(snap: CampaignSnapshot): CampaignRunner {
    const mission = getCampaignMission(snap.missionId);
    if (!mission) {
      throw new Error(`Unknown campaign mission in snapshot: ${String(snap.missionId)}`);
    }
    const runner = new CampaignRunner(mission, snap.difficulty);
    runner.outcome = snap.outcome;
    runner.spawnedWaves.push(...snap.spawnedWaves);
    for (const [k, ids] of Object.entries(snap.waveUnitIds)) {
      runner.waveUnitIds[k] = [...ids];
    }
    runner.firedBeats.push(...snap.firedBeats);
    runner.announcedObjectives.push(...snap.announcedObjectives);
    if (snap.trackedUnitIds.auras !== undefined) {
      runner.trackedUnitIds.auras = snap.trackedUnitIds.auras;
    }
    runner.bonusLatched = snap.bonusLatched;
    runner.beachSentTotal = snap.beachSentTotal;
    runner.palincaEnemiesCaught = snap.palincaEnemiesCaught;
    runner.haraciPaidCount = snap.haraciPaidCount;
    runner.vedenieCastCount = snap.vedenieCastCount;
    runner.faithCompleted = snap.faithCompleted;
    runner.earlyHaraciTriggered = snap.earlyHaraciTriggered;
    return runner;
  }

  /** Deterministic FNV-1a checksum over all mutable campaign runner state. */
  campaignChecksum(): number {
    const values: number[] = [
      this.mission.number,
      DIFFICULTY_CODE[this.difficulty],
      OUTCOME_CODE[this.outcome],
      this.spawnedWaves.length,
      this.firedBeats.length,
      this.announcedObjectives.length,
      this.trackedUnitIds.auras ?? 0,
      this.bonusLatched ? 1 : 0,
      this.beachSentTotal,
      this.palincaEnemiesCaught,
      this.haraciPaidCount,
      this.vedenieCastCount,
      this.faithCompleted ? 1 : 0,
      this.earlyHaraciTriggered ? 1 : 0,
    ];
    pushStringHash(values, this.mission.id);
    for (const waveId of this.spawnedWaves) {
      pushStringHash(values, waveId);
      const ids = this.waveUnitIds[waveId] ?? [];
      values.push(ids.length, ...ids);
    }
    for (const beatId of this.firedBeats) pushStringHash(values, beatId);
    for (const objId of this.announcedObjectives) pushStringHash(values, objId);
    return fnv1a(values);
  }
}

/**
 * Instantiate a complete deterministic single-player campaign match:
 * builds `World`, runs `CampaignRunner.setup(world)`, and configures rival `SkirmishAi`s.
 */
export function createCampaignMatch(
  missionId: CampaignMissionId,
  difficulty: Difficulty = 'normal',
): {
  mission: CampaignMissionDef;
  world: World;
  ais: SkirmishAi[];
  campaign: CampaignRunner;
} {
  const mission = getCampaignMission(missionId);
  if (!mission) {
    throw new Error(`Unknown campaign mission: ${missionId}`);
  }

  const world = new World({
    seed: mission.seed,
    mapScale: mission.mapScale,
    haraci: mission.haraci,
    peaceful: false,
    includeOltenia: mission.activeFactions.includes('oltenia'),
    campaignMode: true,
    activeFactions: mission.activeFactions,
    startPlaces: mission.startPlaces,
    allies: mission.allies,
    allowFaithVictory: mission.allowFaithVictory,
  });

  const campaign = new CampaignRunner(mission, difficulty);
  campaign.setup(world);

  const ais = mission.rivals.map((r) => {
    const attacks = r.attacks && !(r.attacksOnlyAboveEasy && difficulty === 'usor');
    return new SkirmishAi(r.faction, {
      difficulty,
      attacks,
      firstAttackTick: r.firstAttackTick,
    });
  });

  return { mission, world, ais, campaign };
}
