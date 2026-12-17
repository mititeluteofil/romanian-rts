import { BUILDINGS, type BuildingKind } from '../data/buildings';
import { ALL_FACTION_IDS, type FactionId, type UnitKind } from '../data/factions';

/** 0 = Unexplored, 1 = Explored Shroud, 2 = Live Vision. */
export type FogState = 0 | 1 | 2;

const SUB = 256;
const EXPLORED_MASK = 0x3f;
export const ALL_FACTIONS_FOG_MASK = EXPLORED_MASK;

const FACTION_INDEX: Readonly<Record<FactionId, number>> = {
  ardeal: ALL_FACTION_IDS.indexOf('ardeal'),
  moldova: ALL_FACTION_IDS.indexOf('moldova'),
  tara: ALL_FACTION_IDS.indexOf('tara'),
  oltenia: ALL_FACTION_IDS.indexOf('oltenia'),
  dobrogea: ALL_FACTION_IDS.indexOf('dobrogea'),
  otomani: ALL_FACTION_IDS.indexOf('otomani'),
};

/** Single explored bitmask (`1 << fIdx`) for `faction`, or `0` if unknown. */
export function fogFactionBit(faction: FactionId): number {
  const fIdx = FACTION_INDEX[faction];
  return fIdx !== undefined && fIdx >= 0 ? 1 << fIdx : 0;
}

export interface FogUnitSource {
  readonly faction: FactionId;
  readonly kind: UnitKind;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
}

export interface FogBuildingSource {
  readonly faction: FactionId;
  readonly kind: BuildingKind;
  readonly tx: number;
  readonly ty: number;
  readonly hp: number;
  readonly done: boolean;
}

/** Deterministic circular sight radius in tiles for a unit kind. */
export function unitSightRadius(kind: UnitKind, hasTintaSticla: boolean): number {
  switch (kind) {
    case 'iscoada':
      return 11;
    case 'calaras':
    case 'tun':
      return 8;
    case 'arcas':
      return hasTintaSticla ? 8 : 7;
    case 'ostas':
    case 'preot':
    case 'stegar':
    case 'smecher':
      return 7;
    case 'berbec':
    case 'taran':
      return 6;
  }
}

/** Deterministic circular sight radius in tiles for a finished building or unfinished blueprint. */
export function buildingSightRadius(kind: BuildingKind, done: boolean): number {
  if (!done) return 4;
  switch (kind) {
    case 'turn':
      return 12;
    case 'curte':
    case 'monument_0':
    case 'monument_1':
    case 'monument_2':
    case 'monument_3':
    case 'monument_4':
      return 9;
    case 'biserica':
    case 'mall':
      return 8;
    case 'tabara':
    case 'poligon':
    case 'grajd':
    case 'asediu':
      return 7;
    case 'han':
    case 'bloc':
    case 'casa':
    case 'cazan':
    case 'gater':
    case 'mina':
    case 'uzina':
    case 'cherhana':
    case 'livada':
      return 6;
    case 'zid':
    case 'poarta':
    case 'pod':
      return 4;
  }
}

const DISK_CACHE = new Map<number, ReadonlyArray<readonly [number, number]>>();
const ROW_SPAN_CACHE = new Map<number, Int16Array>();

/** Precomputed static disk offsets `(dx, dy)` satisfying `dx*dx + dy*dy <= r*r`, cached by integer radius. */
export function diskOffsets(radius: number): ReadonlyArray<readonly [number, number]> {
  const r = Math.max(0, Math.floor(radius));
  const cached = DISK_CACHE.get(r);
  if (cached) return cached;
  const pts: [number, number][] = [];
  const r2 = r * r;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy <= r2) pts.push([dx || 0, dy || 0]);
    }
  }
  DISK_CACHE.set(r, pts);
  return pts;
}

/** Row-wise `[dy, maxDx]` pairs derived from `diskOffsets(r)` for cache-friendly contiguous stamping. */
function diskRowSpans(radius: number): Int16Array {
  const r = Math.max(0, Math.floor(radius));
  const cached = ROW_SPAN_CACHE.get(r);
  if (cached) return cached;
  const offsets = diskOffsets(r);
  const byRow = new Map<number, number>();
  for (const [dx, dy] of offsets) {
    const absDx = dx < 0 ? -dx : dx;
    const prev = byRow.get(dy);
    if (prev === undefined || absDx > prev) byRow.set(dy, absDx);
  }
  const packed = new Int16Array(byRow.size * 2);
  let k = 0;
  for (const [dy, maxDx] of byRow) {
    packed[k++] = dy;
    packed[k++] = maxDx;
  }
  ROW_SPAN_CACHE.set(r, packed);
  return packed;
}

