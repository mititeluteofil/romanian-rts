import { Region } from '../data/romania';
import { Terrain, type GameMap } from '../sim/map';
import { hash2 } from '../sim/rng';

/** Base 2:1 isometric tile dimensions in logical world pixels (at zoom 1). */
export const ISO_TILE_W = 44;
export const ISO_TILE_H = 22;
export const ISO_HALF_W = ISO_TILE_W / 2;
export const ISO_HALF_H = ISO_TILE_H / 2;
export const ISO_ELEV_PX = 18;

/** Pixel-per-tile factor used by SaveGame v1 camera coordinates for backward compatibility. */
export const LEGACY_SAVE_TILE_PX = 16;

export interface ElevationField {
  readonly width: number;
  readonly height: number;
  /** Height per tile center (width * height). */
  readonly tileHeight: Float32Array;
  /** Smooth height at grid corners ((width + 1) * (height + 1)) for isometric slopes. */
  readonly cornerHeight: Float32Array;
  sample(tx: number, ty: number): number;
}

/** Deterministic value noise in [0, 1]. */
function smoothNoise(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const v = (ix: number, iy: number) => hash2(seed, ix, iy) / 4294967296;
  const top = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
  const bot = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
  return top + (bot - top) * sy;
}

/**
 * Computes a deterministic elevation map for Romania:
 * - Carpathian mountains rise smoothly from foothills to jagged snow peaks
 * - Mountain passes remain low and traversable
 * - Rivers and the Black Sea sit recessed below the plains
 * - Principalities have subtle rolling countryside
 */
export function computeElevationField(map: GameMap): ElevationField {
  const { width, height, tiles } = map;
  const n = width * height;
  const mtnDepth = new Int16Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;

  mtnDepth.fill(-1);
  for (let i = 0; i < n; i++) {
    if (tiles[i] !== Terrain.Mountain) {
      mtnDepth[i] = 0;
      queue[tail++] = i;
    }
  }
  const dirs = [1, -1, width, -width];
  while (head < tail) {
    const idx = queue[head++]!;
    const d = mtnDepth[idx]! + 1;
    const x = idx % width;
    for (let k = 0; k < 4; k++) {
      const next = idx + dirs[k]!;
      if (next < 0 || next >= n) continue;
      if (k === 0 && x === width - 1) continue;
      if (k === 1 && x === 0) continue;
      if (mtnDepth[next] === -1) {
        mtnDepth[next] = d;
        queue[tail++] = next;
      }
    }
  }

  const footDist = new Int16Array(n);
  footDist.fill(99);
  head = 0;
  tail = 0;
  for (let i = 0; i < n; i++) {
    if (tiles[i] === Terrain.Mountain) {
      footDist[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const idx = queue[head++]!;
    const d = footDist[idx]! + 1;
    if (d > 4) continue;
    const x = idx % width;
    for (let k = 0; k < 4; k++) {
      const next = idx + dirs[k]!;
      if (next < 0 || next >= n) continue;
      if (k === 0 && x === width - 1) continue;
      if (k === 1 && x === 0) continue;
      if (footDist[next]! > d) {
        footDist[next] = d;
        queue[tail++] = next;
      }
    }
  }

  const tileHeight = new Float32Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const t = tiles[i] as Terrain;
      const rolling = smoothNoise(701, x / 9, y / 9) * 0.22 + smoothNoise(919, x / 3.5, y / 3.5) * 0.08;
      if (t === Terrain.Water) {
        tileHeight[i] = -0.45;
      } else if (t === Terrain.Ford) {
        tileHeight[i] = -0.14;
      } else if (t === Terrain.Abroad) {
        tileHeight[i] = -0.18 + rolling * 0.25;
      } else if (t === Terrain.Mountain) {
        const depth = Math.max(1, mtnDepth[i]!);
        const ridge = smoothNoise(313, x / 2.2, y / 2.2);
        const crag = (hash2(419, x, y) / 4294967296) * 0.45;
        tileHeight[i] = 0.75 + Math.pow(depth, 0.85) * 0.72 + ridge * 0.85 + crag;
      } else {
        const fd = footDist[i]!;
        const foothill = fd <= 4 ? (4 - fd) * 0.12 : 0;
        const plateau = map.regions[i] === Region.Ardeal ? 0.14 : 0;
        tileHeight[i] = rolling + foothill + plateau;
      }
    }
  }

  const cw = width + 1;
  const ch = height + 1;
  const cornerHeight = new Float32Array(cw * ch);
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 0; dy++) {
        for (let dx = -1; dx <= 0; dx++) {
          const tx = cx + dx;
          const ty = cy + dy;
          if (tx >= 0 && tx < width && ty >= 0 && ty < height) {
            sum += tileHeight[ty * width + tx]!;
            count++;
          }
        }
      }
      cornerHeight[cy * cw + cx] = count > 0 ? sum / count : 0;
    }
  }

  const smoothed = new Float32Array(cornerHeight);
  for (let cy = 1; cy < ch - 1; cy++) {
    for (let cx = 1; cx < cw - 1; cx++) {
      const idx = cy * cw + cx;
      const c = cornerHeight[idx]!;
      const avg =
        (c * 4 +
          cornerHeight[idx - 1]! +
          cornerHeight[idx + 1]! +
          cornerHeight[idx - cw]! +
          cornerHeight[idx + cw]!) /
        8;
      smoothed[idx] = c < -0.25 || c > 2.2 ? c * 0.7 + avg * 0.3 : avg;
    }
  }

  const sample = (tx: number, ty: number): number => {
    const cx = Math.max(0, Math.min(width - 0.001, tx));
    const cy = Math.max(0, Math.min(height - 0.001, ty));
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const fx = cx - x0;
    const fy = cy - y0;
    const h00 = smoothed[y0 * cw + x0]!;
    const h10 = smoothed[y0 * cw + x0 + 1]!;
    const h01 = smoothed[(y0 + 1) * cw + x0]!;
    const h11 = smoothed[(y0 + 1) * cw + x0 + 1]!;
    const top = h00 + (h10 - h00) * fx;
    const bot = h01 + (h11 - h01) * fx;
    return top + (bot - top) * fy;
  };

  return { width, height, tileHeight, cornerHeight: smoothed, sample };
}

