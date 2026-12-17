import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYABLE_FACTION_IDS, type FactionId } from '../../src/data/factions';
import { type CameraRotation } from '../../src/render/elevation';
import { IsoRenderer } from '../../src/render/IsoRenderer';
import { FogOfWar } from '../../src/sim/fog';
import { nearestPassable } from '../../src/sim/pathfinding';
import { World } from '../../src/sim/world';
import { Minimap } from '../../src/ui/minimap';

function installHeadlessDomStubs(): { cleanup: () => void } {
  const origWindow = (globalThis as { window?: unknown }).window;
  const origDocument = (globalThis as { document?: unknown }).document;
  const noop = () => {};
  const makeCtx = () => ({
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    imageSmoothingEnabled: true,
    setTransform: noop,
    clearRect: noop,
    save: noop,
    restore: noop,
    translate: noop,
    scale: noop,
    setLineDash: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    fill: noop,
    stroke: noop,
    rect: noop,
    clip: noop,
    fillRect: noop,
    strokeRect: noop,
    arc: noop,
    ellipse: noop,
    drawImage: noop,
    fillText: noop,
    measureText: () => ({ width: 20 }),
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: noop,
  });
  const makeCanvas = () => {
    const listeners = new Map<string, Array<(e: unknown) => void>>();
    const canvas = {
      width: 0,
      height: 0,
      clientWidth: 1280,
      clientHeight: 720,
      className: '',
      style: { width: '', height: '', imageRendering: '', aspectRatio: '' },
      getContext: () => makeCtx(),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: canvas.width || 216, height: canvas.height || 156 }),
      setPointerCapture: noop,
      hasPointerCapture: () => false,
      remove: noop,
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        const arr = listeners.get(type) ?? [];
        arr.push(fn);
        listeners.set(type, arr);
      },
    };
    return canvas;
  };

  Object.defineProperty(globalThis, 'window', {
    value: {
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      addEventListener: noop,
      removeEventListener: noop,
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: {
      createElement: (tag: string) => {
        if (tag !== 'canvas') throw new Error(`Unexpected tag: ${tag}`);
        return makeCanvas();
      },
    },
    configurable: true,
    writable: true,
  });

  return {
    cleanup: () => {
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
      if (origDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true, writable: true });
    },
  };
}

