import { BUILDINGS, TECHS, type BuildingKind } from '../data/buildings';
import { CHURCHES } from '../data/churches';
import { ERAS } from '../data/eras';
import { FACTIONS, type FactionId } from '../data/factions';
import { type ProjectileStyle } from '../data/military';
import { isMonumentKind, monumentProfile } from '../data/monuments';
import { Region } from '../data/romania';
import { IsoCameraControls, type ScreenRect, type TilePoint } from '../input/IsoCameraControls';
import { Terrain, type GameMap } from '../sim/map';
import { hash2 } from '../sim/rng';
import { SUB, type Building, type Unit, type World } from '../sim/world';
import {
  computeElevationField,
  hexToCss,
  ISO_ELEV_PX,
  ISO_HALF_H,
  ISO_HALF_W,
  REGION_GRASS_RGB,
  rotatedBounds,
  rotatePoint,
  rotateTile,
  tileToIso,
  unrotatePoint,
  unrotateTile,
  type CameraRotation,
  type ElevationField,
} from './elevation';
import { SpriteRegistry, type UnitAnimState } from './spriteRegistry';

const CHUNK_TILES = 16;
const MAX_CACHED_CHUNKS = 140;
const SHROUD_BATCH_LIMIT = 64;
const MARKER_MS = 700;
const SPARK_MS = 180;
const ARROW_MS = 260;
const BULLET_MS = 140;
const CANNON_MS = 380;
const SMOKE_MS = 550;
const MAX_SMOKE_PUFFS = 32;

function projectileDurationMs(style: ProjectileStyle): number {
  return style === 'bullet' ? BULLET_MS : style === 'cannonball' ? CANNON_MS : ARROW_MS;
}

function arcPoint(
  p0: { readonly x: number; readonly y: number },
  p1: { readonly x: number; readonly y: number },
  t: number,
  arcHeight: number,
): { x: number; y: number } {
  return {
    x: p0.x + (p1.x - p0.x) * t,
    y: p0.y + (p1.y - p0.y) * t - Math.sin(t * Math.PI) * arcHeight,
  };
}

export function totalBuildTicks(b: Building): number {
  let ticks = Math.floor((BUILDINGS[b.kind].buildTicks * FACTIONS[b.faction].buildTimePercent) / 100);
  if (b.kind === 'biserica') ticks = Math.floor((ticks * CHURCHES[b.faction].buildTimePercent) / 100);
  const mProfile = monumentProfile(b.faction, b.kind);
  if (mProfile?.buildTimePercent) ticks = Math.floor((ticks * mProfile.buildTimePercent) / 100);
  return Math.max(1, ticks);
}

export interface PlacementPreview {
  readonly kind: BuildingKind;
  readonly tx: number;
  readonly ty: number;
  readonly tiles: ReadonlyArray<{
    readonly tx: number;
    readonly ty: number;
    readonly ok: boolean;
    readonly unexplored?: boolean;
  }>;
}

export interface IsoFrameState {
  readonly world: World;
  readonly player: FactionId;
  readonly fogViewer?: FactionId;
  readonly alpha: number;
  readonly now: number;
  readonly frame: number;
  readonly selectedUnits: ReadonlySet<number>;
  readonly selectedBuilding: number | null;
  readonly placement: PlacementPreview | null;
}

export interface IsoRendererCallbacks {
  readonly onTap: (
    tx: number,
    ty: number,
    hitUnit: Unit | undefined,
    hitBuilding: Building | undefined,
    queue: boolean,
  ) => void;
  readonly onBoxSelectUnits: (unitIds: number[], additive: boolean) => void;
  readonly onBoxModeChange: (active: boolean) => void;
  readonly onCameraTouched: () => void;
}

interface EffectMark {
  tx: number;
  ty: number;
  bornAt: number;
  faction?: FactionId;
}

interface ArrowStreak {
  fromTx: number;
  fromTy: number;
  toTx: number;
  toTy: number;
  bornAt: number;
  style: ProjectileStyle;
  faction?: FactionId;
}

interface TerrainChunk {
  readonly cx: number;
  readonly cy: number;
  readonly canvas: HTMLCanvasElement;
  readonly originIsoX: number;
  readonly originIsoY: number;
  readonly isoW: number;
  readonly isoH: number;
  dirty: boolean;
  hasForest: boolean;
  hasMountain: boolean;
}

interface DrawnChunk {
  readonly cx: number;
  readonly cy: number;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly flags: number;
  readonly chunk: TerrainChunk;
}

interface RotatedStrides {
  readonly tBase: number;
  readonly tDRx: number;
  readonly tDRy: number;
  readonly cBase: number;
  readonly cDRx: number;
  readonly cDRy: number;
}

function rotationStrides(w: number, h: number, rot: CameraRotation): RotatedStrides {
  const cw = w + 1;
  switch (rot) {
    case 0:
      return { tBase: 0, tDRx: 1, tDRy: w, cBase: 0, cDRx: 1, cDRy: cw };
    case 1:
      return { tBase: w - 1, tDRx: w, tDRy: -1, cBase: w, cDRx: cw, cDRy: -1 };
    case 2:
      return { tBase: h * w - 1, tDRx: -1, tDRy: -w, cBase: h * cw + w, cDRx: -1, cDRy: -cw };
    case 3:
      return { tBase: (h - 1) * w, tDRx: -w, tDRy: 1, cBase: h * cw, cDRx: -cw, cDRy: 1 };
  }
}

interface DrawableEntity {
  readonly depth: number;
  readonly draw: (ctx: CanvasRenderingContext2D) => void;
}

interface BuildingHitBox {
  readonly building: Building;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly depth: number;
}

/**
 * Production Angled 2D Isometric Renderer ("AoE2-like").
 * - 2:1 diamond projection with Carpathian elevation & directional slope lighting
 * - Shoreline riverbank transitions, construction scaffolding, era-evolving defenses
 * - Chunk-cached terrain (16×16 tiles) + Painter's algorithm depth sorting
 * - Art-ready SpriteRegistry with transparent PNG manifest overrides
 */
export class IsoRenderer {
  readonly sprites = new SpriteRegistry();

  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly map: GameMap;
  private readonly elev: ElevationField;
  readonly controls: IsoCameraControls;

  private readonly chunks = new Map<string, TerrainChunk>();
  private lastRotation: CameraRotation = 0;
  private chunksX: number;
  private chunksY: number;
  private readonly ac = new AbortController();

  private width = 1;
  private height = 1;
  private markers: EffectMark[] = [];
  private sparks: EffectMark[] = [];
  private arrows: ArrowStreak[] = [];
  private smokePuffs: EffectMark[] = [];
  private lastUnits: Array<{ unit: Unit; sx: number; sy: number }> = [];
  private lastBuildings: BuildingHitBox[] = [];
  private lastDrawOps = 0;

