import { BUILDINGS, type BuildingKind } from '../data/buildings';
import type { FactionDef, FactionId, UnitKind } from '../data/factions';
import { hexToCss, ISO_ELEV_PX, ISO_HALF_H, ISO_HALF_W, ISO_TILE_H, ISO_TILE_W } from './elevation';

/** How the court looks in each era (index = era). */
export const COURT_LOOKS: readonly number[] = [0, 0, 1, 2, 3];

/** Visual era tier for defenses (`zid` palisade -> stone -> concrete; `turn` timber -> stone). */
export function buildingLookForEra(kind: BuildingKind, era: number): number {
  if (kind === 'curte') return COURT_LOOKS[era] ?? 0;
  if (kind === 'zid') return era >= 3 ? 2 : era >= 1 ? 1 : 0;
  if (kind === 'turn') return era >= 2 ? 1 : 0;
  if (kind === 'biserica') return era >= 4 ? 1 : 0;
  return 0;
}

export interface SpriteAsset {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  /** Anchor point in pixels corresponding to the center of the tile/footprint at z=0. */
  readonly anchorX: number;
  readonly anchorY: number;
  /** Optional banner tip anchor (in image pixels) used to composite faction pennons over neutral hand-drawn art. */
  readonly bannerAnchor?: { readonly x: number; readonly y: number };
}

function shadeHex(color: number, factor: number): string {
  const r = Math.max(0, Math.min(255, Math.round(((color >> 16) & 0xff) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((color >> 8) & 0xff) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((color & 0xff) * factor)));
  return `rgb(${r},${g},${b})`;
}

/** Local isometric projection inside a sprite canvas where (u, v) are in tiles centered at (0,0) and z is height in tiles. */
class IsoDrawer {
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly ox: number,
    readonly oy: number,
  ) {}

  pt(u: number, v: number, z = 0): [number, number] {
    return [this.ox + (u - v) * ISO_HALF_W, this.oy + (u + v) * ISO_HALF_H - z * ISO_ELEV_PX];
  }

  poly(pts: ReadonlyArray<[number, number]>, fill: string, stroke?: string): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  /** Soft isometric drop shadow on z=0. */
  shadow(u0: number, v0: number, u1: number, v1: number, shift = 0.25): void {
    this.poly(
      [
        this.pt(u0 + shift, v0 + shift, 0),
        this.pt(u1 + shift, v0 + shift, 0),
        this.pt(u1 + shift, v1 + shift, 0),
        this.pt(u0 + shift, v1 + shift, 0),
      ],
      'rgba(18, 28, 16, 0.34)',
    );
  }

  /** Trodden ground / cobble courtyard pad beneath major structures so they feel grounded. */
  groundPad(half: number, fill: string, edge: string): void {
    const r = half * 0.98;
    this.poly([this.pt(-r, -r), this.pt(r, -r), this.pt(r, r), this.pt(-r, r)], fill, edge);
  }

  /** Shaded 3D isometric box spanning [u0..u1] × [v0..v1] × [z0..z1]. */
  box(
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    z0: number,
    z1: number,
    color: number,
    outline = 'rgba(20, 18, 14, 0.32)',
  ): void {
    this.poly(
      [this.pt(u0, v1, z0), this.pt(u1, v1, z0), this.pt(u1, v1, z1), this.pt(u0, v1, z1)],
      shadeHex(color, 0.96),
      outline,
    );
    this.poly(
      [this.pt(u1, v0, z0), this.pt(u1, v1, z0), this.pt(u1, v1, z1), this.pt(u1, v0, z1)],
      shadeHex(color, 0.72),
      outline,
    );
    this.poly(
      [this.pt(u0, v0, z1), this.pt(u1, v0, z1), this.pt(u1, v1, z1), this.pt(u0, v1, z1)],
      shadeHex(color, 1.12),
      outline,
    );
  }

  /** Pyramidal / hipped roof over [u0..u1] × [v0..v1] from zBase to zPeak. */
  pyramidRoof(
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    zBase: number,
    zPeak: number,
    color: number,
  ): void {
    const cu = (u0 + u1) / 2;
    const cv = (v0 + v1) / 2;
    const peak = this.pt(cu, cv, zPeak);
    const outline = 'rgba(24, 16, 10, 0.4)';
    this.poly([this.pt(u0, v0, zBase), this.pt(u0, v1, zBase), peak], shadeHex(color, 1.12), outline);
    this.poly([this.pt(u0, v0, zBase), this.pt(u1, v0, zBase), peak], shadeHex(color, 0.95), outline);
    this.poly([this.pt(u0, v1, zBase), this.pt(u1, v1, zBase), peak], shadeHex(color, 1.02), outline);
    this.poly([this.pt(u1, v0, zBase), this.pt(u1, v1, zBase), peak], shadeHex(color, 0.72), outline);
  }

  /** Banner pole + fluttering faction flag; returns tip anchor. */
  banner(u: number, v: number, zBase: number, height: number, color: number): { x: number; y: number } {
    const ctx = this.ctx;
    const [bx, by] = this.pt(u, v, zBase);
    const [tx, ty] = this.pt(u, v, zBase + height);
    ctx.strokeStyle = '#3a2614';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.fillStyle = hexToCss(color);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + 12, ty + 2);
    ctx.lineTo(tx + 10, ty + 8);
    ctx.lineTo(tx, ty + 7);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    return { x: tx, y: ty };
  }

  frontLeftRect(u0: number, u1: number, vFace: number, z0: number, z1: number, fill: string): void {
    this.poly(
      [this.pt(u0, vFace, z0), this.pt(u1, vFace, z0), this.pt(u1, vFace, z1), this.pt(u0, vFace, z1)],
      fill,
    );
  }

  frontRightRect(uFace: number, v0: number, v1: number, z0: number, z1: number, fill: string): void {
    this.poly(
      [this.pt(uFace, v0, z0), this.pt(uFace, v1, z0), this.pt(uFace, v1, z1), this.pt(uFace, v0, z1)],
      fill,
    );
  }

  /** Gold or iron cross rising from (u, v, zBase). */
  cross(u: number, v: number, zBase: number, height = 0.55, color = '#f2c230'): void {
    const ctx = this.ctx;
    const [bx, by] = this.pt(u, v, zBase);
    const [tx, ty] = this.pt(u, v, zBase + height);
    const armY = by + (ty - by) * 0.62;
    const armSpan = Math.max(3, Math.round((by - ty) * 0.38));
    ctx.strokeStyle = 'rgba(20, 14, 8, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.moveTo(tx - armSpan, armY);
    ctx.lineTo(tx + armSpan, armY);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.moveTo(tx - armSpan, armY);
    ctx.lineTo(tx + armSpan, armY);
    ctx.stroke();
  }

  /** Rounded cupola/dome seated at (u, v, zBase) with pixel radius & height. */
  dome(u: number, v: number, zBase: number, rx: number, ry: number, fill: string, rim: string): void {
    const ctx = this.ctx;
    const [cx, cy] = this.pt(u, v, zBase);
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, Math.max(3, rx * 0.45), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + rx, cy);
    ctx.ellipse(cx, cy, rx, Math.max(2.5, rx * 0.4), 0, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(24, 16, 10, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }
}

