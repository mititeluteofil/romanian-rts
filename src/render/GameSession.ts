import { AI_THINK_EVERY, SkirmishAi, type Difficulty } from '../ai/skirmish';
import { SoundEngine, type VoiceLineHook } from '../audio/sound';
import {
  BUILDINGS,
  buildingsInCategory,
  ORCHARD_CAPACITY,
  TECHS,
  visibleBuildCategories,
  type BuildingCategory,
  type BuildingKind,
  type TechId,
} from '../data/buildings';
import type { CampaignMissionId } from '../data/campaign';
import { BRIBE_ERA, COURT_NAMES, ERAS, LAST_ERA } from '../data/eras';
import { BLESSING_COST, CHURCHES, churchNameForEra, FAITH_VICTORY_GOAL, VEDENIE_COST } from '../data/churches';
import {
  FACTION_IDS,
  FACTION_QUIRK_LINES,
  FACTIONS,
  ISCOADA_LINES,
  isFighter,
  PLAYABLE_FACTION_IDS,
  PRIEST_LINES,
  PRIEST_SPECIAL_LINES,
  SMECHER_LINES,
  STEGAR_LINES,
  type FactionId,
  type LineKind,
  type UnitKind,
} from '../data/factions';
import { isMonumentKind, monumentDisplayName, monumentProfile } from '../data/monuments';
import {
  eraBuildingName,
  MILITARY_QUIRK_LINES,
  militaryUnitSpeech,
  unitDisplayName,
  type MilitarySpeechEvent,
} from '../data/military';
import { REGION_NAMES } from '../data/romania';
import type { CommandSink } from '../net/lockstep';
import { clearSave, loadNickname, recordMissionResult, sanitizeNickname, saveGame, type SaveGame } from '../save';
import { CampaignRunner, createCampaignMatch, type CampaignEvent } from '../sim/campaign';
import { nearestPassable, nearestTile } from '../sim/pathfinding';
import {
  CAPITAL_TAX,
  FUNDS_AMOUNT,
  MAX_TABLA,
  SUB,
  TICK_MS,
  TICK_RATE,
  World,
  type Building,
  type Command,
  type SimEvent,
  type Unit,
} from '../sim/world';
import type { CampaignResultView } from '../ui/campaign';
import type { ChronicleEntry } from '../ui/chronicle';
import { Hud, type ActionButton, type HudObjectiveLine } from '../ui/hud';
import { Minimap } from '../ui/minimap';
import { OFF_SCREEN_MARGIN, type RadialBuildingItem, type RadialMenuState } from '../ui/radialMenu';
import { IsoRenderer, type PlacementPreview } from './IsoRenderer';
import { getBuildingThumbnailUrl } from './isoSprites';

const MAX_FRAME_MS = 250;
const AUTOSAVE_TICKS = 150;
const SPEEDS = [1, 2, 4] as const;

/** Compact cost label for a radial build node, preserving legacy wood/food formats when metal is 0. */
export function formatRadialCost(wood: number, food: number, fier: number, tabla: number): string {
  if (food > 0 || fier > 0 || tabla > 0) {
    const parts = [`${wood}L`];
    if (food > 0) parts.push(`${food}P`);
    if (fier > 0) parts.push(`${fier}F`);
    if (tabla > 0) parts.push(`${tabla}T`);
    return parts.join('·');
  }
  return `${wood} lemn`;
}

export interface GameOptions {
  readonly player: FactionId;
  readonly nickname?: string;
  readonly peaceful: boolean;
  readonly difficulty?: Difficulty;
  readonly mapScale?: number;
  readonly includeOltenia?: boolean;
  readonly commandSink?: CommandSink;
  /** Online match: shared seed, no pause/speed/saves, and these factions are humans (no AI). */
  readonly online?: { readonly seed: number; readonly humanFactions: readonly FactionId[] };
  /** Optional saved game to resume instead of starting from 1600. */
  readonly save?: SaveGame;
  readonly missionId?: CampaignMissionId;
  readonly onCampaignResult?: (result: CampaignResultView) => void;
  readonly sound?: SoundEngine;
  readonly onReturnToMenu?: () => void;
  /** Optional debug/benchmark flags from URL (`?perf=1`, `?showcase=1`, `?stress=200`). */
  readonly showPerf?: boolean;
  readonly stressUnits?: number;
  readonly showcase?: boolean;
}

interface Placement {
  readonly kind: BuildingKind;
  tx: number;
  ty: number;
  startTx?: number;
  startTy?: number;
}

export interface PerfSnapshot {
  readonly fps: number;
  readonly avgFrameMs: number;
  readonly p95FrameMs: number;
  readonly units: number;
  readonly buildings: number;
  readonly drawOps: number;
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

function withJoke(description: string, joke?: string): string {
  return joke ? `${description} — ${joke}` : description;
}

function factionHexColor(faction: FactionId): string {
  return `#${FACTIONS[faction].color.toString(16).padStart(6, '0')}`;
}

function isLineBuildable(kind: BuildingKind): boolean {
  return kind === 'zid' || kind === 'poarta' || kind === 'pod';
}

/**
 * Main interactive RTS session: drives fixed-step World + SkirmishAi simulation,
 * isometric renderer, HUD, minimap, sound, saves, and keyboard/touch commands.
 */
export class GameSession {
  private readonly player: FactionId;
  private readonly nickname: string;
  private readonly peaceful: boolean;
  private readonly difficulty: Difficulty;
  private readonly mapScale: number;
  private readonly includeOltenia: boolean;
  private readonly commandSink?: CommandSink;
  private readonly online?: GameOptions['online'];
  /** performance.now() when the lockstep first had to wait for other players, or null. */
  private stalledSince: number | null = null;
  /** performance.now() until which a network notice owns the toast (the stall hint stays out of its way). */
  private noticeUntil = 0;
  private readonly food: string;
  private readonly drinks: boolean;
  private readonly initialSave?: SaveGame;
  private readonly missionId?: CampaignMissionId;
  private readonly onCampaignResult?: GameOptions['onCampaignResult'];
  private readonly sfx: SoundEngine;
  private readonly onReturnToMenu?: () => void;
  private readonly showPerf: boolean;
  private readonly stressUnits: number;
  private readonly showcase: boolean;

  private world!: World;
  private ais: SkirmishAi[] = [];
  private campaign: CampaignRunner | null = null;
  private campaignEndedEmitted = false;
  private renderer!: IsoRenderer;
  private hud!: Hud;
  private minimap!: Minimap;
  private readonly selectedUnits = new Set<number>();
  private readonly controlGroups = new Map<number, number[]>();
  private selectedBuilding: number | null = null;
  private idleCursor = 0;
  private placing: Placement | null = null;
  private rallyMode = false;
  private attackMoveMode = false;
  /** Touch-friendly Shift: while on, map taps queue waypoints instead of replacing orders. */
  private routeMode = false;
  private radialOpen = false;
  private radialCategory: BuildingCategory | null = null;
  private goalReached = false;
  private faithGoalReached = false;
  private lost = false;
  private abandoned = false;
  private taxed = false;
  private chantingUnitIds = new Set<number>();
  private readonly announcedUzina = new Set<FactionId>();
  private paused = false;
  private speedIndex = 0;
  private accumulator = 0;
  private frame = 0;
  private rafId = 0;
  private lastRafTime = 0;
  private destroyed = false;
  private readonly lifecycleAc = new AbortController();

  private readonly frameTimes = new Float64Array(120);
  private frameSampleIdx = 0;
  private frameSampleCount = 0;
  private lastPerf: PerfSnapshot = {
    fps: 0,
    avgFrameMs: 0,
    p95FrameMs: 0,
    units: 0,
    buildings: 0,
    drawOps: 0,
  };

  constructor(
    private readonly container: HTMLElement,
    options: GameOptions,
  ) {
    this.player = options.player;
    this.nickname = sanitizeNickname(options.nickname ?? options.save?.nickname ?? loadNickname());
    this.peaceful = options.peaceful;
    this.difficulty = options.save?.campaign?.difficulty ?? options.save?.difficulty ?? options.difficulty ?? 'normal';
    this.mapScale = options.mapScale ?? (options.save ? (options.save.world.mapScale ?? 1) : 1.5);
    this.includeOltenia =
      options.includeOltenia ??
      (options.save ? (options.save.world.includeOltenia ?? false) : options.player === 'oltenia' || this.mapScale > 1);
    this.commandSink = options.commandSink;
    this.online = options.online;
    this.initialSave = options.save;
    this.missionId = options.missionId ?? options.save?.campaign?.missionId;
    this.onCampaignResult = options.onCampaignResult;
    this.sfx = options.sound ?? new SoundEngine();
    this.onReturnToMenu = options.onReturnToMenu;
    this.food = FACTIONS[options.player].foodName.toLowerCase();
    this.drinks = FACTIONS[options.player].ability.id === 'palinca';
    this.showPerf = Boolean(options.showPerf || import.meta.env.DEV);
    this.stressUnits = options.stressUnits ?? 0;
    this.showcase = options.showcase ?? false;
  }