/** Forward 2:1 isometric projection from tile space (tx, ty) + elevation to isometric pixels. */
export function tileToIso(
  tx: number,
  ty: number,
  elev: ElevationField,
  elevOverride?: number,
): { x: number; y: number } {
  const h = elevOverride ?? elev.sample(tx, ty);
  return {
    x: (tx - ty) * ISO_HALF_W,
    y: (tx + ty) * ISO_HALF_H - h * ISO_ELEV_PX,
  };
}

/**
 * Inverse 2:1 isometric projection with iterative elevation refinement so taps
 * on sloped hills and Carpathian ridges resolve accurately to tile coordinates.
 */
export function isoToTile(wx: number, wy: number, elev: ElevationField): { tx: number; ty: number } {
  let h = 0;
  let tx = 0;
  let ty = 0;
  for (let i = 0; i < 6; i++) {
    const adjY = wy + h * ISO_ELEV_PX;
    tx = (wx / ISO_HALF_W + adjY / ISO_HALF_H) * 0.5;
    ty = (adjY / ISO_HALF_H - wx / ISO_HALF_W) * 0.5;
    const nextH = elev.sample(tx, ty);
    // Damped update avoids oscillation on very steep mountain cliffs
    h = h * 0.35 + nextH * 0.65;
  }
  return { tx, ty };
}

export type RgbTuple = readonly [number, number, number];

export const REGION_GRASS_RGB: Readonly<Record<Region, RgbTuple>> = {
  [Region.None]: [90, 128, 72],
  [Region.Ardeal]: [88, 152, 68],
  [Region.Moldova]: [142, 158, 74],
  [Region.TaraRomaneasca]: [118, 162, 70],
  [Region.Dobrogea]: [188, 174, 110],
};

export function hexToCss(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