// Regression: fog-vedenie-chronicle caused 16 FPS at default zoom and <2 FPS zoomed out due to O(N^2) giant Canvas2D shroud paths and AI-triggered minimap rebuilds.
describe('fog shroud batching & per-faction dirty isolation regressions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('caps shroud subpaths per draw call (<=64) and skips culled chunks across all 4 rotations on 432x312 map', () => {
    const stubs = installHeadlessDomStubs();
    try {
      const world = new World({ seed: 1600, mapScale: 3, includeOltenia: true });
      const container = {
        clientWidth: 1280,
        clientHeight: 720,
        appendChild: () => {},
        replaceChildren: () => {},
      } as unknown as HTMLElement;
      const renderer = new IsoRenderer(container, world, {
        onTap: () => {},
        onBoxSelectUnits: () => {},
        onBoxModeChange: () => {},
        onCameraTouched: () => {},
      });

      const ctx = (renderer as unknown as {
        ctx: {
          fillStyle: string;
          beginPath: () => void;
          closePath: () => void;
          fill: () => void;
        };
      }).ctx;
      let currentSubpaths = 0;
      let maxSubpathsPerDraw = 0;
      let totalShroudSubpaths = 0;
      const origBegin = ctx.beginPath;
      const origClose = ctx.closePath;
      const origFill = ctx.fill;
      ctx.beginPath = () => {
        currentSubpaths = 0;
        origBegin();
      };
      ctx.closePath = () => {
        currentSubpaths++;
        origClose();
      };
      ctx.fill = () => {
        if (ctx.fillStyle === '#141210' || ctx.fillStyle === 'rgba(14, 12, 10, 0.52)') {
          if (currentSubpaths > maxSubpathsPerDraw) maxSubpathsPerDraw = currentSubpaths;
          totalShroudSubpaths += currentSubpaths;
        }
        origFill();
      };

      const court = world.courtOf('ardeal')!;
      const rotations: readonly CameraRotation[] = [0, 1, 2, 3];

      // 1) Early-game fog at zoomed-out 0.45: culled unexplored chunks are skipped and batches stay <= 64
      for (const rot of rotations) {
        maxSubpathsPerDraw = 0;
        totalShroudSubpaths = 0;
        renderer.controls.setRotation(rot);
        renderer.controls.centerOnTile(court.tx + 1, court.ty + 1, 0.45);
        renderer.render({
          world,
          player: 'ardeal',
          fogViewer: 'ardeal',
          alpha: 0,
          now: 1000,
          frame: 1,
          selectedUnits: new Set(),
          selectedBuilding: null,
          placement: null,
        });
        expect(maxSubpathsPerDraw).toBeLessThanOrEqual(64);
        expect(totalShroudSubpaths).toBeLessThanOrEqual(400);
      }

      // 2) 100%-explored late-game fog at zoomed-out 0.45: perimeter/strip merging + 64-subpath batching
      const cells = world.fog.cells;
      for (let i = 0; i < cells.length; i++) cells[i] = cells[i]! | 0x3f;
      world.fog.bumpVersion();

      for (const rot of rotations) {
        maxSubpathsPerDraw = 0;
        totalShroudSubpaths = 0;
        renderer.controls.setRotation(rot);
        renderer.controls.centerOnTile(court.tx + 1, court.ty + 1, 0.45);
        renderer.render({
          world,
          player: 'ardeal',
          fogViewer: 'ardeal',
          alpha: 0,
          now: 1100,
          frame: 2,
          selectedUnits: new Set(),
          selectedBuilding: null,
          placement: null,
        });
        expect(maxSubpathsPerDraw).toBeLessThanOrEqual(64);
        expect(totalShroudSubpaths).toBeLessThanOrEqual(1200);
      }

      renderer.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('isolates per-faction fog versions so enemy movement does not invalidate player minimap cache', () => {
    const stubs = installHeadlessDomStubs();
    try {
      const world = new World({ seed: 1600, mapScale: 2, includeOltenia: true });
      const canvas = document.createElement('canvas');
      const minimap = new Minimap(canvas, world, () => {});
      const ctx = (minimap as unknown as {
        ctx: { putImageData: (img: ImageData, x: number, y: number) => void };
      }).ctx;
      const images: ImageData[] = [];
      const origPut = ctx.putImageData;
      ctx.putImageData = (img: ImageData, x: number, y: number) => {
        images.push(img);
        origPut(img, x, y);
      };

      const quad = [
        { tx: 20, ty: 20 },
        { tx: 40, ty: 20 },
        { tx: 40, ty: 40 },
        { tx: 20, ty: 40 },
      ];

      for (const viewer of PLAYABLE_FACTION_IDS) {
        for (const u of world.units) {
          u.order = { type: 'idle' };
          u.path.length = 0;
        }
        const enemy: FactionId = viewer === 'moldova' ? 'ardeal' : 'moldova';
        const fogVersionFor = (world as unknown as { fogVersionFor?: (f: FactionId) => number }).fogVersionFor;
        expect(typeof fogVersionFor).toBe('function');

        minimap.render({ quad }, 0, viewer);
        const firstImg = images[images.length - 1]!;
        const initialVer = fogVersionFor!.call(world, viewer);

        const enemyUnit = world.units.find((u) => u.faction === enemy)!;
        const eTx = Math.floor(enemyUnit.x / 256);
        const eTy = Math.floor(enemyUnit.y / 256);
        const dest = nearestPassable(world.map, eTx + 5, eTy + 3);
        expect(dest).not.toBe(-1);
        const dTx = dest % world.map.width;
        const dTy = (dest - dTx) / world.map.width;
        world.issue({ type: 'move', faction: enemy, unitIds: [enemyUnit.id], tx: dTx, ty: dTy });
        for (let i = 0; i < 12; i++) world.step();

        expect(fogVersionFor!.call(world, viewer)).toBe(initialVer);
        minimap.render({ quad }, 0, viewer);
        expect(images[images.length - 1]).toBe(firstImg);
      }

      minimap.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('produces bit-identical fog cells and checksums across all playable factions vs full 0x3f recompute', () => {
    const world = new World({ seed: 1600, mapScale: 1, includeOltenia: true });
    const shadow = new FogOfWar(world.map.width, world.map.height);
    shadow.cells.set(world.fog.cells);

    // Move units, build structures, and kill units across all playable factions over 80 ticks
    for (let idx = 0; idx < PLAYABLE_FACTION_IDS.length; idx++) {
      const f = PLAYABLE_FACTION_IDS[idx]!;
      const u = world.units.find((unit) => unit.faction === f)!;
      const ux = Math.floor(u.x / 256);
      const uy = Math.floor(u.y / 256);
      const dest = nearestPassable(world.map, ux + 6, uy + 4);
      if (dest !== -1) {
        const dTx = dest % world.map.width;
        const dTy = (dest - dTx) / world.map.width;
        world.issue({ type: 'move', faction: f, unitIds: [u.id], tx: dTx, ty: dTy });
      }
      const court = world.courtOf(f)!;
      world.placeBuilding('casa', f, court.tx + 4, court.ty, idx % 2 === 0);
    }

    for (let t = 0; t < 80; t++) {
      if (t === 35) {
        const victim = world.units.find((u) => u.faction === 'oltenia');
        if (victim) victim.hp = 0;
      }
      world.step();
      shadow.recompute(world.units, world.buildings, (f) => world.hasTech(f, 'tinta_sticla'));
      expect(world.fog.exploredChecksum()).toBe(shadow.exploredChecksum());
    }
    expect(world.fog.cells).toEqual(shadow.cells);
  });
});
