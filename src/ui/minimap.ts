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

function hexColor(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

/**
 * Whole-country overview: one pixel per tile. Tap or drag on it to move the
 * camera. This is also where the shape of Romania is plain to see.
 */
export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly base: ImageData;
  private readonly map: GameMap;
  private readonly ac = new AbortController();

  constructor(
    canvas: HTMLCanvasElement,
    private readonly world: World,
    onJump: (tileX: number, tileY: number) => void,
  ) {
    this.map = world.map;
    canvas.width = this.map.width;
    canvas.height = this.map.height;
    canvas.style.aspectRatio = `${this.map.width} / ${this.map.height}`;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    this.ctx = ctx;
    this.base = ctx.createImageData(this.map.width, this.map.height);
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
    const { tiles, regions } = this.map;
    const data = this.base.data;
    for (let i = 0; i < tiles.length; i++) {
      const terrain = tiles[i] as Terrain;
      const rgb = terrain === Terrain.Grass ? REGION_GRASS[regions[i] as Region] : TERRAIN_RGB[terrain];
      data[i * 4] = rgb[0];
      data[i * 4 + 1] = rgb[1];
      data[i * 4 + 2] = rgb[2];
      data[i * 4 + 3] = 255;
    }
  }

  /** Draw terrain, buildings, units and the camera frame (tile rect or rotated isometric quad). */
  render(
    view:
      | { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
      | { readonly quad: ReadonlyArray<{ readonly tx: number; readonly ty: number }> },
  ): void {
    const ctx = this.ctx;
    ctx.putImageData(this.base, 0, 0);
    for (const b of this.world.buildings) {
      const size = BUILDINGS[b.kind].size;
      ctx.fillStyle = '#1b1b1b';
      ctx.fillRect(b.tx - 1, b.ty - 1, size + 2, size + 2);
      ctx.fillStyle = hexColor(FACTIONS[b.faction].color);
      ctx.fillRect(b.tx, b.ty, size, size);
    }
    for (const u of this.world.units) {
      const x = Math.floor(u.x / SUB);
      const y = Math.floor(u.y / SUB);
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
      const cx = b.tx + size / 2;
      const cy = b.ty + size / 2;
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
      ctx.moveTo(view.quad[0]!.tx, view.quad[0]!.ty);
      for (let i = 1; i < view.quad.length; i++) {
        ctx.lineTo(view.quad[i]!.tx, view.quad[i]!.ty);
      }
      ctx.closePath();
      ctx.stroke();
    } else if ('x' in view) {
      ctx.strokeRect(
        Math.floor(view.x) + 0.5,
        Math.floor(view.y) + 0.5,
        Math.max(2, Math.floor(view.width)),
        Math.max(2, Math.floor(view.height)),
      );
    }
  }
}