/** Encode low 6 Explored bits of `cells` as `[mask, runLen, ...]` RLE pairs. */
export function encodeExploredRle(cells: Uint16Array): number[] {
  const len = cells.length;
  if (len === 0) return [];
  const out: number[] = [];
  let curMask = cells[0]! & EXPLORED_MASK;
  let run = 1;
  for (let i = 1; i < len; i++) {
    const mask = cells[i]! & EXPLORED_MASK;
    if (mask === curMask) {
      run++;
    } else {
      out.push(curMask, run);
      curMask = mask;
      run = 1;
    }
  }
  out.push(curMask, run);
  return out;
}

/** Restore low 6 Explored bits from `[mask, runLen, ...]` RLE pairs, safely ignoring truncated or corrupt data. */
export function decodeExploredRle(rle: readonly number[], cells: Uint16Array): void {
  const len = cells.length;
  for (let i = 0; i < len; i++) cells[i] = cells[i]! & ~EXPLORED_MASK;
  let pos = 0;
  for (let j = 0; j + 1 < rle.length && pos < len; j += 2) {
    const rawMask = rle[j]!;
    const rawLen = rle[j + 1]!;
    if (!Number.isFinite(rawLen) || rawLen <= 0) continue;
    const run = Math.floor(rawLen);
    if (run <= 0) continue;
    const mask = (Number.isFinite(rawMask) ? Math.floor(rawMask) : 0) & EXPLORED_MASK;
    const end = Math.min(len, pos + run);
    for (; pos < end; pos++) {
      cells[pos] = (cells[pos]! & ~EXPLORED_MASK) | mask;
    }
  }
}