  constructor(container: HTMLElement, world: World, callbacks: IsoRendererCallbacks) {
    this.container = container;
    this.map = world.map;
    this.elev = computeElevationField(this.map);
    this.chunksX = Math.ceil(this.map.width / CHUNK_TILES);
    this.chunksY = Math.ceil(this.map.height / CHUNK_TILES);

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'iso-canvas';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.imageRendering = 'auto';
    container.appendChild(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;

    this.controls = new IsoCameraControls(this.canvas, this.map.width, this.map.height, this.elev, {
      onTapScreen: (sx, sy, queue) => {
        const hitUnit = this.pickUnitAtScreen(sx, sy);
        const hitBuilding = hitUnit ? undefined : this.pickBuildingAtScreen(sx, sy);
        const tile = this.controls.screenToTile(sx, sy);
        callbacks.onTap(tile.tx, tile.ty, hitUnit, hitBuilding, queue);
      },
      onBoxSelectScreen: (rect, additive) => {
        callbacks.onBoxSelectUnits(this.unitsInScreenRect(rect), additive);
      },
      onBoxModeChange: callbacks.onBoxModeChange,
      onTouched: callbacks.onCameraTouched,
    });

    this.onResize();
    window.addEventListener('resize', this.onResize, { signal: this.ac.signal });
    // Non-blocking check for optional hand-drawn art overrides under public/art/manifest.json
    void this.sprites.loadManifest();
  }

  private readonly onResize = (): void => {
    this.width = Math.max(1, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.controls.setViewport(this.width, this.height);
  };

  frameStart(world: World, player: FactionId): void {
    const shortSide = Math.min(this.width, this.height);
    const zoom = shortSide < 520 ? 1.05 : 1.15;
    const court = world.courtOf(player);
    if (court) {
      const half = BUILDINGS.curte.size / 2;
      this.controls.centerOnTile(court.tx + half, court.ty + half + 0.5, zoom);
    } else {
      this.controls.centerOnTile(this.map.width / 2, this.map.height / 2, zoom);
    }
  }

  tileToScreen(tx: number, ty: number, heightOffset = 0): { x: number; y: number } {
    return this.controls.tileToScreen(tx, ty, heightOffset);
  }

  unitToScreen(unit: Unit, alpha: number): { x: number; y: number } {
    const tx = (unit.prevX + (unit.x - unit.prevX) * alpha) / SUB;
    const ty = (unit.prevY + (unit.y - unit.prevY) * alpha) / SUB;
    return this.controls.tileToScreen(tx, ty, 1.3);
  }

  viewQuadTiles(): readonly [TilePoint, TilePoint, TilePoint, TilePoint] {
    return this.controls.viewQuadTiles();
  }

  private syncRotation(): void {
    const rot = this.controls.rotation;
    if (rot === this.lastRotation) return;
    this.lastRotation = rot;
    this.chunks.clear();
    const bounds = rotatedBounds(this.map.width, this.map.height, rot);
    this.chunksX = Math.ceil(bounds.width / CHUNK_TILES);
    this.chunksY = Math.ceil(bounds.height / CHUNK_TILES);
  }

  /** Traces a tile-aligned footprint diamond path on `c` and returns its unrotated NW->NE->SE->SW corners. */
  private traceFootprint(
    c: CanvasRenderingContext2D,
    tx: number,
    ty: number,
    size: number,
    rot: CameraRotation,
  ): readonly [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] {
    const p0 = tileToIso(tx, ty, this.elev, undefined, rot);
    const p1 = tileToIso(tx + size, ty, this.elev, undefined, rot);
    const p2 = tileToIso(tx + size, ty + size, this.elev, undefined, rot);
    const p3 = tileToIso(tx, ty + size, this.elev, undefined, rot);
    c.beginPath();
    c.moveTo(p0.x, p0.y);
    c.lineTo(p1.x, p1.y);
    c.lineTo(p2.x, p2.y);
    c.lineTo(p3.x, p3.y);
    c.closePath();
    return [p0, p1, p2, p3];
  }

  onTileChanged(tx: number, ty: number): void {
    this.syncRotation();
    // Mark this chunk (and any neighboring chunk along the edge for shoreline transitions) dirty
    const { rx, ry } = rotateTile(tx, ty, this.map.width, this.map.height, this.lastRotation);
    const cx = Math.floor(rx / CHUNK_TILES);
    const cy = Math.floor(ry / CHUNK_TILES);
    const chunk = this.chunks.get(`${cx},${cy}`);
    if (chunk) chunk.dirty = true;
  }

  addMarker(tx: number, ty: number, now: number): void {
    this.markers.push({ tx, ty, bornAt: now });
  }

  addSpark(tx: number, ty: number, now: number, faction?: FactionId): void {
    this.sparks.push({ tx, ty, bornAt: now, faction });
  }

  addArrow(
    fromTx: number,
    fromTy: number,
    toTx: number,
    toTy: number,
    now: number,
    style: ProjectileStyle = 'arrow',
    faction?: FactionId,
  ): void {
    this.arrows.push({ fromTx, fromTy, toTx, toTy, bornAt: now, style, faction });
  }

  addSmokePuff(tx: number, ty: number, now: number, faction?: FactionId): void {
    this.smokePuffs = this.smokePuffs.filter((p) => now - p.bornAt < SMOKE_MS);
    while (this.smokePuffs.length >= MAX_SMOKE_PUFFS) {
      this.smokePuffs.shift();
    }
    this.smokePuffs.push({ tx, ty, bornAt: now, faction });
  }

  getDrawOps(): number {
    return this.lastDrawOps;
  }

  // --- Picking helpers ---------------------------------------------------------

  private pickUnitAtScreen(sx: number, sy: number): Unit | undefined {
    let best: Unit | undefined;
    let bestDist = 26;
    const z = this.controls.zoom;
    for (const item of this.lastUnits) {
      const d = Math.hypot(item.sx - sx, item.sy - 10 * z - sy);
      if (d < bestDist) {
        bestDist = d;
        best = item.unit;
      }
    }
    return best;
  }

  /**
   * Checks front-to-back rendered building silhouettes so tapping the roof of a tall
   * Curte, Turn, or Bloc reliably selects it on touch screens.
   */
  private pickBuildingAtScreen(sx: number, sy: number): Building | undefined {
    let best: BuildingHitBox | undefined;
    for (const box of this.lastBuildings) {
      if (sx >= box.minX && sx <= box.maxX && sy >= box.minY && sy <= box.maxY) {
        if (!best || box.depth > best.depth) best = box;
      }
    }
    return best?.building;
  }

  private unitsInScreenRect(rect: ScreenRect): number[] {
    const minX = rect.x - 8;
    const maxX = rect.x + rect.width + 8;
    const minY = rect.y - 8;
    const maxY = rect.y + rect.height + 8;
    const ids: number[] = [];
    for (const item of this.lastUnits) {
      if (item.sx >= minX && item.sx <= maxX && item.sy >= minY && item.sy <= maxY) {
        ids.push(item.unit.id);
      }
    }
    return ids;
  }

  // --- Chunked isometric terrain baker -----------------------------------------

  private getOrBuildChunk(cx: number, cy: number, maxCachedChunks = MAX_CACHED_CHUNKS): TerrainChunk {
    const rot = this.lastRotation;
    const bounds = rotatedBounds(this.map.width, this.map.height, rot);
    const key = `${cx},${cy}`;
    let chunk = this.chunks.get(key);
    const x0 = cx * CHUNK_TILES;
    const y0 = cy * CHUNK_TILES;
    const x1 = Math.min(bounds.width, x0 + CHUNK_TILES);
    const y1 = Math.min(bounds.height, y0 + CHUNK_TILES);

    if (chunk) {
      this.chunks.delete(key);
      this.chunks.set(key, chunk);
    } else {
      while (this.chunks.size >= maxCachedChunks) {
        const oldestKey = this.chunks.keys().next().value;
        if (oldestKey === undefined) break;
        this.chunks.delete(oldestKey);
      }
      const originIsoX = Math.floor((x0 - y1) * ISO_HALF_W) - 6;
      const maxIsoX = Math.ceil((x1 - y0) * ISO_HALF_W) + 6;
      const originIsoY = Math.floor((x0 + y0) * ISO_HALF_H) - 108;
      const maxIsoY = Math.ceil((x1 + y1) * ISO_HALF_H) + 28;
      const isoW = maxIsoX - originIsoX;
      const isoH = maxIsoY - originIsoY;
      const canvas = document.createElement('canvas');
      canvas.width = isoW;
      canvas.height = isoH;
      chunk = { cx, cy, canvas, originIsoX, originIsoY, isoW, isoH, dirty: true, hasForest: false, hasMountain: false };
      this.chunks.set(key, chunk);
    }

    if (chunk.dirty) {
      this.paintChunk(chunk, x0, y0, x1, y1, rot, bounds);
      chunk.dirty = false;
    }
    return chunk;
  }

  private isWaterLike(tx: number, ty: number): boolean {
    if (!this.map.inBounds(tx, ty)) return false;
    const t = this.map.terrainAt(tx, ty);
    return t === Terrain.Water || t === Terrain.Ford;
  }

  private paintChunk(
    chunk: TerrainChunk,
    rx0: number,
    ry0: number,
    rx1: number,
    ry1: number,
    rot: CameraRotation,
    bounds: { width: number; height: number },
  ): void {
    const ctx = chunk.canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, chunk.isoW, chunk.isoH);
    chunk.hasForest = false;
    chunk.hasMountain = false;

    const cw = this.map.width + 1;
    const ch = this.elev.cornerHeight;
    const ox = chunk.originIsoX;
    const oy = chunk.originIsoY;

    const cornerH = (rgx: number, rgy: number): number => {
      if (rot === 0) return ch[rgy * cw + rgx]!;
      const u = unrotatePoint(rgx, rgy, this.map.width, this.map.height, rot);
      return ch[u.ty * cw + u.tx]!;
    };

    const pt = (rgx: number, rgy: number): [number, number] => {
      const h = cornerH(rgx, rgy);
      return [(rgx - rgy) * ISO_HALF_W - ox, (rgx + rgy) * ISO_HALF_H - h * ISO_ELEV_PX - oy];
    };

    const isRotWaterLike = (nrx: number, nry: number): boolean => {
      if (nrx < 0 || nry < 0 || nrx >= bounds.width || nry >= bounds.height) return false;
      const n = unrotateTile(nrx, nry, this.map.width, this.map.height, rot);
      return this.isWaterLike(n.tx, n.ty);
    };

    for (let ry = ry0; ry < ry1; ry++) {
      for (let rx = rx0; rx < rx1; rx++) {
        const { tx, ty } = unrotateTile(rx, ry, this.map.width, this.map.height, rot);
        const ti = ty * this.map.width + tx;
        const terrain = this.map.tiles[ti] as Terrain;
        const region = this.map.regions[ti] as Region;

        const h00 = cornerH(rx, ry);
        const h10 = cornerH(rx + 1, ry);
        const h11 = cornerH(rx + 1, ry + 1);
        const h01 = cornerH(rx, ry + 1);
        const avgH = (h00 + h10 + h11 + h01) * 0.25;

        const slopeLight = 1 + (h00 - h11) * 0.22 + (h01 - h10) * 0.08;
        const light = Math.max(0.68, Math.min(1.26, slopeLight));
        const noise = (hash2(19, tx, ty) / 4294967296 - 0.5) * 14;

        let r = 100;
        let g = 158;
        let b = 74;

        if (terrain === Terrain.Abroad) {
          r = 62;
          g = 59;
          b = 48;
        } else if (terrain === Terrain.Water) {
          r = 44;
          g = 114;
          b = 178;
        } else if (terrain === Terrain.Ford) {
          r = 102;
          g = 160;
          b = 196;
        } else if (terrain === Terrain.Mountain) {
          chunk.hasMountain = true;
          if (avgH > 2.2) {
            r = 236;
            g = 240;
            b = 244;
          } else if (avgH > 1.45) {
            r = 150;
            g = 148;
            b = 140;
          } else {
            r = 116;
            g = 122;
            b = 98;
          }
        } else if (terrain === Terrain.Forest) {
          chunk.hasForest = true;
          const base = REGION_GRASS_RGB[region];
          r = base[0] * 0.78;
          g = base[1] * 0.84;
          b = base[2] * 0.78;
        } else {
          const base = REGION_GRASS_RGB[region];
          r = base[0];
          g = base[1];
          b = base[2];
        }

        const fr = Math.max(0, Math.min(255, Math.round(r * light + noise)));
        const fg = Math.max(0, Math.min(255, Math.round(g * light + noise)));
        const fb = Math.max(0, Math.min(255, Math.round(b * light + noise)));

        const p00 = pt(rx, ry);
        const p10 = pt(rx + 1, ry);
        const p11 = pt(rx + 1, ry + 1);
        const p01 = pt(rx, ry + 1);

        ctx.beginPath();
        ctx.moveTo(p00[0], p00[1]);
        ctx.lineTo(p10[0], p10[1]);
        ctx.lineTo(p11[0], p11[1]);
        ctx.lineTo(p01[0], p01[1]);
        ctx.closePath();
        ctx.fillStyle = `rgb(${fr},${fg},${fb})`;
        ctx.fill();
        ctx.strokeStyle = `rgb(${fr},${fg},${fb})`;
        ctx.lineWidth = 0.7;
        ctx.stroke();

        // Shoreline / riverbank transitions where land meets water
        if (terrain === Terrain.Grass || terrain === Terrain.Forest) {
          const bankColor = region === Region.Dobrogea ? 'rgba(214, 194, 134, 0.72)' : 'rgba(176, 156, 110, 0.58)';
          ctx.strokeStyle = bankColor;
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          if (isRotWaterLike(rx, ry - 1)) {
            ctx.beginPath();
            ctx.moveTo(p00[0], p00[1]);
            ctx.lineTo(p10[0], p10[1]);
            ctx.stroke();
          }
          if (isRotWaterLike(rx + 1, ry)) {
            ctx.beginPath();
            ctx.moveTo(p10[0], p10[1]);
            ctx.lineTo(p11[0], p11[1]);
            ctx.stroke();
          }
          if (isRotWaterLike(rx, ry + 1)) {
            ctx.beginPath();
            ctx.moveTo(p11[0], p11[1]);
            ctx.lineTo(p01[0], p01[1]);
            ctx.stroke();
          }
          if (isRotWaterLike(rx - 1, ry)) {
            ctx.beginPath();
            ctx.moveTo(p01[0], p01[1]);
            ctx.lineTo(p00[0], p00[1]);
            ctx.stroke();
          }
        }

        const cx = (p00[0] + p10[0] + p11[0] + p01[0]) * 0.25;
        const cy = (p00[1] + p10[1] + p11[1] + p01[1]) * 0.25;
        if (terrain === Terrain.Water && hash2(41, tx, ty) % 3 === 0) {
          ctx.fillStyle = 'rgba(175, 222, 250, 0.48)';
          ctx.fillRect(cx - 5, cy, 9, 1.5);
        } else if (terrain === Terrain.Ford) {
          ctx.fillStyle = '#c4beab';
          ctx.fillRect(cx - 5, cy - 2, 4, 2);
          ctx.fillRect(cx + 2, cy + 1, 4, 2);
          ctx.fillStyle = '#928c7a';
          ctx.fillRect(cx - 1, cy + 2, 3, 2);
        } else if (terrain === Terrain.Grass && hash2(59, tx, ty) % 5 === 0) {
          ctx.fillStyle = hash2(61, tx, ty) % 2 === 0 ? 'rgba(246,222,95,0.75)' : 'rgba(240,245,235,0.65)';
          ctx.fillRect(cx, cy, 2, 2);
        } else if (terrain === Terrain.Mountain && avgH > 1.2) {
          const peakH = 8 + Math.min(18, avgH * 6);
          ctx.fillStyle = avgH > 1.9 ? '#e8ecee' : '#a8a69e';
          ctx.beginPath();
          ctx.moveTo(cx, cy - peakH);
          ctx.lineTo(cx - 10, cy + 2);
          ctx.lineTo(cx, cy + 4);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = avgH > 1.9 ? '#c3cbd2' : '#73726c';
          ctx.beginPath();
          ctx.moveTo(cx, cy - peakH);
          ctx.lineTo(cx + 10, cy + 2);
          ctx.lineTo(cx, cy + 4);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }

  // --- Fog of War helpers ------------------------------------------------------

  /** Bitmask over chunk tiles: bit 1 = Unexplored, bit 2 = Explored, bit 4 = Visible. */
  private classifyChunkFog(
    cells: Uint16Array,
    expBit: number,
    visBit: number,
    strides: RotatedStrides,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): number {
    const { tBase, tDRx, tDRy } = strides;
    let flags = 0;
    for (let ry = y0; ry < y1; ry++) {
      let ti = tBase + x0 * tDRx + ry * tDRy;
      for (let rx = x0; rx < x1; rx++, ti += tDRx) {
        const cell = cells[ti]!;
        if ((cell & visBit) !== 0) flags |= 4;
        else if ((cell & expBit) !== 0) flags |= 2;
        else flags |= 1;
      }
      if (flags === 7) return 7;
    }
    return flags;
  }

  private isTileVisible(world: World, viewer: FactionId, tx: number, ty: number): boolean {
    const ix = Math.max(0, Math.min(this.map.width - 1, Math.floor(tx)));
    const iy = Math.max(0, Math.min(this.map.height - 1, Math.floor(ty)));
    return world.fogState(viewer, ix, iy) === 2;
  }

  private isEffectVisible(
    world: World,
    viewer: FactionId | undefined,
    tx: number,
    ty: number,
    faction?: FactionId,
  ): boolean {
    return !viewer || faction === viewer || this.isTileVisible(world, viewer, tx, ty);
  }

  private isArrowVisible(world: World, viewer: FactionId | undefined, a: ArrowStreak): boolean {
    return (
      !viewer ||
      a.faction === viewer ||
      this.isTileVisible(world, viewer, a.fromTx, a.fromTy) ||
      this.isTileVisible(world, viewer, a.toTx, a.toTy)
    );
  }

  private footprintHasUnexplored(world: World, viewer: FactionId, tx: number, ty: number, size: number): boolean {
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        if (world.fogState(viewer, tx + dx, ty + dy) === 0) return true;
      }
    }
    return false;
  }

  private drawExploredTreesAndFogShroud(
    ctx: CanvasRenderingContext2D,
    drawnChunks: readonly DrawnChunk[],
    rot: CameraRotation,
    strides: RotatedStrides,
    fogCells: Uint16Array,
    expBit: number,
    visBit: number,
    visMinIsoX: number,
    visMaxIsoX: number,
    visMinIsoY: number,
    visMaxIsoY: number,
  ): number {
    if (drawnChunks.length === 0) return 0;
    const w = this.map.width;
    const tiles = this.map.tiles;
    const ch = this.elev.cornerHeight;
    const { tBase, tDRx, tDRy, cBase, cDRx, cDRy } = strides;
    let ops = 0;

    // Pass A: Explored-memory forest trees (drawn in Painter's order BEFORE shroud so they dim evenly)
    for (let i = 0; i < drawnChunks.length; i++) {
      const dc = drawnChunks[i]!;
      if ((dc.flags & 2) === 0 || !dc.chunk.hasForest) continue;
      for (let ry = dc.y0; ry < dc.y1; ry++) {
        let ti = tBase + dc.x0 * tDRx + ry * tDRy;
        for (let rx = dc.x0; rx < dc.x1; rx++, ti += tDRx) {
          const cell = fogCells[ti]!;
          if ((cell & visBit) !== 0 || (cell & expBit) === 0 || tiles[ti] !== Terrain.Forest) continue;
          const tx = ti % w;
          const ty = (ti - tx) / w;
          const iso = tileToIso(tx + 0.5, ty + 0.5, this.elev, undefined, rot);
          if (iso.x >= visMinIsoX && iso.x <= visMaxIsoX && iso.y >= visMinIsoY && iso.y <= visMaxIsoY) {
            const sp = this.sprites.getTreeCluster(hash2(7, tx, ty));
            ctx.drawImage(sp.image, iso.x - sp.anchorX, iso.y - sp.anchorY);
            ops++;
          }
        }
      }
    }

    const ptX = (gx: number, gy: number): number => (gx - gy) * ISO_HALF_W;
    const ptY = (gx: number, gy: number): number =>
      (gx + gy) * ISO_HALF_H - ch[cBase + gx * cDRx + gy * cDRy]! * ISO_ELEV_PX;

    const traceStrip = (rx0: number, rx1: number, ry: number): void => {
      ctx.moveTo(ptX(rx0, ry), ptY(rx0, ry));
      for (let gx = rx0 + 1; gx <= rx1; gx++) ctx.lineTo(ptX(gx, ry), ptY(gx, ry));
      for (let gx = rx1; gx >= rx0; gx--) ctx.lineTo(ptX(gx, ry + 1), ptY(gx, ry + 1));
      ctx.closePath();
    };

    const traceChunkPerimeter = (x0: number, y0: number, x1: number, y1: number): void => {
      ctx.moveTo(ptX(x0, y0), ptY(x0, y0));
      for (let gx = x0 + 1; gx <= x1; gx++) ctx.lineTo(ptX(gx, y0), ptY(gx, y0));
      for (let gy = y0 + 1; gy <= y1; gy++) ctx.lineTo(ptX(x1, gy), ptY(x1, gy));
      for (let gx = x1 - 1; gx >= x0; gx--) ctx.lineTo(ptX(gx, y1), ptY(gx, y1));
      for (let gy = y1 - 1; gy > y0; gy--) ctx.lineTo(ptX(x0, gy), ptY(x0, gy));
      ctx.closePath();
    };

    // Pass B: Explored shroud via chunk perimeter or row-merged strips, capped at SHROUD_BATCH_LIMIT subpaths
    ctx.fillStyle = 'rgba(14, 12, 10, 0.52)';
    ctx.beginPath();
    let subpaths = 0;
    for (let i = 0; i < drawnChunks.length; i++) {
      const dc = drawnChunks[i]!;
      if ((dc.flags & 2) === 0) continue;
      if (dc.flags === 2 && !dc.chunk.hasMountain) {
        traceChunkPerimeter(dc.x0, dc.y0, dc.x1, dc.y1);
        subpaths++;
        if (subpaths >= SHROUD_BATCH_LIMIT) {
          ctx.fill();
          ops++;
          ctx.beginPath();
          subpaths = 0;
        }
        continue;
      }
      for (let ry = dc.y0; ry < dc.y1; ry++) {
        const rowBase = tBase + ry * tDRy;
        let rx = dc.x0;
        while (rx < dc.x1) {
          const cell = fogCells[rowBase + rx * tDRx]!;
          if ((cell & visBit) !== 0 || (cell & expBit) === 0) {
            rx++;
            continue;
          }
          const runStart = rx++;
          while (rx < dc.x1) {
            const c2 = fogCells[rowBase + rx * tDRx]!;
            if ((c2 & visBit) !== 0 || (c2 & expBit) === 0) break;
            rx++;
          }
          traceStrip(runStart, rx, ry);
          subpaths++;
          if (subpaths >= SHROUD_BATCH_LIMIT) {
            ctx.fill();
            ops++;
            ctx.beginPath();
            subpaths = 0;
          }
        }
      }
    }
    if (subpaths > 0) {
      ctx.fill();
      ops++;
    }

    // Pass C: Unexplored shroud ONLY on partially-explored drawn chunks (culled chunks sit on #141210 backdrop)
    const expOrVisBit = expBit | visBit;
    const mountainCaps: number[] = [];
    ctx.fillStyle = '#141210';
    ctx.strokeStyle = '#141210';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    subpaths = 0;
    for (let i = 0; i < drawnChunks.length; i++) {
      const dc = drawnChunks[i]!;
      if ((dc.flags & 1) === 0) continue;
      for (let ry = dc.y0; ry < dc.y1; ry++) {
        const rowBase = tBase + ry * tDRy;
        let rx = dc.x0;
        while (rx < dc.x1) {
          const ti = rowBase + rx * tDRx;
          if ((fogCells[ti]! & expOrVisBit) !== 0) {
            rx++;
            continue;
          }
          const runStart = rx++;
          while (rx < dc.x1 && (fogCells[rowBase + rx * tDRx]! & expOrVisBit) === 0) {
            rx++;
          }
          traceStrip(runStart, rx, ry);
          subpaths++;
          if (subpaths >= SHROUD_BATCH_LIMIT) {
            ctx.fill();
            ctx.stroke();
            ops++;
            ctx.beginPath();
            subpaths = 0;
          }
        }
        if (dc.chunk.hasMountain) {
          let ti = rowBase + dc.x0 * tDRx;
          for (let rxM = dc.x0; rxM < dc.x1; rxM++, ti += tDRx) {
            if ((fogCells[ti]! & expOrVisBit) !== 0 || tiles[ti] !== Terrain.Mountain) continue;
            const c00 = ch[cBase + rxM * cDRx + ry * cDRy]!;
            const c10 = ch[cBase + (rxM + 1) * cDRx + ry * cDRy]!;
            const c11 = ch[cBase + (rxM + 1) * cDRx + (ry + 1) * cDRy]!;
            const c01 = ch[cBase + rxM * cDRx + (ry + 1) * cDRy]!;
            const avgH = (c00 + c10 + c11 + c01) * 0.25;
            if (avgH > 1.2) {
              const peakH = 8 + Math.min(18, avgH * 6);
              const centerX = (rxM - ry) * ISO_HALF_W;
              const centerY = (rxM + ry + 1) * ISO_HALF_H - avgH * ISO_ELEV_PX;
              mountainCaps.push(centerX, centerY, peakH);
            }
          }
        }
      }
    }
    if (subpaths > 0) {
      ctx.fill();
      ctx.stroke();
      ops++;
    }
    for (let k = 0; k < mountainCaps.length; k += 3) {
      const cx = mountainCaps[k]!;
      const cy = mountainCaps[k + 1]!;
      const peakH = mountainCaps[k + 2]!;
      ctx.fillRect(cx - 11, cy - peakH - 1, 22, peakH + 3);
    }
    return ops;
  }

  // --- Frame rendering ---------------------------------------------------------

  render(state: IsoFrameState): void {
    this.syncRotation();
    const rot = this.lastRotation;
    const bounds = rotatedBounds(this.map.width, this.map.height, rot);
    const ctx = this.ctx;
    const { world, player, fogViewer, alpha, now, frame, selectedUnits, selectedBuilding, placement } = state;
    if (fogViewer) world.ensureFog();
    const vedenieActive = fogViewer !== undefined && world.vedenieTicks[fogViewer] > 0;
    const zoom = this.controls.zoom;
    const camIsoX = this.controls.isoX;
    const camIsoY = this.controls.isoY;
    let drawOps = 0;

    ctx.fillStyle = fogViewer ? '#141210' : '#25261e';
    ctx.fillRect(0, 0, this.width, this.height);

    const halfViewW = this.width / 2 / zoom + 80;
    const halfViewH = this.height / 2 / zoom + 120;
    const visMinIsoX = camIsoX - halfViewW;
    const visMaxIsoX = camIsoX + halfViewW;
    const visMinIsoY = camIsoY - halfViewH;
    const visMaxIsoY = camIsoY + halfViewH;

    ctx.save();
    ctx.translate(this.width / 2, this.height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-camIsoX, -camIsoY);

    // 1. Visible terrain chunks in isometric Painter's order (cx + cy)
    const fogCells = fogViewer ? world.fog.cells : null;
    const expBit = fogViewer ? world.fog.exploredBit(fogViewer) : 0;
    const visBit = fogViewer ? world.fog.visibleBit(fogViewer) : 0;
    const strides = rotationStrides(this.map.width, this.map.height, rot);
    const visibleSpecs: Array<{
      readonly cx: number;
      readonly cy: number;
      readonly x0: number;
      readonly y0: number;
      readonly x1: number;
      readonly y1: number;
      readonly flags: number;
    }> = [];
    for (let cy = 0; cy < this.chunksY; cy++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        const x0 = cx * CHUNK_TILES;
        const y0 = cy * CHUNK_TILES;
        const x1 = Math.min(bounds.width, x0 + CHUNK_TILES);
        const y1 = Math.min(bounds.height, y0 + CHUNK_TILES);
        const minX = (x0 - y1) * ISO_HALF_W - 6;
        const maxX = (x1 - y0) * ISO_HALF_W + 6;
        const minY = (x0 + y0) * ISO_HALF_H - 108;
        const maxY = (x1 + y1) * ISO_HALF_H + 28;
        if (maxX < visMinIsoX || minX > visMaxIsoX || maxY < visMinIsoY || minY > visMaxIsoY) continue;
        let flags = 4;
        if (fogCells && !vedenieActive) {
          flags = this.classifyChunkFog(fogCells, expBit, visBit, strides, x0, y0, x1, y1);
          if ((flags & 6) === 0) continue;
        }
        visibleSpecs.push({ cx, cy, x0, y0, x1, y1, flags });
        // Refresh cached visible chunks to MRU before any eviction so a frame never evicts itself.
        const key = `${cx},${cy}`;
        const existing = this.chunks.get(key);
        if (existing) {
          this.chunks.delete(key);
          this.chunks.set(key, existing);
        }
      }
    }
    const chunkCacheCap = Math.max(MAX_CACHED_CHUNKS, visibleSpecs.length);
    while (this.chunks.size > chunkCacheCap) {
      const oldestKey = this.chunks.keys().next().value;
      if (oldestKey === undefined) break;
      this.chunks.delete(oldestKey);
    }
    visibleSpecs.sort((a, b) => a.cx + a.cy - (b.cx + b.cy) || a.cx - b.cx);
    const drawnChunks: DrawnChunk[] = [];
    for (const spec of visibleSpecs) {
      const chunk = this.getOrBuildChunk(spec.cx, spec.cy, chunkCacheCap);
      ctx.drawImage(chunk.canvas, chunk.originIsoX, chunk.originIsoY);
      drawnChunks.push({ ...spec, chunk });
      drawOps++;
    }

    // Subtle animated water shimmer glints in visible viewport (drawn beneath shroud & ground-deck bridges)
    const view = this.controls.viewRectTiles();
    const minTx = Math.max(0, Math.floor(view.x) - 2);
    const maxTx = Math.min(this.map.width - 1, Math.ceil(view.x + view.width) + 2);
    const minTy = Math.max(0, Math.floor(view.y) - 2);
    const maxTy = Math.min(this.map.height - 1, Math.ceil(view.y + view.height) + 2);
    const shimmerPhase = Math.floor(now / 420);
    ctx.fillStyle = 'rgba(210, 238, 255, 0.35)';
    for (let ty = minTy; ty <= maxTy; ty += 2) {
      for (let tx = minTx; tx <= maxTx; tx += 2) {
        if (fogViewer && world.fogState(fogViewer, tx, ty) === 0) continue;
        const idx = ty * this.map.width + tx;
        if (this.map.tiles[idx] !== Terrain.Water || world.map.bridge[idx] === 1) continue;
        if ((hash2(131, tx, ty) + shimmerPhase) % 7 !== 0) continue;
        const iso = tileToIso(tx + 0.5, ty + 0.5, this.elev, undefined, rot);
        ctx.fillRect(iso.x - 4, iso.y - 1, 8, 1.5);
      }
    }

    // 1b. Explored-memory trees & 2-pass batched Fog Shroud (drawn before ground/tall visible entities
    //     so Explored terrain & trees dim cleanly while Visible edge units/buildings remain crisp).
    if (fogCells && !vedenieActive) {
      drawOps += this.drawExploredTreesAndFogShroud(
        ctx,
        drawnChunks,
        rot,
        strides,
        fogCells,
        expBit,
        visBit,
        visMinIsoX,
        visMaxIsoX,
        visMinIsoY,
        visMaxIsoY,
      );
    }

    // 2. Ground markers & walkable / ground-deck buildings (livada, poarta, pod)
    this.markers = this.markers.filter((m) => now - m.bornAt < MARKER_MS);
    for (const m of this.markers) {
      const t = (now - m.bornAt) / MARKER_MS;
      const iso = tileToIso(m.tx, m.ty, this.elev, undefined, rot);
      ctx.strokeStyle = `rgba(255, 241, 118, ${(1 - t).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(iso.x, iso.y, 5 + t * 14, 2.5 + t * 7, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    this.lastBuildings.length = 0;

    const groundBuildings: Array<{
      building: Building;
      depth: number;
      iso: { x: number; y: number };
      size: number;
    }> = [];
    for (const b of world.buildings) {
      if (fogViewer && !world.isBuildingVisibleTo(fogViewer, b)) continue;
      const def = BUILDINGS[b.kind];
      if (def.blocks) continue;
      const cx = b.tx + def.size / 2;
      const cy = b.ty + def.size / 2;
      const iso = tileToIso(cx, cy, this.elev, undefined, rot);
      if (iso.x < visMinIsoX || iso.x > visMaxIsoX || iso.y < visMinIsoY || iso.y > visMaxIsoY) continue;
      const r = rotatePoint(cx, cy, this.map.width, this.map.height, rot);
      groundBuildings.push({ building: b, depth: r.rx + r.ry, iso, size: def.size });
    }
    groundBuildings.sort((a, b) => a.depth - b.depth || a.building.id - b.building.id);
    for (const item of groundBuildings) {
      const { building: b, depth, iso, size } = item;
      const { asset } = this.sprites.getBuilding(b.kind, FACTIONS[b.faction], world.era[b.faction]);
      if (selectedBuilding === b.id) {
        ctx.strokeStyle = '#fff176';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(iso.x, iso.y + 1, size * ISO_HALF_W * 0.78, size * ISO_HALF_H * 0.78, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = b.done ? 1 : 0.55;
      ctx.drawImage(asset.image, iso.x - asset.anchorX, iso.y - asset.anchorY);
      ctx.globalAlpha = 1;
      const scr = this.controls.isoToScreen(iso.x, iso.y);
      this.lastBuildings.push({
        building: b,
        minX: scr.x - size * ISO_HALF_W * 0.75 * zoom,
        maxX: scr.x + size * ISO_HALF_W * 0.75 * zoom,
        minY: scr.y - size * ISO_HALF_H * 0.85 * zoom,
        maxY: scr.y + size * ISO_HALF_H * 0.75 * zoom,
        depth: depth - 10,
      });
      drawOps++;
    }

    // 3. Collect all depth-sorted entities (visible forests, blocking buildings, units)
    const entities: DrawableEntity[] = [];

    // Forest tree clusters (skip Unexplored; Explored trees already drew before shroud when fogViewer active)
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (this.map.tiles[ty * this.map.width + tx] !== Terrain.Forest) continue;
        if (fogViewer && !vedenieActive && world.fogState(fogViewer, tx, ty) !== 2) continue;
        const iso = tileToIso(tx + 0.5, ty + 0.5, this.elev, undefined, rot);
        if (iso.x < visMinIsoX || iso.x > visMaxIsoX || iso.y < visMinIsoY || iso.y > visMaxIsoY) continue;
        const r = rotatePoint(tx + 0.5, ty + 0.5, this.map.width, this.map.height, rot);
        const sp = this.sprites.getTreeCluster(hash2(7, tx, ty));
        entities.push({
          depth: r.rx + r.ry,
          draw: (c) => {
            c.drawImage(sp.image, iso.x - sp.anchorX, iso.y - sp.anchorY);
          },
        });
      }
    }

    // Blocking buildings
    for (const b of world.buildings) {
      if (fogViewer && !world.isBuildingVisibleTo(fogViewer, b)) continue;
      const def = BUILDINGS[b.kind];
      if (!def.blocks) continue;
      const cx = b.tx + def.size / 2;
      const cy = b.ty + def.size / 2;
      const iso = tileToIso(cx, cy, this.elev, undefined, rot);
      if (iso.x < visMinIsoX - 70 || iso.x > visMaxIsoX + 70 || iso.y < visMinIsoY - 70 || iso.y > visMaxIsoY + 95) {
        continue;
      }
      const faction = FACTIONS[b.faction];
      const { asset, needsBannerOverlay } = this.sprites.getBuilding(b.kind, faction, world.era[b.faction]);
      const selected = selectedBuilding === b.id;
      const r = rotatePoint(cx, cy, this.map.width, this.map.height, rot);
      const depth = r.rx + r.ry + def.size * 0.45;

      // Record visual silhouette hitbox for crisp tall-building roof tapping
      const tl = this.controls.isoToScreen(iso.x - asset.anchorX * 0.72, iso.y - asset.anchorY * 0.88);
      const br = this.controls.isoToScreen(
        iso.x + (asset.width - asset.anchorX) * 0.72,
        iso.y + (asset.height - asset.anchorY) * 0.85,
      );
      this.lastBuildings.push({
        building: b,
        minX: tl.x,
        maxX: br.x,
        minY: tl.y,
        maxY: br.y,
        depth,
      });

      entities.push({
        depth,
        draw: (c) => {
          if (b.done && isMonumentKind(b.kind)) {
            const pulse = 0.5 + 0.5 * Math.sin(now * 0.003 + b.id);
            c.save();
            c.fillStyle = `rgba(242, 194, 48, ${(0.08 + 0.04 * pulse).toFixed(2)})`;
            c.strokeStyle = `rgba(242, 194, 48, ${(0.42 + 0.16 * pulse).toFixed(2)})`;
            c.lineWidth = 1.8;
            this.traceFootprint(c, b.tx, b.ty, def.size, rot);
            c.fill();
            c.stroke();
            c.restore();
          }

          if (b.done && b.kind === 'biserica' && world.faithCountdown[b.faction] > 0) {
            const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + b.id);
            c.save();
            c.fillStyle = `rgba(255, 215, 64, ${(0.12 + 0.1 * pulse).toFixed(2)})`;
            c.strokeStyle = `rgba(255, 224, 92, ${(0.65 + 0.32 * pulse).toFixed(2)})`;
            c.lineWidth = 2.4 + pulse * 1.1;
            c.beginPath();
            c.ellipse(
              iso.x,
              iso.y + 2,
              def.size * ISO_HALF_W * (0.98 + 0.1 * pulse),
              def.size * ISO_HALF_H * (0.98 + 0.1 * pulse),
              0,
              0,
              Math.PI * 2,
            );
            c.fill();
            c.stroke();
            c.restore();
          }

          if (selected) {
            c.strokeStyle = '#fff176';
            c.lineWidth = 2;
            c.beginPath();
            c.ellipse(iso.x, iso.y + 2, def.size * ISO_HALF_W * 0.78, def.size * ISO_HALF_H * 0.78, 0, 0, Math.PI * 2);
            c.stroke();
          }

          if (!b.done) {
            // Rising construction reveal + wooden scaffolding stakes
            const total = totalBuildTicks(b);
            const frac = Math.max(0.22, Math.min(1, 1 - b.buildLeft / total));
            const sx = iso.x - asset.anchorX;
            const sy = iso.y - asset.anchorY;
            const revealH = Math.round(asset.height * frac);
            const clipTop = sy + asset.height - revealH;

            // Blueprint footprint diamond
            c.fillStyle = 'rgba(138, 118, 78, 0.42)';
            const corners = this.traceFootprint(c, b.tx, b.ty, def.size, rot);
            c.fill();

            c.save();
            c.beginPath();
            c.rect(sx, clipTop, asset.width, revealH);
            c.clip();
            c.globalAlpha = 0.85;
            c.drawImage(asset.image, sx, sy);
            c.restore();

            // Corner timber scaffolding posts & front crossbeam
            c.strokeStyle = '#7c562c';
            c.lineWidth = 2;
            const postH = 14 + def.size * 6;
            for (const corner of corners) {
              c.beginPath();
              c.moveTo(corner.x, corner.y);
              c.lineTo(corner.x, corner.y - postH);
              c.stroke();
            }
            const cLeft = corners[(3 + rot) % 4]!;
            const cBot = corners[(2 + rot) % 4]!;
            const cRight = corners[(1 + rot) % 4]!;
            c.strokeStyle = 'rgba(155, 116, 68, 0.85)';
            c.lineWidth = 1.2;
            c.beginPath();
            c.moveTo(cLeft.x, cLeft.y - postH * 0.65);
            c.lineTo(cBot.x, cBot.y - postH * 0.65);
            c.lineTo(cRight.x, cRight.y - postH * 0.65);
            c.stroke();
          } else {
            c.drawImage(asset.image, iso.x - asset.anchorX, iso.y - asset.anchorY);
            if (needsBannerOverlay && asset.bannerAnchor) {
              const bx = iso.x - asset.anchorX + asset.bannerAnchor.x;
              const by = iso.y - asset.anchorY + asset.bannerAnchor.y;
              const wave = Math.sin(now * 0.008 + b.id) * 1.4;
              c.fillStyle = hexToCss(faction.color);
              c.beginPath();
              c.moveTo(bx, by);
              c.lineTo(bx + 12, by + 2 + wave);
              c.lineTo(bx + 10, by + 8 + wave);
              c.lineTo(bx, by + 7);
              c.closePath();
              c.fill();
            }
          }

          if (b.done && b.kind === 'cazan' && b.distillLeft > 0) {
            const phase = (frame % 60) / 60;
            c.fillStyle = `rgba(255, 148, 48, ${(0.55 + Math.sin(now * 0.02) * 0.2).toFixed(2)})`;
            c.fillRect(iso.x - 10, iso.y - 3, 6, 4);
            c.fillStyle = `rgba(242, 242, 242, ${(0.72 * (1 - phase)).toFixed(2)})`;
            c.beginPath();
            c.arc(iso.x - 4, iso.y - 26 - phase * 16, 3 + phase * 3.5, 0, Math.PI * 2);
            c.fill();
          }
          if (b.done && b.kind === 'gater' && world.debuffs[b.faction].panaCurent === 0) {
            const glint = Math.floor(frame / 4) % 4;
            c.fillStyle = 'rgba(255, 255, 255, 0.9)';
            c.fillRect(iso.x - 14 + (glint % 2) * 5, iso.y - 11 + (glint >> 1) * 4, 3, 2);
          }
          if (b.done && b.kind === 'uzina' && b.distillLeft > 0) {
            const phase = (frame % 60) / 60;
            c.fillStyle = `rgba(255, 148, 48, ${(0.55 + Math.sin(now * 0.02) * 0.2).toFixed(2)})`;
            c.fillRect(iso.x - 19, iso.y - 5, 7, 5);
            c.fillStyle = `rgba(242, 242, 242, ${(0.72 * (1 - phase)).toFixed(2)})`;
            c.beginPath();
            c.arc(iso.x + 26, iso.y - 43 - phase * 18, 3.5 + phase * 4, 0, Math.PI * 2);
            c.fill();
          }
          if (b.done && b.kind === 'mina' && world.debuffs[b.faction].panaCurent === 0) {
            const glint = Math.floor(frame / 4) % 4;
            c.fillStyle = 'rgba(255, 255, 255, 0.9)';
            c.fillRect(iso.x + 8 + (glint % 2) * 5, iso.y - 8 + (glint >> 1) * 4, 3, 2);
          }
        },
      });
    }

    // Units
    this.lastUnits.length = 0;
    const chanting: Array<{ unit: Unit; iso: { x: number; y: number } }> = [];
    for (const u of world.units) {
      if (fogViewer && !world.isUnitVisibleTo(fogViewer, u)) continue;
      const tx = (u.prevX + (u.x - u.prevX) * alpha) / SUB;
      const ty = (u.prevY + (u.y - u.prevY) * alpha) / SUB;
      const iso = tileToIso(tx, ty, this.elev, undefined, rot);
      if (u.chantLeft > 0 && u.chantTargetId > 0) {
        chanting.push({ unit: u, iso });
      }
      const scr = this.controls.isoToScreen(iso.x, iso.y);
      if (scr.x < -40 || scr.x > this.width + 40 || scr.y < -40 || scr.y > this.height + 40) continue;
      this.lastUnits.push({ unit: u, sx: scr.x, sy: scr.y });

      let anim: UnitAnimState = 'idle';
      if (u.drink > 0 || u.chantLeft > 0) anim = 'work';
      else if (u.stun > 0) anim = 'idle';
      else if (world.isWorking(u)) anim = Math.floor(now / 260) % 2 === 0 ? 'work' : 'idle';
      else if (world.isMoving(u) && Math.floor(now / 160) % 2 === 0) anim = 'walk';

      const sp = this.sprites.getUnit(FACTIONS[u.faction], u.kind, anim, world.era[u.faction]);
      const selected = selectedUnits.has(u.id);
      const r = rotatePoint(tx, ty, this.map.width, this.map.height, rot);
      entities.push({
        depth: r.rx + r.ry + 0.15,
        draw: (c) => {
          if (u.blessedTicks > 0) {
            const pulse = 0.65 + 0.25 * Math.sin(now * 0.008 + u.id);
            c.fillStyle = `rgba(255, 215, 79, ${(pulse * 0.22).toFixed(2)})`;
            c.strokeStyle = `rgba(255, 224, 102, ${pulse.toFixed(2)})`;
            c.lineWidth = 1.5;
            c.beginPath();
            c.ellipse(iso.x, iso.y + 1, 12, 6, 0, 0, Math.PI * 2);
            c.fill();
            c.stroke();
          }
          if (selected) {
            c.strokeStyle = '#fff176';
            c.lineWidth = 1.6;
            c.beginPath();
            c.ellipse(iso.x, iso.y + 1, 10, 5, 0, 0, Math.PI * 2);
            c.stroke();
          }
          if (u.shield > 0) {
            c.strokeStyle = 'rgba(255,255,255,0.9)';
            c.lineWidth = 1.6;
            c.beginPath();
            c.ellipse(iso.x, iso.y + 1, 13, 6.5, 0, 0, Math.PI * 2);
            c.stroke();
          }
          if (u.facing === -1) {
            c.save();
            c.translate(iso.x, iso.y);
            c.scale(-1, 1);
            c.drawImage(sp.image, -sp.anchorX, -sp.anchorY);
            c.restore();
          } else {
            c.drawImage(sp.image, iso.x - sp.anchorX, iso.y - sp.anchorY);
          }
          if (u.chantLeft > 0) {
            const haloPulse = 0.5 + 0.5 * Math.sin(now * 0.012 + u.id);
            c.strokeStyle = `rgba(255, 224, 88, ${(0.72 + 0.25 * haloPulse).toFixed(2)})`;
            c.lineWidth = 1.7;
            c.beginPath();
            c.ellipse(iso.x, iso.y - 31, 6 + haloPulse * 1.4, 2.8 + haloPulse * 0.6, 0, 0, Math.PI * 2);
            c.stroke();
          }
          if (u.carryAmount > 0) {
            const bx = iso.x - u.facing * 7;
            const by = iso.y - 14;
            c.fillStyle = '#1b1b1b';
            c.fillRect(bx - 3, by - 3, 6, 6);
            c.fillStyle = u.carryKind === 'lemn' ? '#8a5a2b' : '#6a3fa0';
            c.fillRect(bx - 2, by - 2, 4, 4);
          }
        },
      });
    }

    entities.sort((a, b) => a.depth - b.depth);
    for (const ent of entities) {
      ent.draw(ctx);
      drawOps++;
    }

    // Dashed golden chant beams from chanting Priests to conversion targets
    if (chanting.length > 0) {
      const unitMap = new Map<number, Unit>();
      for (const u of world.units) unitMap.set(u.id, u);
      ctx.save();
      for (const { unit: p, iso: pIso } of chanting) {
        const target = unitMap.get(p.chantTargetId);
        if (!target || target.hp <= 0 || (fogViewer && !world.isUnitVisibleTo(fogViewer, target))) continue;
        const tTx = (target.prevX + (target.x - target.prevX) * alpha) / SUB;
        const tTy = (target.prevY + (target.y - target.prevY) * alpha) / SUB;
        const tIso = tileToIso(tTx, tTy, this.elev, undefined, rot);
        const pulse = 0.5 + 0.5 * Math.sin(now * 0.014 + p.id);

        ctx.strokeStyle = `rgba(255, 224, 92, ${(0.68 + 0.28 * pulse).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -(now * 0.045);
        ctx.beginPath();
        ctx.moveTo(pIso.x + p.facing * 7, pIso.y - 25);
        ctx.lineTo(tIso.x, tIso.y - 14);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.strokeStyle = `rgba(255, 215, 64, ${(0.55 + 0.35 * pulse).toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(tIso.x, tIso.y + 1, 10 + pulse * 2.5, 5 + pulse * 1.2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Placement isometric diamond preview
    if (placement) {
      const size = BUILDINGS[placement.kind].size;
      let anyUnexplored = false;
      for (const pt of placement.tiles) {
        const unexplored =
          pt.unexplored ?? (fogViewer !== undefined && this.footprintHasUnexplored(world, fogViewer, pt.tx, pt.ty, size));
        if (unexplored) anyUnexplored = true;
        this.traceFootprint(ctx, pt.tx, pt.ty, size, rot);
        if (unexplored) {
          ctx.fillStyle = 'rgba(130, 124, 114, 0.28)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(170, 162, 148, 0.72)';
        } else {
          ctx.fillStyle = pt.ok ? 'rgba(126, 224, 129, 0.38)' : 'rgba(224, 90, 74, 0.42)';
          ctx.fill();
          ctx.strokeStyle = pt.ok ? '#7ee081' : '#e05a4a';
        }
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      const { asset } = this.sprites.getBuilding(placement.kind, FACTIONS[player], world.era[player]);
      const center = tileToIso(placement.tx + size / 2, placement.ty + size / 2, this.elev, undefined, rot);
      ctx.globalAlpha = anyUnexplored ? 0.38 : 0.72;
      ctx.drawImage(asset.image, center.x - asset.anchorX, center.y - asset.anchorY);
      ctx.globalAlpha = 1;
    }

    // 5. Projectile streaks (arrows, musket bullets, cannonballs), smoke puffs & combat sparks
    this.arrows = this.arrows.filter((a) => now - a.bornAt < projectileDurationMs(a.style));
    for (const a of this.arrows) {
      if (!this.isArrowVisible(world, fogViewer, a)) continue;
      const t = (now - a.bornAt) / projectileDurationMs(a.style);
      const z0 = a.style === 'bullet' ? 1.1 : a.style === 'cannonball' ? 0.9 : 2.1;
      const p0 = tileToIso(a.fromTx, a.fromTy, this.elev, this.elev.sample(a.fromTx, a.fromTy) + z0, rot);
      const p1 = tileToIso(a.toTx, a.toTy, this.elev, this.elev.sample(a.toTx, a.toTy) + 0.5, rot);

      if (a.style === 'bullet') {
        if (t < 0.35) {
          ctx.fillStyle = `rgba(255, 224, 112, ${(0.85 * (1 - t / 0.35)).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(p0.x, p0.y, 3.6 * (1 - t / 0.35), 0, Math.PI * 2);
          ctx.fill();
        }
        const cur = arcPoint(p0, p1, t, 3);
        const prev = arcPoint(p0, p1, Math.max(0, t - 0.35), 3);
        ctx.strokeStyle = '#fff5a8';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(cur.x, cur.y);
        ctx.stroke();
      } else if (a.style === 'cannonball') {
        const impactAt = 0.74;
        if (t < impactAt) {
          const ft = t / impactAt;
          const cur = arcPoint(p0, p1, ft, 38);
          const prev = arcPoint(p0, p1, Math.max(0, ft - 0.16), 38);
          ctx.strokeStyle = 'rgba(110, 114, 120, 0.45)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(cur.x, cur.y);
          ctx.stroke();
          ctx.fillStyle = '#22262b';
          ctx.beginPath();
          ctx.arc(cur.x, cur.y, 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#6f7780';
          ctx.beginPath();
          ctx.arc(cur.x - 1, cur.y - 1, 1.2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const ringT = (t - impactAt) / (1 - impactAt);
          const radius = 4 + ringT * 18;
          const alpha = Math.max(0, 0.9 * (1 - ringT));
          ctx.strokeStyle = `rgba(255, 132, 32, ${alpha.toFixed(2)})`;
          ctx.lineWidth = 2.4 * (1 - ringT * 0.45);
          ctx.beginPath();
          ctx.arc(p1.x, p1.y, radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = `rgba(255, 224, 112, ${(alpha * 0.55).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(p1.x, p1.y, Math.max(2, (1 - ringT) * 7), 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const cur = arcPoint(p0, p1, t, 18);
        const prev = arcPoint(p0, p1, Math.max(0, t - 0.18), 18);
        ctx.strokeStyle = '#f5e6b3';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(cur.x, cur.y);
        ctx.stroke();
      }
    }

    this.smokePuffs = this.smokePuffs.filter((p) => now - p.bornAt < SMOKE_MS);
    for (const puff of this.smokePuffs) {
      if (!this.isEffectVisible(world, fogViewer, puff.tx, puff.ty, puff.faction)) continue;
      const age = (now - puff.bornAt) / SMOKE_MS;
      const p = tileToIso(puff.tx, puff.ty, this.elev, undefined, rot);
      const radius = 3.5 + age * 6.5;
      const riseY = p.y - 10 - age * 14;
      const alpha = Math.max(0, 0.58 * (1 - age));
      ctx.fillStyle = `rgba(92, 96, 102, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x + age * 3, riseY, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(155, 160, 168, ${(alpha * 0.65).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x - 2, riseY - 3, radius * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }

    this.sparks = this.sparks.filter((s) => now - s.bornAt < SPARK_MS);
    ctx.fillStyle = '#ffffff';
    for (const s of this.sparks) {
      if (!this.isEffectVisible(world, fogViewer, s.tx, s.ty, s.faction)) continue;
      const p = tileToIso(s.tx, s.ty, this.elev, undefined, rot);
      const r = 2 + ((now - s.bornAt) / SPARK_MS) * 5;
      ctx.fillRect(p.x - r, p.y - 12, r * 2, 2);
      ctx.fillRect(p.x - 1, p.y - 12 - r, 2, r * 2);
    }

    ctx.restore();

    // 6. Screen-space UI bars, garrison pips, rally lines, box selection marquee
    this.drawScreenOverlay(state);
    this.lastDrawOps = drawOps;
  }

  /** Shift-click route of a selected unit: dashed legs (green move, red attack-move) with a dot per waypoint. */
  private drawRoute(u: Unit, sx: number, sy: number): void {
    const ctx = this.ctx;
    const w = this.map.width;
    let x = sx;
    let y = sy;
    const goal = u.path.length > 0 ? u.path[u.path.length - 1]! : -1;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    if (goal !== -1) {
      const p = this.tileToScreen((goal % w) + 0.5, Math.floor(goal / w) + 0.5, 0.1);
      ctx.strokeStyle = u.order.type === 'move' ? 'rgba(126, 224, 129, 0.8)' : 'rgba(224, 90, 74, 0.8)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      x = p.x;
      y = p.y;
    }
    for (let i = 0; i + 2 < u.waypoints.length; i += 3) {
      const p = this.tileToScreen(u.waypoints[i]! + 0.5, u.waypoints[i + 1]! + 0.5, 0.1);
      const color = u.waypoints[i + 2] === 1 ? 'rgba(224, 90, 74, 0.9)' : 'rgba(126, 224, 129, 0.9)';
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(p.x) - 3, Math.round(p.y) - 3, 6, 6);
      x = p.x;
      y = p.y;
    }
    ctx.setLineDash([]);
  }

  private drawScreenOverlay(state: IsoFrameState): void {
    const ctx = this.ctx;
    const { world, player, fogViewer, selectedUnits, selectedBuilding } = state;
    const zoom = this.controls.zoom;

    const drawBar = (sx: number, sy: number, w: number, frac: number, color: string) => {
      const x = Math.round(sx - w / 2);
      const y = Math.round(sy);
      ctx.fillStyle = '#1b1b1b';
      ctx.fillRect(x, y, w, 5);
      ctx.fillStyle = color;
      ctx.fillRect(x + 1, y + 1, Math.max(0, Math.round((w - 2) * Math.max(0, Math.min(1, frac)))), 3);
    };

    for (const item of this.lastUnits) {
      const u = item.unit;
      const sel = selectedUnits.has(u.id);
      if (sel && u.faction === player && u.waypoints.length > 0) this.drawRoute(u, item.sx, item.sy);
      if (sel || u.hp < u.maxHp) {
        drawBar(item.sx, item.sy - 32 * zoom, 22, u.hp / u.maxHp, u.faction === player ? '#7ee081' : '#e05a4a');
      }
      if (u.stun > 0 && u.drink === 0) {
        ctx.fillStyle = '#1b1b1b';
        ctx.fillRect(item.sx - 3, item.sy - 46 * zoom, 6, 12);
        ctx.fillStyle = '#fff176';
        ctx.fillRect(item.sx - 1, item.sy - 44 * zoom, 2, 5);
        ctx.fillRect(item.sx - 1, item.sy - 37 * zoom, 2, 2);
      }
    }

    for (const b of world.buildings) {
      if (fogViewer && !world.isBuildingVisibleTo(fogViewer, b)) continue;
      const def = BUILDINGS[b.kind];
      const cx = b.tx + def.size / 2;
      const cy = b.ty + def.size / 2;
      const barZ =
        b.kind === 'pod'
          ? 0.9
          : b.kind === 'turn' || b.kind === 'curte' || b.kind === 'biserica' || isMonumentKind(b.kind)
            ? 2.6
            : 1.7;
      const top = this.tileToScreen(cx, cy, barZ);
      const sel = selectedBuilding === b.id;

      if (!b.done) {
        const total = totalBuildTicks(b);
        drawBar(top.x, top.y - 6, 36, 1 - b.buildLeft / total, '#fff176');
      } else if (b.researching && (b.researchLeft ?? 0) > 0) {
        const tech = TECHS[b.researching];
        const total = Math.max(1, Math.floor((tech.researchTicks * FACTIONS[b.faction].buildTimePercent) / 100));
        drawBar(top.x, top.y - 6, 36, 1 - (b.researchLeft ?? 0) / total, '#64b5f6');
      } else if (b.advanceLeft > 0) {
        const next = ERAS[world.era[b.faction] + 1];
        const total = next ? Math.max(1, Math.floor((next.advanceTicks * FACTIONS[b.faction].buildTimePercent) / 100)) : 1;
        drawBar(top.x, top.y - 6, 36, 1 - b.advanceLeft / total, '#64b5f6');
      }

      if (sel || b.hp < b.maxHp) {
        drawBar(top.x, top.y - 13, 38, b.hp / b.maxHp, b.faction === player ? '#7ee081' : '#e05a4a');
      }

      const garrisoned = world.garrisonCount(b);
      if (b.done && garrisoned > 0) {
        for (let i = 0; i < garrisoned; i++) {
          const px = Math.round(top.x - (garrisoned * 7) / 2 + i * 7);
          const py = Math.round(top.y - 22);
          ctx.fillStyle = '#1b1b1b';
          ctx.fillRect(px - 1, py - 1, 6, 6);
          ctx.fillStyle = '#f2c230';
          ctx.fillRect(px, py, 4, 4);
        }
      }

      if (sel && b.rally && b.faction === player) {
        const p0 = this.tileToScreen(cx, cy, 0.2);
        const p1 = this.tileToScreen(b.rally.tx + 0.5, b.rally.ty + 0.5, 0.1);
        ctx.strokeStyle = 'rgba(126, 224, 129, 0.9)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#7ee081';
        ctx.fillRect(p1.x - 2, p1.y - 12, 2, 12);
        ctx.fillRect(p1.x, p1.y - 12, 9, 6);
      }
    }

    const box = this.controls.selectionBoxScreen();
    if (box) {
      ctx.fillStyle = 'rgba(255, 241, 118, 0.16)';
      ctx.fillRect(box.x, box.y, box.width, box.height);
      ctx.strokeStyle = 'rgba(255, 241, 118, 0.95)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(box.x, box.y, box.width, box.height);
    }
  }

  destroy(): void {
    this.ac.abort();
    this.controls.destroy();
    this.chunks.clear();
    this.canvas.remove();
  }
}