  start(): void {
    const save = this.initialSave;
    if (save) {
      this.world = World.fromSnapshot({
        ...save.world,
        peaceful: save.world.peaceful ?? save.peaceful,
      });
      this.ais = save.ais.map((s) => SkirmishAi.fromSnapshot(s));
      this.campaign = save.campaign ? CampaignRunner.fromSnapshot(save.campaign) : null;
      this.goalReached = save.goalReached;
      this.lost = save.lost;
      this.taxed = save.taxed;
      this.faithGoalReached = this.peaceful && this.world.stock[this.player].credinta >= FAITH_VICTORY_GOAL;
      for (const b of this.world.buildings) {
        if (b.done && b.kind === 'uzina' && (b.faction === this.player || this.world.isBuildingVisibleTo(this.player, b))) {
          this.announcedUzina.add(b.faction);
        }
      }
    } else if (this.missionId) {
      const match = createCampaignMatch(this.missionId, this.difficulty);
      this.world = match.world;
      this.ais = match.ais;
      this.campaign = match.campaign;
    } else {
      this.world = new World({
        seed: this.online?.seed ?? 1600,
        mapScale: this.mapScale,
        includeOltenia: this.includeOltenia,
        peaceful: this.peaceful,
      });
      const activeFactions = this.world.includeOltenia ? PLAYABLE_FACTION_IDS : FACTION_IDS;
      const humans = new Set<FactionId>([this.player, ...(this.online?.humanFactions ?? [])]);
      this.ais = activeFactions
        .filter((f) => !humans.has(f))
        .map((f) => new SkirmishAi(f, { attacks: !this.peaceful, difficulty: this.difficulty }));
    }

    if (this.showcase && !save) this.populateShowcase();
    if (this.stressUnits > 0) this.spawnStressUnits(this.stressUnits);

    const hook = (globalThis as { __unireaVoiceHook?: VoiceLineHook }).__unireaVoiceHook;
    if (hook) this.sfx.setVoiceHook(hook);

    this.hud = new Hud({
      onAction: (id) => {
        this.sfx.unlock();
        this.handleAction(id);
      },
      onRadialCategory: (cat) => {
        this.sfx.unlock();
        this.radialCategory = cat;
        this.sfx.play('select');
      },
      onRadialBuild: (kind) => {
        this.sfx.unlock();
        this.closeRadial();
        this.startPlacing(kind);
      },
      onRadialJumpBuilding: (buildingId) => {
        this.sfx.unlock();
        const b = this.world.getBuilding(buildingId);
        if (!b || b.hp <= 0) {
          this.closeRadial();
          return;
        }
        const size = BUILDINGS[b.kind].size;
        this.renderer.controls.jumpToTile(b.tx + size / 2, b.ty + size / 2);
        this.selectedBuilding = b.id;
        this.selectedUnits.clear();
        this.closeRadial();
        this.sfx.play('select');
      },
      onRadialBack: () => {
        this.sfx.unlock();
        this.radialCategory = null;
        this.sfx.play('select');
      },
      onRadialClose: () => {
        this.sfx.unlock();
        this.closeRadial();
      },
      onHaraci: (pay) => {
        this.sfx.unlock();
        this.answerHaraci(pay);
      },
      onRotate: (delta) => {
        this.sfx.unlock();
        this.rotateCamera(delta);
      },
      onBoxSelect: () => {
        this.sfx.unlock();
        this.toggleBoxSelect();
      },
      onIdlePeasant: () => {
        this.sfx.unlock();
        this.cycleIdlePeasant();
      },
      onPause: () => {
        this.sfx.unlock();
        this.togglePause();
      },
      onSpeed: () => {
        this.sfx.unlock();
        this.cycleSpeed();
      },
      onSave: () => {
        this.sfx.unlock();
        this.manualSave();
      },
      onMute: () => {
        const muted = this.sfx.toggleMute();
        this.hud.setMuted(muted);
      },
      onMenu: () => {
        this.sfx.unlock();
        if (!this.lost && this.world.winner === null) this.persistSave();
        this.onReturnToMenu?.();
      },
      onAbandon: () => {
        this.sfx.unlock();
        this.abandoned = true;
        clearSave();
        this.onReturnToMenu?.();
      },
    });
    this.hud.setPaused(this.paused);
    this.hud.setSpeed(this.speed);
    this.hud.setMuted(this.sfx.isMuted());
    if (this.online) this.hud.setOnline(true);
    this.hud.setBoxSelect(false);
    this.hud.setFactionColor(FACTIONS[this.player].color);

    this.container.replaceChildren();
    this.renderer = new IsoRenderer(this.container, this.world, {
      onTap: (tx, ty, hitUnit, hitBuilding, queue) => {
        this.sfx.unlock();
        this.handleTap(tx, ty, hitUnit, hitBuilding, queue);
      },
      onBoxSelectUnits: (unitIds, additive) => {
        this.sfx.unlock();
        this.handleBoxSelect(unitIds, additive);
      },
      onBoxModeChange: (active) => this.hud.setBoxSelect(active),
      onCameraTouched: () => {},
    });

    const camParam = new URLSearchParams(location.search).get('cam');
    if (camParam) {
      const [cx, cy, cz] = camParam.split(',').map(Number);
      if (Number.isFinite(cx) && Number.isFinite(cy)) {
        this.renderer.controls.centerOnTile(cx!, cy!, Number.isFinite(cz) && cz! > 0 ? cz! : 1.1);
        this.renderer.controls.touched = true;
      }
    } else if (save) {
      this.renderer.controls.fromSaveCamera(save.camera);
    } else {
      this.renderer.frameStart(this.world, this.player);
    }

    this.minimap = new Minimap(this.hud.minimapCanvas, this.world, (tx, ty) => {
      this.sfx.unlock();
      this.renderer.controls.jumpToTile(tx, ty);
    });

    const sig = this.lifecycleAc.signal;
    window.addEventListener(
      'resize',
      () => {
        if (!this.renderer.controls.touched) this.renderer.frameStart(this.world, this.player);
      },
      { signal: sig },
    );
    window.addEventListener(
      'keydown',
      (e) => {
        if (
          e.target instanceof HTMLElement &&
          (e.target.tagName === 'INPUT' ||
            e.target.tagName === 'TEXTAREA' ||
            e.target.tagName === 'SELECT' ||
            e.target.isContentEditable)
        ) {
          return;
        }
        if (e.code === 'Space' || e.code === 'KeyP') {
          if (e.code === 'Space' && this.hud.containsRadialTarget(e.target)) {
            return;
          }
          e.preventDefault();
          this.sfx.unlock();
          this.togglePause();
        } else if (e.code === 'KeyB') {
          e.preventDefault();
          this.sfx.unlock();
          this.toggleBoxSelect();
        } else if ((e.code === 'KeyQ' || e.code === 'KeyE') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
          e.preventDefault();
          this.sfx.unlock();
          this.rotateCamera(e.code === 'KeyQ' ? -1 : 1);
        } else if (e.code === 'KeyC') {
          if (
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey &&
            !e.repeat &&
            !this.paused &&
            !this.lost &&
            this.world.winner === null &&
            !this.placing &&
            this.selected().some((u) => u.kind === 'taran')
          ) {
            e.preventDefault();
            this.sfx.unlock();
            this.toggleRadial();
            this.sfx.play('select');
          }
        } else if (e.code === 'Escape') {
          e.preventDefault();
          if (this.radialOpen) {
            if (this.radialCategory !== null) {
              this.radialCategory = null;
              this.sfx.play('select');
            } else {
              this.closeRadial();
            }
          } else if (this.placing) {
            this.placing = null;
            this.hud.hideToast();
          } else if (this.attackMoveMode || this.rallyMode || this.routeMode) {
            this.attackMoveMode = false;
            this.rallyMode = false;
            this.routeMode = false;
            this.hud.hideToast();
          }
        } else if (e.code === 'Tab' || e.code === 'KeyI') {
          if (e.code === 'Tab' && this.radialOpen) {
            e.preventDefault();
            this.hud.focusRadial(e.shiftKey ? -1 : 1);
            return;
          }
          e.preventDefault();
          this.sfx.unlock();
          this.cycleIdlePeasant();
        } else if (e.code === 'KeyG') {
          e.preventDefault();
          this.sfx.unlock();
          this.handleGarrisonShortcut();
        } else if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
          const group = Number(e.code.slice(5));
          this.sfx.unlock();
          this.handleControlGroup(group, e.ctrlKey || e.metaKey || e.shiftKey);
        }
      },
      { signal: sig },
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden && !this.lost && this.world.winner === null) this.persistSave();
      },
      { signal: sig },
    );
    window.addEventListener(
      'pagehide',
      () => {
        if (!this.lost && this.world.winner === null) this.persistSave();
      },
      { signal: sig },
    );

    const now = performance.now();
    this.hud.toast(
      save
        ? 'Partidă reluată.'
        : this.campaign
          ? `M${this.campaign.mission.number} · ${this.campaign.mission.title}`
          : this.online
            ? `Partidă online: tu ești ${FACTIONS[this.player].name}. Atinge un țăran, apoi o pădure.`
            : 'Atinge un țăran, apoi o pădure, ca să taie lemne.',
      now,
      save ? 3000 : this.campaign ? 4000 : undefined,
    );
    if (!save && this.campaign) {
      const introEvents = this.campaign.afterStep(this.world, []);
      this.handleCampaignEvents(introEvents, now);
    }

    if (import.meta.env.DEV || this.showPerf) {
      (window as unknown as Record<string, unknown>).__unirea = {
        world: this.world,
        campaign: this.campaign,
        renderer: this.renderer,
        controls: this.renderer.controls,
        session: this,
        sound: this.sfx,
        getPerf: () => this.lastPerf,
        getState: () => {
          const chronicle = this.hud.chronicleState();
          return {
            tick: this.world.tick,
            checksum: this.world.checksum(),
            player: this.player,
            nickname: this.nickname,
            difficulty: this.difficulty,
            missionId: this.campaign?.mission.id ?? null,
            units: this.world.units.length,
            buildings: this.world.buildings.length,
            stock: { ...this.world.stock[this.player] },
            paused: this.paused,
            speed: SPEEDS[this.speedIndex] ?? 1,
            rotation: this.renderer.controls.rotation,
            mapWidth: this.world.map.width,
            mapHeight: this.world.map.height,
            online: Boolean(this.online),
            seed: this.online?.seed ?? this.initialSave?.world.seed ?? 1600,
            desynced: Boolean((this.commandSink as { desynced?: boolean } | undefined)?.desynced),
            vedenieTicks: this.world.vedenieTicks[this.player],
            chronicleActive: chronicle.active,
            chroniclePending: chronicle.pendingCount,
            perf: this.lastPerf,
          };
        },
        spawnStress: (count: number) => this.spawnStressUnits(count),
      };
    }

    this.lastRafTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    this.lifecycleAc.abort();
    this.hud.destroy();
    this.minimap.destroy();
    this.renderer.destroy();
    this.container.replaceChildren();
    const globalObj = window as unknown as { __unirea?: { session?: GameSession } };
    if (globalObj.__unirea?.session === this) {
      delete globalObj.__unirea;
    }
  }

  /** Online: say so when the relay has kept us waiting for other players a while. */
  private trackStall(stalled: boolean, time: number): void {
    if (!this.online) return;
    if (!stalled) {
      this.stalledSince = null;
      return;
    }
    if (this.stalledSince === null) this.stalledSince = time;
    // Short-lived and refreshed while waiting, so it fades on its own once turns flow again.
    else if (time - this.stalledSince > 1500 && time >= this.noticeUntil) {
      this.hud.toast('Așteptăm ceilalți jucători…', time, 700);
    }
  }

  /** Show a message from outside the session (e.g. the network layer). */
  notify(text: string, ms = 6000): void {
    if (!this.hud) return;
    const now = performance.now();
    this.noticeUntil = now + ms;
    this.hud.toast(text, now, ms);
  }

  private populateShowcase(): void {
    const court = this.world.courtOf(this.player);
    if (!court) return;
    const kinds: BuildingKind[] = ['casa', 'livada', 'tabara', 'turn', 'han', 'cazan'];
    for (const kind of kinds) {
      const spot = nearestTile(
        this.world.map,
        court.tx + 2,
        court.ty + 2,
        (_i, x, y) => this.world.canPlace(kind, x, y),
        14,
      );
      if (spot !== -1) {
        const tx = spot % this.world.map.width;
        const ty = (spot - tx) / this.world.map.width;
        this.world.placeBuilding(kind, this.player, tx, ty, true);
      }
    }
    const wallSpot = nearestTile(
      this.world.map,
      court.tx - 4,
      court.ty + 2,
      (_i, x, y) =>
        this.world.canPlace('zid', x, y) &&
        this.world.canPlace('poarta', x + 1, y) &&
        this.world.canPlace('zid', x + 2, y),
      14,
    );
    if (wallSpot !== -1) {
      const wx = wallSpot % this.world.map.width;
      const wy = (wallSpot - wx) / this.world.map.width;
      this.world.placeBuilding('zid', this.player, wx, wy, true);
      this.world.placeBuilding('poarta', this.player, wx + 1, wy, true);
      this.world.placeBuilding('zid', this.player, wx + 2, wy, true);
    }
    const spawnKinds: UnitKind[] = ['ostas', 'ostas', 'ostas', 'stegar', 'iscoada', 'taran', 'taran'];
    for (let i = 0; i < spawnKinds.length; i++) {
      const tile = nearestPassable(this.world.map, court.tx - 2 + (i % 5), court.ty + 4 + Math.floor(i / 5));
      if (tile !== -1) {
        const tx = tile % this.world.map.width;
        const ty = (tile - tx) / this.world.map.width;
        const u = this.world.spawnUnit(this.player, tx, ty, spawnKinds[i]!);
        if (i < 2) this.selectedUnits.add(u.id);
      }
    }
  }

  spawnStressUnits(targetTotal: number): number {
    const court = this.world.courtOf(this.player);
    if (!court) return this.world.units.length;
    const factions = this.world.includeOltenia ? PLAYABLE_FACTION_IDS : FACTION_IDS;
    const kinds: UnitKind[] = ['taran', 'ostas', 'stegar', 'iscoada'];
    let added = 0;
    let ring = 0;
    while (this.world.units.length < targetTotal && added < targetTotal + 50) {
      const f = factions[added % factions.length]!;
      const kind = kinds[added % kinds.length]!;
      const anchor = added % 3 !== 0 ? court : (this.world.courtOf(f) ?? court);
      const angle = (added * 2.39996) % (Math.PI * 2);
      const radius = 2 + (ring % 12) * 0.9;
      const gx = Math.round(anchor.tx + 1 + Math.cos(angle) * radius);
      const gy = Math.round(anchor.ty + 1 + Math.sin(angle) * radius);
      const tile = nearestPassable(this.world.map, gx, gy);
      if (tile !== -1) {
        const tx = tile % this.world.map.width;
        const ty = (tile - tx) / this.world.map.width;
        const u = this.world.spawnUnit(f, tx, ty, kind);
        const moveTile = nearestPassable(
          this.world.map,
          tx + ((added % 5) - 2),
          ty + (((added >> 2) % 5) - 2),
        );
        if (moveTile !== -1) {
          const mx = moveTile % this.world.map.width;
          const my = (moveTile - mx) / this.world.map.width;
          this.world.issue({ type: 'act', faction: f, unitIds: [u.id], tx: mx, ty: my });
        }
      }
      added++;
      if (added % 10 === 0) ring++;
    }
    return this.world.units.length;
  }

  private issue(cmd: Command): void {
    if (this.commandSink) this.commandSink.send(cmd);
    else this.world.issue(cmd);
  }

  private get speed(): number {
    return SPEEDS[this.speedIndex]!;
  }

  private readonly loop = (now: number): void => {
    if (this.destroyed) return;
    const rawDelta = Math.max(0.1, now - this.lastRafTime);
    this.lastRafTime = now;
    const delta = Math.min(rawDelta, MAX_FRAME_MS);

    this.renderer.controls.update(delta);

    if (!this.paused) {
      const stepMs = delta * this.speed;
      this.accumulator = Math.min(this.accumulator + stepMs, TICK_MS * 10);
      let stalled = false;
      while (this.accumulator >= TICK_MS) {
        if (this.commandSink && !this.commandSink.beforeStep(this.world)) {
          stalled = true;
          break;
        }
        this.world.step();
        this.commandSink?.afterStep(this.world);
        if (this.world.tick % AI_THINK_EVERY === 0) {
          for (const ai of this.ais) ai.think(this.world);
        }
        const tickEvents = this.world.drainEvents();
        for (const event of tickEvents) this.handleEvent(event, now);
        if (this.campaign) {
          const campEvents = this.campaign.afterStep(this.world, tickEvents);
          for (const event of this.world.drainEvents()) this.handleEvent(event, now);
          this.handleCampaignEvents(campEvents, now);
        }
        if (this.world.tick % AUTOSAVE_TICKS === 0 && this.world.winner === null && !this.lost) {
          this.persistSave();
        }
        this.accumulator -= TICK_MS;
      }
      for (const event of this.world.drainEvents()) this.handleEvent(event, now);
      this.syncChantFeedback(now);
      this.trackStall(stalled, now);
    }

    this.hud.updateChronicle(now);
    const alpha = this.accumulator / TICK_MS;
    this.renderer.render({
      world: this.world,
      player: this.player,
      fogViewer: this.player,
      alpha,
      now,
      frame: this.frame,
      selectedUnits: this.selectedUnits,
      selectedBuilding: this.selectedBuilding,
      placement: this.placementPreview(),
    });

    this.frameTimes[this.frameSampleIdx] = rawDelta;
    this.frameSampleIdx = (this.frameSampleIdx + 1) % this.frameTimes.length;
    if (this.frameSampleCount < this.frameTimes.length) this.frameSampleCount++;
    if (this.frame % 15 === 0 && this.frameSampleCount > 0) this.updatePerfSnapshot();

    this.refreshHud(now);
    if (this.frame++ % 4 === 0) {
      this.minimap.render({ quad: this.renderer.viewQuadTiles() }, this.renderer.controls.rotation, this.player);
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private updatePerfSnapshot(): void {
    const count = this.frameSampleCount;
    const sorted = Array.from(this.frameTimes.subarray(0, count)).sort((a, b) => a - b);
    let sum = 0;
    for (let i = 0; i < count; i++) sum += sorted[i]!;
    const avgMs = sum / count;
    const p95Ms = sorted[Math.min(count - 1, Math.floor(count * 0.95))] ?? avgMs;
    const fps = avgMs > 0 ? Math.min(240, 1000 / avgMs) : 0;
    this.lastPerf = {
      fps: Math.round(fps * 10) / 10,
      avgFrameMs: Math.round(avgMs * 100) / 100,
      p95FrameMs: Math.round(p95Ms * 100) / 100,
      units: this.world.units.length,
      buildings: this.world.buildings.length,
      drawOps: this.renderer.getDrawOps(),
    };
  }

  private footprintHasUnexplored(kind: BuildingKind, tx: number, ty: number): boolean {
    const size = BUILDINGS[kind].size;
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        if (this.world.fogState(this.player, tx + dx, ty + dy) === 0) return true;
      }
    }
    return false;
  }

  private isTileVisible(tx: number, ty: number): boolean {
    const ix = Math.max(0, Math.min(this.world.map.width - 1, Math.floor(tx)));
    const iy = Math.max(0, Math.min(this.world.map.height - 1, Math.floor(ty)));
    return this.world.fogState(this.player, ix, iy) === 2;
  }

  private announceChronicle(
    faction: FactionId,
    tone: ChronicleEntry['tone'],
    title: string,
    joke: string,
    time: number,
    id?: string,
  ): void {
    this.hud.pushChronicle(
      {
        id,
        faction,
        factionName: FACTIONS[faction].name,
        color: factionHexColor(faction),
        title,
        joke,
        tone,
      },
      time,
    );
  }

  private validateLineTiles(placing: Placement): {
    readonly tiles: ReadonlyArray<{
      readonly tx: number;
      readonly ty: number;
      readonly ok: boolean;
      readonly unexplored: boolean;
    }>;
    readonly accepted: ReadonlyArray<{ readonly tx: number; readonly ty: number }>;
  } {
    const accepted: Array<{ tx: number; ty: number }> = [];
    const tiles = this.wallLineTiles(placing).map((pt) => {
      const unexplored = this.footprintHasUnexplored(placing.kind, pt.tx, pt.ty);
      const ok = !unexplored && this.world.canPlace(placing.kind, pt.tx, pt.ty, this.player, accepted);
      if (ok) accepted.push(pt);
      return { tx: pt.tx, ty: pt.ty, ok, unexplored };
    });
    return { tiles, accepted };
  }

  private placementPreview(): PlacementPreview | null {
    if (!this.placing) return null;
    const { tiles } = this.validateLineTiles(this.placing);
    return {
      kind: this.placing.kind,
      tx: this.placing.tx,
      ty: this.placing.ty,
      tiles,
    };
  }

  private nearView(tx: number, ty: number): boolean {
    const v = this.renderer.controls.viewRectTiles();
    const pad = 4;
    return tx >= v.x - pad && tx <= v.x + v.width + pad && ty >= v.y - pad && ty <= v.y + v.height + pad;
  }

  private handleEvent(event: SimEvent, time: number): void {
    switch (event.type) {
      case 'tile': {
        const w = this.world.map.width;
        const tx = event.index % w;
        const ty = (event.index - tx) / w;
        this.renderer.onTileChanged(tx, ty);
        this.minimap.refreshBase();
        break;
      }
      case 'built': {
        const building = this.world.getBuilding(event.buildingId);
        if (building?.faction === this.player) {
          const line = FACTIONS[this.player].builtLine;
          this.hud.say(`b${event.buildingId}`, line, time);
          this.sfx.play('built');
          this.sfx.voice({ faction: this.player, kind: 'built', text: line });
          if (building.kind === 'mina' && this.world.era[this.player] >= 4) {
            this.hud.toast('Centru de Fier Vechi deschis! Cineva tot lasă calorifere pe lângă poartă.', time, 5000);
          }
        }
        if (building) {
          if (building.kind === 'biserica') {
            const churchName = churchNameForEra(building.faction, this.world.era[building.faction]);
            const churchProfile = CHURCHES[building.faction];
            this.announceChronicle(
              building.faction,
              'church',
              `${FACTIONS[building.faction].name} a sfințit ${churchName}`,
              churchProfile.joke || churchProfile.description,
              time,
              `built:${building.id}`,
            );
          } else if (building.kind === 'mall') {
            this.announceChronicle(
              building.faction,
              'era',
              `${FACTIONS[building.faction].name} a deschis Mall-ul`,
              '„Promoții la țăranii de azi și băieți de băieți!”',
              time,
              `built:${building.id}`,
            );
          } else if (building.kind === 'grajd' && this.world.era[building.faction] >= 4) {
            this.announceChronicle(
              building.faction,
              'era',
              `${FACTIONS[building.faction].name} a deschis Service Auto`,
              '„Mecanicii sunt gata — nu întreba de ITP!”',
              time,
              `built:${building.id}`,
            );
          } else if (
            building.kind === 'uzina' &&
            !this.announcedUzina.has(building.faction) &&
            (building.faction === this.player || this.world.isBuildingVisibleTo(this.player, building))
          ) {
            this.announcedUzina.add(building.faction);
            this.announceChronicle(
              building.faction,
              'era',
              `${FACTIONS[building.faction].name}: Prima Uzină!`,
              'Fum pe coș, tablă la normă ca la Combinatul din Galați — de-acum nu mai batem turcii cu bâta, ci cu șaibe!',
              time,
              `uzina:${building.faction}`,
            );
          }
        }
        break;
      }
      case 'distilled':
        if (this.world.getBuilding(event.buildingId)?.faction === this.player) {
          this.hud.say(`b${event.buildingId}`, '+1 pălincă', time);
          this.sfx.play('distill');
        }
        break;
      case 'smelted':
        if (this.world.getBuilding(event.buildingId)?.faction === this.player) {
          this.hud.say(`b${event.buildingId}`, '+1 tablă', time);
          this.sfx.play('distill');
        }
        break;
      case 'trained': {
        const unit = this.world.getUnit(event.unitId);
        if (unit?.faction === this.player) {
          this.sfx.play('train');
          this.speak(unit, 'select', time);
        }
        break;
      }
      case 'full':
        this.speak(this.world.getUnit(event.unitId), 'full', time);
        break;
      case 'garrisoned': {
        const b = this.world.getBuilding(event.buildingId);
        if (b?.faction === this.player) {
          this.hud.say(`b${b.id}`, `La adăpost! (${this.world.garrisonCount(b)}/${this.world.garrisonCap(b)})`, time);
          this.sfx.play('order');
        }
        break;
      }
      case 'ungarrisoned': {
        const b = this.world.getBuilding(event.buildingId);
        if (b?.faction === this.player) {
          this.hud.say(`b${b.id}`, 'Hai înapoi la treabă!', time);
          this.sfx.play('select');
        }
        break;
      }
      case 'ability':
        if (event.ability === 'taunt') {
          if (event.faction === this.player) this.sfx.play('taunt');
          this.speak(this.world.getUnit(event.unitId), 'taunt', time);
        } else if (event.ability === 'rezolva') {
          if (event.faction === this.player) {
            this.sfx.play(event.count > 0 ? 'rezolvaOk' : 'rezolvaFail');
            const line =
              event.count > 0
                ? `S-a rezolvat: ${event.count === 1 ? 'un lucru e gata' : `${event.count} lucruri sunt gata`}.`
                : 'Nu s-a rezolvat nimic. Și te-a mai costat și 30 de prune.';
            this.hud.toast(line, time, 5000);
          }
        } else if (event.ability === 'plaja') {
          if (event.faction === this.player) {
            this.sfx.play('plaja');
            let feeMult = 1;
            for (const b of this.world.finishedMonuments(this.player)) {
              feeMult = Math.max(feeMult, monumentProfile(this.player, b.kind)?.plajaFeeMultiplier ?? 1);
            }
            this.hud.toast(`Au plecat ${event.count} la plajă. Ți-au lăsat ${event.count * 5 * feeMult} pești.`, time, 5000);
          } else if (this.world.units.some((u) => u.faction === this.player && u.stun > 0)) {
            this.sfx.play('plaja');
            this.hud.toast('Oștenii tăi au lăsat armele și s-au dus la plajă.', time, 5000);
          }
        } else if (event.ability === 'iures') {
          if (event.faction === this.player) {
            this.sfx.play('iures');
            this.hud.toast('Iureș oltenească! Cetele tale lovesc cu +50% putere!', time, 4500);
          }
        } else {
          if (event.faction === this.player) this.sfx.play('palinca');
          for (const unit of this.world.units.filter((u) => u.drink > 0).slice(0, 8)) {
            this.speak(unit, 'drink', time);
          }
        }
        break;
      case 'researched': {
        const tech = TECHS[event.techId];
        const rival = tech.isDebuff ? event.targetFaction : undefined;
        if (event.faction === this.player) {
          this.sfx.play('research');
          const msg =
            event.techId === 'cincinal'
              ? 'Cincinalul în 4 ani! Uzina duduie cu +35% — ce șuruburi rămân pe banc sunt piese de schimb.'
              : rival
                ? `${tech.name} trimisă către ${FACTIONS[rival].name}!`
                : `Cercetare gata: ${tech.name} (${tech.description}).`;
          this.hud.toast(msg, time, 5000);
        } else if (rival === this.player) {
          this.sfx.play('haraci');
          this.hud.toast(`${FACTIONS[event.faction].name} a trimis „${tech.name}” peste tine!`, time, 6000);
        }
        break;
      }
      case 'era': {
        const era = ERAS[event.era]!;
        if (event.faction === this.player) {
          this.sfx.play('era');
          this.sfx.voice({ faction: this.player, kind: 'era', text: era.announcement });
        }
        if (event.era >= 1) {
          this.announceChronicle(
            event.faction,
            'era',
            `${FACTIONS[event.faction].name} → ${era.name}`,
            era.announcement,
            time,
            `era:${event.faction}:${event.era}`,
          );
        }
        break;
      }
      case 'bribe':
        if (event.faction === this.player) {
          const line = event.worked ? 'S-o rezolvat.' : 'O luat prunele și n-o făcut nimic.';
          this.hud.say(`b${event.buildingId}`, line, time);
          this.sfx.play(event.worked ? 'bribeOk' : 'bribeFail');
          this.sfx.voice({ faction: this.player, kind: 'bribe', text: line });
        }
        break;
      case 'tax':
        if (event.faction === this.player) this.taxed = true;
        break;
      case 'funds':
        if (event.faction === this.player) {
          let fundsBonus = 0;
          for (const b of this.world.finishedMonuments(this.player)) {
            fundsBonus += monumentProfile(this.player, b.kind)?.euFundsBonusPercent ?? 0;
          }
          const base = fundsBonus > 0 ? Math.floor((FUNDS_AMOUNT * (100 + fundsBonus)) / 100) : FUNDS_AMOUNT;
          const got = this.taxed ? base - CAPITAL_TAX : base;
          const cut = this.taxed ? ` Încă ${CAPITAL_TAX} s-au dus la București, la centru.` : '';
          this.hud.toast(`Au intrat fondurile europene: +${got} lemn, +${got} ${this.food}.${cut}`, time, 5000);
          this.sfx.play('built');
          this.taxed = false;
        }
        break;
      case 'summer':
        if (this.player === 'dobrogea') {
          this.hud.toast(
            `A venit sezonul: ${event.visitors} principate la plajă. Bani buni, da’ uite ce-au lăsat în urmă.`,
            time,
            6000,
          );
        }
        break;
      case 'haraci':
        if (event.faction === this.player) {
          this.sfx.play('haraci');
          this.hud.toast(`Poarta cere haraci: ${event.amount} ${this.food}. Plătești, sau vin ienicerii.`, time);
        }
        break;
      case 'haraciPaid':
        if (event.faction === this.player) {
          this.sfx.play('bribeOk');
          this.hud.toast('Haraciul s-a plătit. Deocamdată.', time, 4000);
        }
        break;
      case 'raid':
        if (event.faction === this.player) {
          this.sfx.play('raid');
          this.hud.toast(`Vin ienicerii: ${event.count}! Dau în curte o vreme și pleacă.`, time, 7000);
        }
        break;
      case 'left':
        this.selectedUnits.delete(event.unitId);
        break;
      case 'eliminated':
        if (event.faction === this.player) {
          this.lost = true;
          this.placing = null;
          this.closeRadial();
          this.selectedUnits.clear();
          this.selectedBuilding = null;
          clearSave();
          const line = FACTIONS[this.player].loseLine;
          this.sfx.play('lose');
          this.sfx.voice({ faction: this.player, kind: 'lose', text: line });
          this.hud.toast(line, time);
        }
        this.announceChronicle(
          event.faction,
          'elimination',
          `${FACTIONS[event.faction].name} a rămas fără curte`,
          FACTIONS[event.faction].loseLine,
          time,
          `eliminated:${event.faction}`,
        );
        break;
      case 'scandal': {
        const instigator = this.world.getUnit(event.unitId);
        if (instigator && this.world.isUnitVisibleTo(this.player, instigator) && this.nearView(instigator.x / SUB, instigator.y / SUB)) {
          this.sfx.play('scandal');
        }
        this.speak(instigator, 'scandal', time);
        for (const id of event.onlookers.slice(0, 3)) this.speak(this.world.getUnit(id), 'scandal', time);
        break;
      }
      case 'hit': {
        const tx = event.x / SUB;
        const ty = event.y / SUB;
        const toVisible = this.isTileVisible(tx, ty);
        this.renderer.addSpark(tx, ty, time);
        if (event.fromX !== undefined && event.fromY !== undefined) {
          const fromTx = event.fromX / SUB;
          const fromTy = event.fromY / SUB;
          const projectile = event.projectile ?? 'arrow';
          this.renderer.addArrow(fromTx, fromTy, tx, ty, time, projectile);
          if ((toVisible && this.nearView(tx, ty)) || (this.isTileVisible(fromTx, fromTy) && this.nearView(fromTx, fromTy))) {
            this.sfx.play(projectile === 'bullet' ? 'gun' : projectile === 'cannonball' ? 'cannon' : 'hit');
          }
        } else {
          // Show an arrow streak when a nearby watchtower, firing Monument, or garrisoned building is within range
          for (const b of this.world.buildings) {
            if (!b.done) continue;
            const mProfile = monumentProfile(b.faction, b.kind);
            const shoots =
              b.kind === 'turn' ||
              ((b.kind === 'curte' || b.kind === 'biserica' || isMonumentKind(b.kind)) &&
                this.world.garrisonCount(b) > 0) ||
              Boolean(mProfile?.firesArrows);
            if (!shoots) continue;
            const def = BUILDINGS[b.kind];
            const bx = b.tx + def.size / 2;
            const by = b.ty + def.size / 2;
            const d = Math.hypot(bx - tx, by - ty);
            const maxRange = this.world.towerRangeFor(b.faction) / SUB + 0.5;
            if (d >= 1.6 && d <= maxRange) {
              this.renderer.addArrow(bx, by, tx, ty, time);
              break;
            }
          }
          if (toVisible && this.nearView(tx, ty)) this.sfx.play('hit');
        }
        break;
      }
      case 'militaryQuirk': {
        const u = this.world.getUnit(event.unitId);
        if (!u) break;
        const ux = u.x / SUB;
        const uy = u.y / SUB;
        if (event.tag === 'smoke' || event.tag === 'misfire') {
          this.renderer.addSmokePuff(ux, uy, time);
        }
        if (!this.world.isUnitVisibleTo(this.player, u)) break;
        const near = this.nearView(ux, uy);
        if (event.faction === this.player || near) {
          this.hud.say(`u${event.unitId}`, pick(MILITARY_QUIRK_LINES[event.tag]), time);
        }
        if (near) {
          if (event.tag === 'misfire') this.sfx.play('misfire');
          else if (event.tag === 'metal') this.sfx.play('metal');
        }
        break;
      }
      case 'factionQuirk': {
        if (event.tag === 'brawl' && event.faction === this.player) {
          const n = event.count ?? 1;
          this.hud.toast(`Iar s-au luat oltenii la bătaie între ei că stau degeaba! (-${n} ${n === 1 ? 'om' : 'oameni'})`, time, 5000);
        }
        if (event.tag === 'drunk' && event.faction === this.player) {
          this.hud.toast('Un țăran s-a îmbătat și umblă random pe hartă!', time, 5000);
        }
        const u = this.world.getUnit(event.unitId);
        if (!u || !this.world.isUnitVisibleTo(this.player, u)) break;
        if (event.faction !== this.player && !this.nearView(u.x / SUB, u.y / SUB)) break;
        const text = pick(FACTION_QUIRK_LINES[event.tag]);
        this.hud.say(`u${u.id}`, text, time);
        this.sfx.voice({ faction: event.faction, unitKind: u.kind, kind: 'quirk', text });
        break;
      }
      case 'died': {
        this.selectedUnits.delete(event.unitId);
        const tx = event.x / SUB;
        const ty = event.y / SUB;
        if (event.faction === this.player || this.isTileVisible(tx, ty)) {
          const line = pick(this.unitLines(event.faction, event.kind).die);
          this.hud.say(`p${tx.toFixed(2)},${ty.toFixed(2)}`, line, time);
          if (event.faction === this.player || this.nearView(tx, ty)) {
            this.sfx.play('die');
            this.sfx.voice({ faction: event.faction, unitKind: event.kind, kind: 'die', text: line });
          }
        }
        break;
      }
      case 'destroyed':
        if (this.selectedBuilding === event.buildingId) this.selectedBuilding = null;
        break;
      case 'blessing': {
        const b = this.world.getBuilding(event.buildingId);
        const line = pick(PRIEST_SPECIAL_LINES.blessing);
        if (
          event.faction === this.player ||
          (b && this.world.isBuildingVisibleTo(this.player, b) && this.nearView(b.tx, b.ty))
        ) {
          this.hud.say(`b${event.buildingId}`, line, time);
          this.sfx.play('blessing');
          this.sfx.voice({ faction: event.faction, unitKind: 'preot', kind: 'blessing', text: line });
        }
        if (event.faction === this.player) {
          this.hud.toast('Slujbă de protecție! Oastea se închină 2s, apoi primește binecuvântare.', time, 4500);
        }
        break;
      }
      case 'vedenie': {
        if (event.faction === this.player) {
          this.sfx.play('blessing');
          const joke = '„Tot ce mișcă-n țară se vede 15 secunde!”';
          this.sfx.voice({ faction: this.player, unitKind: 'preot', kind: 'chant', text: joke });
          this.announceChronicle(
            event.faction,
            'vedenie',
            'Vedenie peste toată țara',
            joke,
            time,
            `vedenie:${event.faction}`,
          );
        } else if (
          !this.lost &&
          this.world.winner === null &&
          this.world.courtOf(this.player) &&
          this.world.courtOf(event.faction)
        ) {
          this.sfx.play('haraci');
          this.announceChronicle(
            event.faction,
            'vedenie',
            `${FACTIONS[event.faction].name} face Vedenie!`,
            '„Te spionează popa vecinului!”',
            time,
            `vedenie:${event.faction}`,
          );
        }
        break;
      }
      case 'cleanse': {
        const priest = this.world.getUnit(event.priestId);
        if (!priest || !this.world.isUnitVisibleTo(this.player, priest)) break;
        const line = pick(PRIEST_SPECIAL_LINES.heal);
        this.hud.say(`u${event.priestId}`, line, time);
        if (event.faction === this.player || this.nearView(priest.x / SUB, priest.y / SUB)) {
          this.sfx.voice({ faction: event.faction, unitKind: 'preot', kind: 'heal', text: line });
        }
        break;
      }
      case 'converted': {
        if (event.fromFaction === this.player) {
          this.selectedUnits.delete(event.unitId);
        }
        const unit = this.world.getUnit(event.unitId);
        const priest = this.world.getUnit(event.priestId);
        const priestVisible = priest !== undefined && this.world.isUnitVisibleTo(this.player, priest);
        const unitVisible = unit !== undefined && this.world.isUnitVisibleTo(this.player, unit);
        const priestLine = pick(PRIEST_SPECIAL_LINES.convert);
        if (priestVisible) this.hud.say(`u${event.priestId}`, priestLine, time);
        if (unitVisible) this.hud.say(`u${event.unitId}`, 'Stai, cu cine țin eu?!', time);
        const near =
          (unitVisible && this.nearView(unit!.x / SUB, unit!.y / SUB)) ||
          (priestVisible && this.nearView(priest!.x / SUB, priest!.y / SUB));
        if (event.toFaction === this.player || event.fromFaction === this.player || near) {
          this.sfx.play('convert');
          this.sfx.voice({ faction: event.toFaction, unitKind: 'preot', kind: 'convert', text: priestLine });
        }
        if (event.toFaction === this.player) {
          const unitName = unit
            ? unitDisplayName(event.toFaction, unit.kind, this.world.era[event.toFaction])
            : 'Un oștean';
          this.hud.toast(`${unitName} de la ${FACTIONS[event.fromFaction].name} s-a convertit la noi!`, time, 3500);
        } else if (event.fromFaction === this.player) {
          this.hud.toast(`Preotul din ${FACTIONS[event.toFaction].name} ți-a convertit un om!`, time, 4000);
        }
        break;
      }
      case 'churchDestroyed': {
        const penalty = event.lostFaith > 0 ? ` (-${event.lostFaith} Credință)` : '';
        if (event.faction === this.player) {
          this.sfx.play('raid');
          this.hud.toast(`Ne-au dărâmat mănăstirea!${penalty}`, time, 6000);
        } else if (this.world.winner === null && !this.lost) {
          this.hud.toast(`Biserica din ${FACTIONS[event.faction].name} a fost dărâmată!${penalty}`, time, 4500);
        }
        break;
      }
      case 'churchQuirk': {
        const b = this.world.getBuilding(event.buildingId);
        const line =
          event.quirk === 'voronet'
            ? 'Albastru de Voroneț, wăi!'
            : event.quirk === 'biertan'
              ? 'La Camera împăcării!'
              : event.quirk === 'brancoveanu'
                ? 'Ai dat acatist, boss?'
                : event.quirk === 'dervent'
                  ? 'Ce apă bună, Doamne-ajută!'
                  : null;
        if (!line || (event.faction !== this.player && !(b && this.world.isBuildingVisibleTo(this.player, b) && this.nearView(b.tx, b.ty)))) break;
        if ((event.quirk === 'voronet' || event.quirk === 'dervent') && b) {
          const size = BUILDINGS[b.kind].size;
          const cx = (b.tx + size / 2) * SUB;
          const cy = (b.ty + size / 2) * SUB;
          const peasant = this.world.units.find(
            (u) =>
              u.faction === event.faction &&
              u.kind === 'taran' &&
              u.bowPause > 0 &&
              Math.hypot(u.x - cx, u.y - cy) <= 6.5 * SUB,
          );
          this.hud.say(peasant ? `u${peasant.id}` : `b${event.buildingId}`, line, time);
        } else {
          this.hud.say(`b${event.buildingId}`, line, time);
        }
        break;
      }
      case 'faithCountdown': {
        if (event.started) {
          this.sfx.play('faithCountdown');
          if (event.faction === this.player) {
            const line = 'Slujba pentru Victorie prin Credință a început! Apără bisericile 60 de secunde!';
            this.sfx.voice({ faction: event.faction, unitKind: 'preot', kind: 'faithCountdown', text: line });
          }
          this.announceChronicle(
            event.faction,
            'faith',
            `${FACTIONS[event.faction].name} aproape de Victorie prin Credință!`,
            '„60 de secunde până la mântuirea hărții — dărâmați-le biserica!”',
            time,
            `faith:${event.faction}`,
          );
        } else if (this.world.winner === null) {
          if (event.faction === this.player) {
            this.hud.toast('Slujba a fost întreruptă! Strânge 500 Credință și ține o biserică.', time, 6000);
          } else {
            this.hud.toast(`Slujba din ${FACTIONS[event.faction].name} a fost întreruptă!`, time, 5000);
          }
        }
        break;
      }
      case 'won':
        this.placing = null;
        this.closeRadial();
        this.selectedUnits.clear();
        this.selectedBuilding = null;
        clearSave();
        if (event.faction === this.player) {
          const line =
            event.reason === 'faith'
              ? 'Victorie prin Credință! S-a făcut minune în toată țara!'
              : FACTIONS[this.player].winLine;
          this.sfx.play('win');
          this.sfx.voice({
            faction: this.player,
            unitKind: event.reason === 'faith' ? 'preot' : undefined,
            kind: 'win',
            text: line,
          });
          this.hud.toast(line, time);
        } else if (event.reason === 'faith') {
          if (!this.lost) {
            this.lost = true;
            this.sfx.play('lose');
            this.sfx.voice({ faction: this.player, kind: 'lose', text: FACTIONS[this.player].loseLine });
          }
          const msg = `${FACTIONS[event.faction].name} a câștigat prin Credință!`;
          this.hud.toast(msg, time);
        }
        break;
      case 'monumentStarted': {
        const name = monumentDisplayName(event.faction, event.kind, false);
        if (event.faction === this.player) {
          this.sfx.play('order');
          this.hud.toast(`Șantier deschis: ${name}!`, time, 4500);
        } else if (this.world.winner === null && !this.lost) {
          this.hud.toast(`${FACTIONS[event.faction].name} a început construcția: ${name}.`, time, 4000);
        }
        break;
      }
      case 'monumentFinished': {
        const name = monumentDisplayName(event.faction, event.kind, true);
        const profile = monumentProfile(event.faction, event.kind);
        const b = this.world.getBuilding(event.buildingId);
        if (event.faction === this.player) {
          this.sfx.play('era');
          this.hud.say(`b${event.buildingId}`, `${name}!`, time);
        } else if (b && this.world.isBuildingVisibleTo(this.player, b) && this.nearView(b.tx, b.ty)) {
          this.sfx.play('built');
          this.hud.say(`b${event.buildingId}`, `${name}!`, time);
        }
        if (profile) {
          const jokeText = profile.joke
            ? profile.civBonus && profile.civBonus.length <= 80
              ? `${profile.joke} (${profile.civBonus})`
              : profile.joke
            : profile.civBonus || profile.description;
          this.announceChronicle(
            event.faction,
            'monument',
            `${FACTIONS[event.faction].name} a inaugurat ${profile.name}`,
            jokeText,
            time,
            `monument:${event.buildingId}`,
          );
        }
        break;
      }
      case 'monumentQuirk': {
        const b = this.world.getBuilding(event.buildingId);
        if (
          event.faction !== this.player &&
          !(b && this.world.isBuildingVisibleTo(this.player, b) && this.nearView(b.tx, b.ty))
        ) {
          break;
        }
        const profile = monumentProfile(event.faction, event.kind);
        if (!profile) break;
        if (event.kindTag === 'fee') {
          if (profile.onStartPruneFee) {
            this.hud.say(`b${event.buildingId}`, 'Dați un leu!', time);
          } else {
            const nearbyUnit = b ? this.nearbyFriendlyUnit(b, event.faction) : undefined;
            if (nearbyUnit) {
              this.hud.say(`u${nearbyUnit.id}`, 'Un coș cu prune la protocol!', time);
            }
          }
        } else if (event.kindTag === 'trickle') {
          const line =
            event.faction === 'moldova' && event.kind === 'monument_1'
              ? 'Punguța cu doi bani!'
              : `+${profile.trickleLemn ?? 0}🪵 +${profile.tricklePrune ?? 0}🫐`;
          this.hud.say(`b${event.buildingId}`, line, time);
        } else {
          const fallback =
            event.kind === 'monument_0'
              ? 'La taifas!'
              : event.kind === 'monument_2'
                ? 'Solemnitate!'
                : 'Bip-bip! La pasaj!';
          const line = profile.periodicPauseText ?? fallback;
          const pausedUnit = b ? this.nearbyFriendlyUnit(b, event.faction, true) : undefined;
          if (pausedUnit) {
            this.hud.say(`u${pausedUnit.id}`, line, time);
          } else if (profile.periodicPauseText) {
            this.hud.say(`b${event.buildingId}`, line, time);
          }
        }
        break;
      }
    }
  }

  private handleCampaignEvents(events: readonly CampaignEvent[], time: number): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'beat':
          this.announceChronicle(ev.faction, 'campaign', ev.title, ev.joke, time, `camp-beat:${ev.beatId}`);
          break;
        case 'wave':
          this.sfx.play('raid');
          this.announceChronicle(ev.faction, 'campaign', ev.title, ev.joke, time, `camp-wave:${ev.waveId}`);
          break;
        case 'objectiveDone':
          this.sfx.play('order');
          this.hud.toast(`☑ ${ev.label}`, time, 4000);
          break;
        case 'bonusDone':
          this.sfx.play('era');
          this.hud.toast(`★ Stea bonus: ${ev.label}`, time, 5000);
          break;
        case 'missionEnded':
          if (!this.campaignEndedEmitted) {
            this.campaignEndedEmitted = true;
            if (!ev.won) this.lost = true;
            this.placing = null;
            this.closeRadial();
            this.selectedUnits.clear();
            this.selectedBuilding = null;
            clearSave();
            recordMissionResult(ev.missionId, this.difficulty, ev.won, ev.bonusAchieved);
            this.sfx.play(ev.won ? 'win' : 'lose');
            this.onCampaignResult?.({
              missionId: ev.missionId,
              won: ev.won,
              bonusAchieved: ev.bonusAchieved,
              punchline: ev.punchline,
            });
          }
          break;
      }
    }
  }

  private nearbyFriendlyUnit(building: Building, faction: FactionId, onlyPaused = false): Unit | undefined {
    const size = BUILDINGS[building.kind].size;
    const cx = building.tx + size / 2;
    const cy = building.ty + size / 2;
    return this.world.units.find((u) => {
      if (u.faction !== faction || u.hp <= 0) return false;
      if (onlyPaused && u.bowPause <= 0) return false;
      return Math.hypot(u.x / SUB - cx, u.y / SUB - cy) <= 6.5;
    });
  }

  private syncChantFeedback(time: number): void {
    const active = new Set<number>();
    for (const u of this.world.units) {
      if (u.hp <= 0 || u.chantLeft <= 0) continue;
      active.add(u.id);
      if (
        !this.chantingUnitIds.has(u.id) &&
        (u.faction === this.player || (this.world.isUnitVisibleTo(this.player, u) && this.nearView(u.x / SUB, u.y / SUB)))
      ) {
        const line = pick(PRIEST_SPECIAL_LINES.chant);
        this.hud.say(`u${u.id}`, line, time);
        this.sfx.play('chant');
        this.sfx.voice({ faction: u.faction, unitKind: 'preot', kind: 'chant', text: line });
      }
    }
    this.chantingUnitIds = active;
  }

  private unitLines(faction: FactionId, kind?: UnitKind): Readonly<Record<LineKind, readonly string[]>> {
    if (kind === 'preot') return PRIEST_LINES;
    if (kind === 'smecher') return SMECHER_LINES;
    if (kind === 'stegar') return STEGAR_LINES;
    if (kind === 'iscoada') return ISCOADA_LINES;
    return FACTIONS[faction].lines;
  }

  private speak(unit: Unit | undefined, kind: LineKind, time: number): void {
    if (!unit || !this.world.isUnitVisibleTo(this.player, unit)) return;
    const speechEvent: MilitarySpeechEvent | null =
      kind === 'select' || kind === 'move' || kind === 'attack' ? kind : null;
    const unitLine = speechEvent
      ? militaryUnitSpeech(unit.faction, unit.kind, this.world.era[unit.faction], speechEvent)
      : undefined;
    const text = unitLine ?? pick(this.unitLines(unit.faction, unit.kind)[kind]);
    this.hud.say(`u${unit.id}`, text, time);
    if (unit.faction === this.player || this.nearView(unit.x / SUB, unit.y / SUB)) {
      this.sfx.voice({ faction: unit.faction, unitKind: unit.kind, kind, text });
    }
  }

  private speakAttack(unit: Unit | undefined, target: FactionId, time: number): void {
    if (!unit) return;
    const quip =
      unit.kind === 'smecher' || unit.kind === 'preot' ? undefined : FACTIONS[unit.faction].quips[target];
    if (quip && Math.random() < 0.5) {
      this.hud.say(`u${unit.id}`, quip, time);
      this.sfx.voice({ faction: unit.faction, unitKind: unit.kind, kind: 'attack', text: quip });
    } else {
      this.speak(unit, 'attack', time);
    }
  }

  // --- Controls & shortcuts ----------------------------------------------------

  private closeRadial(): void {
    this.radialOpen = false;
    this.radialCategory = null;
  }

  private toggleRadial(): void {
    if (this.radialOpen) {
      this.closeRadial();
    } else {
      this.radialOpen = true;
      this.radialCategory = null;
      if (this.attackMoveMode || this.rallyMode || this.routeMode) {
        this.attackMoveMode = false;
        this.rallyMode = false;
        this.routeMode = false;
        this.hud.hideToast();
      }
    }
  }

  private rotateCamera(delta: -1 | 1): void {
    this.renderer.controls.rotateBy(delta);
    this.sfx.play('select');
  }

  private toggleBoxSelect(): void {
    const next = !this.renderer.controls.isBoxSelectMode;
    this.renderer.controls.setBoxSelectMode(next);
    if (next) this.closeRadial();
  }

  private cycleIdlePeasant(): void {
    if (this.world.winner !== null || this.lost) return;
    const idle = this.world.units
      .filter((u) => u.faction === this.player && u.kind === 'taran' && u.order.type === 'idle')
      .sort((a, b) => a.id - b.id);
    if (idle.length === 0) return;
    const next = idle[this.idleCursor % idle.length]!;
    this.idleCursor = (this.idleCursor + 1) % idle.length;
    this.selectedUnits.clear();
    this.selectedBuilding = null;
    this.closeRadial();
    this.selectedUnits.add(next.id);
    this.renderer.controls.jumpToTile(next.x / SUB, next.y / SUB);
    this.sfx.play('select');
    this.speak(next, 'select', performance.now());
  }

  private handleControlGroup(slot: number, assign: boolean): void {
    if (assign) {
      const ids = [...this.selectedUnits];
      if (ids.length > 0) {
        this.controlGroups.set(slot, ids);
        this.hud.toast(`Grupul ${slot}: ${ids.length} ${ids.length === 1 ? 'om' : 'oameni'}.`, performance.now(), 1500);
      }
      return;
    }
    const ids = (this.controlGroups.get(slot) ?? []).filter((id) => this.world.getUnit(id)?.faction === this.player);
    if (ids.length === 0) return;
    this.selectedUnits.clear();
    this.selectedBuilding = null;
    this.closeRadial();
    for (const id of ids) this.selectedUnits.add(id);
    this.sfx.play('select');
  }

  private togglePause(): void {
    if (this.online) return; // Everyone shares one clock in lockstep.
    this.paused = !this.paused;
    if (this.paused) this.closeRadial();
    this.hud.setPaused(this.paused);
  }

  private cycleSpeed(): void {
    if (this.online) return;
    this.speedIndex = (this.speedIndex + 1) % SPEEDS.length;
    this.hud.setSpeed(this.speed);
  }

  private persistSave(): boolean {
    if (this.abandoned) return false;
    if (this.online) return false; // Online matches cannot be resumed alone.
    return saveGame({
      version: 1,
      savedAt: Date.now(),
      player: this.player,
      nickname: this.nickname,
      peaceful: this.peaceful,
      difficulty: this.difficulty,
      goalReached: this.goalReached,
      lost: this.lost,
      taxed: this.taxed,
      camera: this.renderer.controls.toSaveCamera(),
      world: this.world.toSnapshot(),
      ais: this.ais.map((ai) => ai.toSnapshot()),
      ...(this.campaign ? { campaign: this.campaign.toSnapshot() } : {}),
    });
  }

  private manualSave(): void {
    if (this.lost || this.world.winner !== null) return;
    const ok = this.persistSave();
    if (ok) this.sfx.play('save');
    this.hud.toast(ok ? 'Partidă salvată.' : 'Nu s-a putut salva.', performance.now(), 2500);
  }

  // --- Input handlers ----------------------------------------------------------

  private handleBoxSelect(unitIds: number[], additive: boolean): void {
    if (this.world.winner !== null || this.lost || this.placing) return;
    const caught = unitIds
      .map((id) => this.world.getUnit(id))
      .filter((u): u is Unit => u !== undefined && u.faction === this.player);
    if (!additive) {
      this.selectedUnits.clear();
      this.closeRadial();
    }
    if (caught.length === 0) return;
    this.selectedBuilding = null;
    this.closeRadial();
    for (const u of caught) this.selectedUnits.add(u.id);
    this.sfx.play('select');
    this.speak(caught[0], 'select', performance.now());
    this.hud.hideToast();
  }

  private handleTap(
    txRaw: number,
    tyRaw: number,
    hitUnit: Unit | undefined,
    hitBuilding: Building | undefined,
    shift = false,
  ): void {
    const now = performance.now();
    if (this.world.winner !== null || this.lost) return;
    if (this.selectedUnits.size === 0) this.routeMode = false;
    const queue = shift || this.routeMode;
    const tx = Math.floor(txRaw);
    const ty = Math.floor(tyRaw);

    if (this.placing) {
      const size = BUILDINGS[this.placing.kind].size;
      this.placing.tx = tx - (size >> 1);
      this.placing.ty = ty - (size >> 1);
      return;
    }
    if (this.radialOpen) {
      this.closeRadial();
      return;
    }

    if (this.rallyMode && this.selectedBuilding !== null && this.world.map.inBounds(tx, ty)) {
      this.issue({ type: 'rally', faction: this.player, buildingId: this.selectedBuilding, tx, ty });
      this.rallyMode = false;
      this.sfx.play('order');
      this.renderer.addMarker(tx + 0.5, ty + 0.5, now);
      this.hud.hideToast();
      return;
    }

    const unitIds = [...this.selectedUnits];
    if (this.attackMoveMode && unitIds.length > 0 && this.world.map.inBounds(tx, ty)) {
      this.issue({ type: 'attackMove', faction: this.player, unitIds, tx, ty, queue });
      // Shift keeps attack-move armed for the next waypoint.
      this.attackMoveMode = queue;
      this.sfx.play('order');
      this.renderer.addMarker(tx + 0.5, ty + 0.5, now);
      this.speak(this.world.getUnit(unitIds[0]!), 'attack', now);
      this.hud.hideToast();
      return;
    }

    const visibleHitUnit = hitUnit && this.world.isUnitVisibleTo(this.player, hitUnit) ? hitUnit : undefined;
    if (visibleHitUnit && visibleHitUnit.faction !== this.player) {
      if (unitIds.length === 0) {
        this.speak(visibleHitUnit, 'select', now);
        return;
      }
      const selected = this.selected();
      const priestIds = selected.filter((u) => u.kind === 'preot').map((u) => u.id);
      const fighterIds = selected.filter((u) => u.kind !== 'preot').map((u) => u.id);
      if (fighterIds.length > 0) {
        this.issue({ type: 'attack', faction: this.player, unitIds: fighterIds, targetId: visibleHitUnit.id });
      }
      if (priestIds.length > 0) {
        this.issue({ type: 'convert', faction: this.player, unitIds: priestIds, targetId: visibleHitUnit.id });
      }
      this.sfx.play('order');
      if (fighterIds.length > 0) {
        this.speakAttack(this.world.getUnit(fighterIds[0]!), visibleHitUnit.faction, now);
      } else if (priestIds.length > 0) {
        this.speak(this.world.getUnit(priestIds[0]!), 'attack', now);
      }
      this.hud.hideToast();
      return;
    }
    if (visibleHitUnit) {
      this.sfx.play('select');
      this.speak(visibleHitUnit, 'select', now);
      const tappedAgain = this.selectedUnits.size === 1 && this.selectedUnits.has(visibleHitUnit.id);
      this.selectedUnits.clear();
      this.selectedBuilding = null;
      if (tappedAgain) {
        for (const u of this.world.units) {
          if (u.faction === this.player && u.kind === visibleHitUnit.kind) this.selectedUnits.add(u.id);
        }
      } else {
        this.selectedUnits.add(visibleHitUnit.id);
      }
      return;
    }

    // Prefer visual silhouette building hit (e.g. tapping a Curte or Turn roof), else ground footprint lookup
    const rawGroundBuilding = this.world.map.inBounds(tx, ty) ? this.world.buildingAt(tx, ty) : undefined;
    const hiddenGroundBuilding =
      rawGroundBuilding !== undefined && !this.world.isBuildingVisibleTo(this.player, rawGroundBuilding);
    const groundBuilding = hiddenGroundBuilding ? undefined : rawGroundBuilding;
    const visibleHitBuilding =
      hitBuilding && this.world.isBuildingVisibleTo(this.player, hitBuilding) ? hitBuilding : undefined;
    const building = groundBuilding ?? visibleHitBuilding;
    const targetTx = building ? building.tx : tx;
    const targetTy = building ? building.ty : ty;

    if (unitIds.length === 0) {
      if (building) this.sfx.play('select');
      this.selectedBuilding = building ? building.id : null;
      return;
    }

    if (!this.world.map.inBounds(targetTx, targetTy)) return;
    if (!building && (queue || hiddenGroundBuilding || this.world.fogState(this.player, tx, ty) === 0)) {
      // Shift-click on open ground queues a waypoint; plain clicks into unexplored fog just walk there.
      this.issue({ type: 'move', faction: this.player, unitIds, tx, ty, queue });
      this.sfx.play('order');
      this.renderer.addMarker(tx + 0.5, ty + 0.5, now);
      this.speak(this.world.getUnit(unitIds[0]!), 'move', now);
      this.hud.hideToast();
      return;
    }
    if (building && building.faction !== this.player) {
      const selected = this.selected();
      const priests = selected.filter((u) => u.kind === 'preot');
      const others = selected.filter((u) => u.kind !== 'preot');
      if (others.length > 0) {
        this.issue({
          type: 'attack',
          faction: this.player,
          unitIds: others.map((u) => u.id),
          targetId: building.id,
        });
      }
      let escort: { tx: number; ty: number } | null = null;
      if (priests.length > 0) {
        escort = this.escortTileForEnemyBuilding(building, priests);
        if (escort) {
          this.issue({
            type: 'move',
            faction: this.player,
            unitIds: priests.map((u) => u.id),
            tx: escort.tx,
            ty: escort.ty,
          });
        }
      }
      this.sfx.play('order');
      if (others.length > 0) {
        this.renderer.addMarker(targetTx + 0.5, targetTy + 0.5, now);
        this.speakAttack(others[0], building.faction, now);
      } else if (escort) {
        this.renderer.addMarker(escort.tx + 0.5, escort.ty + 0.5, now);
        this.speak(priests[0], 'move', now);
      } else {
        this.renderer.addMarker(targetTx + 0.5, targetTy + 0.5, now);
        this.speak(priests[0], 'move', now);
      }
      this.hud.hideToast();
      return;
    }
    const kind = this.world.describeTarget(this.player, targetTx, targetTy);
    const hasPeasantSelected = this.selected().some((u) => u.kind === 'taran');
    if (building && building.kind !== 'pod' && (kind === 'move' || (kind === 'garrison' && !hasPeasantSelected))) {
      this.sfx.play('select');
      this.selectedUnits.clear();
      this.selectedBuilding = building.id;
      return;
    }
    this.issue({ type: 'act', faction: this.player, unitIds, tx: targetTx, ty: targetTy });
    this.sfx.play('order');
    this.renderer.addMarker(targetTx + 0.5, targetTy + 0.5, now);
    if (kind === 'attack' && building) this.speakAttack(this.world.getUnit(unitIds[0]!), building.faction, now);
    else this.speak(this.world.getUnit(unitIds[0]!), kind === 'garrison' ? 'move' : kind, now);
    this.hud.hideToast();
  }

  private escortTileForEnemyBuilding(
    building: Building,
    priests: readonly Unit[],
  ): { tx: number; ty: number } | null {
    const size = BUILDINGS[building.kind].size;
    const bx = building.tx + size / 2;
    const by = building.ty + size / 2;
    let px = 0;
    let py = 0;
    for (const u of priests) {
      px += u.x / SUB;
      py += u.y / SUB;
    }
    px /= priests.length;
    py /= priests.length;
    const dx = px - bx;
    const dy = py - by;
    const dist = Math.hypot(dx, dy);
    const ux = dist > 0.01 ? dx / dist : 0;
    const uy = dist > 0.01 ? dy / dist : 1;
    const standOff = 4 + size / 2;
    const rawX = Math.max(0, Math.min(this.world.map.width - 1, Math.round(bx + ux * standOff)));
    const rawY = Math.max(0, Math.min(this.world.map.height - 1, Math.round(by + uy * standOff)));
    const spot = nearestPassable(this.world.map, rawX, rawY);
    if (spot === -1) return null;
    const tx = spot % this.world.map.width;
    const ty = (spot - tx) / this.world.map.width;
    return { tx, ty };
  }

  private wallLineTiles(placing: Placement): Array<{ tx: number; ty: number }> {
    if (placing.startTx === undefined || placing.startTy === undefined) {
      return [{ tx: placing.tx, ty: placing.ty }];
    }
    const tiles: Array<{ tx: number; ty: number }> = [];
    let x = placing.startTx;
    let y = placing.startTy;
    const dx = Math.sign(placing.tx - x);
    const dy = Math.sign(placing.ty - y);
    while (tiles.length < 32) {
      tiles.push({ tx: x, ty: y });
      if (x === placing.tx && y === placing.ty) break;
      if (Math.abs(placing.tx - x) >= Math.abs(placing.ty - y)) x += dx;
      else y += dy;
    }
    return tiles;
  }

  private handleAction(id: string): void {
    const player = this.player;
    const building = this.selectedBuilding;
    const now = performance.now();
    if (id === 'restart') {
      clearSave();
      location.reload();
    } else if (id === 'select:fighters') {
      this.selectedUnits.clear();
      this.selectedBuilding = null;
      this.closeRadial();
      for (const u of this.world.units) {
        if (u.faction === player && isFighter(u.kind)) this.selectedUnits.add(u.id);
      }
      this.sfx.play('select');
    } else if (id === 'filter:taran' || id === 'filter:fighters') {
      const wantPeasant = id === 'filter:taran';
      for (const uid of [...this.selectedUnits]) {
        const u = this.world.getUnit(uid);
        if (!u || (u.kind === 'taran') !== wantPeasant) this.selectedUnits.delete(uid);
      }
      if (!wantPeasant) this.closeRadial();
      this.sfx.play('select');
    } else if (id === 'menu:build') {
      if (!this.paused && !this.lost && this.world.winner === null) {
        this.toggleRadial();
        this.sfx.play('select');
      }
    } else if (id === 'place:line' && this.placing) {
      this.placing.startTx = this.placing.tx;
      this.placing.startTy = this.placing.ty;
      this.hud.toast('Atinge capătul șirului pe hartă, apoi „Construiește șirul”.', now);
    } else if (id === 'place:ok') {
      this.confirmPlacing();
    } else if (id === 'place:cancel') {
      this.placing = null;
      this.hud.hideToast();
    } else if (id === 'mode:attackMove') {
      this.closeRadial();
      this.attackMoveMode = !this.attackMoveMode;
      this.rallyMode = false;
      if (this.attackMoveMode) this.hud.toast('Atinge pe hartă unde să mărșăluiască și să atace.', now);
      else this.hud.hideToast();
    } else if (id === 'mode:rally') {
      this.closeRadial();
      this.rallyMode = !this.rallyMode;
      this.attackMoveMode = false;
      if (this.rallyMode) this.hud.toast('Atinge pe hartă locul de adunare.', now);
      else this.hud.hideToast();
    } else if (id === 'garrison:nearest') {
      const peasants = this.selected().filter((u) => u.kind === 'taran');
      if (peasants.length > 0) {
        this.closeRadial();
        this.issue({ type: 'garrison', faction: player, unitIds: peasants.map((u) => u.id) });
        this.sfx.play('order');
        this.speak(peasants[0], 'move', now);
      }
    } else if (id === 'garrison:bell' && building !== null) {
      this.ringTownBell(building);
    } else if (id === 'ungarrison' && building !== null) {
      this.issue({ type: 'ungarrison', faction: player, buildingId: building });
    } else if (id === 'queue:cancel' && building !== null) {
      this.issue({ type: 'cancelQueue', faction: player, buildingId: building });
    } else if (id.startsWith('research:') && building !== null) {
      const techId = id.slice('research:'.length) as TechId;
      const def = TECHS[techId];
      let targetFaction: FactionId | undefined;
      if (def?.isDebuff) {
        const enemies = this.world.alive().filter((f) => f !== player);
        targetFaction = enemies.find((f) => f === FACTIONS[player].rival) ?? enemies[0];
      }
      this.issue({ type: 'research', faction: player, buildingId: building, techId, targetFaction });
    } else if (id.startsWith('train:') && building !== null) {
      const kind = id.slice('train:'.length) as UnitKind;
      const b = this.world.getBuilding(building);
      if (b && this.world.trainable(b).includes(kind)) {
        this.issue({ type: 'train', faction: player, buildingId: building, kind });
      }
    } else if (id === 'advance') {
      this.issue({ type: 'advance', faction: player });
    } else if (id === 'bribe' && building !== null) {
      this.issue({ type: 'bribe', faction: player, buildingId: building });
    } else if (id === 'blessing' && building !== null) {
      this.issue({ type: 'blessing', faction: player, buildingId: building });
    } else if (id === 'vedenie' && building !== null) {
      this.issue({ type: 'vedenie', faction: player, buildingId: building });
      this.closeRadial();
      this.sfx.play('select');
    } else if (id === 'ability') {
      this.useAbility();
    } else if (id === 'deselect') {
      this.selectedUnits.clear();
      this.closeRadial();
      this.attackMoveMode = false;
      this.routeMode = false;
    } else if (id === 'mode:route') {
      this.closeRadial();
      this.routeMode = !this.routeMode;
      this.rallyMode = false;
      if (this.routeMode) this.hud.toast('Atinge pe hartă punctele traseului, pe rând.', now);
      else this.hud.hideToast();
    }
  }

  private answerHaraci(pay: boolean): void {
    const owed = this.world.haraci[this.player];
    if (owed.due <= 0) return;
    this.issue({ type: 'haraci', faction: this.player, pay });
    this.hud.hideToast();
    if (!pay) {
      const text = 'Muie Baiazid!';
      this.sfx.voice({ faction: this.player, kind: 'haraciRefuse', text });
      const court = this.world.courtOf(this.player);
      if (court) this.hud.say(`b${court.id}`, text, performance.now());
    }
  }

  private useAbility(): void {
    const player = this.player;
    const now = performance.now();
    const ability = FACTIONS[player].ability.id;
    if (ability !== 'taunt') {
      this.issue({ type: 'ability', faction: player });
      if (ability === 'palinca') {
        this.hud.toast('Stau cu toții la o pălincă. După aia merge treaba mai bine.', now, 4000);
      }
      return;
    }
    const soldiers = this.world.units.filter((u) => u.faction === player && u.kind !== 'taran');
    const foes = this.world.units.filter((u) => u.faction !== player);
    const trouble = (u: Unit): number =>
      foes.reduce((best, f) => Math.min(best, Math.hypot(f.x - u.x, f.y - u.y)), Infinity);
    const taunter =
      soldiers.find((u) => this.selectedUnits.has(u.id)) ??
      soldiers.sort((a, b) => trouble(a) - trouble(b) || a.id - b.id)[0];
    if (taunter) this.issue({ type: 'ability', faction: player, unitId: taunter.id });
  }

  private placingName(kind: BuildingKind): string {
    const era = this.world.era[this.player];
    if (kind === 'biserica') return churchNameForEra(this.player, era);
    if (isMonumentKind(kind)) return monumentDisplayName(this.player, kind, false);
    return eraBuildingName(kind, era) ?? BUILDINGS[kind].name;
  }

  private startPlacing(kind: BuildingKind): void {
    this.closeRadial();
    if (!this.world.canBuild(this.player, kind)) return;
    const size = BUILDINGS[kind].size;
    const cam = this.renderer.controls.centerTile;
    const cx = Math.floor(cam.tx) - (size >> 1);
    const cy = Math.floor(cam.ty) - (size >> 1);
    const map = this.world.map;
    const spot = nearestTile(map, cx, cy, (_i, x, y) => this.world.canPlace(kind, x, y, this.player), 12);
    const sx = spot === -1 ? cx : spot % map.width;
    this.placing = { kind, tx: sx, ty: spot === -1 ? cy : (spot - sx) / map.width };
    this.hud.toast(`${this.placingName(kind)}: atinge harta unde s-o punem, apoi „Construiește aici”.`, performance.now());
  }

  private confirmPlacing(): void {
    const placing = this.placing;
    if (!placing) return;
    const { accepted: tiles } = this.validateLineTiles(placing);
    if (tiles.length === 0) return;
    const builders = this.selected().filter((u) => u.kind === 'taran');
    if (tiles.length > 1 && isLineBuildable(placing.kind)) {
      this.issue({
        type: 'buildLine',
        faction: this.player,
        unitIds: builders.map((u) => u.id),
        kind: placing.kind,
        tiles: tiles.map((pt) => [pt.tx, pt.ty] as const),
      });
    } else {
      const first = tiles[0]!;
      this.issue({
        type: 'build',
        faction: this.player,
        unitIds: builders.map((u) => u.id),
        kind: placing.kind,
        tx: first.tx,
        ty: first.ty,
      });
    }
    this.speak(builders[0], 'build', performance.now());
    this.placing = null;
    this.hud.hideToast();
  }

  private handleGarrisonShortcut(): void {
    if (this.world.winner !== null || this.lost) return;
    const peasants = this.selected().filter((u) => u.kind === 'taran');
    if (peasants.length > 0) {
      this.handleAction('garrison:nearest');
      return;
    }
    if (this.selectedBuilding !== null) {
      const b = this.world.getBuilding(this.selectedBuilding);
      if (b && b.faction === this.player && this.world.garrisonCap(b) > 0) {
        if (this.world.garrisonCount(b) > 0) this.handleAction('ungarrison');
        else this.handleAction('garrison:bell');
      }
    }
  }

  private ringTownBell(buildingId: number): void {
    const b = this.world.getBuilding(buildingId);
    if (!b || !this.world.canGarrison(this.player, b)) return;
    const room = this.world.garrisonCap(b) - this.world.garrisonCount(b);
    if (room <= 0) return;
    const size = BUILDINGS[b.kind].size;
    const cx = (b.tx + size / 2) * SUB;
    const cy = (b.ty + size / 2) * SUB;
    const peasants = this.world.units
      .filter((u) => u.faction === this.player && u.kind === 'taran')
      .sort((a, c) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(c.x - cx, c.y - cy) || a.id - c.id)
      .slice(0, room);
    if (peasants.length === 0) return;
    this.issue({
      type: 'garrison',
      faction: this.player,
      unitIds: peasants.map((u) => u.id),
      buildingId: b.id,
    });
    this.sfx.play('order');
  }

  // --- HUD refresh -------------------------------------------------------------

  private refreshHud(time: number): void {
    const world = this.world;
    const player = this.player;
    for (const uid of this.selectedUnits) {
      const u = world.getUnit(uid);
      if (!u || u.faction !== player) this.selectedUnits.delete(uid);
    }
    if (this.selectedBuilding !== null) {
      const sb = world.getBuilding(this.selectedBuilding);
      if (!sb || !world.isBuildingVisibleTo(player, sb)) this.selectedBuilding = null;
    }
    const stock = world.stock[player];
    const selectedPeasants = this.selected().filter((u) => u.kind === 'taran');
    if (
      this.radialOpen &&
      (selectedPeasants.length === 0 || this.paused || this.lost || world.winner !== null || this.placing !== null)
    ) {
      this.closeRadial();
    }
    const idleCount = world.units.filter(
      (u) => u.faction === player && u.kind === 'taran' && u.order.type === 'idle',
    ).length;
    this.hud.setIdleCount(idleCount);
    const cam = this.renderer.controls.centerTile;
    const region = world.map.regionAt(Math.floor(cam.tx), Math.floor(cam.ty));
    const eraIndex = world.era[player];
    const era = ERAS[eraIndex]!;
    const factionName = FACTIONS[player].name;
    this.hud.setTitle(
      `${factionName} · ${era.name}, ${era.year}${this.nickname && this.nickname !== factionName ? ` · ${this.nickname}` : ''}`,
    );
    this.hud.setRegion(`Regiune: ${REGION_NAMES[region]}`);
    const showFaith = eraIndex >= 1 || stock.credinta > 0;
    const showFier = eraIndex >= 1 || stock.fier > 0;
    const showTabla = eraIndex >= 2 || stock.tabla > 0;
    this.hud.setStock(
      `🪵 ${stock.lemn} · 🫐 ${stock.prune} ${FACTIONS[player].foodName}` +
        (this.drinks ? ` · 🍺 ${stock.palinca}` : '') +
        (showFaith ? ` · 🙏 ${stock.credinta}` : '') +
        (showFier ? ` · ⛏ ${stock.fier}` : '') +
        (showTabla ? ` · 🔩 ${stock.tabla}` : '') +
        ` · 🧑‍🌾 ${world.unitCount(player, 'taran')} / ⚔️ ${world.fighterCount(player)} (${world.unitCap(player)})`,
    );
    const owed = world.haraci[player];
    this.hud.setHaraci(
      owed.due > 0 && world.winner === null && !this.lost
        ? {
            amount: owed.amount,
            food: this.food,
            secondsLeft: Math.ceil(owed.due / TICK_RATE),
            canPay: stock.prune >= owed.amount,
          }
        : null,
    );
    if (this.campaign) {
      this.hud.setObjectiveLines(this.campaignObjectiveLines());
    } else {
      this.hud.setObjective(this.objectiveText(time));
    }
    this.hud.setSelection(this.selectionText());
    this.hud.setActions(this.actionButtons());
    this.hud.setRadial(this.radialMenuState());
    if (this.showPerf) {
      const p = this.lastPerf;
      this.hud.setDebug(
        `${p.fps.toFixed(0)} fps (${p.avgFrameMs.toFixed(1)}ms) · ${world.units.length}u · ${p.drawOps} ops · tick ${world.tick}`,
      );
    } else {
      this.hud.setDebug(`tick ${world.tick} · ${world.checksum().toString(16)}`);
    }
    const alpha = this.accumulator / TICK_MS;
    this.hud.update(time, (key) => this.bubbleAnchor(key, alpha), this.radialAnchor(selectedPeasants, alpha));
  }

  private radialMenuState(): RadialMenuState {
    if (!this.radialOpen) {
      return {
        open: false,
        activeCategory: null,
        categories: [],
        items: [],
      };
    }
    const player = this.player;
    const eraIndex = this.world.era[player];
    const factionDef = FACTIONS[player];
    const categories = visibleBuildCategories(player, eraIndex, this.drinks);
    if (this.radialCategory !== null && !categories.some((c) => c.id === this.radialCategory)) {
      this.radialCategory = null;
    }
    const items: RadialBuildingItem[] =
      this.radialCategory === null
        ? []
        : buildingsInCategory(this.radialCategory, player, eraIndex, this.drinks).map((entry) => {
            const def = BUILDINGS[entry.kind];
            const isChurch = entry.kind === 'biserica';
            const isMonument = isMonumentKind(entry.kind);
            const mProfile = isMonument ? monumentProfile(player, entry.kind) : undefined;
            const existing = isMonument
              ? this.world.buildings.find((b) => b.faction === player && b.kind === entry.kind && b.hp > 0)
              : undefined;
            const name = isChurch
              ? churchNameForEra(player, entry.locked ? entry.unlockEra : eraIndex)
              : isMonument
                ? monumentDisplayName(player, entry.kind, existing?.done ?? false) || def.name
                : eraBuildingName(entry.kind, entry.locked ? entry.unlockEra : eraIndex) ?? def.name;
            const costLabel = existing
              ? existing.done
                ? 'Construit'
                : 'Șantier'
              : entry.locked
                ? `Ep.${entry.unlockEra}`
                : formatRadialCost(
                    this.world.buildingCost(player, entry.kind),
                    this.world.buildingFoodCost(player, entry.kind),
                    this.world.buildingFierCost(player, entry.kind),
                    this.world.buildingTablaCost(player, entry.kind),
                  );
            const description = isChurch
              ? withJoke(CHURCHES[player].description, CHURCHES[player].joke)
              : mProfile
                ? withJoke(mProfile.description, mProfile.joke)
                : def.description;
            const locked = !existing && entry.locked;
            return {
              kind: entry.kind,
              name,
              costLabel,
              description,
              thumbnailUrl: getBuildingThumbnailUrl(
                entry.kind,
                factionDef,
                Math.max(eraIndex, entry.unlockEra),
              ),
              enabled: existing ? true : !locked && this.world.canAfford(player, entry.kind),
              locked,
              eraLabel: locked ? ERAS[entry.unlockEra]?.name : undefined,
              built: Boolean(existing),
              builtBuildingId: existing?.id,
            };
          });
    return {
      open: true,
      activeCategory: this.radialCategory,
      categories,
      items,
    };
  }

  private radialAnchor(selectedPeasants: readonly Unit[], alpha: number): { x: number; y: number } | null {
    if (!this.radialOpen || selectedPeasants.length === 0) return null;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (const u of selectedPeasants) {
      const pos = this.renderer.unitToScreen(u, alpha);
      if (
        pos.x >= -OFF_SCREEN_MARGIN &&
        pos.x <= vw + OFF_SCREEN_MARGIN &&
        pos.y >= -OFF_SCREEN_MARGIN &&
        pos.y <= vh + OFF_SCREEN_MARGIN
      ) {
        sumX += pos.x;
        sumY += pos.y;
        count++;
      }
    }
    return count > 0 ? { x: sumX / count, y: sumY / count } : null;
  }

  private campaignObjectiveLines(): HudObjectiveLine[] {
    const campaign = this.campaign;
    if (!campaign) return [];
    const world = this.world;
    const player = this.player;
    const status = campaign.getStatus(world);
    const lines: HudObjectiveLine[] = [];

    const metaParts: string[] = [];
    const vedenieTicks = world.vedenieTicks[player];
    if (vedenieTicks > 0) {
      metaParts.push(`👁️ Vedenie: ${Math.ceil(vedenieTicks / TICK_RATE)}s`);
    }
    const faithRunners = PLAYABLE_FACTION_IDS.filter((f) => world.faithCountdown[f] > 0).sort(
      (a, b) => world.faithCountdown[a] - world.faithCountdown[b],
    );
    for (const f of faithRunners) {
      const sec = Math.ceil(world.faithCountdown[f] / TICK_RATE);
      metaParts.push(f === player ? `🙏 Slujba ta: ${sec}s` : `🙏 ${FACTIONS[f].name}: ${sec}s`);
    }
    const owed = world.haraci[player];
    if (owed.due > 0 && status.outcome === 'playing') {
      metaParts.push(`Haraci: ${owed.amount} ${this.food} (${Math.ceil(owed.due / TICK_RATE)}s)`);
    }
    if (status.nextWaveTicks !== null && status.outcome === 'playing') {
      metaParts.push(`⚔️ Următorul val: ${Math.ceil(status.nextWaveTicks / TICK_RATE)}s`);
    }
    if (metaParts.length > 0) {
      lines.push({ kind: 'meta', text: metaParts.join(' · ') });
    }

    for (const item of status.primary) {
      const prog = item.progressText ? ` (${item.progressText})` : '';
      lines.push({
        kind: 'primary',
        done: item.done,
        text: `${item.done ? '☑' : '☐'} ${item.label}${prog}`,
      });
    }

    const bonusIcon = status.bonus.done ? '★' : status.bonus.failed ? '✕' : '☆';
    const bonusProg = status.bonus.progressText ? ` (${status.bonus.progressText})` : '';
    lines.push({
      kind: 'bonus',
      done: status.bonus.done,
      text: `${bonusIcon} ${status.bonus.label}${bonusProg}`,
    });

    return lines;
  }

  private objectiveText(time: number): string {
    const world = this.world;
    if (world.winner === this.player) {
      return world.winReason === 'faith' ? 'Ai câștigat prin Credință!' : 'Ai câștigat.';
    }
    if (this.lost || world.winner !== null) {
      return world.winReason === 'faith' && world.winner
        ? `${FACTIONS[world.winner].name} a câștigat prin Credință.`
        : 'Ai pierdut.';
    }
    if (this.peaceful && !this.faithGoalReached && world.stock[this.player].credinta >= FAITH_VICTORY_GOAL) {
      this.faithGoalReached = true;
      this.hud.toast('500 Credință! Ai ridicat un adevărat pelerinaj!', time, 9000);
    }
    const vedenieTicks = world.vedenieTicks[this.player];
    const vedenieBanner = vedenieTicks > 0 ? `👁️ Vedenie: ${Math.ceil(vedenieTicks / TICK_RATE)}s` : '';
    const withVedenie = (text: string): string => (vedenieBanner ? `${vedenieBanner} · ${text}` : text);
    const faithRunners = PLAYABLE_FACTION_IDS.filter((f) => world.faithCountdown[f] > 0).sort(
      (a, b) => world.faithCountdown[a] - world.faithCountdown[b],
    );
    if (faithRunners.length > 0) {
      return withVedenie(
        faithRunners
          .map((f) => {
            const sec = Math.ceil(world.faithCountdown[f] / TICK_RATE);
            return f === this.player
              ? `🙏 Slujba ta împlinește minunea în ${sec} s! Apără bisericile!`
              : `🙏 ${FACTIONS[f].name} — Victorie prin Credință în ${sec} s! Dărâmă bisericile!`;
          })
          .join(' · '),
      );
    }
    const owed = world.haraci[this.player];
    if (owed.due > 0) {
      return withVedenie(`Haraci: ${owed.amount} ${this.food}, în ${Math.ceil(owed.due / TICK_RATE)} s. Altfel vin ienicerii.`);
    }
    if (this.peaceful) {
      const hasMall = world.buildings.some((b) => b.faction === this.player && b.kind === 'mall' && b.done);
      if (hasMall && !this.goalReached) {
        this.goalReached = true;
        const line =
          this.player === 'ardeal'
            ? 'No, amu’ avem și mall. O ținut patru sute de ani, da’ nu ne-am grăbit.'
            : 'Avem mall, wăi! De la Ștefan încoace n-o fost așa ceva.';
        this.hud.toast(line, time, 10000);
      }
      return withVedenie(
        hasMall ? 'Țel atins: ai ajuns în prezent și ai mall.' : 'Țel: ajungi în Prezent și faci un mall.',
      );
    }
    const courts = world
      .alive()
      .map((f) => `${f === this.player ? `${this.nickname} (a ta)` : FACTIONS[f].name} ${world.courtOf(f)?.hp ?? 0}`)
      .join(' · ');
    return withVedenie(`Țel: rămâi ultimul cu curtea în picioare. Curți: ${courts}`);
  }

  private bubbleAnchor(key: string, alpha: number): { x: number; y: number } | undefined {
    if (key.startsWith('p')) {
      const [tx, ty] = key.slice(1).split(',').map(Number);
      return this.renderer.tileToScreen(tx ?? 0, ty ?? 0, 1.0);
    }
    const id = Number(key.slice(1));
    if (key.startsWith('u')) {
      const unit = this.world.getUnit(id);
      if (!unit || !this.world.isUnitVisibleTo(this.player, unit)) return undefined;
      return this.renderer.unitToScreen(unit, alpha);
    }
    const building = this.world.getBuilding(id);
    if (!building || !this.world.isBuildingVisibleTo(this.player, building)) return undefined;
    const size = BUILDINGS[building.kind].size;
    return this.renderer.tileToScreen(building.tx + size / 2, building.ty + size / 2, 1.8);
  }

  private selected(): Unit[] {
    return this.world.units.filter((u) => this.selectedUnits.has(u.id));
  }

  private buildingName(building: Building): string {
    const era = this.world.era[building.faction];
    if (building.kind === 'biserica') {
      const name = churchNameForEra(building.faction, era);
      if (building.faction === 'tara' && era >= 4 && building.done) {
        return `${name} (99% gata)`;
      }
      return name;
    }
    if (isMonumentKind(building.kind)) {
      return monumentDisplayName(building.faction, building.kind, building.done) || BUILDINGS[building.kind].name;
    }
    if (building.kind === 'curte') return COURT_NAMES[era] ?? BUILDINGS.curte.name;
    return eraBuildingName(building.kind, era) ?? BUILDINGS[building.kind].name;
  }

  private selectionText(): string {
    const world = this.world;
    if (this.placing) {
      const name = this.placingName(this.placing.kind);
      const { tiles, accepted } = this.validateLineTiles(this.placing);
      if (accepted.length > 0) {
        if (
          this.placing.kind === 'mina' &&
          world.isFootprintNearMountain(accepted[0]!.tx, accepted[0]!.ty, BUILDINGS.mina.size)
        ) {
          return `${name}: aici se poate (+50% lângă munte!).`;
        }
        return `${name}: aici se poate.`;
      }
      if (tiles.some((t) => t.unexplored)) return `${name}: loc necercetat — trimite o iscoadă întâi.`;
      return `${name}: aici nu se poate, atinge alt loc.`;
    }
    const units = this.selected();
    if (units.length === 1) {
      const unit = units[0]!;
      return `${unitDisplayName(unit.faction, unit.kind, world.era[unit.faction])} — viață ${unit.hp}/${unit.maxHp}`;
    }
    if (units.length > 1) {
      const counts = new Map<string, number>();
      for (const u of units) {
        const name = unitDisplayName(u.faction, u.kind, world.era[u.faction]);
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      const entries = [...counts.entries()];
      if (entries.length <= 3) {
        const parts = entries.map(([name, n]) => `${n}× ${name}`);
        return `${parts.join(', ')} aleși`;
      }
      entries.sort((a, b) => b[1] - a[1]);
      const shown = entries.slice(0, 2);
      const rest = entries.slice(2).reduce((sum, [, n]) => sum + n, 0);
      const parts = shown.map(([name, n]) => `${n}× ${name}`);
      return `${parts.join(', ')}, +${rest} alții (${units.length} aleși)`;
    }
    const building = this.selectedBuilding === null ? undefined : world.getBuilding(this.selectedBuilding);
    if (!building) return 'Nimic ales';
    const whose = building.faction === this.player ? '' : ` (${FACTIONS[building.faction].name})`;
    const cap = world.garrisonCap(building);
    const inside = world.garrisonCount(building);
    const shelterInfo =
      cap > 0 && (inside > 0 || building.kind === 'turn' || building.kind === 'biserica' || isMonumentKind(building.kind))
        ? ` · adăpost ${inside}/${cap}`
        : '';
    const title = `${this.buildingName(building)}${whose} — ${building.hp}/${building.maxHp}${shelterInfo}`;
    if (building.faction !== this.player) return title;
    if (!building.done) return `${title} — se face`;
    if (building.advanceLeft > 0) {
      return `${title} — se schimbă vremurile (${Math.ceil(building.advanceLeft / TICK_RATE)} s)`;
    }
    if (building.researching && (building.researchLeft ?? 0) > 0) {
      return `${title} — cercetează ${TECHS[building.researching].name} (${Math.ceil((building.researchLeft ?? 0) / TICK_RATE)} s)`;
    }
    if (building.queue.length > 0) return `${title} — ${building.queue.length} la rând`;
    if (building.kind === 'livada') {
      return `${title} — ${world.orchardWorkers(building.id)}/${ORCHARD_CAPACITY} la cules`;
    }
    if (building.kind === 'cazan') {
      return building.distillLeft > 0 ? `${title} — fierbe` : `${title} — stă: îi trebuie 5 prune și un lemn`;
    }
    if (building.kind === 'mina') {
      if (world.debuffs[this.player].panaCurent > 0) return `${title} — pană de curent!`;
      if (world.isBuildingNearMountain(building)) return `${title} — lângă munte (+50% fier)`;
      return `${title} — fier vechi din curte`;
    }
    if (building.kind === 'uzina') {
      if (world.debuffs[this.player].panaCurent > 0) return `${title} — pană de curent!`;
      const tabla = world.stock[this.player].tabla;
      if (building.distillLeft > 0) return `${title} — topește tablă (${tabla}/${MAX_TABLA})`;
      if (tabla >= MAX_TABLA) return `${title} — stoc plin (${MAX_TABLA}/${MAX_TABLA} tablă)`;
      return `${title} — stă: îi trebuie 3 fier și 2 lemn (${tabla}/${MAX_TABLA} tablă)`;
    }
    if (building.kind === 'curte' && world.era[this.player] >= LAST_ERA) return `${title} — țăranii se fac la mall`;
    return title;
  }

  private actionButtons(): ActionButton[] {
    const world = this.world;
    const player = this.player;
    if (world.winner !== null || this.lost) {
      if (this.campaign) return [];
      return [{ id: 'restart', label: 'Joacă din nou', enabled: true, primary: true }];
    }
    if (this.placing) {
      const lineBuildable = isLineBuildable(this.placing.kind);
      const lineStarted = this.placing.startTx !== undefined && this.placing.startTy !== undefined;
      const { accepted } = this.validateLineTiles(this.placing);
      const anyOk = accepted.length > 0;
      const buttons: ActionButton[] = [
        {
          id: 'place:ok',
          label: lineStarted ? `Construiește șirul (${accepted.length})` : 'Construiește aici',
          enabled: anyOk,
          primary: true,
        },
      ];
      if (lineBuildable && !lineStarted) {
        buttons.push({ id: 'place:line', label: 'Trage șir de aici', enabled: anyOk });
      }
      buttons.push({ id: 'place:cancel', label: 'Renunță', enabled: true });
      return buttons;
    }
    const units = this.selected();
    const peasantsSelected = units.filter((u) => u.kind === 'taran').length;
    const fightersSelected = units.length - peasantsSelected;
    const hasPeasant = peasantsSelected > 0;

    const buttons: ActionButton[] = [];
    if (hasPeasant) {
      buttons.push({ id: 'menu:build', label: 'Construiește…', enabled: true, primary: true });
      const hasShelter = world.buildings.some((b) => world.canGarrison(player, b));
      buttons.push({
        id: 'garrison:nearest',
        label: 'La adăpost!',
        detail: CHURCHES[player].garrisonCap > 0 ? 'Turn / Curte / Biserică' : 'Turn / Curte',
        enabled: hasShelter,
      });
    }
    if (fightersSelected > 0) {
      buttons.push({
        id: 'mode:attackMove',
        label: this.attackMoveMode ? 'Atacă în drum (atinge harta)' : 'Atacă în drum',
        enabled: true,
        primary: this.attackMoveMode,
      });
    }

    const building = this.selectedBuilding === null ? undefined : world.getBuilding(this.selectedBuilding);
    if (building && building.faction === player) {
      const cap = world.garrisonCap(building);
      const inside = world.garrisonCount(building);
      if (building.done && cap > 0) {
        const freePeasants = world.units.some((u) => u.faction === player && u.kind === 'taran');
        if (inside < cap && freePeasants) {
          buttons.push({
            id: 'garrison:bell',
            label: 'Cheamă la adăpost',
            detail: `${inside}/${cap} înăuntru`,
            enabled: true,
          });
        }
        if (inside > 0) {
          buttons.push({
            id: 'ungarrison',
            label: 'Ieșiți din adăpost',
            detail: `${inside} ${inside === 1 ? 'țăran' : 'țărani'}`,
            enabled: true,
            primary: true,
          });
        }
      }
      const playerEra = world.era[player];
      for (const kind of world.trainable(building)) {
        const cost = world.unitCost(player, kind);
        const batch = world.unitBatchSize(player, kind);
        const parts = [`${cost.prune} ${this.food}`];
        if (cost.lemn > 0) parts.push(`${cost.lemn} lemn`);
        if (cost.credinta > 0) parts.push(`${cost.credinta} 🙏`);
        if (cost.fier > 0) parts.push(`${cost.fier} fier`);
        if (cost.tabla > 0) parts.push(`${cost.tabla} tablă`);
        buttons.push({
          id: `train:${kind}`,
          label: `${batch > 1 ? `${batch}× ` : ''}${unitDisplayName(player, kind, playerEra)} nou`,
          detail: parts.join(', '),
          enabled: world.canTrain(player, building, kind),
        });
      }
      if (building.kind === 'asediu' && building.done && playerEra < 2) {
        buttons.push({
          id: 'train:tun',
          label: 'Tun',
          detail: 'Ep. 2 (România Mare)',
          enabled: false,
        });
      }
      if (building.kind === 'biserica' && building.done) {
        const cd = world.blessingCooldown[player];
        buttons.push({
          id: 'blessing',
          label: 'Slujbă de protecție',
          detail: cd > 0 ? `${Math.ceil(cd / TICK_RATE)}s` : `${BLESSING_COST} 🙏`,
          enabled: world.canBless(player, building),
        });
        const vCd = world.vedenieCooldown[player];
        buttons.push({
          id: 'vedenie',
          label: 'Vedenie',
          detail: vCd > 0 ? `Aștepți ${Math.ceil(vCd / TICK_RATE)}s` : `${VEDENIE_COST} Credință · 15s`,
          enabled: world.canVedenie(player, building),
        });
      }
      if (building.done && BUILDINGS[building.kind].trains.length > 0) {
        buttons.push({
          id: 'mode:rally',
          label: this.rallyMode ? 'Alege adunarea…' : 'Punct de adunare',
          detail: building.rally ? `${building.rally.tx},${building.rally.ty}` : undefined,
          enabled: true,
          primary: this.rallyMode,
        });
      }
      if (building.queue.length > 0) {
        buttons.push({
          id: 'queue:cancel',
          label: 'Anulează rândul',
          detail: `${building.queue.length}`,
          enabled: true,
        });
      }
      for (const techId of world.availableTechs(player, building)) {
        const tech = TECHS[techId];
        const cost = world.researchCost(player, tech.id);
        const costParts: string[] = [];
        if (cost.lemn > 0) costParts.push(`${cost.lemn} lemn`);
        if (cost.prune > 0) costParts.push(`${cost.prune} ${this.food}`);
        if (cost.credinta > 0) costParts.push(`${cost.credinta} 🙏`);
        if (cost.fier > 0) costParts.push(`${cost.fier} fier`);
        if (cost.tabla > 0) costParts.push(`${cost.tabla} tablă`);
        buttons.push({
          id: `research:${tech.id}`,
          label: tech.name,
          detail: costParts.join(', '),
          enabled: world.canResearch(player, building, tech.id),
        });
      }
      const next = ERAS[world.era[player] + 1];
      if (building.kind === 'curte' && next && building.advanceLeft === 0) {
        const eraPrice = world.eraCost(player);
        buttons.push({
          id: 'advance',
          label: `Treci în ${next.name}`,
          detail: `${eraPrice.lemn} lemn, ${eraPrice.prune} ${this.food}`,
          enabled: world.canAdvance(player),
        });
      }
      const busy =
        !building.done ||
        building.queue.length > 0 ||
        building.advanceLeft > 0 ||
        (building.researchLeft ?? 0) > 0;
      if (world.era[player] >= BRIBE_ERA && busy) {
        buttons.push({
          id: 'bribe',
          label: 'Dă șpagă',
          detail: `${world.bribeCost(player)} ${this.food}`,
          enabled: world.canBribe(player, building),
        });
      }
    }

    const ability = FACTIONS[player].ability;
    const hasFighter = world.fighterCount(player) > 0;
    const hasStill = world.buildings.some((b) => b.faction === player && b.kind === 'cazan' && b.done);
    const shown =
      ability.id === 'taunt' ? hasFighter : ability.id === 'palinca' ? hasStill : ability.id !== 'none';
    if (shown) {
      const wait = Math.ceil(world.abilityCooldown[player] / TICK_RATE);
      const detail =
        wait > 0 ? `gata în ${wait} s` : ability.costPalinca > 0 ? `${ability.costPalinca} pălinci` : 'gata';
      buttons.push({ id: 'ability', label: ability.name, detail, enabled: world.abilityReady(player) });
    }
    if (units.length === 0 && !building && hasFighter) {
      buttons.push({
        id: 'select:fighters',
        label: 'Alege oștenii',
        detail: `${world.fighterCount(player)}`,
        enabled: true,
      });
    }
    if (peasantsSelected > 0 && fightersSelected > 0) {
      buttons.push({ id: 'filter:taran', label: 'Doar țărani', detail: `${peasantsSelected}`, enabled: true });
      buttons.push({ id: 'filter:fighters', label: 'Doar oșteni', detail: `${fightersSelected}`, enabled: true });
    }
    if (units.length > 0) {
      buttons.push({
        id: 'mode:route',
        label: this.routeMode ? 'Traseu (atinge harta)' : 'Traseu',
        detail: 'mai multe puncte · Shift+clic',
        enabled: true,
        primary: this.routeMode,
      });
      buttons.push({ id: 'deselect', label: 'Lasă-i în pace', enabled: true });
    }
    return buttons;
  }
}
