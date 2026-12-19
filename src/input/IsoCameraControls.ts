import {
  ISO_HALF_H,
  ISO_HALF_W,
  isoToTile,
  LEGACY_SAVE_TILE_PX,
  rotatedBounds,
  rotatePoint,
  tileToIso,
  unrotatePoint,
  type CameraRotation,
  type ElevationField,
} from '../render/elevation';

const DRAG_THRESHOLD_PX = 10;
const TAP_MAX_MS = 500;
const KEY_PAN_SPEED = 560; // screen px per second
const MAX_ZOOM = 2.8;

interface ActivePointer {
  x: number;
  y: number;
}

export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface IsoCameraCallbacks {
  /** `queue`: Shift was held (shift-click waypoint). */
  readonly onTapScreen: (sx: number, sy: number, queue: boolean) => void;
  readonly onBoxSelectScreen: (rect: ScreenRect, additive: boolean) => void;
  readonly onBoxModeChange?: (active: boolean) => void;
  readonly onTouched?: () => void;
}

export interface TilePoint {
  readonly tx: number;
  readonly ty: number;
}

/**
 * Pure isometric camera + unified pointer/touch/keyboard input controller.
 * - Touch: drag = pan, pinch = zoom around pinch midpoint + pan, tap = select/command,
 *          or toggle `boxSelectMode` for 1-finger marquee selection.
 * - Mouse: left-drag = box select (`Shift` adds), right/middle/Alt-drag = pan,
 *          wheel = zoom around pointer, click = select/command.
 * - Keyboard: WASD / Arrow keys pan.
 */
export class IsoCameraControls {
  private readonly ac = new AbortController();
  private readonly active = new Map<number, ActivePointer>();
  private readonly keysDown = new Set<string>();

  private width = 1;
  private height = 1;
  private camTx = 0;
  private camTy = 0;
  private camIsoX = 0;
  private camIsoY = 0;
  private _zoom = 1;
  private _rotation: CameraRotation = 0;