/** Deterministic FNV-1a hash of the low 6 Explored bits across `cells`. */
export function exploredChecksum(cells: Uint16Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < cells.length; i++) {
    h ^= cells[i]! & EXPLORED_MASK;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Deterministic bitpacked 3-state Fog of War grid (`Unexplored`, `Explored`, `Visible`).
 * Low 6 bits (`0..5`) persist Explored state per `ALL_FACTION_IDS`; high 6 bits (`8..13`) store live Visible state.
 */
export class FogOfWar {
  readonly width: number;
  readonly height: number;
  readonly cells: Uint16Array;
  private readonly factionVersions = new Uint32Array(ALL_FACTION_IDS.length);
  version = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.cells = new Uint16Array(width * height);
  }

  /** Clear live Vision bits and stamp circular sight disks for living units and buildings of factions in `dirtyMask`. */
  recompute(
    units: readonly FogUnitSource[],
    buildings: readonly FogBuildingSource[],
    hasTintaSticla: (faction: FactionId) => boolean = () => false,
    dirtyMask = EXPLORED_MASK,
  ): void {
    const mask = dirtyMask & EXPLORED_MASK;
    if (mask === 0) return;

    const cells = this.cells;
    const keepMask = (~(mask << 8)) & 0xffff;
    for (let i = 0; i < cells.length; i++) {
      cells[i] = cells[i]! & keepMask;
    }

    const w = this.width;
    const h = this.height;
    if (w <= 0 || h <= 0) {
      this.bumpVersionMask(mask);
      return;
    }

    const tintaByFaction = ALL_FACTION_IDS.map((f) => hasTintaSticla(f));
    const maxX = w - 1;
    const maxY = h - 1;

    for (let i = 0; i < units.length; i++) {
      const u = units[i]!;
      if (u.hp <= 0) continue;
      const fIdx = FACTION_INDEX[u.faction];
      if (fIdx === undefined || fIdx < 0 || (mask & (1 << fIdx)) === 0) continue;
      const tx = Math.max(0, Math.min(maxX, Math.floor(u.x / SUB)));
      const ty = Math.max(0, Math.min(maxY, Math.floor(u.y / SUB)));
      const r = unitSightRadius(u.kind, tintaByFaction[fIdx]!);
      const stamp = (1 << fIdx) | (1 << (fIdx + 8));
      this.stampDisk(tx, ty, r, stamp);
    }

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i]!;
      if (b.hp <= 0) continue;
      const fIdx = FACTION_INDEX[b.faction];
      if (fIdx === undefined || fIdx < 0 || (mask & (1 << fIdx)) === 0) continue;
      const half = BUILDINGS[b.kind].size >> 1;
      const cx = Math.max(0, Math.min(maxX, b.tx + half));
      const cy = Math.max(0, Math.min(maxY, b.ty + half));
      const r = buildingSightRadius(b.kind, b.done);
      const stamp = (1 << fIdx) | (1 << (fIdx + 8));
      this.stampDisk(cx, cy, r, stamp);
    }

    this.bumpVersionMask(mask);
  }

  private stampDisk(cx: number, cy: number, radius: number, stamp: number): void {
    const spans = diskRowSpans(radius);
    const w = this.width;
    const h = this.height;
    const cells = this.cells;
    for (let k = 0; k < spans.length; k += 2) {
      const y = cy + spans[k]!;
      if (y < 0 || y >= h) continue;
      const maxDx = spans[k + 1]!;
      const x0 = cx - maxDx < 0 ? 0 : cx - maxDx;
      const x1 = cx + maxDx >= w ? w - 1 : cx + maxDx;
      const rowBase = y * w;
      for (let i = rowBase + x0; i <= rowBase + x1; i++) {
        cells[i] = cells[i]! | stamp;
      }
    }
  }

  /** Fog state (`0 = Unexplored`, `1 = Explored`, `2 = Visible`) at tile `(tx, ty)` for `faction`. */
  stateOf(faction: FactionId, tx: number, ty: number, revealAll = false): FogState {
    if (!(tx >= 0 && ty >= 0 && tx < this.width && ty < this.height)) return 0;
    if (revealAll) return 2;
    const fIdx = FACTION_INDEX[faction];
    if (fIdx === undefined || fIdx < 0) return 0;
    const cell = this.cells[ty * this.width + tx]!;
    if ((cell & (1 << (fIdx + 8))) !== 0) return 2;
    if ((cell & (1 << fIdx)) !== 0) return 1;
    return 0;
  }

  /** True if `(tx, ty)` is Explored or currently Visible for `faction`. */
  isExploredOrVisible(faction: FactionId, tx: number, ty: number, revealAll = false): boolean {
    if (!(tx >= 0 && ty >= 0 && tx < this.width && ty < this.height)) return false;
    if (revealAll) return true;
    const fIdx = FACTION_INDEX[faction];
    if (fIdx === undefined || fIdx < 0) return false;
    const cell = this.cells[ty * this.width + tx]!;
    return (cell & ((1 << fIdx) | (1 << (fIdx + 8)))) !== 0;
  }

  exploredChecksum(): number {
    return exploredChecksum(this.cells);
  }

  /** Monotonic fog version for a single faction (only advances when that faction's vision or reveal changes). */
  versionFor(faction: FactionId): number {
    const fIdx = FACTION_INDEX[faction];
    return fIdx !== undefined && fIdx >= 0 ? this.factionVersions[fIdx]! : this.version;
  }

  /** Bitmask for `faction`'s Explored state bit in `cells`. */
  exploredBit(faction: FactionId): number {
    const fIdx = FACTION_INDEX[faction];
    return fIdx !== undefined && fIdx >= 0 ? 1 << fIdx : 0;
  }

  /** Bitmask for `faction`'s live Visible state bit in `cells`. */
  visibleBit(faction: FactionId): number {
    const fIdx = FACTION_INDEX[faction];
    return fIdx !== undefined && fIdx >= 0 ? 1 << (fIdx + 8) : 0;
  }

  bumpVersion(faction?: FactionId): void {
    if (faction !== undefined) {
      const fIdx = FACTION_INDEX[faction];
      if (fIdx !== undefined && fIdx >= 0) {
        this.version++;
        this.factionVersions[fIdx] = (this.factionVersions[fIdx]! + 1) >>> 0;
        return;
      }
    }
    this.bumpVersionMask(EXPLORED_MASK);
  }

  private bumpVersionMask(mask: number): void {
    this.version++;
    for (let fIdx = 0; fIdx < this.factionVersions.length; fIdx++) {
      if ((mask & (1 << fIdx)) !== 0) {
        this.factionVersions[fIdx] = (this.factionVersions[fIdx]! + 1) >>> 0;
      }
    }
  }
}
