import { BUILDINGS, type BuildingKind } from '../data/buildings';
import type { FactionDef, FactionId, UnitKind } from '../data/factions';
import { monumentEraIndex, type MonumentEra, type MonumentKind } from '../data/monuments';
import { hexToCss, ISO_ELEV_PX, ISO_HALF_H, ISO_HALF_W, ISO_TILE_H, ISO_TILE_W } from './elevation';

/** How the court looks in each era (index = era). */
export const COURT_LOOKS: readonly number[] = [0, 0, 1, 2, 3];

/** Visual era tier for buildings & defenses (`zid` / `pod` wood -> stone -> concrete; `poligon` / `grajd` 3 tiers; `turn` / `asediu` / `mina` 2 tiers). */
export function buildingLookForEra(kind: BuildingKind, era: number): number {
  if (kind === 'curte') return COURT_LOOKS[era] ?? 0;
  if (kind === 'zid' || kind === 'pod') return era >= 3 ? 2 : era >= 1 ? 1 : 0;
  if (kind === 'poligon' || kind === 'grajd') return era >= 4 ? 2 : era >= 2 ? 1 : 0;
  if (kind === 'turn') return era >= 2 ? 1 : 0;
  if (kind === 'asediu') return era >= 3 ? 1 : 0;
  if (kind === 'biserica' || kind === 'mina') return era >= 4 ? 1 : 0;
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
export class IsoDrawer {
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

  /** 3D line segment between isometric points. */
  line3D(u0: number, v0: number, z0: number, u1: number, v1: number, z1: number, stroke: string, width = 1.5): void {
    const ctx = this.ctx;
    const [x0, y0] = this.pt(u0, v0, z0);
    const [x1, y1] = this.pt(u1, v1, z1);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  /** Decorative tree with optional ripe cherries/fruit. */
  orchardTree(u: number, v: number, z: number, crown: string, highlight: string, fruit?: string): void {
    const ctx = this.ctx;
    const [cx, cy] = this.pt(u, v, z);
    ctx.fillStyle = 'rgba(18, 28, 14, 0.3)';
    ctx.beginPath();
    ctx.ellipse(cx + 3, cy + 2, 10, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5c3b1e';
    ctx.fillRect(cx - 2, cy - 13, 4, 13);
    ctx.fillStyle = crown;
    ctx.beginPath();
    ctx.arc(cx, cy - 17, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = highlight;
    ctx.beginPath();
    ctx.arc(cx - 3, cy - 20, 6.5, 0, Math.PI * 2);
    ctx.fill();
    if (fruit) {
      ctx.fillStyle = fruit;
      for (const [dx, dy] of [
        [-5, -16],
        [4, -19],
        [-1, -13],
        [5, -14],
        [-3, -22],
      ] as const) {
        ctx.fillRect(cx + dx, cy + dy, 2.6, 2.6);
      }
    }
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

function drawMoldovaMonument(
  d: IsoDrawer,
  era: MonumentEra,
  faction: FactionDef,
): { x: number; y: number } | undefined {
  const ctx = d.ctx;
  const trimCss = hexToCss(faction.color);
  switch (era) {
    case 0: {
      // Cetatea Neamțului: craggy rock terrace, stone keep & 4 corner bastions
      d.groundPad(1.42, 'rgba(122, 118, 96, 0.62)', 'rgba(84, 78, 60, 0.5)');
      d.shadow(-1.26, -1.2, 1.26, 1.2, 0.28);
      d.box(-1.25, -1.18, 1.25, 1.18, 0, 0.34, 0x76746a);
      d.box(-1.05, -0.98, 1.05, 0.98, 0.34, 1.45, 0x9b9587);
      d.frontLeftRect(-0.22, 0.22, 0.985, 0.34, 0.92, '#3a2414');
      d.frontLeftRect(-0.88, 0.88, 0.988, 1.24, 1.34, trimCss);
      for (const [tu, tv] of [
        [-1.08, -1.0],
        [0.84, -1.0],
        [-1.08, 0.76],
        [0.84, 0.76],
      ] as const) {
        d.box(tu, tv, tu + 0.36, tv + 0.36, 0.34, 1.85, 0x878175);
        d.pyramidRoof(tu - 0.05, tv - 0.05, tu + 0.41, tv + 0.41, 1.85, 2.48, 0x56341c);
      }
      d.box(-0.46, -0.46, 0.46, 0.46, 1.45, 2.68, 0xa8a293);
      d.frontLeftRect(-0.14, 0.14, 0.465, 1.82, 2.34, '#242c34');
      d.pyramidRoof(-0.54, -0.54, 0.54, 0.54, 2.68, 3.45, 0x62391d);
      return d.banner(0, 0, 3.45, 0.95, faction.color);
    }

    case 1: {
      // Bojdeuca lui Creangă: cozy whitewashed cottage, shingle roof, cherry tree & coin pouch
      d.groundPad(1.4, 'rgba(104, 152, 74, 0.65)', 'rgba(72, 108, 48, 0.45)');
      d.shadow(-1.1, -0.82, 0.52, 0.85, 0.24);
      d.box(-1.08, -0.68, 0.42, 0.78, 0, 0.22, 0x7a7366);
      d.box(-0.98, -0.58, 0.32, 0.52, 0.22, 1.12, 0xf6f0df);
      // Prispă veranda posts & porch floor
      d.box(-1.02, 0.52, 0.36, 0.82, 0.16, 0.24, 0x8a5e32);
      for (const u of [-0.92, -0.48, -0.04, 0.26]) {
        d.box(u - 0.04, 0.72, u + 0.04, 0.8, 0.24, 1.08, 0x5e3c1e);
      }
      d.frontLeftRect(-0.44, -0.18, 0.525, 0.24, 0.82, '#4a2e16');
      d.frontLeftRect(-0.84, -0.6, 0.525, 0.52, 0.82, '#2d68a8');
      d.frontLeftRect(-0.02, 0.22, 0.525, 0.52, 0.82, '#2d68a8');
      d.frontLeftRect(-0.92, 0.28, 0.528, 0.96, 1.04, trimCss);
      d.pyramidRoof(-1.18, -0.78, 0.52, 0.9, 1.08, 2.28, 0x623b1e);
      d.box(-0.18, -0.35, 0.06, -0.12, 1.65, 2.38, 0xeae2ce);
      // Punguța cu doi bani (gold coin pouch on porch)
      d.box(0.08, 0.56, 0.26, 0.74, 0.24, 0.44, 0xd4a428);
      // Cherry tree ("La cireșe!")
      d.orchardTree(0.88, 0.18, 0, '#2c7e39', '#3f9d4c', '#e53935');
      return undefined;
    }

    case 2: {
      // Palatul Culturii (Iași): neo-Gothic palace with symmetrical wings & central clock tower
      d.groundPad(1.44, 'rgba(136, 128, 108, 0.58)', 'rgba(92, 86, 72, 0.45)');
      d.shadow(-1.32, -1.05, 1.32, 1.05, 0.25);
      d.box(-1.3, -0.95, 1.3, 0.95, 0, 0.22, 0x8a8376);
      // Left & right neo-Gothic wings
      d.box(-1.24, -0.82, 1.24, 0.82, 0.22, 1.48, 0xe2d0ad);
      d.pyramidRoof(-1.28, -0.86, -0.42, 0.86, 1.48, 2.22, 0x454d5c);
      d.pyramidRoof(0.42, -0.86, 1.28, 0.86, 1.48, 2.22, 0x454d5c);
      // Gothic windows & faction banner band
      for (const u of [-1.02, -0.72, 0.72, 1.02]) {
        d.frontLeftRect(u - 0.09, u + 0.09, 0.825, 0.42, 1.18, '#384654');
      }
      d.frontLeftRect(-1.18, 1.18, 0.828, 1.32, 1.42, trimCss);
      // Corner slender turrets
      for (const tu of [-1.22, 0.98]) {
        d.box(tu, 0.66, tu + 0.24, 0.9, 0.22, 2.02, 0xd8c39b);
        d.pyramidRoof(tu - 0.04, 0.62, tu + 0.28, 0.94, 2.02, 2.78, 0x3b4250);
      }
      // Tall central clock tower
      d.box(-0.38, -0.45, 0.38, 0.88, 0.22, 3.05, 0xebdcb9);
      d.frontLeftRect(-0.18, 0.18, 0.885, 0.24, 0.98, '#3b2615');
      const [cx, cy] = d.pt(0, 0.888, 2.48);
      ctx.fillStyle = '#fff6d8';
      ctx.beginPath();
      ctx.arc(cx, cy, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2d261e';
      ctx.lineWidth = 1;
      ctx.stroke();
      d.pyramidRoof(-0.44, -0.5, 0.44, 0.92, 3.05, 4.35, 0x363d4a);
      return d.banner(0, 0.2, 4.35, 0.85, faction.color);
    }

    case 3: {
      // Barajul Bicaz: deep turquoise reservoir behind massive concrete dam wall & spillway
      d.groundPad(1.44, 'rgba(84, 96, 86, 0.56)', 'rgba(56, 66, 58, 0.45)');
      // Upper lake basin (back-left)
      d.poly(
        [d.pt(-1.38, -1.38, 0.85), d.pt(1.32, -1.38, 0.85), d.pt(1.32, -0.1, 0.85), d.pt(-1.38, -0.1, 0.85)],
        '#1f7a9e',
        '#175d79',
      );
      // Lower tailrace river (front-right)
      d.poly(
        [d.pt(-1.1, 0.22, 0), d.pt(1.1, 0.22, 0), d.pt(1.1, 1.38, 0), d.pt(-1.1, 1.38, 0)],
        '#2c92b6',
        '#1e6b87',
      );
      // Massive concrete gravity dam wall
      d.box(-1.38, -0.22, 1.38, 0.34, 0, 1.72, 0xafb4b8);
      d.box(-1.4, -0.26, 1.4, 0.38, 1.72, 1.92, 0xcfd4d8);
      // Buttress ribs & white water foam chutes
      for (const u of [-0.95, -0.35, 0.25, 0.85]) {
        d.box(u - 0.08, 0.32, u + 0.08, 0.62, 0, 1.5, 0x93989c);
      }
      for (const u of [-0.65, -0.05, 0.55]) {
        d.frontLeftRect(u - 0.14, u + 0.14, 0.345, 0.1, 1.62, '#dcf5ff');
        d.poly(
          [d.pt(u - 0.22, 0.4, 0.02), d.pt(u + 0.22, 0.4, 0.02), d.pt(u + 0.28, 0.95, 0.02), d.pt(u - 0.28, 0.95, 0.02)],
          'rgba(235, 250, 255, 0.82)',
        );
      }
      // Powerhouse & control room on top
      d.box(-0.55, -0.18, 0.55, 0.28, 1.92, 2.52, 0xdce0e4);
      d.frontLeftRect(-0.38, 0.38, 0.285, 2.08, 2.34, '#ffcf54');
      return d.banner(0.8, 0.05, 1.92, 0.85, faction.color);
    }

    case 4: {
      // Autostrada A8: unfinished elevated viaduct ("Șantier etern · 12%") + cones + mini crane
      d.groundPad(1.42, 'rgba(130, 114, 78, 0.68)', 'rgba(92, 78, 52, 0.5)');
      // Dirt earthwork mound at unfinished front-right end
      d.box(0.38, -0.65, 1.32, 0.72, 0, 0.56, 0x8f6b42);
      // Concrete bridge piers
      d.box(-1.05, -0.42, -0.72, 0.42, 0, 1.25, 0xa8aca8);
      d.box(-0.18, -0.42, 0.15, 0.42, 0, 1.25, 0xa8aca8);
      // Finished asphalt half-deck ending sharply at u=0.45
      d.box(-1.35, -0.58, 0.48, 0.58, 1.25, 1.48, 0x3f4348);
      d.frontLeftRect(-1.35, 0.48, 0.585, 1.28, 1.44, '#c7cac6');
      // Dashed white highway lane stripe
      for (const u of [-1.15, -0.68, -0.2, 0.24]) {
        d.poly(
          [d.pt(u, -0.05, 1.49), d.pt(u + 0.24, -0.05, 1.49), d.pt(u + 0.24, 0.05, 1.49), d.pt(u, 0.05, 1.49)],
          '#f2f2ee',
        );
      }
      // Exposed steel rebar rods jutting out of unfinished slab edge
      for (const v of [-0.36, -0.12, 0.12, 0.36]) {
        d.line3D(0.48, v, 1.38, 0.72, v, 1.38, '#7a3c22', 1.6);
      }
      // Red/white road barrier & orange safety cones
      d.box(0.32, -0.48, 0.42, 0.48, 1.48, 1.78, 0xd8432e);
      for (const [cu, cv] of [
        [-0.35, 0.4],
        [0.05, -0.38],
        [0.65, 0.45],
        [0.95, -0.25],
      ] as const) {
        const zBase = cu > 0.45 ? 0.56 : 1.48;
        d.pyramidRoof(cu - 0.1, cv - 0.1, cu + 0.1, cv + 0.1, zBase, zBase + 0.38, 0xf26c1d);
      }
      // Yellow construction crane jib
      d.box(0.72, -0.95, 1.1, -0.56, 0.56, 1.05, 0xe8a820);
      d.line3D(0.9, -0.75, 1.05, 0.9, -0.75, 3.05, '#e8a820', 2.4);
      d.line3D(0.9, -0.75, 3.05, 0.1, -0.25, 2.7, '#d49012', 2);
      return undefined;
    }
  }
}

function drawArdealMonument(
  d: IsoDrawer,
  era: MonumentEra,
  faction: FactionDef,
): { x: number; y: number } | undefined {
  const ctx = d.ctx;
  const trimCss = hexToCss(faction.color);
  switch (era) {
    case 0: {
      // Castelul Corvinilor: moat + timber drawbridge, red-spired Gothic turrets & tall keep
      d.groundPad(1.42, 'rgba(116, 118, 92, 0.55)', 'rgba(82, 82, 62, 0.45)');
      // Front moat strip + wooden drawbridge
      d.poly([d.pt(-1.25, 0.72, 0), d.pt(1.25, 0.72, 0), d.pt(1.25, 1.24, 0), d.pt(-1.25, 1.24, 0)], '#2a6884');
      d.box(-0.24, 0.58, 0.24, 1.28, 0.04, 0.2, 0x734924);
      d.shadow(-1.1, -1.1, 1.1, 0.66, 0.24);
      // Stone curtain walls & gothic gatehouse
      d.box(-1.08, -0.98, 1.08, 0.62, 0, 1.52, 0xcfc7b4);
      d.frontLeftRect(-0.2, 0.2, 0.625, 0.2, 0.85, '#3b2513');
      d.frontLeftRect(-0.88, 0.88, 0.628, 1.25, 1.36, trimCss);
      // Twin slender red-roofed Gothic corner towers
      for (const [tu, tv] of [
        [-1.12, 0.34],
        [0.74, -0.96],
      ] as const) {
        d.box(tu, tv, tu + 0.38, tv + 0.38, 0, 2.45, 0xd8d0bd);
        d.pyramidRoof(tu - 0.06, tv - 0.06, tu + 0.44, tv + 0.44, 2.45, 3.65, 0xa83624);
      }
      // Tall central knight's hall & pitched roof
      d.box(-0.48, -0.62, 0.52, 0.28, 1.52, 2.68, 0xdfd7c4);
      d.pyramidRoof(-0.56, -0.7, 0.6, 0.36, 2.68, 3.85, 0x9c3020);
      return d.banner(0, -0.15, 3.85, 0.9, faction.color);
    }

    case 1: {
      // Cetatea Alba Carolina: Vauban star-fortress bastions + Baroque triumphal gate
      d.groundPad(1.44, 'rgba(116, 146, 86, 0.56)', 'rgba(82, 102, 58, 0.44)');
      d.shadow(-1.18, -1.18, 1.18, 1.18, 0.24);
      // Four projecting pointed triangular Vauban ravelins
      const pts: Array<[number, number]> = [
        [0, -1.42],
        [0.52, -0.78],
        [1.42, 0],
        [0.78, 0.52],
        [0, 1.42],
        [-0.52, 0.78],
        [-1.42, 0],
        [-0.78, -0.52],
      ];
      d.poly(
        pts.map(([u, v]) => d.pt(u, v, 0)),
        '#b85f40',
        '#5a2d1c',
      );
      d.poly(
        pts.map(([u, v]) => d.pt(u * 0.92, v * 0.92, 0.65)),
        '#6f9e48',
        '#4c6e2f',
      );
      // Inner brick rampart octagon & Baroque citadel pavilion
      d.box(-0.74, -0.74, 0.74, 0.74, 0.65, 1.18, 0xeae0c8);
      d.frontLeftRect(-0.22, 0.22, 0.745, 0.65, 1.08, '#4a301a');
      d.box(-0.42, -0.42, 0.42, 0.42, 1.18, 1.98, 0xf2e8d2);
      d.frontLeftRect(-0.34, 0.34, 0.425, 1.65, 1.78, trimCss);
      d.pyramidRoof(-0.5, -0.5, 0.5, 0.5, 1.98, 2.68, 0xa83c26);
      return d.banner(0, 0, 2.68, 0.95, faction.color);
    }

    case 2: {
      // Catedrala Încoronării (Alba Iulia): monumental white basilica + twin towers + golden dome
      d.groundPad(1.44, 'rgba(138, 130, 108, 0.58)', 'rgba(92, 84, 68, 0.45)');
      d.shadow(-1.2, -1.0, 1.2, 1.0, 0.25);
      d.box(-1.2, -0.95, 1.2, 0.95, 0, 0.25, 0x9b9282);
      d.box(-1.05, -0.78, 1.05, 0.78, 0.25, 1.48, 0xf3ebda);
      d.frontLeftRect(-0.24, 0.24, 0.785, 0.25, 1.04, '#5a381d');
      d.frontLeftRect(-0.92, 0.92, 0.788, 1.28, 1.38, trimCss);
      // Twin flanking bell towers with golden domes
      for (const tu of [-0.95, 0.61]) {
        d.box(tu, 0.42, tu + 0.34, 0.76, 1.48, 2.38, 0xede2cb);
        d.dome(tu + 0.17, 0.59, 2.38, 9, 9, '#e8b62e', '#9c7410');
        d.cross(tu + 0.17, 0.59, 2.82, 0.42);
      }
      // Tall grand central drum & Byzantine coronation dome
      d.box(-0.42, -0.42, 0.42, 0.42, 1.48, 2.68, 0xf7efe0);
      d.frontLeftRect(-0.22, 0.22, 0.425, 1.82, 2.42, '#4a6478');
      d.dome(0, 0, 2.68, 17, 17, '#f2c134', '#ad8012');
      d.cross(0, 0, 3.48, 0.65);
      return undefined;
    }

    case 3: {
      // Transfăgărășan: snow-capped Carpathian peaks with hairpin asphalt switchbacks & viaduct
      d.groundPad(1.42, 'rgba(92, 108, 72, 0.62)', 'rgba(62, 74, 48, 0.45)');
      // Jagged Carpathian mountain mass
      d.poly(
        [d.pt(-1.35, -0.2, 0), d.pt(-0.35, -1.25, 3.85), d.pt(0.78, -0.88, 0)],
        '#696d68',
        '#464945',
      );
      d.poly(
        [d.pt(-0.35, -1.25, 3.85), d.pt(0.78, -0.88, 0), d.pt(1.32, 0.25, 0)],
        '#4f534e',
        '#383b37',
      );
      d.poly(
        [d.pt(-0.62, -0.58, 2.2), d.pt(-0.35, -1.25, 3.85), d.pt(0.28, -0.82, 1.95)],
        '#eef3f6',
      );
      // Secondary sunlit peak
      d.poly([d.pt(0.05, -0.6, 0), d.pt(0.75, -0.35, 2.8), d.pt(1.28, 0.68, 0)], '#767a72', '#4d504a');
      d.poly([d.pt(0.45, -0.45, 1.8), d.pt(0.75, -0.35, 2.8), d.pt(1.02, 0.18, 1.6)], '#eef3f6');
      // Hairpin asphalt switchbacks climbing the front slope
      const roadPts: Array<[number, number, number]> = [
        [-1.18, 1.12, 0.08],
        [0.45, 0.92, 0.42],
        [0.88, 0.42, 0.88],
        [-0.78, 0.35, 1.38],
        [-0.55, -0.18, 1.88],
        [0.32, -0.22, 2.22],
      ];
      for (let i = 0; i < roadPts.length - 1; i++) {
        const a = roadPts[i]!;
        const b = roadPts[i + 1]!;
        d.line3D(a[0], a[1], a[2], b[0], b[1], b[2], '#2c3035', 7);
        d.line3D(a[0], a[1], a[2], b[0], b[1], b[2], '#f2f2eb', 1.2);
      }
      // Concrete viaduct bridge arch spanning front gorge
      d.box(-0.35, 0.72, 0.35, 1.05, 0.16, 0.56, 0xb8bcb8);
      return d.banner(0.75, -0.35, 2.8, 0.72, faction.color);
    }

    case 4: {
      // Metroul din Cluj: plaza glass canopy, subterranean escalator shaft, crisp M totem & "Gata la anul" sign
      d.groundPad(1.42, 'rgba(176, 180, 182, 0.72)', 'rgba(118, 122, 126, 0.5)');
      d.shadow(-1.1, -0.9, 1.1, 0.9, 0.22);
      // Dark underground tunnel stairwell pit
      d.box(-0.92, -0.58, 0.35, 0.52, 0, 0.22, 0x868a90);
      d.poly([d.pt(-0.82, -0.45, 0.22), d.pt(0.22, -0.45, 0.22), d.pt(0.22, 0.42, 0.22), d.pt(-0.82, 0.42, 0.22)], '#191d22');
      // Stepped escalator treads descending inside
      for (let s = 0; s < 4; s++) {
        d.box(-0.68 + s * 0.2, -0.32, -0.54 + s * 0.2, 0.3, 0.22, 0.28 + s * 0.08, 0x5c6876);
      }
      // Sleek curved blue glass metro entrance canopy
      d.box(-0.96, -0.62, 0.4, 0.56, 1.18, 1.38, 0x3b88c8);
      d.line3D(-0.9, 0.54, 0.22, -0.9, 0.54, 1.2, '#cfd6dc', 2);
      d.line3D(0.34, 0.54, 0.22, 0.34, 0.54, 1.2, '#cfd6dc', 2);
      // Blue circular "M" metro sign totem on right
      d.box(0.68, 0.48, 0.84, 0.64, 0, 1.55, 0x26323e);
      const [mx, my] = d.pt(0.76, 0.56, 1.85);
      ctx.fillStyle = '#1864b8';
      ctx.beginPath();
      ctx.arc(mx, my, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Vector "M" inside blue disc
      ctx.beginPath();
      ctx.moveTo(mx - 4, my + 4);
      ctx.lineTo(mx - 4, my - 4);
      ctx.lineTo(mx, my + 1);
      ctx.lineTo(mx + 4, my - 4);
      ctx.lineTo(mx + 4, my + 4);
      ctx.stroke();
      // Cheerful orange "Gata la anul!" construction barrier & billboard
      d.box(0.55, -0.88, 1.25, -0.35, 0, 1.32, 0xef8322);
      d.frontLeftRect(0.62, 1.18, -0.345, 0.55, 1.18, '#fff7dc');
      d.frontLeftRect(0.68, 1.12, -0.34, 0.72, 0.84, trimCss);
      return undefined;
    }
  }
}

function drawTaraMonument(
  d: IsoDrawer,
  era: MonumentEra,
  faction: FactionDef,
): { x: number; y: number } | undefined {
  const trimCss = hexToCss(faction.color);
  switch (era) {
    case 0: {
      // Turnul Chindiei: octagonal/stepped stone terrace + tall brick watchtower + timber gallery
      d.groundPad(1.38, 'rgba(132, 122, 92, 0.56)', 'rgba(88, 80, 58, 0.44)');
      d.shadow(-0.88, -0.88, 0.88, 0.88, 0.3);
      d.box(-1.05, -1.05, 1.05, 1.05, 0, 0.42, 0x8d877a);
      d.box(-0.72, -0.72, 0.72, 0.72, 0.42, 1.18, 0xa89f8e);
      d.box(-0.56, -0.56, 0.56, 0.56, 1.18, 2.92, 0xb55e3c);
      for (const z of [1.55, 2.25]) {
        d.frontLeftRect(-0.1, 0.1, 0.565, z, z + 0.34, '#241a14');
        d.frontRightRect(0.565, -0.1, 0.1, z, z + 0.34, '#1b1410');
      }
      d.frontLeftRect(-0.48, 0.48, 0.568, 2.7, 2.82, trimCss);
      // Overhanging timber defense gallery + steep shingle roof
      d.box(-0.68, -0.68, 0.68, 0.68, 2.92, 3.26, 0x5c3a1c);
      d.pyramidRoof(-0.76, -0.76, 0.76, 0.76, 3.26, 4.18, 0x4b2c15);
      return d.banner(0, 0, 4.18, 0.9, faction.color);
    }

    case 1: {
      // Palatul Mogoșoaia: lakeside Brâncovenesc palace with arched cream loggia & red brick body
      d.groundPad(1.42, 'rgba(122, 142, 92, 0.56)', 'rgba(82, 96, 60, 0.42)');
      // Decorative lake edge at front
      d.poly([d.pt(-1.35, 0.92, 0), d.pt(1.35, 0.92, 0), d.pt(1.35, 1.38, 0), d.pt(-1.35, 1.38, 0)], '#3c84a8');
      d.shadow(-1.22, -0.95, 1.22, 0.85, 0.24);
      d.box(-1.22, -0.92, 1.22, 0.82, 0, 0.32, 0xb5aca0);
      d.box(-1.12, -0.82, 1.12, 0.72, 0.32, 1.56, 0xb85636);
      // Cream Brâncovenesc arched loggia projecting on front
      d.box(-0.62, 0.68, 0.62, 0.95, 0.32, 1.52, 0xf2ead6);
      for (const u of [-0.4, 0, 0.4]) {
        d.frontLeftRect(u - 0.12, u + 0.12, 0.955, 0.62, 1.34, '#3c2516');
      }
      d.frontLeftRect(-0.56, 0.56, 0.958, 1.38, 1.48, trimCss);
      d.pyramidRoof(-1.24, -0.94, 1.24, 0.96, 1.56, 2.52, 0x8e3a20);
      return d.banner(0, -0.1, 2.52, 0.88, faction.color);
    }

    case 2: {
      // Ateneul Român: circular marble podium, 6 Ionic columns, classical pediment & ribbed green/gold dome
      d.groundPad(1.44, 'rgba(148, 144, 132, 0.62)', 'rgba(102, 98, 88, 0.45)');
      d.shadow(-1.18, -1.05, 1.18, 1.05, 0.25);
      d.box(-1.2, -1.1, 1.2, 1.1, 0, 0.3, 0xd8d2c5);
      // Main circular/polygonal concert hall rotunda
      d.box(-0.96, -0.92, 0.96, 0.75, 0.3, 1.75, 0xf2ece0);
      // Front classical portico with 6 white columns + pediment
      d.box(-0.76, 0.75, 0.76, 1.08, 0.3, 0.48, 0xe4decb);
      for (const u of [-0.62, -0.37, -0.12, 0.12, 0.37, 0.62]) {
        d.box(u - 0.05, 0.92, u + 0.05, 1.04, 0.48, 1.48, 0xfaf6ec);
      }
      d.box(-0.82, 0.75, 0.82, 1.08, 1.48, 1.66, 0xf2ece0);
      d.pyramidRoof(-0.82, 0.75, 0.82, 1.08, 1.66, 2.08, 0xded5c2);
      d.frontLeftRect(-0.68, 0.68, 1.085, 1.5, 1.6, trimCss);
      // Ribbed verdigris-copper & gold cupola dome + lyre finial
      d.box(-0.62, -0.62, 0.62, 0.56, 1.75, 2.15, 0xeae3d2);
      d.dome(0, -0.04, 2.15, 26, 22, '#4c8e74', '#d4ad3c');
      d.cross(0, -0.04, 3.2, 0.52, '#f2c230');
      return undefined;
    }

    case 3: {
      // Casa Poporului: colossal symmetrical white-marble tiered palace dwarfing the 3×3 pad
      d.groundPad(1.46, 'rgba(154, 150, 142, 0.68)', 'rgba(104, 100, 94, 0.5)');
      d.shadow(-1.38, -1.32, 1.38, 1.32, 0.24);
      // Grand podium terrace
      d.box(-1.38, -1.3, 1.38, 1.3, 0, 0.34, 0xd8d3c8);
      // Lower massive palace wings
      d.box(-1.32, -1.12, 1.32, 1.02, 0.34, 1.45, 0xf0ece2);
      // Vertical Neo-Classical colonnade pilasters across the broad facade
      for (let u = -1.16; u <= 1.18; u += 0.24) {
        d.frontLeftRect(u - 0.05, u + 0.05, 1.025, 0.42, 1.34, '#c4bfb4');
      }
      d.frontLeftRect(-0.24, 0.24, 1.028, 0.34, 0.92, '#3a3834');
      // Second monumental stepped tier
      d.box(-0.98, -0.82, 0.98, 0.72, 1.45, 2.38, 0xf5f2e8);
      for (let u = -0.82; u <= 0.84; u += 0.24) {
        d.frontLeftRect(u - 0.05, u + 0.05, 0.725, 1.54, 2.26, '#88949c');
      }
      // Top central attic block & twin flags
      d.box(-0.56, -0.48, 0.56, 0.46, 2.38, 2.98, 0xeae5d9);
      d.frontLeftRect(-0.48, 0.48, 0.465, 2.74, 2.86, trimCss);
      d.banner(-0.32, 0, 2.98, 0.75, 0x1a4ca8);
      return d.banner(0.32, 0, 2.98, 0.75, faction.color);
    }

    case 4: {
      // Pasajul Basarab: sleek white cable-stayed urban overpass with twin A-frame pylons
      d.groundPad(1.42, 'rgba(98, 100, 102, 0.68)', 'rgba(64, 66, 68, 0.5)');
      // Ground-level asphalt road + tram rails running along v-axis
      d.poly([d.pt(-0.48, -1.38, 0), d.pt(0.48, -1.38, 0), d.pt(0.48, 1.38, 0), d.pt(-0.48, 1.38, 0)], '#3d4044');
      // Elevated white highway deck sweeping across u-axis
      d.box(-1.38, -0.45, 1.38, 0.45, 0.98, 1.18, 0xeceee8);
      d.frontLeftRect(-1.38, 1.38, 0.455, 1.0, 1.16, '#cfd4d8');
      d.poly([d.pt(-1.36, -0.35, 1.19), d.pt(1.36, -0.35, 1.19), d.pt(1.36, 0.35, 1.19), d.pt(-1.36, 0.35, 1.19)], '#43484e');
      // Piers supporting the overpass
      d.box(-1.02, -0.34, -0.82, 0.34, 0, 0.98, 0xd4d8dc);
      d.box(0.82, -0.34, 1.02, 0.34, 0, 0.98, 0xd4d8dc);
      // Twin dramatic white A-frame concrete pylons rising from center
      for (const v of [-0.44, 0.44]) {
        d.line3D(-0.22, v, 1.18, 0, v, 4.1, '#f4f6f2', 3.4);
        d.line3D(0.22, v, 1.18, 0, v, 4.1, '#f4f6f2', 3.4);
      }
      d.line3D(0, -0.44, 4.05, 0, 0.44, 4.05, '#dce0e2', 3.2);
      // Radiating steel stay cables
      for (const u of [-1.25, -0.9, -0.55, 0.55, 0.9, 1.25]) {
        d.line3D(0, -0.42, 3.85, u, -0.42, 1.18, '#c5d0d8', 1.1);
        d.line3D(0, 0.42, 3.85, u, 0.42, 1.18, '#c5d0d8', 1.1);
      }
      return d.banner(0, 0, 4.08, 0.72, faction.color);
    }
  }
}

function drawOlteniaMonument(
  d: IsoDrawer,
  era: MonumentEra,
  faction: FactionDef,
): { x: number; y: number } | undefined {
  const trimCss = hexToCss(faction.color);
  switch (era) {
    case 0: {
      // Cula de la Măldărești: fortified 3-story white Oltenian boyar tower with open wooden cerdac
      d.groundPad(1.38, 'rgba(132, 122, 92, 0.56)', 'rgba(88, 80, 58, 0.44)');
      d.shadow(-0.92, -0.92, 0.92, 0.92, 0.26);
      d.box(-0.92, -0.92, 0.92, 0.92, 0, 0.36, 0x8c8472);
      // Tall whitewashed defensive lower tower
      d.box(-0.74, -0.74, 0.74, 0.74, 0.36, 2.05, 0xf3eee0);
      d.frontLeftRect(-0.14, 0.14, 0.745, 0.36, 0.92, '#4c2e16');
      d.frontLeftRect(-0.48, -0.34, 0.745, 1.28, 1.56, '#23282e');
      d.frontLeftRect(0.34, 0.48, 0.745, 1.28, 1.56, '#23282e');
      // Open arched top wooden cerdac gallery
      d.box(-0.84, -0.84, 0.84, 0.84, 2.05, 2.2, 0x6b4423);
      d.box(-0.76, -0.76, 0.76, 0.76, 2.2, 2.86, 0xf6f2e4);
      for (const u of [-0.46, 0, 0.46]) {
        d.frontLeftRect(u - 0.14, u + 0.14, 0.765, 2.25, 2.74, '#382414');
      }
      d.frontLeftRect(-0.68, 0.68, 0.768, 2.78, 2.88, trimCss);
      d.pyramidRoof(-0.96, -0.96, 0.96, 0.96, 2.86, 3.92, 0x5c361a);
      return d.banner(0, 0, 3.92, 0.85, faction.color);
    }

    case 1: {
      // Podul lui Dumnezeu: natural Karst limestone arch bridge over rushing river ford
      d.groundPad(1.42, 'rgba(98, 134, 72, 0.56)', 'rgba(66, 92, 48, 0.44)');
      // Rushing river water cutting front-left to back-right
      d.poly(
        [d.pt(-1.38, -0.62, 0), d.pt(1.38, -0.62, 0), d.pt(1.38, 0.62, 0), d.pt(-1.38, 0.62, 0)],
        '#2e8eb0',
        '#1e647d',
      );
      // Karst limestone boulder abutments on both banks
      d.box(-1.36, -1.16, -0.45, 1.16, 0, 1.48, 0xc9c0aa);
      d.box(0.45, -1.16, 1.36, 1.16, 0, 1.48, 0xc9c0aa);
      // Sculpted natural stone arch spanning the stream
      d.box(-0.56, -0.78, 0.56, 0.78, 0.88, 1.62, 0xd8cfba);
      d.frontLeftRect(-0.36, 0.36, 0.785, 0.04, 0.92, '#287a98');
      // Mossy green karst turf cap across the natural stone bridge
      d.poly(
        [d.pt(-1.36, -1.16, 1.62), d.pt(1.36, -1.16, 1.62), d.pt(1.36, 1.16, 1.62), d.pt(-1.36, 1.16, 1.62)],
        '#5d9444',
        '#3d682a',
      );
      d.poly(
        [d.pt(-1.25, -0.35, 1.64), d.pt(1.25, -0.35, 1.64), d.pt(1.25, 0.35, 1.64), d.pt(-1.25, 0.35, 1.64)],
        '#c7b589',
      );
      return d.banner(-0.9, -0.7, 1.62, 0.88, faction.color);
    }

    case 2: {
      // Coloana Infinitului: Brâncuși's gleaming stacked golden rhomboids in a tidy park square
      d.groundPad(1.38, 'rgba(136, 146, 102, 0.62)', 'rgba(90, 96, 66, 0.45)');
      // Park paved square + 4 ornamental shrubs + long dramatic shadow
      d.box(-0.85, -0.85, 0.85, 0.85, 0, 0.12, 0xbab4a4);
      d.poly(
        [d.pt(-0.1, -0.1, 0.13), d.pt(0.15, -0.1, 0.13), d.pt(1.35, 1.15, 0.13), d.pt(1.1, 1.15, 0.13)],
        'rgba(18, 28, 14, 0.34)',
      );
      for (const [su, sv] of [
        [-1.08, -1.08],
        [1.08, -1.08],
        [-1.08, 1.08],
        [1.08, 1.08],
      ] as const) {
        d.orchardTree(su, sv, 0, '#2d7636', '#42964c');
      }
      // Stone plinth & 6 stacked golden tapered rhomboid modules
      d.box(-0.28, -0.28, 0.28, 0.28, 0.12, 0.42, 0x999284);
      for (let i = 0; i < 6; i++) {
        const z0 = 0.42 + i * 0.82;
        const zMid = z0 + 0.41;
        const z1 = z0 + 0.82;
        d.box(-0.16, -0.16, 0.16, 0.16, z0, zMid, 0xd8a322);
        d.box(-0.22, -0.22, 0.22, 0.22, zMid - 0.18, zMid + 0.18, 0xf2c63c);
        d.box(-0.16, -0.16, 0.16, 0.16, zMid, z1, 0xdfa926);
      }
      return undefined;
    }

    case 3: {
      // Porțile de Fier: monumental Danube hydroelectric dam with 5 spillway piers & gantry crane
      d.groundPad(1.44, 'rgba(84, 96, 86, 0.56)', 'rgba(56, 66, 58, 0.45)');
      d.poly(
        [d.pt(-1.38, -1.38, 0.45), d.pt(1.38, -1.38, 0.45), d.pt(1.38, 0, 0.45), d.pt(-1.38, 0, 0.45)],
        '#206d92',
      );
      d.poly(
        [d.pt(-1.38, 0.2, 0), d.pt(1.38, 0.2, 0), d.pt(1.38, 1.38, 0), d.pt(-1.38, 1.38, 0)],
        '#2c8ab2',
      );
      // Barrage concrete roadway deck
      d.box(-1.38, -0.28, 1.38, 0.34, 0, 1.15, 0xb8bec2);
      // 5 rhythmic spillway gate piers + foaming chutes
      for (const u of [-1.1, -0.62, -0.14, 0.34, 0.82]) {
        d.box(u, -0.34, u + 0.2, 0.42, 0.2, 1.88, 0xd4d8dc);
        d.frontLeftRect(u - 0.22, u - 0.02, 0.345, 0.05, 0.95, '#def5ff');
      }
      // Yellow/blue gantry rail crane riding along the crest
      d.box(-0.48, -0.22, 0.05, 0.28, 1.88, 2.38, 0xe8b422);
      // Turbine powerhouse on right abutment
      d.box(0.86, -0.62, 1.36, 0.46, 0.2, 1.62, 0xc8ccd0);
      d.frontLeftRect(0.95, 1.28, 0.465, 0.85, 1.32, '#ffe066');
      return d.banner(1.12, 0.1, 1.62, 0.78, faction.color);
    }

    case 4: {
      // Stadionul Ion Oblemenco: white & blue bowl stadium, bright striped pitch & 4 corner floodlights
      d.groundPad(1.44, 'rgba(130, 134, 138, 0.62)', 'rgba(86, 90, 94, 0.45)');
      d.shadow(-1.3, -1.2, 1.3, 1.2, 0.22);
      // Outer white stadium bowl + Oltenia blue facade stripe
      d.box(-1.3, -1.16, 1.3, 1.16, 0, 1.25, 0xedf2f6);
      d.frontLeftRect(-1.26, 1.26, 1.165, 0.56, 0.86, '#1f64c4');
      d.frontRightRect(1.305, -1.12, 1.12, 0.56, 0.86, '#1850a0');
      // Bright green striped football pitch inside open roof rim
      d.poly(
        [d.pt(-0.98, -0.84, 1.26), d.pt(0.98, -0.84, 1.26), d.pt(0.98, 0.84, 1.26), d.pt(-0.98, 0.84, 1.26)],
        '#38a448',
        '#eef5ee',
      );
      for (const u of [-0.6, -0.15, 0.3, 0.75]) {
        d.poly(
          [d.pt(u, -0.82, 1.27), d.pt(u + 0.18, -0.82, 1.27), d.pt(u + 0.18, 0.82, 1.27), d.pt(u, 0.82, 1.27)],
          '#44b856',
        );
      }
      // 4 glowing corner floodlight towers
      for (const [fu, fv] of [
        [-1.24, -1.1],
        [1.24, -1.1],
        [-1.24, 1.1],
        [1.24, 1.1],
      ] as const) {
        d.line3D(fu, fv, 1.25, fu, fv, 2.75, '#7e8894', 2.2);
        d.box(fu - 0.14, fv - 0.14, fu + 0.14, fv + 0.14, 2.72, 2.94, 0xfff6be);
      }
      return d.banner(0, -1.12, 1.25, 0.78, faction.color);
    }
  }
}

function drawDobrogeaMonument(
  d: IsoDrawer,
  era: MonumentEra,
  faction: FactionDef,
): { x: number; y: number } | undefined {
  const ctx = d.ctx;
  const trimCss = hexToCss(faction.color);
  switch (era) {
    case 0: {
      // Cetatea Enisala: limestone cliff above turquoise lagoon, weathered fortress walls & look-out tower
      d.groundPad(1.42, 'rgba(182, 168, 118, 0.62)', 'rgba(128, 116, 78, 0.45)');
      // Turquoise Razim coastal water lapping front edge
      d.poly([d.pt(-1.36, 0.76, 0), d.pt(1.36, 0.76, 0), d.pt(1.36, 1.38, 0), d.pt(-1.36, 1.38, 0)], '#26949c');
      d.shadow(-1.14, -1.14, 1.14, 0.78, 0.24);
      // Craggy pale-ochre limestone cliff promontory
      d.box(-1.18, -1.1, 1.18, 0.72, 0, 0.78, 0xcfc098);
      // Medieval limestone curtain walls + polygonal keep
      d.box(-0.95, -0.88, 0.95, 0.56, 0.78, 1.72, 0xe4d5ad);
      d.frontLeftRect(-0.8, 0.8, 0.565, 1.52, 1.62, trimCss);
      d.box(0.28, -0.78, 0.88, -0.18, 1.72, 2.78, 0xecdcb6);
      d.pyramidRoof(0.22, -0.84, 0.94, -0.12, 2.78, 3.35, 0xb8663a);
      return d.banner(0.58, -0.48, 3.35, 0.92, faction.color);
    }

    case 1: {
      // Farul Genovez: coastal stone terrace, tall banded octagonal lighthouse & glowing golden lantern beams
      d.groundPad(1.4, 'rgba(176, 166, 132, 0.58)', 'rgba(118, 110, 86, 0.45)');
      d.poly([d.pt(-1.35, 0.82, 0), d.pt(1.35, 0.82, 0), d.pt(1.35, 1.38, 0), d.pt(-1.35, 1.38, 0)], '#227c92');
      d.shadow(-0.76, -0.76, 0.76, 0.76, 0.28);
      d.box(-0.88, -0.88, 0.88, 0.88, 0, 0.56, 0xc2b89e);
      d.box(-0.56, -0.56, 0.56, 0.56, 0.56, 2.65, 0xf2ead6);
      // Horizontal maritime bands
      d.frontLeftRect(-0.56, 0.56, 0.565, 1.15, 1.38, '#286472');
      d.frontLeftRect(-0.56, 0.56, 0.565, 1.92, 2.15, trimCss);
      // Iron gallery + glowing amber lantern chamber + golden light rays
      d.box(-0.68, -0.68, 0.68, 0.68, 2.65, 2.86, 0x383c42);
      d.box(-0.42, -0.42, 0.42, 0.42, 2.86, 3.45, 0xffe46b);
      const [lx, ly] = d.pt(0, 0, 3.18);
      ctx.fillStyle = 'rgba(255, 232, 118, 0.34)';
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx - 44, ly - 14);
      ctx.lineTo(lx - 44, ly + 8);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 44, ly - 10);
      ctx.lineTo(lx + 44, ly + 12);
      ctx.closePath();
      ctx.fill();
      d.dome(0, 0, 3.45, 11, 10, '#2e4a52', '#1c2e34');
      return undefined;
    }

    case 2: {
      // Cazinoul din Constanța: Art Nouveau seaside palace + oxidized domes + timber renovation scaffolding!
      d.groundPad(1.44, 'rgba(182, 174, 146, 0.6)', 'rgba(122, 116, 94, 0.45)');
      d.poly([d.pt(-1.38, 0.88, 0), d.pt(1.38, 0.88, 0), d.pt(1.38, 1.38, 0), d.pt(-1.38, 1.38, 0)], '#288ca0');
      d.shadow(-1.26, -0.96, 1.26, 0.84, 0.24);
      d.box(-1.24, -0.88, 1.24, 0.78, 0, 0.3, 0xcbc2ae);
      // Grand white Art Nouveau central hall & side pavilions
      d.box(-1.16, -0.78, 1.16, 0.7, 0.3, 1.56, 0xf6f2e6);
      d.frontLeftRect(-0.32, 0.32, 0.705, 0.42, 1.38, '#4e788a');
      d.frontLeftRect(-1.05, 1.05, 0.708, 1.4, 1.5, trimCss);
      // Twin verdigris-green Art Nouveau mansard domes
      for (const tu of [-0.82, 0.82]) {
        d.box(tu - 0.32, -0.32, tu + 0.32, 0.66, 1.56, 1.98, 0xf0ead8);
        d.dome(tu, 0.18, 1.98, 13, 13, '#3c7a7c', '#265254');
      }
      // Central scalloped seashell dome
      d.dome(0, 0.05, 1.68, 16, 15, '#468a8c', '#c9a642');
      // Humorous renovation scaffolding ("În renovare din 1918") on right wing!
      for (const u of [0.35, 0.78, 1.18]) {
        d.line3D(u, 0.78, 0.3, u, 0.78, 2.05, '#8c5d2c', 1.8);
      }
      for (const z of [0.85, 1.45, 1.92]) {
        d.line3D(0.32, 0.78, z, 1.22, 0.78, z, '#b37e42', 1.6);
      }
      return undefined;
    }

    case 3: {
      // Canalul Dunăre–Marea Neagră: navigable concrete-banked canal + red cargo barge + overhead steel truss bridge
      d.groundPad(1.44, 'rgba(148, 144, 118, 0.62)', 'rgba(98, 94, 76, 0.45)');
      // Concrete canal walls flanking deep blue maritime channel
      d.box(-1.38, -1.32, 1.38, -0.62, 0, 0.62, 0xbabcb8);
      d.box(-1.38, 0.62, 1.38, 1.32, 0, 0.62, 0xbabcb8);
      d.poly(
        [d.pt(-1.38, -0.62, 0), d.pt(1.38, -0.62, 0), d.pt(1.38, 0.62, 0), d.pt(-1.38, 0.62, 0)],
        '#1b6c94',
        '#14506e',
      );
      // Cargo barge steaming along the canal
      d.box(-1.12, -0.28, -0.22, 0.28, 0.02, 0.34, 0xb53c2c);
      d.box(-1.05, -0.2, -0.78, 0.2, 0.34, 0.68, 0xf2eee4);
      // Overhead arched steel truss road bridge crossing v-axis
      d.box(-0.22, -1.26, 0.22, 1.26, 1.05, 1.24, 0x5c6670);
      d.line3D(-0.18, -0.68, 1.24, -0.18, 0, 2.35, '#8a98a4', 2.2);
      d.line3D(-0.18, 0, 2.35, -0.18, 0.68, 1.24, '#8a98a4', 2.2);
      d.line3D(0.18, -0.68, 1.24, 0.18, 0, 2.35, '#8a98a4', 2.2);
      d.line3D(0.18, 0, 2.35, 0.18, 0.68, 1.24, '#8a98a4', 2.2);
      d.line3D(-0.18, 0, 2.35, 0.18, 0, 2.35, '#8a98a4', 2);
      return d.banner(0.85, 0.95, 0.62, 0.85, faction.color);
    }

    case 4: {
      // Scena de la Vama Veche: golden sand + sea surf, wooden concert stage + lighting truss + umbrellas
      d.groundPad(1.44, 'rgba(222, 198, 134, 0.78)', 'rgba(166, 144, 92, 0.5)');
      // Sea surf & golden beach front edge
      d.poly([d.pt(-1.38, 0.88, 0), d.pt(1.38, 0.88, 0), d.pt(1.38, 1.38, 0), d.pt(-1.38, 1.38, 0)], '#2296aa');
      d.shadow(-0.98, -0.98, 0.98, 0.22, 0.22);
      // Wooden festival stage deck & twin black speaker stacks
      d.box(-0.95, -0.95, 0.95, 0.18, 0, 0.42, 0x7a4e26);
      d.box(-0.9, -0.82, -0.62, -0.45, 0.42, 1.22, 0x222228);
      d.box(0.62, -0.82, 0.9, -0.45, 0.42, 1.22, 0x222228);
      // Black steel lighting truss gantry + colorful concert spotlights
      d.line3D(-0.88, 0.12, 0.42, -0.88, 0.12, 2.45, '#2b2c32', 2.4);
      d.line3D(0.88, 0.12, 0.42, 0.88, 0.12, 2.45, '#2b2c32', 2.4);
      d.line3D(-0.92, 0.12, 2.45, 0.92, 0.12, 2.45, '#3b3d46', 2.6);
      d.frontLeftRect(-0.82, 0.82, 0.125, 2.25, 2.38, trimCss);
      for (const [su, col] of [
        [-0.5, 'rgba(255, 84, 184, 0.42)'],
        [0, 'rgba(255, 224, 92, 0.44)'],
        [0.5, 'rgba(84, 226, 255, 0.42)'],
      ] as const) {
        const [sx, sy] = d.pt(su, 0.12, 2.42);
        const [bx, by] = d.pt(su, 0.12, 0.42);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(bx - 12, by);
        ctx.lineTo(bx + 12, by);
        ctx.closePath();
        ctx.fill();
      }
      // Beach umbrellas & tiny sunset bonfire on the sand
      d.pyramidRoof(-0.82, 0.35, -0.38, 0.78, 0.55, 0.92, 0xd84638);
      d.pyramidRoof(0.38, 0.35, 0.82, 0.78, 0.55, 0.92, 0x2a88c8);
      d.box(-0.08, 0.46, 0.08, 0.62, 0, 0.24, 0xff8c24);
      return undefined;
    }
  }
}

/** Procedural 3×3 isometric landmark silhouettes for all 25 (faction, monument_0..4) Monuments. */
export function drawMonumentSprite(
  d: IsoDrawer,
  kind: MonumentKind,
  faction: FactionDef,
): { x: number; y: number } | undefined {
  const era = monumentEraIndex(kind) ?? 0;
  switch (faction.id) {
    case 'moldova':
      return drawMoldovaMonument(d, era, faction);
    case 'ardeal':
      return drawArdealMonument(d, era, faction);
    case 'tara':
      return drawTaraMonument(d, era, faction);
    case 'oltenia':
      return drawOlteniaMonument(d, era, faction);
    case 'dobrogea':
      return drawDobrogeaMonument(d, era, faction);
    default: {
      // Neutral/Ottoman fallback pavilion monument
      const trimCss = hexToCss(faction.color);
      d.groundPad(1.38, 'rgba(136, 126, 98, 0.55)', 'rgba(92, 82, 60, 0.42)');
      d.shadow(-1.1, -1.1, 1.1, 1.1, 0.24);
      d.box(-1.05, -0.95, 1.05, 0.95, 0, 0.26, 0x9c927d);
      d.box(-0.88, -0.78, 0.88, 0.78, 0.26, 1.42 + era * 0.14, 0xefe6d2);
      d.frontLeftRect(-0.72, 0.72, 0.785, 1.18, 1.32, trimCss);
      d.dome(0, 0, 1.42 + era * 0.14, 18, 16, '#27999c', '#d4ad3c');
      return d.banner(0, 0, 2.25 + era * 0.14, 0.75, faction.color);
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

    case 'poligon': {
      bannerAnchor = drawPoligonSprite(d, faction, look);
      break;
    }

    case 'grajd': {
      bannerAnchor = drawGrajdSprite(d, faction, look);
      break;
    }

    case 'asediu': {
      bannerAnchor = drawAsediuSprite(d, faction, look);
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

    case 'pod': {
      const trimCss = hexToCss(faction.color);
      d.poly(
        [d.pt(-0.46, -0.46, -0.18), d.pt(0.46, -0.46, -0.18), d.pt(0.46, 0.46, -0.18), d.pt(-0.46, 0.46, -0.18)],
        'rgba(14, 42, 68, 0.36)',
      );
      if (look >= 2) {
        // Era 3-4: Concrete piers + steel girder + asphalt roadway deck
        d.box(-0.42, -0.38, -0.16, 0.38, -0.18, 0.14, 0x7b8085);
        d.box(0.16, -0.38, 0.42, 0.38, -0.18, 0.14, 0x7b8085);
        d.box(-0.5, -0.48, 0.5, 0.48, 0.12, 0.24, 0x626e7a);
        d.box(-0.5, -0.5, 0.5, 0.5, 0.24, 0.3, 0x454950);
        d.line3D(-0.36, 0, 0.305, -0.08, 0, 0.305, '#f2f2ea', 1.5);
        d.line3D(0.08, 0, 0.305, 0.36, 0, 0.305, '#f2f2ea', 1.5);
        for (const [pu, pv] of [
          [-0.46, -0.46],
          [0.36, -0.46],
          [-0.46, 0.36],
          [0.36, 0.36],
        ] as const) {
          d.box(pu, pv, pu + 0.1, pv + 0.1, 0.3, 0.48, 0xb8bec4);
        }
        d.frontLeftRect(-0.46, -0.36, 0.465, 0.36, 0.44, trimCss);
        d.frontLeftRect(0.36, 0.46, 0.465, 0.36, 0.44, trimCss);
      } else if (look === 1) {
        // Era 1-2: Masonry pier with vaulted arch + cobblestone deck & stone parapets
        d.box(-0.48, -0.46, 0.48, 0.46, -0.18, 0.16, 0x7c776c);
        d.frontLeftRect(-0.24, 0.24, 0.465, -0.18, 0.11, '#1f4460');
        d.frontRightRect(0.485, -0.22, 0.22, -0.18, 0.11, '#17354c');
        d.box(-0.5, -0.5, 0.5, 0.5, 0.16, 0.28, 0xb8b2a3);
        for (const u of [-0.25, 0, 0.25]) {
          d.line3D(u, -0.48, 0.285, u, 0.48, 0.285, '#7e786b', 1);
        }
        d.line3D(-0.48, 0, 0.285, 0.48, 0, 0.285, '#7e786b', 1);
        for (const [pu, pv] of [
          [-0.48, -0.48],
          [0.34, -0.48],
          [-0.48, 0.34],
          [0.34, 0.34],
        ] as const) {
          d.box(pu, pv, pu + 0.14, pv + 0.14, 0.28, 0.5, 0x9c9688);
        }
        d.frontLeftRect(-0.48, -0.34, 0.485, 0.36, 0.44, trimCss);
        d.frontLeftRect(0.34, 0.48, 0.485, 0.36, 0.44, trimCss);
      } else {
        // Era 0: Timber pilings + stringer beams + wooden plank deck
        for (const [pu, pv] of [
          [-0.44, -0.44],
          [0.32, -0.44],
          [-0.44, 0.32],
          [0.32, 0.32],
        ] as const) {
          d.box(pu, pv, pu + 0.12, pv + 0.12, -0.22, 0.14, 0x4b2f17);
        }
        d.box(-0.48, -0.34, 0.48, 0.34, 0.06, 0.14, 0x5f3c1e);
        d.box(-0.5, -0.46, 0.5, 0.46, 0.14, 0.24, 0x8e5f35);
        for (const u of [-0.34, -0.17, 0, 0.17, 0.34]) {
          d.line3D(u, -0.44, 0.245, u, 0.44, 0.245, '#52341a', 1.1);
        }
        for (const [pu, pv] of [
          [-0.46, -0.46],
          [0.36, -0.46],
          [-0.46, 0.36],
          [0.36, 0.36],
        ] as const) {
          d.box(pu, pv, pu + 0.1, pv + 0.1, 0.24, 0.5, 0x684221);
        }
        d.frontLeftRect(-0.46, -0.36, 0.465, 0.4, 0.47, trimCss);
        d.frontLeftRect(0.36, 0.46, 0.465, 0.4, 0.47, trimCss);
      }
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

    case 'mina': {
      bannerAnchor = drawMinaSprite(d, faction, look);
      break;
    }

    case 'uzina': {
      bannerAnchor = drawUzinaSprite(d, faction);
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

    case 'monument_0':
    case 'monument_1':
    case 'monument_2':
    case 'monument_3':
    case 'monument_4': {
      bannerAnchor = drawMonumentSprite(d, kind, faction);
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

/** Procedural archery / rifle / sport shooting range (`poligon`) across 3 era looks. */
function drawPoligonSprite(
  d: IsoDrawer,
  faction: FactionDef,
  look: number,
): { x: number; y: number } | undefined {
  const ctx = d.ctx;
  const trimCss = hexToCss(faction.color);

  if (look >= 2) {
    // Era 4: Modern sport range with neon bullseye sign
    d.groundPad(0.96, 'rgba(92, 96, 104, 0.72)', '#3e4248');
    d.shadow(-0.86, -0.8, 0.86, 0.72, 0.22);
    d.box(-0.84, -0.74, 0.84, 0.48, 0, 1.15, 0xcbd3db);
    d.box(-0.88, -0.78, 0.88, 0.54, 1.15, 1.3, 0x46525e);
    d.frontLeftRect(-0.68, 0.68, 0.485, 0.26, 0.92, '#4a708b');
    d.frontLeftRect(-0.74, 0.74, 0.49, 0.98, 1.08, trimCss);
    // Rooftop neon signboard
    d.box(-0.64, 0.22, 0.52, 0.46, 1.3, 1.72, 0x1d2129);
    d.frontLeftRect(-0.56, 0.44, 0.465, 1.38, 1.64, '#111622');
    const [nx, ny] = d.pt(-0.06, 0.47, 1.51);
    ctx.strokeStyle = '#32e8ff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(nx - 8, ny, 4.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath();
    ctx.arc(nx - 8, ny, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#32e8ff';
    ctx.fillRect(nx, ny - 2, 14, 2);
    ctx.fillStyle = '#ff4d6d';
    ctx.fillRect(nx, ny + 2, 10, 2);
    return undefined;
  }

  if (look === 1) {
    // Era 2-3: Brick shooting gallery with rifle rack & target boards
    d.groundPad(0.95, 'rgba(130, 120, 94, 0.58)', 'rgba(84, 76, 58, 0.44)');
    d.shadow(-0.86, -0.8, 0.86, 0.78, 0.22);
    d.box(-0.84, -0.76, 0.16, 0.46, 0, 1.02, 0x9e4833);
    d.frontLeftRect(-0.7, -0.34, 0.465, 0.16, 0.78, '#2b2420');
    d.frontLeftRect(-0.22, 0.08, 0.465, 0.16, 0.78, '#2b2420');
    d.frontLeftRect(-0.76, 0.08, 0.468, 0.84, 0.94, trimCss);
    d.pyramidRoof(-0.9, -0.82, 0.24, 0.54, 1.02, 1.64, 0x4b535e);
    // Wooden rifle rack & target boards on right yard
    d.box(0.28, -0.68, 0.82, -0.54, 0, 0.52, 0x6c4624);
    for (const u of [0.38, 0.54, 0.7]) {
      d.line3D(u, -0.58, 0.08, u + 0.05, -0.52, 0.72, '#3c4248', 1.6);
    }
    for (const [tu, tv] of [
      [0.54, -0.04],
      [0.58, 0.5],
    ] as const) {
      d.line3D(tu, tv, 0, tu, tv, 0.54, '#5a3a1d', 2);
      const [tx, ty] = d.pt(tu, tv, 0.58);
      ctx.fillStyle = '#f0ece0';
      ctx.fillRect(tx - 5, ty - 7, 10, 11);
      ctx.strokeStyle = '#3a2c20';
      ctx.lineWidth = 1;
      ctx.strokeRect(tx - 5, ty - 7, 10, 11);
      ctx.fillStyle = '#c92a2a';
      ctx.beginPath();
      ctx.arc(tx, ty - 2, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    return d.banner(-0.34, -0.14, 1.64, 0.88, faction.color);
  }

  // Era 0-1: Timber archery shelter + straw bullseye targets
  d.groundPad(0.95, 'rgba(138, 122, 86, 0.56)', 'rgba(92, 74, 46, 0.42)');
  d.shadow(-0.84, -0.78, 0.78, 0.72, 0.22);
  d.box(-0.84, -0.74, -0.02, 0.46, 0, 0.86, 0x7b522e);
  d.frontLeftRect(-0.68, -0.16, 0.465, 0.04, 0.66, '#332214');
  d.frontLeftRect(-0.74, -0.1, 0.468, 0.68, 0.78, trimCss);
  d.pyramidRoof(-0.92, -0.82, 0.08, 0.56, 0.86, 1.48, 0x5c3a1d);
  for (const [tu, tv] of [
    [0.48, -0.34],
    [0.56, 0.32],
  ] as const) {
    d.line3D(tu, tv, 0, tu, tv, 0.45, '#5b3a1e', 2);
    const [tx, ty] = d.pt(tu, tv, 0.52);
    ctx.fillStyle = '#dfc068';
    ctx.beginPath();
    ctx.arc(tx, ty, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#735022';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#f4f0e4';
    ctx.beginPath();
    ctx.arc(tx, ty, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c92a2a';
    ctx.beginPath();
    ctx.arc(tx, ty, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  return d.banner(-0.42, -0.14, 1.48, 0.88, faction.color);
}

/** Procedural stable (`grajd`) transitioning to Era 4 `Service Auto` garage (`look === 2`). */
function drawGrajdSprite(
  d: IsoDrawer,
  faction: FactionDef,
  look: number,
): { x: number; y: number } | undefined {
  const ctx = d.ctx;
  const trimCss = hexToCss(faction.color);

  if (look >= 2) {
    // Era 4: Service Auto garage with hydraulic car lift, oil drums, tires & fascia sign
    d.groundPad(0.98, 'rgba(84, 88, 96, 0.78)', '#3a3d42');
    d.shadow(-0.88, -0.82, 0.82, 0.72, 0.22);
    d.box(-0.86, -0.8, 0.76, 0.34, 0, 1.24, 0xd8dfe6);
    d.box(-0.9, -0.84, 0.8, 0.38, 1.24, 1.38, 0x464e58);
    // Wide service bay showing hydraulic car lift inside
    d.frontLeftRect(-0.56, 0.48, 0.345, 0.0, 0.94, '#1b2128');
    d.frontLeftRect(-0.48, -0.36, 0.348, 0.02, 0.78, '#d93829');
    d.frontLeftRect(0.28, 0.4, 0.348, 0.02, 0.78, '#d93829');
    d.frontLeftRect(-0.4, 0.32, 0.35, 0.42, 0.66, '#6ca4cc');
    d.frontLeftRect(-0.74, 0.64, 0.35, 1.0, 1.12, trimCss);
    // Rooftop SERVICE AUTO signboard
    d.box(-0.64, 0.14, 0.54, 0.36, 1.38, 1.76, 0x1a1d24);
    d.frontLeftRect(-0.56, 0.46, 0.365, 1.44, 1.68, '#f5c430');
    d.frontLeftRect(-0.48, 0.38, 0.368, 1.51, 1.61, '#1a1d24');
    // Forecourt oil drums & tire stack
    d.box(-0.72, 0.52, -0.46, 0.76, 0, 0.42, 0x2172b8);
    d.box(-0.38, 0.58, -0.14, 0.82, 0, 0.42, 0xc93b2b);
    const [tx, ty] = d.pt(0.62, 0.64, 0.16);
    ctx.fillStyle = '#22252a';
    ctx.beginPath();
    ctx.ellipse(tx, ty, 7, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#383d46';
    ctx.beginPath();
    ctx.ellipse(tx, ty - 4, 6.5, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    return undefined;
  }

  if (look === 1) {
    // Era 2-3: Masonry cavalry stable
    d.groundPad(0.96, 'rgba(136, 126, 98, 0.55)', 'rgba(92, 82, 60, 0.42)');
    d.shadow(-0.88, -0.8, 0.86, 0.74, 0.22);
    d.box(-0.84, -0.76, 0.78, 0.36, 0, 0.22, 0x7d786e);
    d.box(-0.8, -0.72, 0.74, 0.32, 0.22, 1.06, 0xd6ceba);
    d.frontLeftRect(-0.54, -0.12, 0.325, 0.22, 0.78, '#2d2016');
    d.frontLeftRect(0.12, 0.54, 0.325, 0.22, 0.78, '#2d2016');
    d.frontLeftRect(-0.68, 0.68, 0.328, 0.86, 0.96, trimCss);
    d.pyramidRoof(-0.9, -0.82, 0.84, 0.42, 1.04, 1.82, 0x9c3e25);
    // Water trough & hitching rail
    d.box(-0.46, 0.54, 0.16, 0.78, 0, 0.24, 0x6b4728);
    d.frontLeftRect(-0.4, 0.1, 0.785, 0.18, 0.25, '#4b86b4');
    return d.banner(-0.04, -0.2, 1.82, 0.9, faction.color);
  }

  // Era 0-1: Thatched timber stable with corral fence & hay
  d.groundPad(0.95, 'rgba(138, 120, 82, 0.56)', 'rgba(92, 74, 44, 0.42)');
  d.shadow(-0.86, -0.78, 0.84, 0.76, 0.22);
  d.box(-0.84, -0.76, 0.08, 0.46, 0, 0.9, 0x6e4726);
  d.frontLeftRect(-0.66, -0.1, 0.465, 0.04, 0.68, '#281b10');
  d.frontLeftRect(-0.74, -0.02, 0.468, 0.72, 0.82, trimCss);
  d.pyramidRoof(-0.92, -0.84, 0.18, 0.56, 0.88, 1.66, 0xb89648);
  // Corral fence & hay bales
  for (const [pu, pv] of [
    [0.24, -0.68],
    [0.82, -0.68],
    [0.82, 0.04],
    [0.82, 0.74],
    [0.24, 0.74],
  ] as const) {
    d.box(pu - 0.05, pv - 0.05, pu + 0.05, pv + 0.05, 0, 0.42, 0x5c3b1e);
  }
  d.line3D(0.24, -0.68, 0.28, 0.82, -0.68, 0.28, '#7a512a', 1.6);
  d.line3D(0.82, -0.68, 0.28, 0.82, 0.74, 0.28, '#7a512a', 1.6);
  d.line3D(0.24, 0.74, 0.28, 0.82, 0.74, 0.28, '#7a512a', 1.6);
  d.box(0.26, -0.16, 0.64, 0.22, 0, 0.34, 0xd6b24c);
  return d.banner(-0.38, -0.14, 1.66, 0.9, faction.color);
}

/** Procedural siege workshop (`asediu`) across timber (Era 1-2) and iron foundry/crane (Era 3-4). */
function drawAsediuSprite(
  d: IsoDrawer,
  faction: FactionDef,
  look: number,
): { x: number; y: number } | undefined {
  const ctx = d.ctx;
  const trimCss = hexToCss(faction.color);

  if (look >= 1) {
    // Era 3-4: Iron foundry & jib crane workshop
    d.groundPad(0.96, 'rgba(86, 90, 96, 0.72)', '#3e4248');
    d.shadow(-0.88, -0.82, 0.86, 0.78, 0.24);
    d.box(-0.84, -0.78, 0.22, 0.42, 0, 0.54, 0x6a4f48);
    d.box(-0.82, -0.76, 0.2, 0.4, 0.54, 1.24, 0x4e5864);
    d.box(-0.86, -0.8, 0.26, 0.46, 1.24, 1.4, 0x363d45);
    d.frontLeftRect(-0.54, -0.06, 0.425, 0.04, 0.64, '#241812');
    d.frontLeftRect(-0.46, -0.14, 0.428, 0.1, 0.46, '#ff7b24');
    d.frontLeftRect(-0.74, 0.12, 0.428, 0.92, 1.04, trimCss);
    // Smokestack
    d.box(-0.74, -0.74, -0.44, -0.44, 1.4, 2.28, 0x454950);
    // Industrial jib crane arm hoisting steel payload on right yard
    d.box(0.42, -0.32, 0.6, -0.14, 0, 1.56, 0xe8b824);
    d.line3D(0.51, -0.23, 1.5, 0.74, 0.54, 1.38, '#e8b824', 2.4);
    d.line3D(0.74, 0.54, 1.38, 0.74, 0.54, 0.56, '#cfd6dc', 1.2);
    d.box(0.6, 0.4, 0.88, 0.68, 0.22, 0.56, 0x7c8792);
    return d.banner(-0.28, -0.18, 1.4, 0.85, faction.color);
  }

  // Era 1-2: Timber carpenter workshop with wheeled siege frame & timber beams
  d.groundPad(0.95, 'rgba(136, 118, 84, 0.56)', 'rgba(88, 72, 46, 0.42)');
  d.shadow(-0.86, -0.8, 0.84, 0.78, 0.22);
  d.box(-0.84, -0.78, 0.14, 0.34, 0, 0.96, 0x78502c);
  d.frontLeftRect(-0.66, -0.06, 0.345, 0.04, 0.72, '#2b1c10');
  d.frontLeftRect(-0.74, 0.04, 0.348, 0.76, 0.86, trimCss);
  d.pyramidRoof(-0.92, -0.84, 0.22, 0.42, 0.96, 1.58, 0x5c3a1d);
  // Stacked timber beams
  d.box(-0.74, 0.48, -0.1, 0.76, 0, 0.28, 0x996b3d);
  // Wheeled siege frame resting in yard
  d.box(0.24, -0.18, 0.82, 0.56, 0.14, 0.56, 0x86592f);
  d.line3D(0.18, 0.18, 0.35, 0.9, 0.18, 0.35, '#58381c', 3);
  for (const [wu, wv] of [
    [0.34, 0.56],
    [0.74, 0.56],
  ] as const) {
    const [wx, wy] = d.pt(wu, wv, 0.16);
    ctx.fillStyle = '#52341a';
    ctx.beginPath();
    ctx.arc(wx, wy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7e868e';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  return d.banner(-0.34, -0.22, 1.58, 0.88, faction.color);
}

/** Procedural iron mine (`mina`) transitioning to Era 4 `Centru de Fier Vechi` (`look >= 1`). */
function drawMinaSprite(
  d: IsoDrawer,
  faction: FactionDef,
  look: number,
): { x: number; y: number } | undefined {
  const ctx = d.ctx;
  const trimCss = hexToCss(faction.color);

  if (look >= 1) {
    // Era 4: Centru de Fier Vechi — corrugated fence, scrap iron beams/radiators pile & rusted drums
    d.groundPad(0.96, 'rgba(92, 96, 100, 0.68)', '#3f4348');
    d.shadow(-0.88, -0.8, 0.86, 0.78, 0.22);
    // Corrugated back fence
    d.box(-0.86, -0.82, 0.84, -0.72, 0, 0.86, 0x737d87);
    d.box(-0.86, -0.82, -0.76, 0.78, 0, 0.86, 0x646e78);
    for (let u = -0.68; u <= 0.74; u += 0.22) {
      d.line3D(u, -0.715, 0.06, u, -0.715, 0.84, '#4c545c', 1);
    }
    for (let v = -0.6; v <= 0.66; v += 0.22) {
      d.line3D(-0.755, v, 0.06, -0.755, v, 0.84, '#454d54', 1);
    }
    // Small corrugated weigh-scale booth
    d.box(-0.72, -0.64, -0.14, -0.06, 0, 0.94, 0x8b959e);
    d.box(-0.76, -0.68, -0.1, -0.02, 0.94, 1.06, 0x565e66);
    d.frontLeftRect(-0.58, -0.26, -0.055, 0.34, 0.72, '#2d3740');
    d.frontLeftRect(-0.68, -0.18, -0.055, 0.78, 0.88, trimCss);
    // Scrap iron beams & cast-iron radiator pile on right yard
    d.box(0.06, -0.44, 0.74, 0.16, 0, 0.32, 0x7a513c);
    d.box(0.14, -0.26, 0.78, -0.04, 0.32, 0.52, 0x5d6770);
    d.box(0.24, 0.2, 0.76, 0.52, 0, 0.36, 0x8d959c);
    for (const u of [0.32, 0.44, 0.56, 0.68]) {
      d.line3D(u, 0.525, 0.04, u, 0.525, 0.34, '#4a5056', 1.3);
    }
    // Rusted oil drums & scrap tire
    d.box(-0.62, 0.38, -0.34, 0.66, 0, 0.44, 0xa84b2a);
    d.box(-0.26, 0.48, 0.02, 0.74, 0, 0.42, 0x5c6670);
    const [tx, ty] = d.pt(-0.14, 0.22, 0.08);
    ctx.fillStyle = '#25282c';
    ctx.beginPath();
    ctx.ellipse(tx, ty, 6.5, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
    return undefined;
  }

  // Era 1-3: Timber headframe over dark shaft + ore pile + rail cart
  d.groundPad(0.95, 'rgba(116, 102, 74, 0.54)', 'rgba(72, 62, 44, 0.42)');
  d.shadow(-0.84, -0.78, 0.84, 0.78, 0.22);
  // Stone shaft collar & dark pit
  d.box(-0.62, -0.62, 0.14, 0.12, 0, 0.24, 0x767268);
  d.poly(
    [d.pt(-0.48, -0.48, 0.245), d.pt(0.02, -0.48, 0.245), d.pt(0.02, 0.0, 0.245), d.pt(-0.48, 0.0, 0.245)],
    '#171513',
    '#3e382e',
  );
  // Timber headframe posts, crossbeam & pulley wheel
  d.box(-0.56, -0.56, -0.44, -0.44, 0.24, 1.48, 0x6b4728);
  d.box(0.0, -0.56, 0.12, -0.44, 0.24, 1.48, 0x6b4728);
  d.box(-0.56, 0.0, -0.44, 0.12, 0.24, 1.48, 0x5c3c20);
  d.box(0.0, 0.0, 0.12, 0.12, 0.24, 1.48, 0x5c3c20);
  d.box(-0.6, -0.58, 0.16, 0.14, 1.42, 1.6, 0x7a522e);
  d.frontLeftRect(-0.44, 0.04, 0.145, 1.44, 1.56, trimCss);
  d.line3D(0.06, -0.5, 1.46, 0.42, -0.24, 0.24, '#5a3a1e', 2.2);
  d.line3D(-0.22, -0.24, 1.52, -0.22, -0.24, 0.25, '#8c7a5c', 1.2);
  const [px, py] = d.pt(-0.22, -0.24, 1.66);
  ctx.fillStyle = '#4f555c';
  ctx.beginPath();
  ctx.arc(px, py, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#2b2e32';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Iron ore mound on right yard
  d.box(0.28, -0.34, 0.78, 0.24, 0, 0.34, 0x5d6268);
  d.box(0.38, -0.22, 0.7, 0.12, 0.34, 0.56, 0x875436);

  // Rail track + wooden/iron ore cart
  d.line3D(-0.48, 0.4, 0.02, 0.54, 0.4, 0.02, '#4f565e', 1.6);
  d.line3D(-0.48, 0.68, 0.02, 0.54, 0.68, 0.02, '#4f565e', 1.6);
  d.box(-0.32, 0.36, 0.18, 0.72, 0.12, 0.44, 0x6b4a2b);
  d.box(-0.26, 0.42, 0.12, 0.66, 0.44, 0.54, 0x565c64);
  for (const wu of [-0.22, 0.08]) {
    const [wx, wy] = d.pt(wu, 0.73, 0.1);
    ctx.fillStyle = '#383d42';
    ctx.beginPath();
    ctx.arc(wx, wy, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  return undefined;
}

/** Procedural industrial smelter (`uzina`): red-brick sawtooth factory hall + tall smokestack. */
function drawUzinaSprite(
  d: IsoDrawer,
  faction: FactionDef,
): { x: number; y: number } | undefined {
  const trimCss = hexToCss(faction.color);

  d.groundPad(0.96, 'rgba(98, 92, 86, 0.66)', 'rgba(58, 52, 48, 0.52)');
  d.shadow(-0.88, -0.8, 0.86, 0.78, 0.24);
  // Stone plinth + red-brick factory hall
  d.box(-0.84, -0.66, 0.52, 0.58, 0, 0.18, 0x6d6962);
  d.box(-0.8, -0.62, 0.48, 0.54, 0.18, 1.12, 0x9b412c);

  // Sawtooth industrial roof (2 bays along u)
  for (const [u0, u1] of [
    [-0.82, -0.16],
    [-0.16, 0.5],
  ] as const) {
    d.poly(
      [d.pt(u0, -0.64, 1.12), d.pt(u1, -0.64, 1.48), d.pt(u1, 0.56, 1.48), d.pt(u0, 0.56, 1.12)],
      '#6b5a52',
      'rgba(24, 16, 10, 0.4)',
    );
    d.poly(
      [d.pt(u1, -0.64, 1.12), d.pt(u1, 0.56, 1.12), d.pt(u1, 0.56, 1.48), d.pt(u1, -0.64, 1.48)],
      '#8fb4c4',
      'rgba(24, 16, 10, 0.4)',
    );
    d.poly(
      [d.pt(u0, 0.56, 1.12), d.pt(u1, 0.56, 1.12), d.pt(u1, 0.56, 1.48)],
      '#8a3927',
      'rgba(24, 16, 10, 0.35)',
    );
  }

  // Front furnace arch + factory windows + faction accent stripe
  d.frontLeftRect(-0.56, -0.12, 0.545, 0.18, 0.62, '#241712');
  d.frontLeftRect(-0.48, -0.2, 0.548, 0.22, 0.48, '#d95a1e');
  d.frontLeftRect(0.06, 0.34, 0.545, 0.42, 0.82, '#3d4c58');
  d.frontLeftRect(-0.74, 0.42, 0.548, 0.96, 1.08, trimCss);
  d.frontRightRect(0.485, -0.36, 0.02, 0.42, 0.82, '#2f3b45');
  d.frontRightRect(0.485, 0.14, 0.42, 0.42, 0.82, '#2f3b45');

  // Tall red-brick smokestack on rear corner
  d.box(0.5, -0.7, 0.8, -0.4, 0, 1.68, 0x7d3424);
  d.box(0.53, -0.67, 0.77, -0.43, 1.68, 2.24, 0x933e2b);
  d.box(0.51, -0.69, 0.79, -0.41, 2.24, 2.38, 0x32302e);
  return undefined;
}

/** Procedural 2.5D shaded isometric unit sprites (idle=0, walk=1, work=2). */
export function buildProceduralUnitSprite(
  faction: FactionDef,
  kind: UnitKind,
  frame: 0 | 1 | 2,
  eraTier = 0,
): SpriteAsset {
  if (kind === 'calaras') return buildCalarasSprite(faction, frame, eraTier);
  if (kind === 'berbec') return buildBerbecSprite(faction, frame, eraTier);
  if (kind === 'tun') return buildTunSprite(faction, frame, eraTier);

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
      : kind === 'ostas' || kind === 'stegar' || kind === 'arcas'
        ? hexToCss(faction.coatColor)
        : kind === 'iscoada'
          ? '#4a5d3a'
          : '#f4f1e6';
  const hat =
    kind === 'smecher'
      ? '#16161a'
      : kind === 'iscoada'
        ? '#3b4a36'
        : kind === 'arcas' && eraTier >= 2
          ? '#353d44'
          : hexToCss(faction.hatColor);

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
  if (kind === 'arcas' && eraTier >= 2) {
    // Tactical vest overlay for Era 4 rifleman
    ctx.fillStyle = '#2c3238';
    ctx.fillRect(cx - 4.5, footY - 16 + bob, 9, 6);
  }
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
  } else if (kind === 'arcas' && eraTier >= 2) {
    // Modern rounded tactical helmet + faction band
    ctx.fillRect(cx - 5, footY - 26 + bob, 10, 4);
    ctx.fillStyle = belt;
    ctx.fillRect(cx - 5, footY - 23.5 + bob, 10, 1.2);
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
  } else if (kind === 'arcas') {
    drawArcasWeapon(ctx, faction, eraTier, raised, cx, footY, bob);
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

function drawArcasWeapon(
  ctx: CanvasRenderingContext2D,
  faction: FactionDef,
  eraTier: number,
  raised: boolean,
  cx: number,
  footY: number,
  bob: number,
): void {
  if (eraTier >= 1) {
    // Era 2-3 rifle / Era 4 dark carbine + muzzle flash on work frame
    const barrelCol = eraTier >= 2 ? '#23282e' : '#525a62';
    const stockCol = eraTier >= 2 ? '#363d46' : '#6b4524';
    if (raised) {
      ctx.fillStyle = stockCol;
      ctx.fillRect(cx + 2, footY - 16 + bob, 5, 2.5);
      ctx.fillStyle = barrelCol;
      ctx.fillRect(cx + 6, footY - 16 + bob, 8, 1.8);
      // Muzzle flash
      ctx.fillStyle = '#ff7b24';
      ctx.beginPath();
      ctx.arc(cx + 14.5, footY - 15.2 + bob, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff088';
      ctx.fillRect(cx + 13.5, footY - 16 + bob, 2, 1.6);
    } else {
      ctx.strokeStyle = stockCol;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx + 3, footY - 10 + bob);
      ctx.lineTo(cx + 8, footY - 17 + bob);
      ctx.stroke();
      ctx.strokeStyle = barrelCol;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + 7, footY - 16 + bob);
      ctx.lineTo(cx + 11, footY - 23 + bob);
      ctx.stroke();
    }
    return;
  }

  // Era 0-1: quiver + Oltenia sling / Dobrogea crossbow / wooden bow
  if (faction.id === 'oltenia') {
    ctx.strokeStyle = '#7b4f26';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (raised) {
      ctx.moveTo(cx + 4, footY - 18 + bob);
      ctx.lineTo(cx + 11, footY - 27 + bob);
      ctx.stroke();
      ctx.fillStyle = '#9ea6ad';
      ctx.beginPath();
      ctx.arc(cx + 11.5, footY - 27 + bob, 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(cx + 5, footY - 13 + bob);
      ctx.lineTo(cx + 7, footY - 7 + bob);
      ctx.stroke();
      ctx.fillStyle = '#8b939a';
      ctx.fillRect(cx + 6, footY - 8 + bob, 2.5, 2.5);
    }
    return;
  }

  // Quiver on back
  ctx.fillStyle = '#6d4220';
  ctx.fillRect(cx - 7.5, footY - 18 + bob, 2.5, 7);
  ctx.fillStyle = '#e8e2cc';
  ctx.fillRect(cx - 7.5, footY - 20 + bob, 2.5, 2);

  if (faction.id === 'dobrogea') {
    // Arbaletier crossbow
    ctx.fillStyle = '#6b4422';
    ctx.fillRect(cx + 3, footY - 15 + bob, 8, 2);
    ctx.strokeStyle = '#9ba4ad';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + 10, footY - 19 + bob);
    ctx.lineTo(cx + 10, footY - 10 + bob);
    ctx.stroke();
    if (raised) {
      ctx.fillStyle = '#f2ead0';
      ctx.fillRect(cx + 9, footY - 15 + bob, 5, 1.4);
    }
    return;
  }

  // Curved wooden bow
  const bx = raised ? cx + 6.5 : cx + 5.5;
  const by = raised ? footY - 15 + bob : footY - 13 + bob;
  ctx.strokeStyle = '#7d4e25';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(bx, by, 6.5, -Math.PI * 0.45, Math.PI * 0.45);
  ctx.stroke();
  ctx.strokeStyle = '#ded6c0';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(bx + 1, by - 6.3);
  ctx.lineTo(raised ? bx - 3 : bx + 1, by);
  ctx.lineTo(bx + 1, by + 6.3);
  ctx.stroke();
  if (raised) {
    ctx.strokeStyle = '#f2ead0';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(bx - 3, by);
    ctx.lineTo(bx + 9, by);
    ctx.stroke();
  }
}

function drawWheel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, spin: number): void {
  ctx.fillStyle = '#1d2024';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#b8c0c8';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.52, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#2d3138';
  ctx.fillRect(x - 0.8 + spin * 0.7, y - 0.8, 1.6, 1.6);
}

/** Mounted cavalry (Era 0-3, plus ALL eras for otomani Sipahiu) or Era-4 regional car/ATV. */
function buildCalarasSprite(faction: FactionDef, frame: 0 | 1 | 2, eraTier: number): SpriteAsset {
  const w = 44;
  const h = 46;
  const { canvas, ctx } = makeSpriteCanvas(w, h);
  const cx = 22;
  const footY = 38;

  ctx.fillStyle = 'rgba(14, 22, 12, 0.38)';
  ctx.beginPath();
  ctx.ellipse(cx, footY + 1, 13, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const belt = hexToCss(faction.color);
  const coat = hexToCss(faction.coatColor);
  const hat = hexToCss(faction.hatColor);

  // IMPORTANT: otomani Sipahiu stays mounted medieval cavalry across all eras
  if (eraTier >= 2 && faction.id !== 'otomani') {
    const bob = frame === 1 ? -1 : 0;
    const lunge = frame === 2 ? 2 : 0;
    const spin = frame === 1 ? 1.5 : 0;
    const wheelY = footY - 2;

    if (faction.id === 'dobrogea') {
      // Chunky ATV de plajă + helmeted rider
      ctx.fillStyle = coat;
      ctx.fillRect(cx - 10 + lunge, footY - 12 + bob, 20, 6);
      ctx.fillStyle = belt;
      ctx.fillRect(cx - 11 + lunge, footY - 13 + bob, 7, 2.5);
      ctx.fillRect(cx + 4 + lunge, footY - 13 + bob, 7, 2.5);
      // Handlebars & rider
      ctx.strokeStyle = '#282d33';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(cx + 5 + lunge, footY - 12 + bob);
      ctx.lineTo(cx + 7 + lunge, footY - 18 + bob);
      ctx.stroke();
      ctx.fillStyle = coat;
      ctx.fillRect(cx - 4 + lunge, footY - 20 + bob, 7, 8);
      ctx.fillStyle = '#262b30';
      ctx.beginPath();
      ctx.arc(cx + lunge, footY - 23 + bob, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f2c230';
      ctx.fillRect(cx + 1 + lunge, footY - 24 + bob, 3, 2);
      drawWheel(ctx, cx - 8 + lunge, wheelY, 4.4, spin);
      drawWheel(ctx, cx + 8 + lunge, wheelY, 4.4, spin);
      return { image: canvas, width: w, height: h, anchorX: cx, anchorY: footY };
    }

    if (faction.id === 'ardeal') {
      // Boxy SUV de Cluj with roof rack & rear spare wheel
      ctx.fillStyle = coat;
      ctx.fillRect(cx - 13 + lunge, footY - 14 + bob, 26, 9);
      ctx.fillRect(cx - 11 + lunge, footY - 21 + bob, 19, 8);
      ctx.fillStyle = '#8cb6cc';
      ctx.fillRect(cx - 9 + lunge, footY - 20 + bob, 7, 5);
      ctx.fillRect(cx + lunge, footY - 20 + bob, 6, 5);
      ctx.fillStyle = '#262a30';
      ctx.fillRect(cx - 11 + lunge, footY - 22.5 + bob, 18, 1.8);
      ctx.fillRect(cx - 15 + lunge, footY - 15 + bob, 2.5, 6);
      ctx.fillStyle = belt;
      ctx.fillRect(cx - 13 + lunge, footY - 10 + bob, 26, 2);
      ctx.fillStyle = '#b8c0c8';
      ctx.fillRect(cx + 13 + lunge, footY - 12 + bob, 2.5, 5);
    } else if (faction.id === 'moldova') {
      // Classic 2-box hatchback Golf 4 TDI with smoky diesel exhaust
      ctx.fillStyle = coat;
      ctx.fillRect(cx - 13 + lunge, footY - 12 + bob, 26, 8);
      ctx.fillRect(cx - 10 + lunge, footY - 19 + bob, 16, 7);
      ctx.fillStyle = '#7ea6be';
      ctx.fillRect(cx - 8 + lunge, footY - 18 + bob, 6, 4.5);
      ctx.fillRect(cx - 1 + lunge, footY - 18 + bob, 6, 4.5);
      ctx.fillStyle = belt;
      ctx.fillRect(cx - 13 + lunge, footY - 9 + bob, 26, 2);
      if (frame >= 1) {
        ctx.fillStyle = 'rgba(85, 90, 96, 0.72)';
        ctx.beginPath();
        ctx.arc(cx - 16 + lunge, footY - 7 + bob, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (faction.id === 'tara') {
      // Aggressive coupé Bemveu de Bulgaria with gold racing stripe & avarii blinkers
      ctx.fillStyle = coat;
      ctx.fillRect(cx - 14 + lunge, footY - 11 + bob, 28, 7);
      ctx.fillRect(cx - 8 + lunge, footY - 18 + bob, 15, 7);
      ctx.fillStyle = '#8ab6d0';
      ctx.fillRect(cx - 6 + lunge, footY - 17 + bob, 11, 4.5);
      ctx.fillStyle = belt;
      ctx.fillRect(cx - 14 + lunge, footY - 9 + bob, 28, 2);
      ctx.fillStyle = '#dce2e8';
      ctx.fillRect(cx + 12 + lunge, footY - 10 + bob, 2.5, 4);
      if (frame === 2) {
        ctx.fillStyle = '#ffa818';
        ctx.fillRect(cx - 14 + lunge, footY - 11 + bob, 2.5, 2.5);
        ctx.fillRect(cx + 11.5 + lunge, footY - 11 + bob, 2.5, 2.5);
      }
    } else {
      // Oltenia Dacia 1300 tunată: boxy 3-box sedan + rear spoiler wing + racing stripe
      ctx.fillStyle = coat;
      ctx.fillRect(cx - 14 + lunge, footY - 12 + bob, 28, 8);
      ctx.fillRect(cx - 7 + lunge, footY - 18 + bob, 13, 6);
      ctx.fillStyle = '#8ab6d0';
      ctx.fillRect(cx - 5 + lunge, footY - 17 + bob, 9, 4);
      ctx.fillStyle = '#1b1d22';
      ctx.fillRect(cx - 14 + lunge, footY - 16 + bob, 2, 4);
      ctx.fillRect(cx - 15.5 + lunge, footY - 17 + bob, 4, 1.8);
      ctx.fillRect(cx + 5 + lunge, footY - 12.5 + bob, 8, 2);
      ctx.fillStyle = '#dce2e8';
      ctx.fillRect(cx + 13 + lunge, footY - 9 + bob, 2, 3);
    }

    if (frame === 2) {
      ctx.fillStyle = '#fff59d';
      ctx.fillRect(cx + 13.5 + lunge, footY - 10 + bob, 3, 2.5);
    }
    drawWheel(ctx, cx - 8 + lunge, wheelY, 3.8, spin);
    drawWheel(ctx, cx + 8 + lunge, wheelY, 3.8, spin);
    return { image: canvas, width: w, height: h, anchorX: cx, anchorY: footY };
  }

  // Mounted horse + rider (tier 0-1, and otomani Sipahiu)
  const stride = frame === 1 ? 3 : 0;
  const bob = frame === 1 ? -1.5 : 0;
  const rear = frame === 2 ? -2 : 0;
  const horseCol = faction.id === 'otomani' ? '#5e351d' : eraTier >= 1 ? '#6e4022' : '#7f4f2a';

  // Horse legs
  ctx.fillStyle = '#4e2e16';
  ctx.fillRect(cx - 9 - stride * 0.5, footY - 9 + bob, 3, 9);
  ctx.fillRect(cx - 5 + stride * 0.4, footY - 9 + bob, 3, 9);
  ctx.fillRect(cx + 4 - stride * 0.4, footY - 9 + bob + rear, 3, 9 - rear);
  ctx.fillRect(cx + 8 + stride * 0.5, footY - 9 + bob + rear, 3, 9 - rear);

  // Horse body, tail, neck & head
  ctx.fillStyle = horseCol;
  ctx.fillRect(cx - 11, footY - 17 + bob, 22, 9);
  ctx.fillRect(cx + 6, footY - 25 + bob + rear * 0.5, 6, 10);
  ctx.fillRect(cx + 9, footY - 26 + bob + rear * 0.5, 6, 4.5);
  ctx.fillStyle = '#2b1c12';
  ctx.fillRect(cx - 13, footY - 16 + bob, 3, 8);
  ctx.fillRect(cx + 5, footY - 25 + bob + rear * 0.5, 2, 7);

  // Saddle cloth
  ctx.fillStyle = belt;
  ctx.fillRect(cx - 5, footY - 18 + bob, 10, 5);

  // Rider
  ctx.fillStyle = coat;
  ctx.fillRect(cx - 4, footY - 27 + bob, 8, 10);
  if (eraTier >= 1 && faction.id !== 'otomani') {
    ctx.fillStyle = '#8e99a4';
    ctx.fillRect(cx - 3.5, footY - 26 + bob, 7, 4);
  }
  ctx.fillStyle = '#e8b88a';
  ctx.beginPath();
  ctx.arc(cx, footY - 30 + bob, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hat;
  if (faction.id === 'otomani') {
    ctx.fillRect(cx - 4.5, footY - 35 + bob, 9, 4);
    ctx.fillStyle = '#9a1f1f';
    ctx.fillRect(cx - 2, footY - 36.5 + bob, 4, 2);
  } else {
    ctx.fillRect(cx - 4.5, footY - 34.5 + bob, 9, 3);
    if (eraTier >= 1) {
      ctx.fillStyle = belt;
      ctx.fillRect(cx - 1, footY - 36.5 + bob, 2, 2.5);
    }
  }

  // Weapon: lancer at tier 1 (non-otomani) or sabre/spear at tier 0 / otomani
  const raised = frame === 2;
  if (eraTier >= 1 && faction.id !== 'otomani') {
    ctx.strokeStyle = '#5c3b1e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (raised) {
      ctx.moveTo(cx - 4, footY - 22 + bob);
      ctx.lineTo(cx + 18, footY - 23 + bob);
    } else {
      ctx.moveTo(cx + 3, footY - 17 + bob);
      ctx.lineTo(cx + 10, footY - 36 + bob);
    }
    ctx.stroke();
    ctx.fillStyle = belt;
    ctx.fillRect(raised ? cx + 13 : cx + 9, raised ? footY - 23 + bob : footY - 35 + bob, 4, 3);
  } else {
    ctx.strokeStyle = faction.weapon === 'spear' ? '#5e3c1f' : '#dce2e8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (raised) {
      ctx.moveTo(cx + 3, footY - 24 + bob);
      ctx.lineTo(cx + 14, footY - 34 + bob);
    } else {
      ctx.moveTo(cx + 3, footY - 22 + bob);
      ctx.lineTo(cx + 9, footY - 33 + bob);
    }
    ctx.stroke();
  }

  return { image: canvas, width: w, height: h, anchorX: cx, anchorY: footY };
}

/** Siege ram (`tier 0`) or industrial `Buldozer` (`tier 2`, Era 3-4). */
function buildBerbecSprite(faction: FactionDef, frame: 0 | 1 | 2, eraTier: number): SpriteAsset {
  const w = 46;
  const h = 42;
  const { canvas, ctx } = makeSpriteCanvas(w, h);
  const cx = 23;
  const footY = 34;
  const belt = hexToCss(faction.color);
  const bob = frame === 1 ? -1 : 0;
  const lunge = frame === 2 ? 3 : 0;

  ctx.fillStyle = 'rgba(14, 22, 12, 0.38)';
  ctx.beginPath();
  ctx.ellipse(cx, footY + 1, 14, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (eraTier >= 2) {
    // Buldozer: tracks, yellow body, cab, hydraulic arms & steel blade
    ctx.fillStyle = '#26292e';
    ctx.fillRect(cx - 14, footY - 7, 25, 7);
    ctx.fillStyle = '#5c646d';
    const cleat = frame === 1 ? 2 : 0;
    for (let x = cx - 12 + cleat; x <= cx + 7; x += 6) {
      ctx.fillRect(x, footY - 5, 3, 3);
    }
    ctx.fillStyle = '#eab31e';
    ctx.fillRect(cx - 13, footY - 16 + bob, 20, 9);
    ctx.fillRect(cx - 11, footY - 26 + bob, 11, 10);
    ctx.fillStyle = '#7ec2df';
    ctx.fillRect(cx - 9, footY - 24 + bob, 7, 6);
    ctx.fillStyle = belt;
    ctx.fillRect(cx - 13, footY - 13 + bob, 20, 2.5);
    ctx.fillStyle = '#383d44';
    ctx.fillRect(cx + 2, footY - 23 + bob, 2.5, 7);
    // Hydraulic arm & front steel blade
    ctx.fillStyle = '#68727c';
    ctx.fillRect(cx + 4, footY - 11 + bob, 8 + lunge, 3);
    ctx.fillStyle = '#8e99a4';
    ctx.fillRect(cx + 10 + lunge, footY - 18 + bob, 5, 16);
    ctx.fillStyle = '#d2dbe3';
    ctx.fillRect(cx + 14 + lunge, footY - 17 + bob, 2, 14);
    return { image: canvas, width: w, height: h, anchorX: cx, anchorY: footY };
  }

  // Timber Battering Ram
  const spin = frame === 1 ? 1.5 : 0;
  ctx.fillStyle = '#54351a';
  ctx.fillRect(cx - 13, footY - 14 + bob, 24, 9);
  ctx.fillStyle = '#7d522c';
  ctx.beginPath();
  ctx.moveTo(cx - 15, footY - 14 + bob);
  ctx.lineTo(cx - 1, footY - 25 + bob);
  ctx.lineTo(cx + 13, footY - 14 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = belt;
  ctx.fillRect(cx - 6, footY - 17 + bob, 10, 2.5);
  // Log ram & iron head
  ctx.fillStyle = '#9b6e3f';
  ctx.fillRect(cx - 10 + lunge, footY - 10 + bob, 22, 4);
  ctx.fillStyle = '#828c96';
  ctx.beginPath();
  ctx.moveTo(cx + 12 + lunge, footY - 11 + bob);
  ctx.lineTo(cx + 18 + lunge, footY - 8 + bob);
  ctx.lineTo(cx + 12 + lunge, footY - 5 + bob);
  ctx.closePath();
  ctx.fill();
  // Timber wheels
  drawWheel(ctx, cx - 9, footY - 3, 4, spin);
  drawWheel(ctx, cx + 6, footY - 3, 4, spin);
  return { image: canvas, width: w, height: h, anchorX: cx, anchorY: footY };
}

/** Artillery cannon carriage (`tier 1`, Era 2-3) or modern steel howitzer (`tier 2`, Era 4). */
function buildTunSprite(faction: FactionDef, frame: 0 | 1 | 2, eraTier: number): SpriteAsset {
  const w = 44;
  const h = 42;
  const { canvas, ctx } = makeSpriteCanvas(w, h);
  const cx = 22;
  const footY = 34;
  const belt = hexToCss(faction.color);
  const coat = hexToCss(faction.coatColor);
  const hat = eraTier >= 2 ? '#353d44' : hexToCss(faction.hatColor);
  const bob = frame === 1 ? -1 : 0;
  const recoil = frame === 2 ? -2 : 0;
  const spin = frame === 1 ? 1.5 : 0;

  ctx.fillStyle = 'rgba(14, 22, 12, 0.38)';
  ctx.beginPath();
  ctx.ellipse(cx, footY + 1, 13, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Artilleryman standing behind breech
  ctx.fillStyle = coat;
  ctx.fillRect(cx - 15, footY - 18 + bob, 7, 11);
  ctx.fillStyle = belt;
  ctx.fillRect(cx - 15, footY - 12 + bob, 7, 2.5);
  ctx.fillStyle = '#e8b88a';
  ctx.beginPath();
  ctx.arc(cx - 11.5, footY - 21 + bob, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hat;
  ctx.fillRect(cx - 15, footY - 25 + bob, 7, 3);

  if (eraTier >= 2) {
    // Modern steel howitzer
    ctx.fillStyle = '#485446';
    ctx.fillRect(cx - 9, footY - 8 + bob, 14, 4);
    ctx.fillStyle = belt;
    ctx.fillRect(cx - 5, footY - 8 + bob, 5, 2.5);
    // Long rifled steel tube + muzzle brake
    ctx.strokeStyle = '#646e78';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(cx - 3 + recoil, footY - 12 + bob);
    ctx.lineTo(cx + 16 + recoil, footY - 21 + bob);
    ctx.stroke();
    ctx.fillStyle = '#383e45';
    ctx.fillRect(cx + 14 + recoil, footY - 23 + bob, 4, 4);
    drawWheel(ctx, cx + 1, footY - 4, 4.5, spin);
  } else {
    // Era 2-3 field/fortress cannon carriage
    ctx.fillStyle = '#6b4220';
    ctx.fillRect(cx - 9, footY - 8 + bob, 14, 4);
    ctx.fillStyle = belt;
    ctx.fillRect(cx - 6, footY - 8 + bob, 4, 2.5);
    const barrelCol = faction.id === 'dobrogea' || faction.id === 'otomani' ? '#b08438' : '#4a5058';
    ctx.strokeStyle = barrelCol;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 2 + recoil, footY - 12 + bob);
    ctx.lineTo(cx + 14 + recoil, footY - 18 + bob);
    ctx.stroke();
    drawWheel(ctx, cx, footY - 5, 5, spin);
  }

  if (frame === 2) {
    // Cannon muzzle blast
    const mx = eraTier >= 2 ? cx + 19 + recoil : cx + 16 + recoil;
    const my = eraTier >= 2 ? footY - 22 + bob : footY - 19 + bob;
    ctx.fillStyle = '#ff9824';
    ctx.beginPath();
    ctx.arc(mx, my, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff088';
    ctx.beginPath();
    ctx.arc(mx, my, 2, 0, Math.PI * 2);
    ctx.fill();
  }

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