  private startX = 0;
  private startY = 0;
  private curX = 0;
  private curY = 0;
  private startTime = 0;
  private dragging = false;
  private multiTouch = false;
  private boxDrag = false;
  private boxAdditive = false;
  private boxSelectMode = false;
  private pinchDistance = 0;
  touched = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly mapWidth: number,
    private readonly mapHeight: number,
    private readonly elev: ElevationField,
    private readonly callbacks: IsoCameraCallbacks,
  ) {
    this.width = Math.max(1, canvas.clientWidth || window.innerWidth);
    this.height = Math.max(1, canvas.clientHeight || window.innerHeight);
    this.camTx = mapWidth / 2;
    this.camTy = mapHeight / 2;
    this.syncIso();
    this.bindInput();
  }

  get zoom(): number {
    return this._zoom;
  }

  get rotation(): CameraRotation {
    return this._rotation;
  }

  get isoX(): number {
    return this.camIsoX;
  }

  get isoY(): number {
    return this.camIsoY;
  }

  get centerTile(): TilePoint {
    return { tx: this.camTx, ty: this.camTy };
  }

  get isBoxSelectMode(): boolean {
    return this.boxSelectMode;
  }

  /** Minimum zoom scales down gracefully on larger maps so the whole border is inspectable. */
  get minZoom(): number {
    if (this.mapWidth <= 160) return 0.45;
    return Math.max(0.32, Math.min(0.36, 0.36 - ((this.mapWidth - 216) / 216) * 0.04));
  }

  setViewport(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.syncIso();
  }

  setBoxSelectMode(active: boolean): void {
    if (this.boxSelectMode === active) return;
    this.boxSelectMode = active;
    this.callbacks.onBoxModeChange?.(active);
  }

  setRotation(rot: CameraRotation): void {
    const next = (((rot % 4) + 4) % 4) as CameraRotation;
    if (next === this._rotation) return;
    const prevCenter = this.centerTile;
    this._rotation = next;
    this.camTx = prevCenter.tx;
    this.camTy = prevCenter.ty;
    this.syncIso();
  }

  rotateBy(delta: -1 | 1): void {
    this.markTouched();
    this.setRotation((((this._rotation + delta) % 4 + 4) % 4) as CameraRotation);
  }

  centerOnTile(tx: number, ty: number, zoom?: number): void {
    this.camTx = tx;
    this.camTy = ty;
    if (zoom !== undefined) this._zoom = zoom;
    this.syncIso();
  }

  jumpToTile(tx: number, ty: number): void {
    this.markTouched();
    this.centerOnTile(tx, ty);
  }

  /** Convert current camera into SaveGame v1 compatible `{ x, y, zoom, rotation }` values. */
  toSaveCamera(): { x: number; y: number; zoom: number; rotation: CameraRotation } {
    return {
      x: this.camTx * LEGACY_SAVE_TILE_PX,
      y: this.camTy * LEGACY_SAVE_TILE_PX,
      zoom: Math.round((this._zoom / 0.45) * 100) / 100,
      rotation: this._rotation,
    };
  }

  /** Restore from SaveGame v1 `{ x, y, zoom, rotation? }` values (compatible with legacy 2D saves). */
  fromSaveCamera(saved: { x: number; y: number; zoom: number; rotation?: CameraRotation }): void {
    this.markTouched();
    const tx = saved.x / LEGACY_SAVE_TILE_PX;
    const ty = saved.y / LEGACY_SAVE_TILE_PX;
    const zoom = Number.isFinite(saved.zoom) && saved.zoom > 0 ? saved.zoom * 0.45 : 1.05;
    this._rotation =
      saved.rotation === 0 || saved.rotation === 1 || saved.rotation === 2 || saved.rotation === 3
        ? saved.rotation
        : 0;
    this.centerOnTile(tx, ty, zoom);
  }

  isoToScreen(ix: number, iy: number): { x: number; y: number } {
    return {
      x: (ix - this.camIsoX) * this._zoom + this.width / 2,
      y: (iy - this.camIsoY) * this._zoom + this.height / 2,
    };
  }

  screenToIso(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - this.width / 2) / this._zoom + this.camIsoX,
      y: (sy - this.height / 2) / this._zoom + this.camIsoY,
    };
  }

  tileToScreen(tx: number, ty: number, heightOffset = 0): { x: number; y: number } {
    const h = this.elev.sample(tx, ty) + heightOffset;
    const iso = tileToIso(tx, ty, this.elev, h, this._rotation);
    return this.isoToScreen(iso.x, iso.y);
  }

  screenToTile(sx: number, sy: number): TilePoint {
    const iso = this.screenToIso(sx, sy);
    return isoToTile(iso.x, iso.y, this.elev, this._rotation);
  }

  /** Exact 4 projected viewport corners in tile space (forms a rotated diamond on the minimap). */
  viewQuadTiles(): readonly [TilePoint, TilePoint, TilePoint, TilePoint] {
    return [
      this.screenToTile(0, 0),
      this.screenToTile(this.width, 0),
      this.screenToTile(this.width, this.height),
      this.screenToTile(0, this.height),
    ];
  }

  /** Axis-aligned tile bounding box covering the current screen (for fast culling). */
  viewRectTiles(): { x: number; y: number; width: number; height: number } {
    const quad = this.viewQuadTiles();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of quad) {
      if (p.tx < minX) minX = p.tx;
      if (p.tx > maxX) maxX = p.tx;
      if (p.ty < minY) minY = p.ty;
      if (p.ty > maxY) maxY = p.ty;
    }
    return { x: minX, y: minY, width: Math.max(4, maxX - minX), height: Math.max(4, maxY - minY) };
  }

  /** Live screen-space marquee rectangle while box-selecting, or null. */
  selectionBoxScreen(): ScreenRect | null {
    if (!this.dragging || !this.boxDrag || this.multiTouch) return null;
    return {
      x: Math.min(this.startX, this.curX),
      y: Math.min(this.startY, this.curY),
      width: Math.abs(this.curX - this.startX),
      height: Math.abs(this.curY - this.startY),
    };
  }

  /** Zoom while keeping the map spot under `(sx, sy)` anchored on screen. */
  zoomAt(sx: number, sy: number, nextZoom: number): void {
    const clamped = Math.max(this.minZoom, Math.min(MAX_ZOOM, nextZoom));
    if (Math.abs(clamped - this._zoom) < 1e-5) return;
    const before = this.screenToTile(sx, sy);
    this._zoom = clamped;
    this.syncIso();
    const after = this.screenToTile(sx, sy);
    this.camTx += before.tx - after.tx;
    this.camTy += before.ty - after.ty;
    this.syncIso();
  }

  panByScreenDelta(dx: number, dy: number): void {
    const dix = -dx / this._zoom;
    const diy = -dy / this._zoom;
    const drx = (dix / ISO_HALF_W + diy / ISO_HALF_H) * 0.5;
    const dry = (diy / ISO_HALF_H - dix / ISO_HALF_W) * 0.5;
    if (this._rotation === 0) {
      this.camTx += drx;
      this.camTy += dry;
    } else {
      const r = rotatePoint(this.camTx, this.camTy, this.mapWidth, this.mapHeight, this._rotation);
      const u = unrotatePoint(r.rx + drx, r.ry + dry, this.mapWidth, this.mapHeight, this._rotation);
      this.camTx = u.tx;
      this.camTy = u.ty;
    }
    this.syncIso();
  }

  update(deltaMs: number): void {
    const step = (KEY_PAN_SPEED * deltaMs) / 1000;
    let dx = 0;
    let dy = 0;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) dx += step;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) dx -= step;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) dy += step;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) dy -= step;
    if (dx === 0 && dy === 0) return;
    this.markTouched();
    this.panByScreenDelta(dx, dy);
  }

  destroy(): void {
    this.ac.abort();
    this.active.clear();
    this.keysDown.clear();
  }

  private markTouched(): void {
    if (!this.touched) {
      this.touched = true;
      this.callbacks.onTouched?.();
    }
  }

  private syncIso(): void {
    const bounds = rotatedBounds(this.mapWidth, this.mapHeight, this._rotation);
    const r = rotatePoint(this.camTx, this.camTy, this.mapWidth, this.mapHeight, this._rotation);
    const clampedRx = Math.max(1, Math.min(bounds.width - 1, r.rx));
    const clampedRy = Math.max(1, Math.min(bounds.height - 1, r.ry));
    const u = unrotatePoint(clampedRx, clampedRy, this.mapWidth, this.mapHeight, this._rotation);
    this.camTx = u.tx;
    this.camTy = u.ty;
    this._zoom = Math.max(this.minZoom, Math.min(MAX_ZOOM, this._zoom));
    const iso = tileToIso(this.camTx, this.camTy, this.elev, undefined, this._rotation);
    this.camIsoX = iso.x;
    this.camIsoY = iso.y;
  }

  private currentPinchDistance(): number {
    const pts = [...this.active.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
  }

  private pinchMidpoint(): { x: number; y: number } {
    const pts = [...this.active.values()];
    if (pts.length < 2) return { x: this.width / 2, y: this.height / 2 };
    return { x: (pts[0]!.x + pts[1]!.x) * 0.5, y: (pts[0]!.y + pts[1]!.y) * 0.5 };
  }

  private bindInput(): void {
    const canvas = this.canvas;
    const sig = this.ac.signal;

    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal: sig });

    canvas.addEventListener(
      'pointerdown',
      (e) => {
        canvas.setPointerCapture(e.pointerId);
        this.markTouched();
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        this.active.set(e.pointerId, { x, y });
        if (this.active.size === 1) {
          const isTouch = e.pointerType === 'touch';
          this.startX = x;
          this.startY = y;
          this.curX = x;
          this.curY = y;
          this.startTime = performance.now();
          this.dragging = false;
          this.multiTouch = false;
          this.boxDrag = isTouch ? this.boxSelectMode : e.button === 0 && !e.altKey;
          this.boxAdditive = e.shiftKey;
        } else {
          this.multiTouch = true;
          this.boxDrag = false;
          this.pinchDistance = this.currentPinchDistance();
        }
      },
      { signal: sig },
    );

    canvas.addEventListener(
      'pointermove',
      (e) => {
        const tracked = this.active.get(e.pointerId);
        if (!tracked) return;
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const dx = x - tracked.x;
        const dy = y - tracked.y;
        tracked.x = x;
        tracked.y = y;

        if (this.active.size >= 2) {
          const dist = this.currentPinchDistance();
          const mid = this.pinchMidpoint();
          if (this.pinchDistance > 0 && dist > 0) {
            this.zoomAt(mid.x, mid.y, this._zoom * (dist / this.pinchDistance));
          }
          this.pinchDistance = dist;
          this.panByScreenDelta(dx * 0.5, dy * 0.5);
          return;
        }

        if (!this.dragging) {
          if (Math.hypot(x - this.startX, y - this.startY) < DRAG_THRESHOLD_PX) return;
          this.dragging = true;
        }
        if (this.boxDrag) {
          this.curX = x;
          this.curY = y;
          return;
        }
        this.panByScreenDelta(dx, dy);
      },
      { signal: sig },
    );

    const onUp = (e: PointerEvent) => {
      if (!this.active.has(e.pointerId)) return;
      const wasOnly = this.active.size === 1;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      this.active.delete(e.pointerId);

      const isPrimary = e.pointerType === 'touch' || e.button === 0;
      const quick = performance.now() - this.startTime <= TAP_MAX_MS;
      if (wasOnly && !this.dragging && !this.multiTouch && quick && isPrimary) {
        this.callbacks.onTapScreen(x, y, e.shiftKey);
      } else if (wasOnly && this.dragging && this.boxDrag && !this.multiTouch) {
        this.callbacks.onBoxSelectScreen(
          {
            x: Math.min(this.startX, x),
            y: Math.min(this.startY, y),
            width: Math.abs(x - this.startX),
            height: Math.abs(y - this.startY),
          },
          this.boxAdditive,
        );
        if (this.boxSelectMode) this.setBoxSelectMode(false);
      }

      if (this.active.size === 0) {
        this.dragging = false;
        this.multiTouch = false;
        this.boxDrag = false;
      } else {
        this.dragging = true;
        this.boxDrag = false;
      }
    };

    canvas.addEventListener('pointerup', onUp, { signal: sig });
    canvas.addEventListener('pointercancel', onUp, { signal: sig });

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (e.deltaY === 0) return;
        this.markTouched();
        const rect = canvas.getBoundingClientRect();
        this.zoomAt(e.clientX - rect.left, e.clientY - rect.top, this._zoom * (e.deltaY > 0 ? 1 / 1.14 : 1.14));
      },
      { passive: false, signal: sig },
    );

    window.addEventListener('keydown', (e) => this.keysDown.add(e.code), { signal: sig });
    window.addEventListener('keyup', (e) => this.keysDown.delete(e.code), { signal: sig });
    window.addEventListener(
      'blur',
      () => {
        this.keysDown.clear();
        this.active.clear();
        this.dragging = false;
        this.multiTouch = false;
        this.boxDrag = false;
      },
      { signal: sig },
    );
  }
}
