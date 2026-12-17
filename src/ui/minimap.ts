import { BUILDINGS } from '../data/buildings';
import { FACTIONS, type FactionId } from '../data/factions';
import { Region } from '../data/romania';
import type { CameraRotation } from '../render/elevation';
import { Terrain, type GameMap } from '../sim/map';
import { SUB, type World } from '../sim/world';

type Rgb = readonly [number, number, number];

/** Meadow colour per principality, so the regions read at a glance. */
const REGION_GRASS: Readonly<Record<Region, Rgb>> = {
  [Region.None]: [63, 61, 51],
  [Region.Ardeal]: [102, 168, 79],
  [Region.Moldova]: [201, 176, 86],
  [Region.TaraRomaneasca]: [150, 186, 78],
  [Region.Dobrogea]: [222, 196, 132],
};

const TERRAIN_RGB: Readonly<Record<Terrain, Rgb>> = {
  [Terrain.Grass]: [102, 168, 79],
  [Terrain.Forest]: [40, 100, 52],
  [Terrain.Water]: [47, 111, 176],
  [Terrain.Mountain]: [168, 168, 160],
  [Terrain.Abroad]: [52, 50, 42],
  [Terrain.Ford]: [140, 190, 230],
};

const MAX_MINIMAP_WIDTH = 216;
const UNEXPLORED_RGB: Rgb = [20, 18, 16];
const EXPLORED_DIM = 0.48;

