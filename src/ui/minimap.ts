import { BUILDINGS } from '../data/buildings';
import { FACTIONS } from '../data/factions';
import { Region } from '../data/romania';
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
        ((event.clientX - rect.left) / rect.width) * (this.displayWidth / this.displayScale),
        ((event.clientY - rect.top) / rect.height) * (this.displayHeight / this.displayScale),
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

  /** Draw terrain, buildings, units and the camera frame (tile rect or rotated isometric quad). */
  render(
    view:
      | { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
      | { readonly quad: ReadonlyArray<{ readonly tx: number; readonly ty: number }> },
  ): void {
    const ctx = this.ctx;
    const s = this.displayScale;
    ctx.putImageData(this.base, 0, 0);
    for (const b of this.world.buildings) {
      const size = Math.max(1, BUILDINGS[b.kind].size * s);
      const bx = b.tx * s;
      const by = b.ty * s;
      ctx.fillStyle = '#1b1b1b';
      ctx.fillRect(bx - 1, by - 1, size + 2, size + 2);
      ctx.fillStyle = hexColor(FACTIONS[b.faction].color);
      ctx.fillRect(bx, by, size, size);
    }
    for (const u of this.world.units) {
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
  }
}