/** Per-principality procedural church architecture + Era 4 Catedrala Neamului for Țara Românească. */
function drawBisericaSprite(d: IsoDrawer, faction: FactionDef, look: number): void {
  const ctx = d.ctx;
  const trimCss = hexToCss(faction.color);
  d.groundPad(0.95, 'rgba(136, 126, 98, 0.52)', 'rgba(92, 82, 60, 0.42)');
  d.shadow(-0.85, -0.85, 0.85, 0.85, 0.24);

  switch (faction.id) {
    case 'moldova': {
      // Voroneț painted blue exterior + steep Moldovan shingle roof & octagonal lantern tower
      d.box(-0.78, -0.68, 0.78, 0.68, 0, 0.18, 0x7c786e);
      d.box(-0.72, -0.6, 0.72, 0.6, 0.18, 1.12, 0x1b5eb8);
      for (const u of [-0.52, -0.22, 0.22, 0.52]) {
        d.frontLeftRect(u - 0.08, u + 0.08, 0.605, 0.34, 0.96, '#e7c36a');
        d.frontLeftRect(u - 0.05, u + 0.05, 0.608, 0.4, 0.9, '#124694');
      }
      d.frontRightRect(0.725, -0.42, -0.16, 0.36, 0.92, '#d8b45c');
      d.frontRightRect(0.725, 0.16, 0.42, 0.36, 0.92, '#d8b45c');
      d.frontLeftRect(-0.14, 0.14, 0.608, 0.18, 0.74, '#3d2412');
      d.frontLeftRect(-0.18, 0.18, 0.61, 0.98, 1.08, trimCss);
      d.pyramidRoof(-0.88, -0.78, 0.88, 0.78, 1.1, 2.08, 0x4e321c);
      d.box(-0.28, -0.28, 0.28, 0.28, 1.65, 2.52, 0x1b5eb8);
      d.frontLeftRect(-0.08, 0.08, 0.285, 1.85, 2.34, '#e7c36a');
      d.pyramidRoof(-0.36, -0.36, 0.36, 0.36, 2.52, 3.42, 0x442a16);
      d.cross(0, 0, 3.4, 0.62);
      break;
    }

    case 'ardeal': {
      // Fortified whitewashed curtain wall + Saxon clock/bell spire
      d.box(-0.88, -0.82, 0.88, 0.82, 0, 0.82, 0xdfd9c8);
      d.box(-0.9, -0.84, 0.9, -0.68, 0.82, 0.98, 0x6b4728);
      d.box(-0.9, 0.68, 0.9, 0.84, 0.82, 0.98, 0x6b4728);
      d.box(-0.78, -0.72, 0.78, 0.72, 0.82, 0.86, 0x9b9586);
      d.frontLeftRect(-0.2, 0.2, 0.825, 0.0, 0.56, '#3e2715');
      d.frontLeftRect(-0.76, -0.36, 0.825, 0.62, 0.72, trimCss);
      d.box(-0.56, -0.48, 0.56, 0.48, 0.84, 1.48, 0xefe9d6);
      d.pyramidRoof(-0.64, -0.56, 0.64, 0.56, 1.46, 2.15, 0xa63e28);
      d.box(-0.28, -0.28, 0.28, 0.28, 1.7, 2.72, 0xdfd9c8);
      const [cx, cy] = d.pt(0, 0.285, 2.38);
      ctx.fillStyle = '#f6f0dc';
      ctx.beginPath();
      ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2a221b';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - 2.5);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 2, cy);
      ctx.stroke();
      d.pyramidRoof(-0.34, -0.34, 0.34, 0.34, 2.72, 3.65, 0x8c3020);
      d.cross(0, 0, 3.63, 0.55);
      break;
    }

    case 'tara': {
      if (look >= 1) {
        // Era 4: Catedrala Neamului (99% gata) — golden domes + tiny construction crane!
        d.box(-0.88, -0.8, 0.88, 0.8, 0, 0.22, 0xa69d8b);
        d.box(-0.82, -0.72, 0.82, 0.72, 0.22, 1.56, 0xebe0c8);
        for (const u of [-0.56, -0.2, 0.2, 0.56]) {
          d.frontLeftRect(u - 0.08, u + 0.08, 0.725, 0.22, 0.92, '#4c3826');
        }
        d.frontLeftRect(-0.22, 0.22, 0.728, 0.22, 0.96, '#2e2218');
        d.frontLeftRect(-0.68, 0.68, 0.728, 1.32, 1.4, trimCss);
        // Side golden-domed turrets
        for (const [tu, tv] of [
          [-0.48, -0.36],
          [0.48, -0.36],
        ] as const) {
          d.box(tu - 0.2, tv - 0.2, tu + 0.2, tv + 0.2, 1.56, 2.25, 0xe7d9be);
          d.dome(tu, tv, 2.25, 9, 9, '#e8b422', '#9e720c');
          d.cross(tu, tv, 2.65, 0.42);
        }
        // Grand central drum + golden dome
        d.box(-0.36, -0.36, 0.36, 0.36, 1.56, 2.62, 0xf2e8d2);
        d.frontLeftRect(-0.22, 0.22, 0.365, 1.8, 2.42, '#7d9ab0');
        d.dome(0, 0, 2.62, 16, 16, '#f5c736', '#b88612');
        d.cross(0, 0, 3.38, 0.65);
        // Tiny yellow tower crane on the back-right corner ("99% gata")
        const [cbx, cby] = d.pt(0.76, -0.62, 0.22);
        const [ctxTopX, ctxTopY] = d.pt(0.76, -0.62, 3.65);
        const [jibX, jibY] = d.pt(0.18, -0.62, 3.65);
        ctx.strokeStyle = '#d99e1a';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cbx, cby);
        ctx.lineTo(ctxTopX, ctxTopY);
        ctx.lineTo(jibX, jibY);
        ctx.stroke();
        ctx.strokeStyle = '#383838';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(jibX + 4, jibY);
        ctx.lineTo(jibX + 4, jibY + 12);
        ctx.stroke();
      } else {
        // Era 1–3: Cream Brâncovenesc stone arches & terracotta domes
        d.box(-0.82, -0.72, 0.82, 0.72, 0, 0.2, 0x998e7a);
        d.box(-0.76, -0.64, 0.76, 0.64, 0.2, 1.15, 0xf1e6cf);
        for (const u of [-0.52, -0.18, 0.18, 0.52]) {
          d.frontLeftRect(u - 0.1, u + 0.1, 0.645, 0.2, 0.76, '#593722');
        }
        d.frontLeftRect(-0.62, 0.62, 0.648, 0.94, 1.02, trimCss);
        d.pyramidRoof(-0.84, -0.72, 0.84, 0.72, 1.13, 1.72, 0xb85232);
        d.box(-0.28, -0.28, 0.28, 0.28, 1.52, 2.3, 0xf1e6cf);
        d.dome(0, 0, 2.3, 13, 13, '#b85232', '#7e341e');
        d.cross(0, 0, 2.95, 0.6);
      }
      break;
    }

    case 'oltenia': {
      // Warm ochre Horezu stone cloister & arched porch
      d.box(-0.84, -0.74, 0.84, 0.74, 0, 0.2, 0x8e7c5d);
      d.box(-0.76, -0.64, 0.76, 0.64, 0.2, 1.16, 0xd8b478);
      for (const u of [-0.48, 0, 0.48]) {
        d.frontLeftRect(u - 0.13, u + 0.13, 0.645, 0.2, 0.78, '#6c4623');
      }
      d.frontLeftRect(-0.66, 0.66, 0.648, 0.96, 1.05, trimCss);
      d.frontRightRect(0.765, -0.4, 0.4, 0.56, 0.92, '#7d532b');
      d.pyramidRoof(-0.86, -0.74, 0.86, 0.74, 1.14, 1.8, 0x9c4828);
      d.box(-0.26, -0.26, 0.26, 0.26, 1.56, 2.34, 0xe7ca96);
      d.dome(0, 0, 2.34, 12, 12, '#9c4828', '#682c16');
      d.cross(0, 0, 2.95, 0.58);
      break;
    }

    case 'dobrogea': {
      // Sunlit limestone coastal basilica with turquoise trim
      d.box(-0.82, -0.72, 0.82, 0.72, 0, 0.18, 0xc9be9e);
      d.box(-0.74, -0.62, 0.74, 0.62, 0.18, 1.1, 0xf2ead6);
      d.frontLeftRect(-0.74, 0.74, 0.625, 0.92, 1.06, '#27999c');
      d.frontRightRect(0.745, -0.62, 0.62, 0.92, 1.06, '#1f7c7f');
      d.frontLeftRect(-0.16, 0.16, 0.626, 0.18, 0.74, '#366f73');
      d.frontLeftRect(-0.56, -0.32, 0.626, 0.44, 0.78, trimCss);
      d.frontLeftRect(0.32, 0.56, 0.626, 0.44, 0.78, trimCss);
      d.pyramidRoof(-0.84, -0.72, 0.84, 0.72, 1.08, 1.68, 0xc47346);
      d.box(-0.25, -0.25, 0.25, 0.25, 1.48, 2.22, 0xf2ead6);
      d.dome(0, 0, 2.22, 12, 11, '#27999c', '#1b6b6e');
      d.cross(0, 0, 2.82, 0.58);
      break;
    }

    default: {
      d.box(-0.78, -0.68, 0.78, 0.68, 0, 0.2, 0x8a8478);
      d.box(-0.72, -0.62, 0.72, 0.62, 0.2, 1.12, 0xeae2cf);
      d.frontLeftRect(-0.6, 0.6, 0.625, 0.92, 1.02, trimCss);
      d.pyramidRoof(-0.82, -0.72, 0.82, 0.72, 1.1, 1.75, 0x8a4d2c);
      d.dome(0, 0, 1.75, 11, 11, '#c99c3c', '#826320');
      d.cross(0, 0, 2.35, 0.55);
      break;
    }
  }
}

function makeSpriteCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return { canvas, ctx };
}

/** Procedural 2.5D isometric building generator (fallback until hand-drawn art is added). */
export function buildProceduralBuildingSprite(kind: BuildingKind, faction: FactionDef, look = 0): SpriteAsset {
  const size = BUILDINGS[kind].size;
  const w = Math.ceil(size * ISO_TILE_W + 44);
  const h = Math.ceil(size * ISO_TILE_H + 108);
  const anchorX = Math.round(w / 2);
  const anchorY = Math.round(h - size * ISO_HALF_H - 12);
  const { canvas, ctx } = makeSpriteCanvas(w, h);
  const d = new IsoDrawer(ctx, anchorX, anchorY);
  let bannerAnchor: { x: number; y: number } | undefined;

  switch (kind) {
    case 'curte': {
      d.groundPad(1.48, 'rgba(136, 125, 96, 0.55)', 'rgba(92, 82, 60, 0.45)');
      d.shadow(-1.35, -1.35, 1.35, 1.35, 0.25);
      if (look >= 2) {
        const modern = look === 3;
        const wall = modern ? 0xe7d68d : 0xb2afa7;
        const trim = modern ? 0xc2af64 : 0x7c7a73;
        const win = modern ? '#8ecbe8' : '#4a545e';
        d.box(-1.3, -1.15, 1.3, 1.15, 0, 0.22, 0x7a766d);
        d.box(-1.2, -1.05, 1.2, 1.05, 0.22, 1.75, wall);
        d.box(-1.28, -1.12, 1.28, 1.12, 1.75, 1.9, 0x52504b);
        for (const z of [0.65, 1.18]) {
          for (const u of [-0.85, -0.3, 0.25, 0.78]) {
            d.frontLeftRect(u - 0.14, u + 0.14, 1.055, z, z + 0.28, win);
          }
          for (const v of [-0.65, -0.1, 0.45]) {
            d.frontRightRect(1.205, v - 0.14, v + 0.14, z, z + 0.28, win);
          }
        }
        d.frontLeftRect(-0.22, 0.22, 1.06, 0.22, 0.65, '#353535');
        d.box(-0.4, 1.05, 0.4, 1.25, 0.22, 0.72, trim);
        if (modern) {
          bannerAnchor = d.banner(-0.5, -0.2, 1.9, 1.0, faction.color);
          d.banner(0.5, -0.2, 1.9, 1.0, 0x1f3fa8);
        } else {
          d.frontLeftRect(-1.05, 1.05, 1.06, 1.48, 1.66, '#b3221f');
          bannerAnchor = d.banner(0, 0, 1.9, 1.05, 0xb3221f);
        }
      } else {
        const roof = look === 1 ? 0x9c3e25 : 0x6a3d1d;
        d.box(-1.3, -1.2, 1.3, 1.2, 0, 0.28, 0x8b8679);
        d.box(-1.15, -1.05, 1.15, 0.9, 0.28, 1.18, 0xede6d3);
        for (const u of [-1.05, -0.35, 0.35, 1.05]) {
          d.box(u - 0.06, 1.02, u + 0.06, 1.14, 0.28, 1.16, 0x5c3a1e);
        }
        d.frontLeftRect(-0.22, 0.22, 0.905, 0.28, 0.82, '#4a2f1a');
        d.frontLeftRect(-0.85, -0.52, 0.905, 0.56, 0.88, '#364859');
        d.frontLeftRect(0.52, 0.85, 0.905, 0.56, 0.88, '#364859');
        d.frontRightRect(1.155, -0.5, -0.15, 0.56, 0.88, '#2b3947');
        d.frontRightRect(1.155, 0.2, 0.55, 0.56, 0.88, '#2b3947');
        d.pyramidRoof(-1.35, -1.25, 1.35, 1.28, 1.16, 2.38, roof);
        d.box(-0.38, -0.38, 0.38, 0.38, 1.85, 2.45, 0xede6d3);
        if (look === 1) d.frontLeftRect(-0.18, 0.18, 0.385, 2.0, 2.34, '#f7f4e9');
        d.pyramidRoof(-0.48, -0.48, 0.48, 0.48, 2.45, 3.15, roof);
        bannerAnchor = d.banner(0, 0, 3.15, 1.0, faction.color);
      }
      break;
    }

    case 'casa': {
      d.groundPad(0.95, 'rgba(130, 120, 88, 0.4)', 'rgba(90, 80, 56, 0.3)');
      d.shadow(-0.8, -0.75, 0.8, 0.75, 0.22);
      d.box(-0.78, -0.7, 0.78, 0.7, 0, 0.18, 0x8a8478);
      d.box(-0.72, -0.64, 0.72, 0.64, 0.18, 0.88, 0xefe9d8);
      d.frontLeftRect(-0.14, 0.14, 0.645, 0.18, 0.62, '#4a2f1a');
      d.frontLeftRect(-0.54, -0.32, 0.645, 0.42, 0.66, '#364859');
      d.frontLeftRect(0.32, 0.54, 0.645, 0.42, 0.66, '#364859');
      d.frontLeftRect(-0.56, -0.3, 0.648, 0.36, 0.42, hexToCss(faction.color));
      d.frontLeftRect(0.3, 0.56, 0.648, 0.36, 0.42, hexToCss(faction.color));
      d.pyramidRoof(-0.88, -0.78, 0.88, 0.78, 0.86, 1.72, 0x6b3e1d);
      d.box(0.28, -0.42, 0.52, -0.18, 1.25, 1.85, 0x7a746a);
      break;
    }

    case 'han': {
      d.groundPad(0.98, 'rgba(142, 128, 95, 0.52)', 'rgba(92, 80, 56, 0.38)');
      d.shadow(-0.9, -0.82, 0.9, 0.82, 0.22);
      d.box(-0.88, -0.78, 0.88, 0.78, 0, 0.18, 0x857f72);
      d.box(-0.82, -0.72, 0.82, 0.72, 0.18, 1.05, 0xe4d4b5);
      d.frontLeftRect(-0.82, 0.82, 0.725, 0.58, 0.66, '#5b3a1e');
      d.frontLeftRect(-0.18, 0.18, 0.725, 0.18, 0.68, '#3a2210');
      d.frontLeftRect(-0.62, -0.34, 0.725, 0.72, 0.94, '#f4d46a');
      d.frontLeftRect(0.34, 0.62, 0.725, 0.72, 0.94, '#f4d46a');
      d.frontRightRect(0.825, -0.3, 0.3, 0.72, 0.94, '#e5c155');
      d.pyramidRoof(-0.96, -0.86, 0.96, 0.86, 1.02, 1.95, 0x9b3c22);
      bannerAnchor = d.banner(0.84, 0.74, 0.45, 0.85, faction.color);
      break;
    }

    case 'livada': {
      d.poly(
        [d.pt(-0.94, -0.94), d.pt(0.94, -0.94), d.pt(0.94, 0.94), d.pt(-0.94, 0.94)],
        'rgba(104, 168, 72, 0.85)',
        '#7b5b34',
      );
      const pts: Array<[number, number]> = [
        [-0.45, -0.45],
        [0.45, -0.45],
        [-0.45, 0.45],
        [0.45, 0.45],
      ];
      for (const [u, v] of pts) {
        const [cx, cy] = d.pt(u, v, 0);
        ctx.fillStyle = 'rgba(20,30,16,0.28)';
        ctx.beginPath();
        ctx.ellipse(cx + 3, cy + 2, 10, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#5c3b1e';
        ctx.fillRect(cx - 2, cy - 12, 4, 12);
        ctx.fillStyle = '#2d7a3a';
        ctx.beginPath();
        ctx.arc(cx, cy - 16, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3f964d';
        ctx.beginPath();
        ctx.arc(cx - 3, cy - 19, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#733ea8';
        for (const [dx, dy] of [
          [-4, -15],
          [3, -18],
          [0, -12],
          [5, -14],
        ] as const) {
          ctx.fillRect(cx + dx, cy + dy, 3, 3);
        }
      }
      break;
    }

    case 'cazan': {
      d.groundPad(0.92, 'rgba(128, 114, 82, 0.45)', 'rgba(85, 74, 52, 0.35)');
      d.shadow(-0.8, -0.75, 0.8, 0.75, 0.22);
      d.box(-0.74, -0.68, 0.74, -0.56, 0, 0.95, 0x866640);
      d.box(-0.72, 0.56, -0.6, 0.68, 0, 0.95, 0x5c3c20);
      d.box(0.6, 0.56, 0.72, 0.68, 0, 0.95, 0x5c3c20);
      d.box(-0.48, -0.22, 0.14, 0.34, 0, 0.4, 0x8d3d24);
      d.frontLeftRect(-0.3, 0.0, 0.345, 0.06, 0.26, '#ff9830');
      d.box(-0.4, -0.14, 0.06, 0.26, 0.4, 0.85, 0xd47d34);
      d.box(0.28, -0.05, 0.64, 0.32, 0, 0.52, 0x7c5a34);
      d.pyramidRoof(-0.88, -0.8, 0.88, 0.8, 0.92, 1.56, 0x5e361a);
      break;
    }

    case 'tabara': {
      d.poly(
        [d.pt(-0.94, -0.94), d.pt(0.94, -0.94), d.pt(0.94, 0.94), d.pt(-0.94, 0.94)],
        '#8c7c57',
        '#5a3d22',
      );
      for (let i = -0.82; i <= 0.84; i += 0.28) {
        d.box(i - 0.06, -0.9, i + 0.06, -0.78, 0, 0.45, 0x6b4728);
        d.box(-0.9, i - 0.06, -0.78, i + 0.06, 0, 0.45, 0x6b4728);
      }
      d.shadow(-0.62, -0.52, 0.36, 0.48, 0.22);
      d.pyramidRoof(-0.62, -0.52, 0.36, 0.48, 0.05, 1.25, 0xebe3cd);
      d.frontLeftRect(-0.24, 0.02, 0.485, 0.05, 0.42, '#3a2a1a');
      bannerAnchor = d.banner(0.55, 0.2, 0, 1.45, faction.color);
      break;
    }

    case 'turn': {
      d.shadow(-0.68, -0.68, 0.68, 0.68, 0.28);
      if (look >= 1) {
        // Era 2+: Stone bastion watchtower with crenellations
        d.box(-0.68, -0.68, 0.68, 0.68, 0, 1.05, 0x858278);
        d.box(-0.56, -0.56, 0.56, 0.56, 1.05, 2.1, 0x99958b);
        d.box(-0.7, -0.7, 0.7, 0.7, 2.1, 2.48, 0x76736a);
        for (const u of [-0.58, -0.12, 0.34]) {
          d.box(u, 0.56, u + 0.22, 0.7, 2.48, 2.74, 0x858278);
        }
        d.frontLeftRect(-0.2, 0.2, 0.565, 1.35, 1.72, '#1e242b');
        d.pyramidRoof(-0.62, -0.62, 0.62, 0.62, 2.52, 3.22, 0x923822);
        bannerAnchor = d.banner(0, 0, 3.22, 0.9, faction.color);
      } else {
        // Era 0–1: Timber & stone watchtower
        d.box(-0.62, -0.62, 0.62, 0.62, 0, 0.95, 0x8b8679);
        d.box(-0.48, -0.48, 0.48, 0.48, 0.95, 1.95, 0x6d4726);
        d.box(-0.68, -0.68, 0.68, 0.68, 1.95, 2.38, 0x4e3018);
        d.frontLeftRect(-0.42, -0.18, 0.685, 2.08, 2.28, '#1b1b1b');
        d.frontLeftRect(0.18, 0.42, 0.685, 2.08, 2.28, '#1b1b1b');
        d.frontRightRect(0.685, -0.2, 0.2, 2.08, 2.28, '#1b1b1b');
        d.pyramidRoof(-0.76, -0.76, 0.76, 0.76, 2.38, 3.18, 0x5c3418);
        bannerAnchor = d.banner(0, 0, 3.18, 0.9, faction.color);
      }
      break;
    }

    case 'zid': {
      d.shadow(-0.48, -0.32, 0.48, 0.32, 0.16);
      if (look >= 2) {
        // Era 3–4: Concrete panel wall
        d.box(-0.48, -0.24, 0.48, 0.24, 0, 1.1, 0xa8a69e);
        d.box(-0.5, -0.28, 0.5, 0.28, 1.1, 1.22, 0x6f6e68);
      } else if (look === 1) {
        // Era 1–2: Fortified stone wall with merlons
        d.box(-0.48, -0.3, 0.48, 0.3, 0, 0.98, 0x8e897c);
        d.box(-0.44, -0.26, -0.14, 0.26, 0.98, 1.24, 0x9b9689);
        d.box(0.14, -0.26, 0.44, 0.26, 0.98, 1.24, 0x9b9689);
      } else {
        // Era 0: Timber palisade on stone footing
        d.box(-0.48, -0.3, 0.48, 0.3, 0, 0.35, 0x8b8679);
        for (const u of [-0.32, -0.1, 0.12, 0.34]) {
          d.box(u - 0.09, -0.18, u + 0.09, 0.18, 0.35, 1.08, 0x6c4625);
        }
      }
      break;
    }

    case 'poarta': {
      d.shadow(-0.48, -0.35, 0.48, 0.35, 0.16);
      d.box(-0.48, -0.34, -0.22, 0.34, 0, 1.15, 0x857f73);
      d.box(0.22, -0.34, 0.48, 0.34, 0, 1.15, 0x857f73);
      d.box(-0.5, -0.36, 0.5, 0.36, 1.12, 1.42, 0x5a381c);
      d.frontLeftRect(-0.2, 0.2, 0.365, 1.16, 1.38, hexToCss(faction.color));
      break;
    }

    case 'cherhana': {
      d.poly([d.pt(-0.9, -0.9), d.pt(0.9, -0.9), d.pt(0.9, 0.9), d.pt(-0.9, 0.9)], '#cbb984', '#9e8d5e');
      d.box(-0.75, -0.6, 0.25, 0.35, 0, 0.75, 0xa88a5b);
      d.pyramidRoof(-0.88, -0.72, 0.38, 0.48, 0.72, 1.45, 0xb89d4e);
      d.box(0.45, -0.4, 0.62, 0.5, 0, 0.68, 0xe4decb);
      d.box(-0.45, 0.55, 0.35, 0.85, 0, 0.22, 0x6c4828);
      break;
    }

    case 'gater': {
      d.groundPad(0.94, 'rgba(134, 118, 86, 0.48)', 'rgba(88, 76, 54, 0.35)');
      d.shadow(-0.85, -0.75, 0.85, 0.75, 0.22);
      d.box(-0.8, -0.6, 0.32, 0.5, 0, 0.85, 0x9b7a4e);
      d.box(-0.88, -0.68, 0.4, 0.58, 0.85, 1.05, 0x555652);
      d.box(0.45, -0.35, 0.82, 0.45, 0, 0.48, 0x744d2a);
      const [bx, by] = d.pt(-0.24, 0.52, 0.45);
      ctx.fillStyle = '#d6d8dc';
      ctx.beginPath();
      ctx.arc(bx, by, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#555';
      ctx.stroke();
      break;
    }

    case 'bloc': {
      d.groundPad(0.95, 'rgba(110, 110, 108, 0.55)', 'rgba(72, 72, 70, 0.4)');
      d.shadow(-0.82, -0.68, 0.82, 0.68, 0.26);
      d.box(-0.8, -0.65, 0.8, 0.65, 0, 2.3, 0xa8a69e);
      d.box(-0.84, -0.7, 0.84, 0.7, 2.3, 2.42, 0x4c4b47);
      for (let fl = 0; fl < 4; fl++) {
        const z = 0.28 + fl * 0.5;
        for (const u of [-0.54, -0.18, 0.18, 0.54]) {
          const lit = (fl + Math.abs(Math.round(u * 10))) % 3 === 0;
          d.frontLeftRect(u - 0.12, u + 0.12, 0.655, z, z + 0.24, lit ? '#f2d46a' : '#4a545e');
        }
        for (const v of [-0.36, 0.12]) {
          d.frontRightRect(0.805, v - 0.14, v + 0.14, z, z + 0.24, '#3d454e');
        }
      }
      break;
    }

    case 'mall': {
      d.poly([d.pt(-1.42, -1.42), d.pt(1.42, -1.42), d.pt(1.42, 1.42), d.pt(-1.42, 1.42)], '#52555a', '#393b3f');
      d.box(-1.28, -1.15, 1.28, 0.55, 0, 1.48, 0xdce4e9);
      d.box(-1.32, -1.2, 1.32, 0.6, 1.48, 1.62, 0x8c9ea8);
      d.frontLeftRect(-1.05, 1.05, 0.555, 0.22, 0.92, '#7db8d8');
      d.frontLeftRect(-0.82, 0.82, 0.56, 1.02, 1.36, '#1b1b1b');
      d.frontLeftRect(-0.68, 0.68, 0.565, 1.12, 1.26, '#f2c230');
      d.frontLeftRect(-0.82, 0.82, 0.56, 0.96, 1.02, hexToCss(faction.color));
      d.box(0.35, 0.85, 0.85, 1.15, 0, 0.24, 0x1b1b22);
      d.box(-0.85, 0.85, -0.35, 1.15, 0, 0.24, 0xb62e26);
      break;
    }

    case 'biserica': {
      drawBisericaSprite(d, faction, look);
      break;
    }
  }

  return { image: canvas, width: w, height: h, anchorX, anchorY, bannerAnchor };
}

/** 4 deterministic variants of shaded AoE2-style Carpathian fir tree clusters. */
export function buildProceduralTreeVariants(): SpriteAsset[] {
  const layouts: Array<Array<[number, number, number]>> = [
    [
      [-7, -2, 0.95],
      [6, 1, 1.08],
      [0, 5, 0.88],
    ],
    [
      [-5, 2, 1.05],
      [7, -2, 0.92],
    ],
    [
      [-8, 1, 0.88],
      [1, -3, 1.12],
      [8, 3, 0.94],
    ],
    [
      [-4, -2, 1.02],
      [5, 3, 1.0],
    ],
  ];
  const result: SpriteAsset[] = [];
  for (let v = 0; v < layouts.length; v++) {
    const w = 48;
    const h = 52;
    const { canvas, ctx } = makeSpriteCanvas(w, h);
    const ax = 24;
    const ay = 40;
    for (const [dx, dy, sc] of layouts[v]!) {
      const x = ax + dx;
      const y = ay + dy;
      ctx.fillStyle = 'rgba(15, 30, 14, 0.34)';
      ctx.beginPath();
      ctx.ellipse(x + 4, y + 1, 9 * sc, 4.5 * sc, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5a3a1e';
      ctx.fillRect(x - 1.5 * sc, y - 6 * sc, 3 * sc, 7 * sc);
      const tiers: Array<[number, number, number]> = [
        [5, 10, 11],
        [12, 8.5, 10],
        [19, 6.5, 9],
      ];
      for (const [by, rad, th] of tiers) {
        const topY = y - (by + th) * sc;
        const botY = y - by * sc;
        ctx.fillStyle = '#2d7a39';
        ctx.beginPath();
        ctx.moveTo(x, topY);
        ctx.lineTo(x - rad * sc, botY);
        ctx.lineTo(x, botY + 2 * sc);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#1b5425';
        ctx.beginPath();
        ctx.moveTo(x, topY);
        ctx.lineTo(x + rad * sc, botY);
        ctx.lineTo(x, botY + 2 * sc);
        ctx.closePath();
        ctx.fill();
      }
    }
    result.push({ image: canvas, width: w, height: h, anchorX: ax, anchorY: ay });
  }
  return result;
}

/** Procedural 2.5D shaded isometric unit sprites (idle=0, walk=1, work=2). */
export function buildProceduralUnitSprite(faction: FactionDef, kind: UnitKind, frame: 0 | 1 | 2): SpriteAsset {
  const w = 32;
  const h = 38;
  const { canvas, ctx } = makeSpriteCanvas(w, h);
  const cx = 16;
  const footY = 31;

  ctx.fillStyle = 'rgba(14, 22, 12, 0.38)';
  ctx.beginPath();
  ctx.ellipse(cx + 1, footY + 1, 7, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const stride = frame === 1 ? 2.5 : 0;
  const bob = frame === 1 ? -1.5 : 0;
  const raised = frame === 2;
  const belt = hexToCss(faction.color);

  if (kind === 'preot') {
    // Dark Orthodox cassock, white beard, faction stole sash, clerical potcap & gold cross staff/censer
    ctx.fillStyle = '#141418';
    ctx.fillRect(cx - 4 - stride * 0.3, footY - 3 + bob, 3.5, 3);
    ctx.fillRect(cx + 0.5 + stride * 0.3, footY - 3 + bob, 3.5, 3);

    ctx.fillStyle = '#1c1c22';
    ctx.fillRect(cx - 5.5, footY - 17 + bob, 11, 14);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(cx + 1, footY - 17 + bob, 4.5, 14);

    // Faction-colored stole sash (epitrahil) + gold embroidery
    ctx.fillStyle = belt;
    ctx.fillRect(cx - 2, footY - 16 + bob, 4, 11);
    ctx.fillStyle = '#f2c230';
    ctx.fillRect(cx - 1, footY - 13 + bob, 2, 1.5);
    ctx.fillRect(cx - 0.5, footY - 14 + bob, 1, 3.5);

    // Head & flowing white beard
    ctx.fillStyle = '#e8b88a';
    ctx.beginPath();
    ctx.arc(cx, footY - 21 + bob, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f2efe8';
    ctx.fillRect(cx - 3, footY - 20 + bob, 6, 4);
    ctx.fillRect(cx - 2, footY - 16 + bob, 4, 2.5);

    // Clerical potcap (camilaftcă)
    ctx.fillStyle = '#141418';
    ctx.fillRect(cx - 4.5, footY - 28.5 + bob, 9, 5);
    ctx.fillStyle = '#2b2b34';
    ctx.fillRect(cx - 5, footY - 25 + bob, 10, 1.5);

    // Gold cross staff on right hand (raised when chanting/healing, kept within 38px sprite height)
    const staffTop = raised ? footY - 28 + bob : footY - 25 + bob;
    const staffX = raised ? cx + 8 : cx + 6.5;
    ctx.strokeStyle = '#9c7322';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx + 5.5, footY - 3 + bob);
    ctx.lineTo(staffX, staffTop);
    ctx.stroke();
    ctx.strokeStyle = '#f2c230';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(staffX, staffTop + 3);
    ctx.lineTo(staffX, staffTop - 2);
    ctx.moveTo(staffX - 2.5, staffTop);
    ctx.lineTo(staffX + 2.5, staffTop);
    ctx.stroke();

    // Swinging gold censer (cădelniță) on left hand
    const censerX = raised ? cx - 8.5 : cx - 6.5;
    const censerY = raised ? footY - 15 + bob : footY - 11 + bob;
    ctx.strokeStyle = '#d8b648';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 5, footY - 15 + bob);
    ctx.lineTo(censerX, censerY);
    ctx.stroke();
    ctx.fillStyle = '#f2c230';
    ctx.fillRect(censerX - 1.5, censerY, 3, 2.5);
    if (raised) {
      ctx.fillStyle = 'rgba(244, 240, 224, 0.78)';
      ctx.fillRect(censerX - 1, censerY - 4, 2, 2);
    }

    ctx.strokeStyle = 'rgba(20, 18, 14, 0.35)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(cx - 5.5, footY - 17 + bob, 11, 14);
    return { image: canvas, width: w, height: h, anchorX: cx, anchorY: footY };
  }

  const coat =
    kind === 'smecher'
      ? '#26262e'
      : kind === 'ostas' || kind === 'stegar'
        ? hexToCss(faction.coatColor)
        : kind === 'iscoada'
          ? '#4a5d3a'
          : '#f4f1e6';
  const hat = kind === 'smecher' ? '#16161a' : kind === 'iscoada' ? '#3b4a36' : hexToCss(faction.hatColor);

  ctx.fillStyle = kind === 'smecher' ? '#2e2e38' : '#d7d1bf';
  ctx.fillRect(cx - 4 - stride * 0.4, footY - 8 + bob, 3, 7);
  ctx.fillRect(cx + 1 + stride * 0.4, footY - 8 + bob, 3, 7);
  ctx.fillStyle = kind === 'smecher' ? '#f2f2f2' : '#4a2f1a';
  ctx.fillRect(cx - 4 - stride * 0.4, footY - 2 + bob, 3.5, 2.5);
  ctx.fillRect(cx + 1 + stride * 0.4, footY - 2 + bob, 3.5, 2.5);

  ctx.fillStyle = coat;
  ctx.fillRect(cx - 5, footY - 17 + bob, 10, 10);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(cx + 1, footY - 17 + bob, 4, 10);
  ctx.fillStyle = belt;
  ctx.fillRect(cx - 5, footY - 11 + bob, 10, 3);

  ctx.fillStyle = '#e8b88a';
  ctx.beginPath();
  ctx.arc(cx, footY - 21 + bob, 4, 0, Math.PI * 2);
  ctx.fill();
  if (kind === 'smecher') {
    ctx.fillStyle = '#0d0d10';
    ctx.fillRect(cx - 3.5, footY - 22 + bob, 7, 2);
  } else {
    ctx.fillStyle = '#3b2412';
    ctx.fillRect(cx - 2, footY - 19 + bob, 4, 1.2);
  }

  ctx.fillStyle = hat;
  if (kind === 'smecher') {
    ctx.fillRect(cx - 3.5, footY - 25.5 + bob, 7, 2.8);
  } else {
    ctx.fillRect(cx - 6, footY - 24.5 + bob, 12, 2);
    ctx.fillRect(cx - 4, footY - 27 + bob, 8, 3);
  }

  if (kind === 'ostas') {
    ctx.strokeStyle = faction.weapon === 'sabre' ? '#d8dde2' : '#5e3c1f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (raised) {
      ctx.moveTo(cx + 5, footY - 15 + bob);
      ctx.lineTo(cx + 12, footY - 26 + bob);
    } else {
      ctx.moveTo(cx + 6, footY - 10 + bob);
      ctx.lineTo(cx + 8, footY - 24 + bob);
    }
    ctx.stroke();
    if (faction.weapon === 'axe') {
      ctx.fillStyle = '#d8dde2';
      ctx.fillRect(raised ? cx + 10 : cx + 7, raised ? footY - 27 + bob : footY - 24 + bob, 4, 4);
    }
  } else if (kind === 'stegar') {
    ctx.strokeStyle = '#5c3b1e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + 6, footY - 4 + bob);
    ctx.lineTo(cx + 6, footY - 33 + bob);
    ctx.stroke();
    ctx.fillStyle = belt;
    ctx.fillRect(cx + 7, footY - 33 + bob + (frame === 1 ? 1 : 0), 9, 7);
    ctx.fillStyle = '#f2c230';
    ctx.fillRect(cx + 9, footY - 31 + bob + (frame === 1 ? 1 : 0), 3, 3);
  } else if (kind === 'taran' && raised) {
    ctx.strokeStyle = '#5c3b1e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + 5, footY - 16 + bob);
    ctx.lineTo(cx + 11, footY - 24 + bob);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(20, 18, 14, 0.35)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(cx - 5, footY - 17 + bob, 10, 10);

  return { image: canvas, width: w, height: h, anchorX: cx, anchorY: footY };
}

const buildingThumbnailCache = new Map<string, string>();

/** Cache key for a building thumbnail, factoring in faction colors and era visual tier. */
export function thumbnailCacheKey(kind: BuildingKind, factionId: FactionId, era: number): string {
  return `${factionId}:${kind}:${buildingLookForEra(kind, era)}`;
}

/**
 * Return a cached PNG data URL of a mini isometric building sprite, or `''` in
 * headless/non-DOM environments (or when 2D canvas context is unavailable).
 */
export function getBuildingThumbnailUrl(
  kind: BuildingKind,
  faction: FactionDef,
  era: number,
  size = 36,
): string {
  const key = `${thumbnailCacheKey(kind, faction.id, era)}:${size}`;
  const cached = buildingThumbnailCache.get(key);
  if (cached !== undefined) return cached;
  if (typeof document === 'undefined' || size <= 0) return '';

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const sprite = buildProceduralBuildingSprite(kind, faction, buildingLookForEra(kind, era));
  const scale = Math.min(size / sprite.width, size / sprite.height);
  const dw = Math.max(1, Math.round(sprite.width * scale));
  const dh = Math.max(1, Math.round(sprite.height * scale));
  const dx = Math.round((size - dw) / 2);
  const dy = Math.round((size - dh) / 2);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sprite.image, dx, dy, dw, dh);

  const url = canvas.toDataURL('image/png');
  buildingThumbnailCache.set(key, url);
  return url;
}