function hexColor(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

/**
 * Whole-country overview: one pixel per tile (downsampled onto max 216px width on
 * 432×312 maps). Tap or drag on it to move the camera.
 */
export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly base: ImageData;
  private readonly map: GameMap;
  private readonly displayWidth: number;
  private readonly displayHeight: number;
  private readonly displayScale: number;
  private readonly ac = new AbortController();
  private foggedBase: ImageData | null = null;
  private foggedVersion = -1;
  private foggedViewer: FactionId | undefined;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly world: World,
    onJump: (tileX: number, tileY: number) => void,
  ) {
    this.map = world.map;
    this.displayScale = this.map.width > MAX_MINIMAP_WIDTH ? MAX_MINIMAP_WIDTH / this.map.width : 1;
    this.displayWidth = Math.max(1, Math.round(this.map.width * this.displayScale));
    this.displayHeight = Math.max(1, Math.round(this.map.height * this.displayScale));
    canvas.width = this.displayWidth;
    canvas.height = this.displayHeight;
    canvas.style.aspectRatio = `${this.map.width} / ${this.map.height}`;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    this.ctx = ctx;
    this.base = ctx.createImageData(this.displayWidth, this.displayHeight);
    this.refreshBase();

    const jump = (event: PointerEvent): void => {
      const rect = canvas.getBoundingClientRect();
      onJump(
        ((event.clientX - rect.left) / rect.width) * this.map.width,
        ((event.clientY - rect.top) / rect.height) * this.map.height,
      );
    };
    canvas.addEventListener(
      'pointerdown',
      (event) => {
        canvas.setPointerCapture(event.pointerId);
        jump(event);
      },
      { signal: this.ac.signal },
    );
    canvas.addEventListener(
      'pointermove',
      (event) => {
        if (canvas.hasPointerCapture(event.pointerId)) jump(event);
      },
      { signal: this.ac.signal },
    );
  }

  destroy(): void {
    this.ac.abort();
  }

  /** Rebuild the terrain layer; call when tiles change (a forest is cut down). */
  refreshBase(): void {
    this.foggedVersion = -1;
    const { tiles, regions, width, height } = this.map;
    const data = this.base.data;
    if (this.displayScale === 1) {
      for (let i = 0; i < tiles.length; i++) {
        const terrain = tiles[i] as Terrain;
        const rgb = terrain === Terrain.Grass ? REGION_GRASS[regions[i] as Region] : TERRAIN_RGB[terrain];
        data[i * 4] = rgb[0];
        data[i * 4 + 1] = rgb[1];
        data[i * 4 + 2] = rgb[2];
        data[i * 4 + 3] = 255;
      }
      return;
    }

    const dw = this.displayWidth;
    const dh = this.displayHeight;
    const inv = 1 / this.displayScale;
    for (let dy = 0; dy < dh; dy++) {
      const ty = Math.min(height - 1, Math.floor((dy + 0.5) * inv));
      const rowOff = ty * width;
      const outRow = dy * dw;
      for (let dx = 0; dx < dw; dx++) {
        const tx = Math.min(width - 1, Math.floor((dx + 0.5) * inv));
        const ti = rowOff + tx;
        const terrain = tiles[ti] as Terrain;
        const rgb = terrain === Terrain.Grass ? REGION_GRASS[regions[ti] as Region] : TERRAIN_RGB[terrain];
        const oi = (outRow + dx) * 4;
        data[oi] = rgb[0];
        data[oi + 1] = rgb[1];
        data[oi + 2] = rgb[2];
        data[oi + 3] = 255;
      }
    }
  }

  private getFoggedBase(viewer: FactionId): ImageData {
    if (this.world.vedenieTicks[viewer] > 0) {
      return this.base;
    }
    const ver = this.world.fogVersionFor(viewer);
    if (this.foggedBase && this.foggedVersion === ver && this.foggedViewer === viewer) {
      return this.foggedBase;
    }
    if (!this.foggedBase) {
      this.foggedBase = this.ctx.createImageData(this.displayWidth, this.displayHeight);
    }
    const src = this.base.data;
    const dst = this.foggedBase.data;
    const { width, height } = this.map;
    const dw = this.displayWidth;
    const dh = this.displayHeight;
    const inv = this.displayScale === 1 ? 1 : 1 / this.displayScale;
    const cells = this.world.fog.cells;
    const expBit = this.world.fog.exploredBit(viewer);
    const visBit = this.world.fog.visibleBit(viewer);
    for (let dy = 0; dy < dh; dy++) {
      const ty = this.displayScale === 1 ? dy : Math.min(height - 1, Math.floor((dy + 0.5) * inv));
      const outRow = dy * dw;
      const cellRow = ty * width;
      for (let dx = 0; dx < dw; dx++) {
        const tx = this.displayScale === 1 ? dx : Math.min(width - 1, Math.floor((dx + 0.5) * inv));
        const oi = (outRow + dx) * 4;
        const cell = cells[cellRow + tx]!;
        if ((cell & visBit) !== 0) {
          dst[oi] = src[oi]!;
          dst[oi + 1] = src[oi + 1]!;
          dst[oi + 2] = src[oi + 2]!;
        } else if ((cell & expBit) !== 0) {
          dst[oi] = Math.floor(src[oi]! * EXPLORED_DIM);
          dst[oi + 1] = Math.floor(src[oi + 1]! * EXPLORED_DIM);
          dst[oi + 2] = Math.floor(src[oi + 2]! * EXPLORED_DIM);
        } else {
          dst[oi] = UNEXPLORED_RGB[0];
          dst[oi + 1] = UNEXPLORED_RGB[1];
          dst[oi + 2] = UNEXPLORED_RGB[2];
        }
        dst[oi + 3] = 255;
      }
    }
    this.foggedVersion = ver;
    this.foggedViewer = viewer;
    return this.foggedBase;
  }

  /** Draw terrain, buildings, units, camera quad, and mini North compass badge. */
  render(
    view:
      | { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
      | { readonly quad: ReadonlyArray<{ readonly tx: number; readonly ty: number }> },
    rotation: CameraRotation = 0,
    viewer?: FactionId,
  ): void {
    const ctx = this.ctx;
    const s = this.displayScale;
    const bg = viewer ? this.getFoggedBase(viewer) : this.base;
    ctx.putImageData(bg, 0, 0);
    for (const b of this.world.buildings) {
      if (viewer && !this.world.isBuildingVisibleTo(viewer, b)) continue;
      const size = Math.max(1, BUILDINGS[b.kind].size * s);
      const bx = b.tx * s;
      const by = b.ty * s;
      ctx.fillStyle = '#1b1b1b';
      ctx.fillRect(bx - 1, by - 1, size + 2, size + 2);
      ctx.fillStyle = hexColor(FACTIONS[b.faction].color);
      ctx.fillRect(bx, by, size, size);
    }
    for (const u of this.world.units) {
      if (viewer && !this.world.isUnitVisibleTo(viewer, u)) continue;
      const x = Math.floor((u.x / SUB) * s);
      const y = Math.floor((u.y / SUB) * s);
      ctx.fillStyle = '#1b1b1b';
      ctx.fillRect(x - 2, y - 2, 5, 5);
      ctx.fillStyle = hexColor(FACTIONS[u.faction].color);
      ctx.fillRect(x - 1, y - 1, 3, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, 1, 1);
    }
    const nowMs = typeof performance !== 'undefined' ? performance.now() : this.world.tick * 100;
    const beaconPulse = 0.5 + 0.5 * Math.sin(nowMs * 0.008);
    for (const b of this.world.buildings) {
      if (!b.done || b.kind !== 'biserica' || this.world.faithCountdown[b.faction] <= 0) continue;
      const size = BUILDINGS[b.kind].size;
      const cx = (b.tx + size / 2) * s;
      const cy = (b.ty + size / 2) * s;
      ctx.strokeStyle = `rgba(255, 215, 64, ${(0.55 + 0.45 * beaconPulse).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 3 + beaconPulse * 3.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#fff176';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = '#fff176';
    ctx.lineWidth = 1.25;
    if ('quad' in view && view.quad.length >= 3) {
      ctx.beginPath();
      ctx.moveTo(view.quad[0]!.tx * s, view.quad[0]!.ty * s);
      for (let i = 1; i < view.quad.length; i++) {
        ctx.lineTo(view.quad[i]!.tx * s, view.quad[i]!.ty * s);
      }
      ctx.closePath();
      ctx.stroke();
    } else if ('x' in view) {
      ctx.strokeRect(
        Math.floor(view.x * s) + 0.5,
        Math.floor(view.y * s) + 0.5,
        Math.max(2, Math.floor(view.width * s)),
        Math.max(2, Math.floor(view.height * s)),
      );
    }

    this.drawCompass(rotation);
  }

  /** Crisp mini 'N' compass badge in the top-left corner indicating viewport North across 90° rotations. */
  private drawCompass(rotation: CameraRotation): void {
    const ctx = this.ctx;
    const r = this.displayWidth >= 180 ? 9 : 8;
    const cx = r + 5;
    const cy = r + 5;
    // As camera turns clockwise (rot 0->1->2->3), viewport North turns counter-clockwise (Up->Left->Down->Right).
    const dirs: ReadonlyArray<readonly [number, number]> = [
      [0, -1],
      [-1, 0],
      [0, 1],
      [1, 0],
    ];
    const [ux, uy] = dirs[rotation]!;
    const px = -uy;
    const py = ux;

    ctx.save();
    ctx.fillStyle = 'rgba(14, 18, 15, 0.84)';
    ctx.strokeStyle = 'rgba(201, 162, 39, 0.85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pointer triangle on outer perimeter pointing toward viewport North
    const tipX = cx + ux * (r + 3.5);
    const tipY = cy + uy * (r + 3.5);
    const baseX = cx + ux * (r - 1.5);
    const baseY = cy + uy * (r - 1.5);
    ctx.fillStyle = '#fff176';
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX + px * 3.2, baseY + py * 3.2);
    ctx.lineTo(baseX - px * 3.2, baseY - py * 3.2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff7dc';
    ctx.font = `bold ${r >= 9 ? 9 : 8}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, cy + 0.5);
    ctx.restore();
  }
}
