import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipForLine, SoundEngine, type SfxKind } from '../src/audio/sound';
import { FACTIONS, PLAYABLE_FACTION_IDS } from '../src/data/factions';
import { type ProjectileStyle } from '../src/data/military';
import { MONUMENTS, type MonumentKind } from '../src/data/monuments';
import { IsoCameraControls } from '../src/input/IsoCameraControls';
import {
  computeElevationField,
  isoToTile,
  LEGACY_SAVE_TILE_PX,
  rotatedBounds,
  rotateTile,
  tileToIso,
  unrotateTile,
  type CameraRotation,
} from '../src/render/elevation';
import { IsoRenderer, totalBuildTicks } from '../src/render/IsoRenderer';
import {
  buildingLookForEra,
  buildProceduralBuildingSprite,
  buildProceduralUnitSprite,
  drawMonumentSprite,
  getBuildingThumbnailUrl,
  thumbnailCacheKey,
  type SpriteAsset,
} from '../src/render/isoSprites';
import { SpriteRegistry } from '../src/render/spriteRegistry';
import { GameMap, generateRomania, Terrain } from '../src/sim/map';
import { World } from '../src/sim/world';
import { Minimap } from '../src/ui/minimap';

describe('isometric elevation & projection', () => {
  const map = generateRomania(1600, 1);
  const elev = computeElevationField(map);

  it('produces deterministic heights with Carpathians higher than plains and water recessed', () => {
    const elev2 = computeElevationField(map);
    expect(elev.cornerHeight).toEqual(elev2.cornerHeight);

    let maxMountain = -Infinity;
    let grassSum = 0;
    let grassCount = 0;
    let waterSum = 0;
    let waterCount = 0;

    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const h = elev.tileHeight[y * map.width + x]!;
        const t = map.terrainAt(x, y);
        if (t === Terrain.Mountain && h > maxMountain) maxMountain = h;
        if (t === Terrain.Grass) {
          grassSum += h;
          grassCount++;
        }
        if (t === Terrain.Water) {
          waterSum += h;
          waterCount++;
        }
      }
    }

    const avgGrass = grassSum / grassCount;
    const avgWater = waterSum / waterCount;
    expect(maxMountain).toBeGreaterThan(2.0);
    expect(avgGrass).toBeGreaterThan(avgWater);
    expect(avgWater).toBeLessThan(0);
  });

  it('round-trips tileToIso -> isoToTile accurately on plains and mountain slopes', () => {
    const samples: Array<[number, number]> = [
      [35.4, 42.7],
      [72.2, 55.8],
      [105.5, 30.1],
      [88.6, 78.3],
      [126.2, 74.9],
    ];
    for (const [tx, ty] of samples) {
      const iso = tileToIso(tx, ty, elev);
      const back = isoToTile(iso.x, iso.y, elev);
      expect(Math.abs(back.tx - tx)).toBeLessThan(0.05);
      expect(Math.abs(back.ty - ty)).toBeLessThan(0.05);
    }
  });

  it('keeps SaveGame v1 tile pixel scale at 16 for backward-compatible camera restoration', () => {
    expect(LEGACY_SAVE_TILE_PX).toBe(16);
  });
});

describe('era building looks & art-ready SpriteRegistry', () => {
  it('evolves curte, zid, and turn looks across eras', () => {
    expect(buildingLookForEra('curte', 0)).toBe(0);
    expect(buildingLookForEra('curte', 2)).toBe(1);
    expect(buildingLookForEra('curte', 3)).toBe(2);
    expect(buildingLookForEra('curte', 4)).toBe(3);

    expect(buildingLookForEra('zid', 0)).toBe(0);
    expect(buildingLookForEra('zid', 1)).toBe(1);
    expect(buildingLookForEra('zid', 3)).toBe(2);

    expect(buildingLookForEra('turn', 0)).toBe(0);
    expect(buildingLookForEra('turn', 2)).toBe(1);

    expect(buildingLookForEra('biserica', 1)).toBe(0);
    expect(buildingLookForEra('biserica', 3)).toBe(0);
    expect(buildingLookForEra('biserica', 4)).toBe(1);

    expect(buildingLookForEra('pod', 0)).toBe(0);
    expect(buildingLookForEra('pod', 1)).toBe(1);
    expect(buildingLookForEra('pod', 2)).toBe(1);
    expect(buildingLookForEra('pod', 3)).toBe(2);
    expect(buildingLookForEra('pod', 4)).toBe(2);
  });

  it('prefers faction-specific override > neutral override (with banner overlay) in SpriteRegistry', () => {
    const reg = new SpriteRegistry();
    const dummyImg = {} as CanvasImageSource;
    const neutralAsset: SpriteAsset = {
      image: dummyImg,
      width: 120,
      height: 120,
      anchorX: 60,
      anchorY: 90,
      bannerAnchor: { x: 60, y: 12 },
    };
    const ardealAsset: SpriteAsset = {
      image: dummyImg,
      width: 128,
      height: 128,
      anchorX: 64,
      anchorY: 96,
    };

    reg.registerOverride('building/curte/0', neutralAsset);
    reg.registerOverride('building/curte/ardeal/0', ardealAsset);

    const ardeal = reg.getBuilding('curte', FACTIONS.ardeal, 0);
    expect(ardeal.asset).toBe(ardealAsset);
    expect(ardeal.needsBannerOverlay).toBe(false);

    const moldova = reg.getBuilding('curte', FACTIONS.moldova, 0);
    expect(moldova.asset).toBe(neutralAsset);
    expect(moldova.needsBannerOverlay).toBe(true);

    const unitOverride: SpriteAsset = { image: dummyImg, width: 32, height: 38, anchorX: 16, anchorY: 31 };
    reg.registerOverride('unit/ostas/walk', unitOverride);
    expect(reg.getUnit(FACTIONS.moldova, 'ostas', 'walk')).toBe(unitOverride);
  });
});

describe('building thumbnail cache', () => {
  it('reuses cache keys when building look does not change across eras', () => {
    expect(thumbnailCacheKey('casa', 'moldova', 0)).toBe(thumbnailCacheKey('casa', 'moldova', 4));
  });

  it('produces distinct keys for era visual upgrades', () => {
    const k0 = thumbnailCacheKey('zid', 'ardeal', 0);
    const k1 = thumbnailCacheKey('zid', 'ardeal', 1);
    const k3 = thumbnailCacheKey('zid', 'ardeal', 3);
    expect(k0).not.toBe(k1);
    expect(k0).not.toBe(k3);
    expect(k1).not.toBe(k3);

    expect(thumbnailCacheKey('turn', 'tara', 0)).not.toBe(thumbnailCacheKey('turn', 'tara', 2));

    const pod0 = thumbnailCacheKey('pod', 'moldova', 0);
    const pod1 = thumbnailCacheKey('pod', 'moldova', 1);
    const pod3 = thumbnailCacheKey('pod', 'moldova', 3);
    expect(pod0).not.toBe(pod1);
    expect(pod0).not.toBe(pod3);
    expect(pod1).not.toBe(pod3);
  });

  it('caches faction colors separately', () => {
    expect(thumbnailCacheKey('tabara', 'moldova', 0)).not.toBe(
      thumbnailCacheKey('tabara', 'ardeal', 0),
    );
    expect(thumbnailCacheKey('biserica', 'moldova', 1)).not.toBe(
      thumbnailCacheKey('biserica', 'ardeal', 1),
    );
    expect(thumbnailCacheKey('biserica', 'tara', 1)).not.toBe(
      thumbnailCacheKey('biserica', 'tara', 4),
    );
  });

  it('returns empty string in headless/non-DOM environments', () => {
    expect(getBuildingThumbnailUrl('casa', FACTIONS.moldova, 0)).toBe('');
  });
});

function installAudioStubs(fetchImpl: typeof fetch): {
  oscillators: number;
  cleanup: () => void;
} {
  const stats = { oscillators: 0 };
  const fakeWindow = {
    localStorage: { getItem: () => null, setItem: () => {} },
    AudioContext: class FakeAudioContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      resume = () => Promise.resolve();
      createOscillator = () => {
        stats.oscillators += 1;
        return {
          type: 'sine',
          frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
          connect: () => ({ connect: () => {} }),
          start: () => {},
          stop: () => {},
        };
      };
      createGain = () => ({
        gain: { setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, value: 1 },
        connect: () => ({ connect: () => {} }),
      });
      createBufferSource = () => ({
        buffer: null,
        connect: () => ({ connect: () => {} }),
        start: () => {},
        stop: () => {},
        onended: null,
      });
      decodeAudioData = async () => ({}) as AudioBuffer;
    },
  };
  const origWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;
  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true, writable: true });
  globalThis.fetch = fetchImpl;
  return {
    get oscillators() {
      return stats.oscillators;
    },
    cleanup: () => {
      if (origWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
      }
      globalThis.fetch = origFetch;
    },
  };
}

describe('priest audio routing & zero-404 guard', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('routes preot voice lines to priest/<kind>.mp3 with priest/select.mp3 fallback', () => {
    expect(
      clipForLine({ faction: 'moldova', unitKind: 'preot', kind: 'convert', text: 'Doamne miluiește!' }),
    ).toBe('priest/convert.mp3');
    expect(
      clipForLine({ faction: 'moldova', unitKind: 'preot', kind: 'chant', text: 'Doamne miluiește!' }),
    ).toBe('priest/chant.mp3');
    expect(
      clipForLine({ faction: 'ardeal', unitKind: 'preot', kind: 'select', text: 'Cu Dumnezeu înainte!' }),
    ).toBe('priest/select.mp3');
    expect(
      clipForLine({ faction: 'oltenia', unitKind: 'preot', kind: 'heal', text: 'Sfeștanie la oaste!' }),
    ).toBe('priest/heal.mp3');
    expect(
      clipForLine({ faction: 'tara', unitKind: 'preot', kind: 'blessing', text: 'Slujbă de protecție!' }),
    ).toBe('priest/blessing.mp3');
    expect(
      clipForLine({ faction: 'dobrogea', unitKind: 'preot', kind: 'die', text: 'Amin...' }),
    ).toBe('priest/die.mp3');
    expect(
      clipForLine({ faction: 'moldova', unitKind: 'preot', kind: 'move', text: 'Mergem cu crucea!' }),
    ).toBe('priest/select.mp3');
  });

  it('fetches priest manifest once and never requests missing priest/*.mp3 clips when manifest is empty', async () => {
    vi.useFakeTimers();
    const fetchedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      fetchedUrls.push(String(input));
      return new Response(JSON.stringify({ clips: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const stubs = installAudioStubs(fetchMock);
    try {
      const sound = new SoundEngine();
      sound.voice({ faction: 'moldova', unitKind: 'preot', kind: 'convert', text: 'Doamne miluiește!' }, () => 0);
      await vi.advanceTimersByTimeAsync(10);
      expect(fetchedUrls).toEqual(['./voices/priest/manifest.json']);
      expect(stubs.oscillators).toBeGreaterThan(0);

      const oscBeforeSecondCall = stubs.oscillators;
      vi.advanceTimersByTime(1000);
      sound.voice({ faction: 'moldova', unitKind: 'preot', kind: 'chant', text: 'Amin!' }, () => 0);
      await vi.advanceTimersByTimeAsync(10);
      expect(fetchedUrls).toEqual(['./voices/priest/manifest.json']);
      expect(stubs.oscillators).toBeGreaterThan(oscBeforeSecondCall);
    } finally {
      stubs.cleanup();
    }
  });

  it('fetches priest/*.mp3 clip only when listed in manifest.json', async () => {
    vi.useFakeTimers();
    const fetchedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.endsWith('manifest.json')) {
        return new Response(JSON.stringify({ clips: ['priest/convert.mp3'] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    }) as unknown as typeof fetch;

    const stubs = installAudioStubs(fetchMock);
    try {
      const sound = new SoundEngine();
      sound.voice({ faction: 'moldova', unitKind: 'preot', kind: 'convert', text: 'Doamne miluiește!' }, () => 0);
      await vi.advanceTimersByTimeAsync(10);
      expect(fetchedUrls).toEqual(['./voices/priest/manifest.json']);

      vi.advanceTimersByTime(1000);
      sound.voice({ faction: 'moldova', unitKind: 'preot', kind: 'convert', text: 'Doamne miluiește!' }, () => 0);
      await vi.advanceTimersByTimeAsync(10);
      expect(fetchedUrls).toEqual(['./voices/priest/manifest.json', './voices/priest/convert.mp3']);

      vi.advanceTimersByTime(1000);
      sound.voice({ faction: 'moldova', unitKind: 'preot', kind: 'chant', text: 'Amin!' }, () => 0);
      await vi.advanceTimersByTimeAsync(10);
      expect(fetchedUrls).toEqual(['./voices/priest/manifest.json', './voices/priest/convert.mp3']);
    } finally {
      stubs.cleanup();
    }
  });
});

function installCanvasDocumentStub(): {
  opsByCanvas: WeakMap<object, string[]>;
  cleanup: () => void;
} {
  const opsByCanvas = new WeakMap<object, string[]>();
  const origDocument = (globalThis as { document?: unknown }).document;
  const fakeDocument = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`Unexpected element: ${tag}`);
      const ops: string[] = [];
      const canvas = {
        width: 0,
        height: 0,
        toDataURL: (type = 'image/png') => `data:${type};base64,${ops.length}`,
        getContext: () => ({
          fillStyle: '#000',
          strokeStyle: '#000',
          lineWidth: 1,
          imageSmoothingEnabled: true,
          beginPath: () => ops.push('bp'),
          closePath: () => ops.push('cp'),
          moveTo: (x: number, y: number) => ops.push(`m:${x.toFixed(1)},${y.toFixed(1)}`),
          lineTo: (x: number, y: number) => ops.push(`l:${x.toFixed(1)},${y.toFixed(1)}`),
          fill: function (this: { fillStyle: string }) {
            ops.push(`f:${this.fillStyle}`);
          },
          stroke: function (this: { strokeStyle: string }) {
            ops.push(`s:${this.strokeStyle}`);
          },
          fillRect: function (this: { fillStyle: string }, x: number, y: number, w: number, h: number) {
            ops.push(`fr:${this.fillStyle}:${x.toFixed(1)},${y.toFixed(1)},${w.toFixed(1)},${h.toFixed(1)}`);
          },
          strokeRect: function (this: { strokeStyle: string }, x: number, y: number, w: number, h: number) {
            ops.push(`sr:${this.strokeStyle}:${x.toFixed(1)},${y.toFixed(1)},${w.toFixed(1)},${h.toFixed(1)}`);
          },
          arc: (x: number, y: number, r: number) => ops.push(`a:${x.toFixed(1)},${y.toFixed(1)},${r.toFixed(1)}`),
          ellipse: (x: number, y: number, rx: number, ry: number) =>
            ops.push(`e:${x.toFixed(1)},${y.toFixed(1)},${rx.toFixed(1)},${ry.toFixed(1)}`),
          drawImage: (img: object, dx: number, dy: number, dw?: number, dh?: number) => {
            const childOps = opsByCanvas.get(img)?.length ?? 0;
            ops.push(`di:${childOps}:${dx},${dy},${dw ?? ''},${dh ?? ''}`);
          },
        }),
      };
      opsByCanvas.set(canvas, ops);
      return canvas;
    },
  };
  Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true, writable: true });
  return {
    opsByCanvas,
    cleanup: () => {
      if (origDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true, writable: true });
      }
    },
  };
}

describe('25 procedural Era Monument silhouettes & build ticks', () => {
  const monumentKinds: readonly MonumentKind[] = [
    'monument_0',
    'monument_1',
    'monument_2',
    'monument_3',
    'monument_4',
  ];

  it('produces 25 distinct thumbnailCacheKeys across all (faction, monument_k) landmarks', () => {
    const keys = new Set<string>();
    for (const factionId of PLAYABLE_FACTION_IDS) {
      for (let era = 0; era < monumentKinds.length; era++) {
        const kind = monumentKinds[era]!;
        expect(buildingLookForEra(kind, 0)).toBe(buildingLookForEra(kind, 4));
        keys.add(thumbnailCacheKey(kind, factionId, era));
      }
    }
    expect(keys.size).toBe(25);
  });

  it('draws 25 unique 3x3 isometric silhouettes via drawMonumentSprite and buildProceduralBuildingSprite', () => {
    expect(typeof drawMonumentSprite).toBe('function');
    const stub = installCanvasDocumentStub();
    try {
      const fingerprints = new Set<string>();
      for (const factionId of PLAYABLE_FACTION_IDS) {
        const faction = FACTIONS[factionId];
        for (let era = 0; era < monumentKinds.length; era++) {
          const kind = monumentKinds[era]!;
          const sprite = buildProceduralBuildingSprite(kind, faction, 0);
          expect(sprite.width).toBe(176);
          expect(sprite.height).toBe(174);
          const ops = stub.opsByCanvas.get(sprite.image as object) ?? [];
          expect(ops.length).toBeGreaterThan(10);
          fingerprints.add(ops.join('|'));

          const thumbUrl = getBuildingThumbnailUrl(kind, faction, era);
          expect(thumbUrl).toContain('data:image/png');
        }
      }
      expect(fingerprints.size).toBe(25);
    } finally {
      stub.cleanup();
    }
  });

  it('mirrors MONUMENTS buildTimePercent and World.placeBuilding across all 25 landmarks', () => {
    const world = new World({ seed: 1, peaceful: true, includeOltenia: true });
    for (const factionId of PLAYABLE_FACTION_IDS) {
      for (const kind of monumentKinds) {
        const b = world.placeBuilding(kind, factionId, 20, 20, false);
        expect(totalBuildTicks(b)).toBe(b.buildLeft);
      }
    }
    // Ardeal: faction 130%, Castelul Corvinilor 125% => floor(floor(150*130/100)*125/100) = 243
    expect(totalBuildTicks(world.placeBuilding('monument_0', 'ardeal', 20, 20, false))).toBe(243);
    // Tara: faction 100%, Casa Poporului 140% => floor(250*140/100) = 350
    expect(totalBuildTicks(world.placeBuilding('monument_3', 'tara', 20, 20, false))).toBe(350);
    // Moldova: faction 100%, Cetatea Neamtului (default 100%) => 150
    expect(totalBuildTicks(world.placeBuilding('monument_0', 'moldova', 20, 20, false))).toBe(150);
    expect(MONUMENTS.tara[3].buildTimePercent).toBe(140);
  });
});

function installDomStubs(): { cleanup: () => void; getChunkPaints: () => number; resetChunkPaints: () => void } {
  const origWindow = (globalThis as { window?: unknown }).window;
  const origDocument = (globalThis as { document?: unknown }).document;
  let chunkPaints = 0;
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
    clearRect: () => {
      chunkPaints += 1;
    },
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
      _dispatch: (type: string, event: unknown) => {
        for (const fn of listeners.get(type) ?? []) fn(event);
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
    getChunkPaints: () => chunkPaints,
    resetChunkPaints: () => {
      chunkPaints = 0;
    },
    cleanup: () => {
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
      if (origDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true, writable: true });
    },
  };
}

describe('432x312 camera minZoom, downsampled minimap & LRU terrain chunk cache', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('scales IsoCameraControls.minZoom down to 0.32 on 432x312 while preserving 0.36 (216) and 0.45 (144)', () => {
    const stubs = installDomStubs();
    try {
      const dummyCanvas = document.createElement('canvas');
      const map144 = generateRomania(1600, 1);
      const map216 = generateRomania(1600, 1.5);
      const map432 = generateRomania(1600, 3);
      const cb = { onTapScreen: () => {}, onBoxSelectScreen: () => {} };

      const c144 = new IsoCameraControls(dummyCanvas, 144, 104, computeElevationField(map144), cb);
      const c216 = new IsoCameraControls(dummyCanvas, 216, 156, computeElevationField(map216), cb);
      const c432 = new IsoCameraControls(dummyCanvas, 432, 312, computeElevationField(map432), cb);

      expect(c144.minZoom).toBe(0.45);
      expect(c216.minZoom).toBe(0.36);
      expect(c432.minZoom).toBe(0.32);

      c432.centerOnTile(216, 156, 0.32);
      expect(c432.zoom).toBe(0.32);

      c144.destroy();
      c216.destroy();
      c432.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('downsamples Minimap onto a 216x156 canvas for 432x312 maps and jumps to exact world tiles', () => {
    const stubs = installDomStubs();
    try {
      const world432 = new World({ seed: 1600, mapScale: 3, includeOltenia: true });
      const canvas = document.createElement('canvas') as HTMLCanvasElement & {
        _dispatch: (t: string, e: unknown) => void;
      };
      const jumps: Array<{ tx: number; ty: number }> = [];
      const minimap = new Minimap(canvas, world432, (tx, ty) => jumps.push({ tx, ty }));

      expect(canvas.width).toBe(216);
      expect(canvas.height).toBe(156);

      canvas._dispatch('pointerdown', { pointerId: 1, clientX: 108, clientY: 78 });
      expect(jumps).toHaveLength(1);
      expect(jumps[0]!.tx).toBeCloseTo(216, 5);
      expect(jumps[0]!.ty).toBeCloseTo(156, 5);

      minimap.render({
        quad: [
          { tx: 100, ty: 80 },
          { tx: 140, ty: 80 },
          { tx: 140, ty: 110 },
          { tx: 100, ty: 110 },
        ],
      });
      minimap.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('bounds IsoRenderer terrain chunk cache to at most 140 entries via LRU eviction across 432x312 panning', () => {
    const stubs = installDomStubs();
    try {
      const world432 = new World({ seed: 1600, mapScale: 3, includeOltenia: true });
      const container = {
        clientWidth: 1280,
        clientHeight: 720,
        appendChild: () => {},
        replaceChildren: () => {},
      } as unknown as HTMLElement;
      const renderer = new IsoRenderer(container, world432, {
        onTap: () => {},
        onBoxSelectUnits: () => {},
        onBoxModeChange: () => {},
        onCameraTouched: () => {},
      });

      // Pan across the 432x312 map at zoomed-out scale so >140 distinct chunks are visited.
      for (let ty = 32; ty <= 280; ty += 48) {
        for (let tx = 32; tx <= 400; tx += 48) {
          renderer.controls.centerOnTile(tx, ty, 0.5);
          renderer.render({
            world: world432,
            player: 'ardeal',
            alpha: 0,
            now: 1000,
            frame: 1,
            selectedUnits: new Set(),
            selectedBuilding: null,
            placement: null,
          });
        }
      }

      const chunks = (renderer as unknown as { chunks: Map<string, unknown> }).chunks;
      expect(chunks.size).toBeLessThanOrEqual(140);
      expect(chunks.size).toBeGreaterThan(20);
      renderer.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('keeps all visible chunks cached without self-eviction across consecutive frames on 1920x1080 at minZoom 0.32', () => {
    const stubs = installDomStubs();
    try {
      const world432 = new World({ seed: 1600, mapScale: 3, includeOltenia: true });
      const container = {
        clientWidth: 1920,
        clientHeight: 1080,
        appendChild: () => {},
        replaceChildren: () => {},
      } as unknown as HTMLElement;
      const renderer = new IsoRenderer(container, world432, {
        onTap: () => {},
        onBoxSelectUnits: () => {},
        onBoxModeChange: () => {},
        onCameraTouched: () => {},
      });

      renderer.controls.centerOnTile(216, 156, 0.32);
      const frameState = {
        world: world432,
        player: 'ardeal' as const,
        alpha: 0,
        now: 1000,
        frame: 1,
        selectedUnits: new Set<number>(),
        selectedBuilding: null,
        placement: null,
      };

      stubs.resetChunkPaints();
      renderer.render(frameState);
      const frame1Paints = stubs.getChunkPaints();
      expect(frame1Paints).toBeGreaterThan(140);

      const chunks = (renderer as unknown as { chunks: Map<string, unknown> }).chunks;
      expect(chunks.size).toBe(frame1Paints);

      // Second consecutive stationary frame must reuse every cached chunk (zero self-eviction rebuilds).
      stubs.resetChunkPaints();
      renderer.render({ ...frameState, frame: 2, now: 1016 });
      expect(stubs.getChunkPaints()).toBe(0);
      expect(chunks.size).toBe(frame1Paints);

      // Zooming back in to normal scale trims the cache back down to the 140-chunk cap.
      renderer.controls.centerOnTile(216, 156, 1.0);
      renderer.render({ ...frameState, frame: 3, now: 1032 });
      expect(chunks.size).toBeLessThanOrEqual(140);

      renderer.destroy();
    } finally {
      stubs.cleanup();
    }
  });
});

describe('era-tiered bridge (pod) sprites & deck draw order', () => {
  it('draws 3 distinct era-tiered procedural pod sprites (wood, stone arch, steel/concrete) and thumbnails', () => {
    const stub = installCanvasDocumentStub();
    try {
      const fingerprints = new Set<string>();
      for (const era of [0, 1, 3]) {
        const look = buildingLookForEra('pod', era);
        const sprite = buildProceduralBuildingSprite('pod', FACTIONS.moldova, look);
        expect(sprite.width).toBe(88);
        expect(sprite.height).toBe(130);
        const ops = stub.opsByCanvas.get(sprite.image as object) ?? [];
        expect(ops.length).toBeGreaterThan(5);
        fingerprints.add(ops.join('|'));

        const thumb = getBuildingThumbnailUrl('pod', FACTIONS.moldova, era);
        expect(thumb).toContain('data:image/png');
      }
      expect(fingerprints.size).toBe(3);
    } finally {
      stub.cleanup();
    }
  });

  it('renders pod bridges in the ground/deck pass beneath units walking on top of them', () => {
    const stub = installDomStubs();
    try {
      const map = new GameMap(10, 10);
      map.tiles.fill(Terrain.Grass);
      map.tiles[map.index(4, 4)] = Terrain.Water;
      const world = new World({ seed: 1, map });
      world.placeBuilding('curte', 'moldova', 0, 0, true);
      const pod = world.placeBuilding('pod', 'moldova', 4, 4, true);
      const walker = world.spawnUnit('moldova', 4, 4, 'ostas');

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

      const drawOrder: string[] = [];
      const podAsset = renderer.sprites.getBuilding(pod.kind, FACTIONS.moldova, world.era.moldova).asset.image;
      const unitAsset = renderer.sprites.getUnit(FACTIONS.moldova, walker.kind, 'idle').image;
      const ctx = (renderer as unknown as { ctx: { drawImage: (img: unknown, ...rest: unknown[]) => void } }).ctx;
      const origDrawImage = ctx.drawImage;
      ctx.drawImage = (img: unknown, ...rest: unknown[]) => {
        if (img === podAsset) drawOrder.push('pod');
        else if (img === unitAsset) drawOrder.push('unit');
        origDrawImage(img, ...rest);
      };

      renderer.controls.centerOnTile(4.5, 4.5, 1.0);
      renderer.render({
        world,
        player: 'moldova',
        alpha: 0,
        now: 1000,
        frame: 1,
        selectedUnits: new Set(),
        selectedBuilding: null,
        placement: null,
      });

      expect(drawOrder).toContain('pod');
      expect(drawOrder).toContain('unit');
      expect(drawOrder.indexOf('pod')).toBeLessThan(drawOrder.indexOf('unit'));
      renderer.destroy();
    } finally {
      stub.cleanup();
    }
  });
});

describe('4-way 90-degree isometric camera rotation', () => {
  const map = generateRomania(1600, 1);
  const elev = computeElevationField(map);

  it('rotatedBounds swaps width and height on odd rotations (1, 3)', () => {
    expect(rotatedBounds(144, 104, 0)).toEqual({ width: 144, height: 104 });
    expect(rotatedBounds(144, 104, 1)).toEqual({ width: 104, height: 144 });
    expect(rotatedBounds(144, 104, 2)).toEqual({ width: 144, height: 104 });
    expect(rotatedBounds(144, 104, 3)).toEqual({ width: 104, height: 144 });
  });

  it('rotateTile and unrotateTile invert exactly across all 4 rotations on a 144x104 map', () => {
    const W = 144;
    const H = 104;
    const samples: Array<[number, number]> = [
      [0, 0],
      [W - 1, 0],
      [0, H - 1],
      [W - 1, H - 1],
      [35, 42],
      [105, 30],
    ];
    for (const [tx, ty] of samples) {
      const seen = new Set<string>();
      for (const rot of [0, 1, 2, 3] as const) {
        const bounds = rotatedBounds(W, H, rot);
        const { rx, ry } = rotateTile(tx, ty, W, H, rot);
        expect(rx).toBeGreaterThanOrEqual(0);
        expect(rx).toBeLessThan(bounds.width);
        expect(ry).toBeGreaterThanOrEqual(0);
        expect(ry).toBeLessThan(bounds.height);
        seen.add(`${rx},${ry}`);

        const back = unrotateTile(rx, ry, W, H, rot);
        expect(back).toEqual({ tx, ty });
      }
      expect(seen.size).toBe(4);
    }
  });

  it('round-trips tileToIso -> isoToTile cleanly at rotations 1, 2, and 3', () => {
    const samples: Array<[number, number]> = [
      [35.5, 42.5],
      [72.2, 55.8],
      [105.5, 30.5],
      [88.6, 78.3],
      [126.5, 74.5],
    ];
    for (const rot of [0, 1, 2, 3] as const) {
      for (const [tx, ty] of samples) {
        const iso = tileToIso(tx, ty, elev, undefined, rot);
        const back = isoToTile(iso.x, iso.y, elev, rot);
        expect(Math.abs(back.tx - tx)).toBeLessThan(0.05);
        expect(Math.abs(back.ty - ty)).toBeLessThan(0.05);
      }
    }

    // Distinct projections across all 4 rotations and same elevation height sampled at unrotated (tx, ty)
    const [sampleTx, sampleTy] = samples[0]!;
    const projectedPts = ([0, 1, 2, 3] as const).map((rot) => tileToIso(sampleTx, sampleTy, elev, undefined, rot));
    expect(new Set(projectedPts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)).size).toBe(4);
    const mismatched = isoToTile(projectedPts[1]!.x, projectedPts[1]!.y, elev, 0);
    expect(Math.hypot(mismatched.tx - sampleTx, mismatched.ty - sampleTy)).toBeGreaterThan(10);

    // Tile center (ix + 0.5, iy + 0.5) floors back to exact (ix, iy) across all rotations
    for (const rot of [1, 2, 3] as const) {
      const ix = 48;
      const iy = 61;
      const iso = tileToIso(ix + 0.5, iy + 0.5, elev, undefined, rot);
      const back = isoToTile(iso.x, iso.y, elev, rot);
      expect(Math.floor(back.tx)).toBe(ix);
      expect(Math.floor(back.ty)).toBe(iy);
    }
  });

  it('locks camera center tile across rotateBy(-1 | 1), pans in screen space, and persists rotation in save camera', () => {
    const stubs = installDomStubs();
    try {
      const canvas = document.createElement('canvas');
      const controls = new IsoCameraControls(canvas, map.width, map.height, elev, {
        onTapScreen: () => {},
        onBoxSelectScreen: () => {},
      });
      controls.centerOnTile(88.5, 76.5, 1.2);

      const expectedCycle: CameraRotation[] = [1, 2, 3, 0];
      for (const expectedRot of expectedCycle) {
        controls.rotateBy(1);
        expect(controls.rotation).toBe(expectedRot);
        expect(controls.centerTile.tx).toBeCloseTo(88.5, 5);
        expect(controls.centerTile.ty).toBeCloseTo(76.5, 5);
        const picked = controls.screenToTile(640, 360);
        expect(picked.tx).toBeCloseTo(88.5, 2);
        expect(picked.ty).toBeCloseTo(76.5, 2);
      }

      controls.rotateBy(-1);
      expect(controls.rotation).toBe(3);
      controls.rotateBy(-1);
      expect(controls.rotation).toBe(2);

      // Dragging/panning right (dx = +40) moves a fixed world tile right on screen at every rotation
      const beforeScr = controls.tileToScreen(88.5, 76.5);
      controls.panByScreenDelta(40, 0);
      const afterScr = controls.tileToScreen(88.5, 76.5);
      expect(afterScr.x - beforeScr.x).toBeGreaterThan(30);

      // Save & restore rotation, plus legacy save fallback to 0
      const saved = controls.toSaveCamera();
      expect(saved.rotation).toBe(2);

      const controls2 = new IsoCameraControls(canvas, map.width, map.height, elev, {
        onTapScreen: () => {},
        onBoxSelectScreen: () => {},
      });
      controls2.fromSaveCamera(saved);
      expect(controls2.rotation).toBe(2);

      controls2.fromSaveCamera({ x: 50 * LEGACY_SAVE_TILE_PX, y: 50 * LEGACY_SAVE_TILE_PX, zoom: 2 });
      expect(controls2.rotation).toBe(0);

      controls.destroy();
      controls2.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('rebuilds rotated terrain chunks and flips Painter draw order between buildings when rotated 180°', () => {
    const stubs = installDomStubs();
    try {
      const smallMap = new GameMap(24, 16);
      smallMap.tiles.fill(Terrain.Grass);
      const world = new World({ seed: 1, map: smallMap });
      const bNorth = world.placeBuilding('casa', 'moldova', 4, 4, true);
      const bSouth = world.placeBuilding('casa', 'ardeal', 16, 10, true);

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

      const drawnOrder: string[] = [];
      const moldovaImg = renderer.sprites.getBuilding('casa', FACTIONS.moldova, 0).asset.image;
      const ardealImg = renderer.sprites.getBuilding('casa', FACTIONS.ardeal, 0).asset.image;
      const ctx = (renderer as unknown as { ctx: { drawImage: (img: unknown, ...rest: unknown[]) => void } }).ctx;
      const origDrawImage = ctx.drawImage;
      ctx.drawImage = (img: unknown, ...rest: unknown[]) => {
        if (img === moldovaImg) drawnOrder.push(`b${bNorth.id}`);
        else if (img === ardealImg) drawnOrder.push(`b${bSouth.id}`);
        origDrawImage(img, ...rest);
      };

      const frame = {
        world,
        player: 'moldova' as const,
        alpha: 0,
        now: 1000,
        frame: 1,
        selectedUnits: new Set<number>(),
        selectedBuilding: null,
        placement: null,
      };

      renderer.controls.centerOnTile(12, 8, 1.0);
      renderer.render(frame);
      expect(drawnOrder).toEqual([`b${bNorth.id}`, `b${bSouth.id}`]);

      // Rotate 90°: rotated bounds swap to 16x24 => chunksX=1, chunksY=2
      drawnOrder.length = 0;
      renderer.controls.setRotation(1);
      renderer.render({ ...frame, frame: 2 });
      expect((renderer as unknown as { chunksX: number }).chunksX).toBe(1);
      expect((renderer as unknown as { chunksY: number }).chunksY).toBe(2);

      // onTileChanged maps (tx, ty) to rotated chunk index and triggers repaint on next frame
      stubs.resetChunkPaints();
      renderer.onTileChanged(4, 4);
      renderer.render({ ...frame, frame: 3 });
      expect(stubs.getChunkPaints()).toBe(1);

      // Rotate 180°: south-east building becomes behind north-west building in screen depth
      drawnOrder.length = 0;
      renderer.controls.setRotation(2);
      renderer.render({ ...frame, frame: 4 });
      expect(drawnOrder).toEqual([`b${bSouth.id}`, `b${bNorth.id}`]);

      // Minimap renders cleanly with rotation parameter
      const minimapCanvas = document.createElement('canvas');
      const minimap = new Minimap(minimapCanvas, world, () => {});
      minimap.render({ quad: renderer.viewQuadTiles() }, renderer.controls.rotation);
      minimap.destroy();

      renderer.destroy();
    } finally {
      stubs.cleanup();
    }
  });
});

describe('era-tiered military sprites, projectile/smoke VFX & synth cues (#4a)', () => {
  it('evolves poligon, grajd (Service Auto), and asediu building looks, cache keys, and procedural sprites', () => {
    expect(buildingLookForEra('poligon', 0)).toBe(0);
    expect(buildingLookForEra('poligon', 1)).toBe(0);
    expect(buildingLookForEra('poligon', 2)).toBe(1);
    expect(buildingLookForEra('poligon', 3)).toBe(1);
    expect(buildingLookForEra('poligon', 4)).toBe(2);

    expect(buildingLookForEra('grajd', 0)).toBe(0);
    expect(buildingLookForEra('grajd', 2)).toBe(1);
    expect(buildingLookForEra('grajd', 4)).toBe(2);

    expect(buildingLookForEra('asediu', 1)).toBe(0);
    expect(buildingLookForEra('asediu', 2)).toBe(0);
    expect(buildingLookForEra('asediu', 3)).toBe(1);
    expect(buildingLookForEra('asediu', 4)).toBe(1);

    expect(thumbnailCacheKey('poligon', 'moldova', 0)).not.toBe(thumbnailCacheKey('poligon', 'moldova', 2));
    expect(thumbnailCacheKey('poligon', 'moldova', 2)).not.toBe(thumbnailCacheKey('poligon', 'moldova', 4));
    expect(thumbnailCacheKey('grajd', 'tara', 0)).not.toBe(thumbnailCacheKey('grajd', 'tara', 2));
    expect(thumbnailCacheKey('grajd', 'tara', 2)).not.toBe(thumbnailCacheKey('grajd', 'tara', 4));
    expect(thumbnailCacheKey('asediu', 'ardeal', 1)).not.toBe(thumbnailCacheKey('asediu', 'ardeal', 3));

    const stub = installCanvasDocumentStub();
    try {
      for (const [kind, eras] of [
        ['poligon', [0, 2, 4]],
        ['grajd', [0, 2, 4]],
        ['asediu', [1, 3]],
      ] as const) {
        const fingerprints = new Set<string>();
        for (const era of eras) {
          const look = buildingLookForEra(kind, era);
          const sp = buildProceduralBuildingSprite(kind, FACTIONS.moldova, look);
          const ops = stub.opsByCanvas.get(sp.image as object) ?? [];
          expect(ops.length).toBeGreaterThan(8);
          fingerprints.add(ops.join('|'));
          expect(getBuildingThumbnailUrl(kind, FACTIONS.moldova, era)).toContain('data:image/png');
        }
        expect(fingerprints.size).toBe(eras.length);
      }
    } finally {
      stub.cleanup();
    }
  });

  it('produces era-tiered unit sprites, 5 distinct Era 4 vehicles, medieval otomani Sipahiu, and manifest fallbacks', () => {
    const stub = installCanvasDocumentStub();
    try {
      const reg = new SpriteRegistry();

      // 3-arg compatibility equals era = 0
      expect(reg.getUnit(FACTIONS.moldova, 'arcas', 'idle')).toBe(
        reg.getUnit(FACTIONS.moldova, 'arcas', 'idle', 0),
      );
      expect(buildProceduralUnitSprite(FACTIONS.moldova, 'arcas', 0).width).toBe(32);

      // arcas: Era 0 bow vs Era 2 rifle vs Era 4 tactical rifle + work muzzle flash
      const arcas0 = reg.getUnit(FACTIONS.moldova, 'arcas', 'work', 0);
      const arcas2 = reg.getUnit(FACTIONS.moldova, 'arcas', 'work', 2);
      const arcas4 = reg.getUnit(FACTIONS.moldova, 'arcas', 'work', 4);
      expect(arcas0).not.toBe(arcas2);
      expect(arcas2).not.toBe(arcas4);
      const fpArcas = new Set(
        [arcas0, arcas2, arcas4].map((s) => (stub.opsByCanvas.get(s.image as object) ?? []).join('|')),
      );
      expect(fpArcas.size).toBe(3);

      // Oltenia arcas sling differs from Moldova bow at Era 0, and idle/walk/work differ
      const oltIdle = stub.opsByCanvas.get(reg.getUnit(FACTIONS.oltenia, 'arcas', 'idle', 0).image as object) ?? [];
      const oltWalk = stub.opsByCanvas.get(reg.getUnit(FACTIONS.oltenia, 'arcas', 'walk', 0).image as object) ?? [];
      const oltWork = stub.opsByCanvas.get(reg.getUnit(FACTIONS.oltenia, 'arcas', 'work', 0).image as object) ?? [];
      expect(oltIdle.join('|')).not.toBe(oltWalk.join('|'));
      expect(oltIdle.join('|')).not.toBe(oltWork.join('|'));

      // calaras: Era 0 horse vs Era 2 lancer vs 5 distinct Era 4 playable faction vehicles
      const cal0 = reg.getUnit(FACTIONS.tara, 'calaras', 'idle', 0);
      const cal2 = reg.getUnit(FACTIONS.tara, 'calaras', 'idle', 2);
      const cal4 = reg.getUnit(FACTIONS.tara, 'calaras', 'idle', 4);
      expect(cal0).not.toBe(cal2);
      expect(cal2).not.toBe(cal4);

      const vehicleFingerprints = new Set<string>();
      for (const fid of PLAYABLE_FACTION_IDS) {
        const veh = reg.getUnit(FACTIONS[fid], 'calaras', 'idle', 4);
        const ops = stub.opsByCanvas.get(veh.image as object) ?? [];
        expect(ops.length).toBeGreaterThan(8);
        vehicleFingerprints.add(ops.join('|'));
      }
      expect(vehicleFingerprints.size).toBe(5);

      // IMPORTANT: otomani calaras (Sipahiu) stays mounted medieval cavalry even in Era 4
      const sipahiuEra2 = reg.getUnit(FACTIONS.otomani, 'calaras', 'idle', 2);
      const sipahiuEra4 = reg.getUnit(FACTIONS.otomani, 'calaras', 'idle', 4);
      expect(sipahiuEra4).toBe(sipahiuEra2);
      const directSipahiu1 = stub.opsByCanvas.get(buildProceduralUnitSprite(FACTIONS.otomani, 'calaras', 0, 1).image as object) ?? [];
      const directSipahiu2 = stub.opsByCanvas.get(buildProceduralUnitSprite(FACTIONS.otomani, 'calaras', 0, 2).image as object) ?? [];
      expect(directSipahiu2).toEqual(directSipahiu1);

      // berbec: Era 1 timber ram vs Era 3 Buldozer, distinct idle/walk/work frames
      const ram1 = reg.getUnit(FACTIONS.ardeal, 'berbec', 'work', 1);
      const dozer3 = reg.getUnit(FACTIONS.ardeal, 'berbec', 'work', 3);
      expect(ram1).not.toBe(dozer3);
      expect((stub.opsByCanvas.get(ram1.image as object) ?? []).join('|')).not.toBe(
        (stub.opsByCanvas.get(dozer3.image as object) ?? []).join('|'),
      );
      expect((stub.opsByCanvas.get(reg.getUnit(FACTIONS.ardeal, 'berbec', 'idle', 3).image as object) ?? []).join('|')).not.toBe(
        (stub.opsByCanvas.get(dozer3.image as object) ?? []).join('|'),
      );

      // tun: Era 2 cannon vs Era 4 howitzer, distinct idle/walk/work frames
      const tun2 = reg.getUnit(FACTIONS.dobrogea, 'tun', 'work', 2);
      const tun4 = reg.getUnit(FACTIONS.dobrogea, 'tun', 'work', 4);
      expect(tun2).not.toBe(tun4);
      expect((stub.opsByCanvas.get(tun2.image as object) ?? []).join('|')).not.toBe(
        (stub.opsByCanvas.get(tun4.image as object) ?? []).join('|'),
      );
      expect((stub.opsByCanvas.get(reg.getUnit(FACTIONS.dobrogea, 'tun', 'idle', 2).image as object) ?? []).join('|')).not.toBe(
        (stub.opsByCanvas.get(tun2.image as object) ?? []).join('|'),
      );

      // Manifest override precedence: unit/<kind>/tier<eraTier>/<faction>/<state> > neutral tier > legacy
      const dummyImg = {} as CanvasImageSource;
      const legacyNeutral: SpriteAsset = { image: dummyImg, width: 32, height: 38, anchorX: 16, anchorY: 31 };
      const tierNeutral: SpriteAsset = { image: dummyImg, width: 32, height: 38, anchorX: 16, anchorY: 31 };
      const tierFaction: SpriteAsset = { image: dummyImg, width: 32, height: 38, anchorX: 16, anchorY: 31 };
      reg.registerOverride('unit/arcas/work', legacyNeutral);
      reg.registerOverride('unit/arcas/tier2/work', tierNeutral);
      reg.registerOverride('unit/arcas/tier2/moldova/work', tierFaction);
      expect(reg.getUnit(FACTIONS.ardeal, 'arcas', 'work', 0)).toBe(legacyNeutral);
      expect(reg.getUnit(FACTIONS.ardeal, 'arcas', 'work', 4)).toBe(tierNeutral);
      expect(reg.getUnit(FACTIONS.moldova, 'arcas', 'work', 4)).toBe(tierFaction);
    } finally {
      stub.cleanup();
    }
  });

  it('renders world-era unit sprites, bullet/cannonball projectile styles, impact ring & capped smoke puffs across rotations', () => {
    const stub = installDomStubs();
    try {
      const map = new GameMap(20, 20);
      map.tiles.fill(Terrain.Grass);
      const world = new World({ seed: 1, map });
      world.era.moldova = 4;
      world.era.otomani = 4;
      world.placeBuilding('curte', 'moldova', 1, 1, true);
      world.spawnUnit('moldova', 5, 5, 'calaras');
      world.spawnUnit('otomani', 7, 5, 'calaras');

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

      const drawnImages: unknown[] = [];
      const strokes: string[] = [];
      const arcCenters: Array<{ x: number; y: number; r: number }> = [];
      const ctx = (renderer as unknown as {
        ctx: {
          drawImage: (img: unknown, ...rest: unknown[]) => void;
          stroke: () => void;
          strokeStyle: string;
          arc: (x: number, y: number, r: number, ...rest: unknown[]) => void;
        };
      }).ctx;
      const origDrawImage = ctx.drawImage;
      const origStroke = ctx.stroke;
      const origArc = ctx.arc;
      ctx.drawImage = (img: unknown, ...rest: unknown[]) => {
        drawnImages.push(img);
        origDrawImage(img, ...rest);
      };
      ctx.stroke = () => {
        strokes.push(ctx.strokeStyle);
        origStroke();
      };
      ctx.arc = (x: number, y: number, r: number, ...rest: unknown[]) => {
        arcCenters.push({ x, y, r });
        origArc(x, y, r, ...rest);
      };

      const moldovaEra0Horse = renderer.sprites.getUnit(FACTIONS.moldova, 'calaras', 'idle', 0).image;
      const moldovaVeh = renderer.sprites.getUnit(FACTIONS.moldova, 'calaras', 'idle', 4).image;
      const otomaniSipahiu = renderer.sprites.getUnit(FACTIONS.otomani, 'calaras', 'idle', 4).image;
      expect(moldovaVeh).not.toBe(moldovaEra0Horse);

      renderer.controls.centerOnTile(6, 5, 1.0);
      const baseFrame = {
        world,
        player: 'moldova' as const,
        alpha: 0,
        now: 1000,
        frame: 1,
        selectedUnits: new Set<number>(),
        selectedBuilding: null,
        placement: null,
      };
      renderer.render(baseFrame);
      expect(drawnImages).toContain(moldovaVeh);
      expect(drawnImages).not.toContain(moldovaEra0Horse);
      expect(drawnImages).toContain(otomaniSipahiu);

      // Default arrow style (260ms)
      renderer.addArrow(5, 5, 8, 5, 500);
      strokes.length = 0;
      renderer.render({ ...baseFrame, now: 600, frame: 2 });
      expect(strokes.some((s) => s.toLowerCase() === '#f5e6b3')).toBe(true);
      renderer.render({ ...baseFrame, now: 770, frame: 3 });
      expect((renderer as unknown as { arrows: unknown[] }).arrows).toHaveLength(0);

      // Bullet tracer (140ms) across camera rotation 1
      const bulletStyle: ProjectileStyle = 'bullet';
      renderer.controls.setRotation(1);
      renderer.addArrow(5, 5, 8, 5, 1000, bulletStyle);
      strokes.length = 0;
      renderer.render({ ...baseFrame, now: 1060, frame: 4 });
      expect(strokes.some((s) => s.toLowerCase() === '#fff5a8')).toBe(true);
      renderer.render({ ...baseFrame, now: 1150, frame: 5 });
      expect((renderer as unknown as { arrows: unknown[] }).arrows).toHaveLength(0);

      // Cannonball arc (flight + expanding orange impact blast ring over 380ms) at rotation 2
      renderer.controls.setRotation(2);
      renderer.addArrow(5, 5, 9, 7, 2000, 'cannonball');
      arcCenters.length = 0;
      renderer.render({ ...baseFrame, now: 2100, frame: 6 });
      expect(arcCenters.some((a) => Math.abs(a.r - 3.6) < 0.05)).toBe(true);
      arcCenters.length = 0;
      strokes.length = 0;
      renderer.render({ ...baseFrame, now: 2330, frame: 7 });
      expect(arcCenters.some((a) => a.r >= 8 && a.r <= 23)).toBe(true);
      expect(strokes.some((s) => s.startsWith('rgba(255, 132, 32'))).toBe(true);
      renderer.render({ ...baseFrame, now: 2390, frame: 8 });
      expect((renderer as unknown as { arrows: unknown[] }).arrows).toHaveLength(0);

      // Smoke puffs: capped at 32, rotated with camera, and expire after 550ms
      for (let i = 0; i < 40; i++) {
        renderer.addSmokePuff(5 + (i % 3), 5, 3000);
      }
      expect((renderer as unknown as { smokePuffs: unknown[] }).smokePuffs.length).toBeLessThanOrEqual(32);
      arcCenters.length = 0;
      renderer.controls.setRotation(0);
      renderer.render({ ...baseFrame, now: 3200, frame: 6 });
      const rot0Smoke = [...arcCenters];
      expect(rot0Smoke.length).toBeGreaterThan(0);

      arcCenters.length = 0;
      renderer.controls.setRotation(3);
      renderer.render({ ...baseFrame, now: 3210, frame: 7 });
      const rot3Smoke = [...arcCenters];
      expect(rot3Smoke.length).toBeGreaterThan(0);
      expect(`${rot3Smoke[0]!.x.toFixed(1)},${rot3Smoke[0]!.y.toFixed(1)}`).not.toBe(
        `${rot0Smoke[0]!.x.toFixed(1)},${rot0Smoke[0]!.y.toFixed(1)}`,
      );

      renderer.render({ ...baseFrame, now: 3560, frame: 8 });
      expect((renderer as unknown as { smokePuffs: unknown[] }).smokePuffs).toHaveLength(0);

      renderer.destroy();
    } finally {
      stub.cleanup();
    }
  });

  it('plays synth audio cues for gun, cannon, misfire, and metal safely in browser and headless contexts', () => {
    const cues: readonly SfxKind[] = ['gun', 'cannon', 'misfire', 'metal'];

    // Headless no-op (no window / AudioContext)
    const headlessSound = new SoundEngine();
    for (const cue of cues) {
      expect(() => headlessSound.play(cue)).not.toThrow();
    }

    const stubs = installAudioStubs((() => Promise.resolve(new Response())) as unknown as typeof fetch);
    try {
      const sound = new SoundEngine();
      for (const cue of cues) {
        const before = stubs.oscillators;
        sound.play(cue);
        expect(stubs.oscillators).toBeGreaterThan(before);
      }
    } finally {
      stubs.cleanup();
    }
  });
});

describe('fog of war chunk culling, batched shroud & cached minimap (#4b-1)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makeRenderer(world: World, w = 1280, h = 720) {
    const container = {
      clientWidth: w,
      clientHeight: h,
      appendChild: () => {},
      replaceChildren: () => {},
    } as unknown as HTMLElement;
    return new IsoRenderer(container, world, {
      onTap: () => {},
      onBoxSelectUnits: () => {},
      onBoxModeChange: () => {},
      onCameraTouched: () => {},
    });
  }

  it('skips 100%-unexplored chunks across rotations 0..3, reveals under vedenie, and snaps back on expiry', () => {
    const stubs = installDomStubs();
    try {
      const map = new GameMap(64, 64);
      map.tiles.fill(Terrain.Grass);
      const world = new World({ seed: 1, map });
      world.placeBuilding('curte', 'moldova', 4, 4, true);
      const biserica = world.placeBuilding('biserica', 'moldova', 8, 4, true);
      const scout = world.spawnUnit('moldova', 6, 6, 'taran');
      world.stock.moldova.credinta = 100;

      const renderer = makeRenderer(world);
      const chunks = (renderer as unknown as { chunks: Map<string, unknown> }).chunks;

      for (const rot of [0, 1, 2, 3] as const) {
        chunks.clear();
        stubs.resetChunkPaints();
        renderer.controls.setRotation(rot);
        renderer.controls.centerOnTile(32, 32, 0.45);
        renderer.render({
          world,
          player: 'moldova',
          fogViewer: 'moldova',
          alpha: 0,
          now: 1000,
          frame: 1,
          selectedUnits: new Set(),
          selectedBuilding: null,
          placement: null,
        });
        // A 64x64 map has 4x4 = 16 chunks; only chunks near (4..12, 4..12) are explored.
        expect(chunks.size).toBeGreaterThan(0);
        expect(chunks.size).toBeLessThan(8);
        expect(stubs.getChunkPaints()).toBe(chunks.size);
      }

      // Moving a unit within already-explored terrain triggers 0 chunk repaints.
      stubs.resetChunkPaints();
      world.issue({ type: 'move', faction: 'moldova', unitIds: [scout.id], tx: 7, ty: 7 });
      for (let i = 0; i < 6; i++) world.step();
      renderer.render({
        world,
        player: 'moldova',
        fogViewer: 'moldova',
        alpha: 0,
        now: 1016,
        frame: 2,
        selectedUnits: new Set(),
        selectedBuilding: null,
        placement: null,
      });
      expect(stubs.getChunkPaints()).toBe(0);

      // Cast Vedenie: all 16 chunks paint and zero fog shroud fills are issued.
      world.issue({ type: 'vedenie', faction: 'moldova', buildingId: biserica.id });
      world.step();
      expect(world.vedenieTicks.moldova).toBeGreaterThan(0);

      const ctx = (renderer as unknown as {
        ctx: { fill: () => void; fillStyle: string };
      }).ctx;
      const fillStylesDuringVedenie: string[] = [];
      const origFill = ctx.fill;
      ctx.fill = () => {
        fillStylesDuringVedenie.push(ctx.fillStyle);
        origFill();
      };

      renderer.controls.setRotation(0);
      renderer.controls.centerOnTile(32, 32, 0.45);
      renderer.render({
        world,
        player: 'moldova',
        fogViewer: 'moldova',
        alpha: 0,
        now: 1032,
        frame: 3,
        selectedUnits: new Set(),
        selectedBuilding: null,
        placement: null,
      });
      expect(chunks.size).toBe(16);
      expect(fillStylesDuringVedenie).not.toContain('#141210');
      expect(fillStylesDuringVedenie).not.toContain('rgba(14, 12, 10, 0.52)');

      // Let Vedenie expire: previously unseen tiles snap back to Unexplored and chunks cull again.
      const verDuring = world.fogVersion();
      while (world.vedenieTicks.moldova > 0) world.step();
      expect(world.fogVersion()).toBeGreaterThan(verDuring);
      expect(world.fogState('moldova', 50, 50)).toBe(0);

      fillStylesDuringVedenie.length = 0;
      chunks.clear();
      stubs.resetChunkPaints();
      renderer.render({
        world,
        player: 'moldova',
        fogViewer: 'moldova',
        alpha: 0,
        now: 1200,
        frame: 4,
        selectedUnits: new Set(),
        selectedBuilding: null,
        placement: null,
      });
      expect(chunks.size).toBeLessThan(8);
      expect(fillStylesDuringVedenie).toContain('#141210');

      renderer.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('bounds wide-zoom 432x312 chunk cache under fog while skipping distant unexplored chunks', () => {
    const stubs = installDomStubs();
    try {
      const world432 = new World({ seed: 1600, mapScale: 3, includeOltenia: true });
      const renderer = makeRenderer(world432, 1920, 1080);
      renderer.controls.centerOnTile(216, 156, 0.32);

      stubs.resetChunkPaints();
      renderer.render({
        world: world432,
        player: 'ardeal',
        fogViewer: 'ardeal',
        alpha: 0,
        now: 1000,
        frame: 1,
        selectedUnits: new Set(),
        selectedBuilding: null,
        placement: null,
      });
      const fogPaints = stubs.getChunkPaints();
      expect(fogPaints).toBeGreaterThan(0);
      expect(fogPaints).toBeLessThan(50);

      // Stationary second frame paints zero additional chunks
      stubs.resetChunkPaints();
      renderer.render({
        world: world432,
        player: 'ardeal',
        fogViewer: 'ardeal',
        alpha: 0,
        now: 1016,
        frame: 2,
        selectedUnits: new Set(),
        selectedBuilding: null,
        placement: null,
      });
      expect(stubs.getChunkPaints()).toBe(0);
      renderer.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('draws batched shroud in clean draw order across rotations, culls hidden enemies/trees/VFX', () => {
    const stubs = installDomStubs();
    try {
      const map = new GameMap(64, 64);
      map.tiles.fill(Terrain.Grass);
      // Trees in Visible (20, 20), Explored (38, 20), and Unexplored (52, 52)
      map.tiles[map.index(20, 20)] = Terrain.Forest;
      map.tiles[map.index(38, 20)] = Terrain.Forest;
      map.tiles[map.index(52, 52)] = Terrain.Forest;

      const world = new World({ seed: 1, map });
      world.placeBuilding('curte', 'moldova', 20, 20, true); // center (21, 21), sight radius 9

      // Briefly explore around (38, 20) using a scout, then remove it so (38, 20) becomes Explored (1)
      const tempScout = world.spawnUnit('moldova', 38, 20, 'taran');
      expect(world.fogState('moldova', 38, 20)).toBe(2);
      tempScout.hp = 0;
      world.step();
      expect(world.fogState('moldova', 38, 20)).toBe(1);
      expect(world.fogState('moldova', 52, 52)).toBe(0);

      // Visible enemy standing right at the northern vision edge (21, 12) while (21, 11) behind it is Unexplored
      const visibleEnemy = world.spawnUnit('ardeal', 21, 12, 'ostas');
      visibleEnemy.hp = 20;
      // Hidden enemy in Explored shroud (38, 20)
      const exploredEnemy = world.spawnUnit('ardeal', 38, 20, 'calaras');
      // Hidden enemy building in Unexplored (50, 50), damaged so HP bar would draw if unculled
      const hiddenBuilding = world.placeBuilding('casa', 'ardeal', 50, 50, true);
      hiddenBuilding.hp = 10;

      const renderer = makeRenderer(world);
      const events: string[] = [];
      const fillRectStyles: string[] = [];
      const strokeStyles: string[] = [];
      const ctx = (renderer as unknown as {
        ctx: {
          fill: () => void;
          fillStyle: string;
          stroke: () => void;
          strokeStyle: string;
          fillRect: (x: number, y: number, w: number, h: number) => void;
          drawImage: (img: unknown, ...rest: unknown[]) => void;
        };
      }).ctx;

      const origFill = ctx.fill;
      const origStroke = ctx.stroke;
      const origFillRect = ctx.fillRect;
      const origDrawImage = ctx.drawImage;

      const visibleEnemyImg = renderer.sprites.getUnit(FACTIONS.ardeal, 'ostas', 'idle', 0).image;
      const exploredEnemyImg = renderer.sprites.getUnit(FACTIONS.ardeal, 'calaras', 'idle', 0).image;
      const hiddenCasaImg = renderer.sprites.getBuilding('casa', FACTIONS.ardeal, 0).asset.image;
      let visibleEnemyDrawn = 0;
      let exploredEnemyDrawn = 0;
      let hiddenBuildingDrawn = 0;
      let treeDrawn = 0;

      ctx.fill = () => {
        if (ctx.fillStyle === '#141210') events.push('shroud:unexplored');
        else if (ctx.fillStyle === 'rgba(14, 12, 10, 0.52)') events.push('shroud:explored');
        origFill();
      };
      ctx.stroke = () => {
        strokeStyles.push(ctx.strokeStyle);
        origStroke();
      };
      ctx.fillRect = (x: number, y: number, w: number, h: number) => {
        fillRectStyles.push(ctx.fillStyle);
        origFillRect(x, y, w, h);
      };
      ctx.drawImage = (img: unknown, ...rest: unknown[]) => {
        if (img === visibleEnemyImg) {
          visibleEnemyDrawn++;
          events.push('draw:visibleEnemy');
        } else if (img === exploredEnemyImg) {
          exploredEnemyDrawn++;
        } else if (img === hiddenCasaImg) {
          hiddenBuildingDrawn++;
        } else if ((img as { width?: number }).width === 48) {
          treeDrawn++;
          events.push('draw:tree');
        }
        origDrawImage(img, ...rest);
      };

      // Queue hidden VFX (enemy arrow/cannonball/bullet/smoke/spark in fog) + player-owned arrow
      renderer.addArrow(50, 50, 54, 54, 1000, 'arrow');
      renderer.addArrow(50, 50, 54, 54, 1000, 'bullet');
      renderer.addArrow(50, 50, 54, 54, 1000, 'cannonball');
      renderer.addSmokePuff(52, 52, 1000);
      renderer.addSpark(52, 52, 1000);
      renderer.addArrow(21, 21, 52, 52, 1000, 'arrow', 'moldova');

      for (const rot of [0, 1, 2, 3] as const) {
        events.length = 0;
        fillRectStyles.length = 0;
        strokeStyles.length = 0;
        visibleEnemyDrawn = 0;
        exploredEnemyDrawn = 0;
        hiddenBuildingDrawn = 0;
        treeDrawn = 0;

        renderer.controls.setRotation(rot);
        renderer.controls.centerOnTile(32, 32, 0.45);
        renderer.render({
          world,
          player: 'moldova',
          fogViewer: 'moldova',
          alpha: 0,
          now: 1100,
          frame: rot + 1,
          selectedUnits: new Set(),
          selectedBuilding: null,
          placement: null,
        });

        // Bounded batched fills per shroud state (<= 8 batches in 64x64)
        const unexpCount = events.filter((e) => e === 'shroud:unexplored').length;
        const expCount = events.filter((e) => e === 'shroud:explored').length;
        expect(unexpCount).toBeGreaterThanOrEqual(1);
        expect(unexpCount).toBeLessThanOrEqual(8);
        expect(expCount).toBeGreaterThanOrEqual(1);
        expect(expCount).toBeLessThanOrEqual(8);
        // Shroud draws BEFORE visible units so edge units stay crisp
        expect(events.lastIndexOf('shroud:unexplored')).toBeLessThan(events.indexOf('draw:visibleEnemy'));
        expect(events.lastIndexOf('shroud:explored')).toBeLessThan(events.indexOf('draw:visibleEnemy'));

        expect(visibleEnemyDrawn).toBe(1);
        expect(exploredEnemyDrawn).toBe(0);
        expect(hiddenBuildingDrawn).toBe(0);
        // Only Visible (20, 20) and Explored (38, 20) trees draw; Unexplored (52, 52) is skipped.
        // Explored tree draws before shroud (to dim), while Visible tree draws after shroud (crisp).
        expect(treeDrawn).toBe(2);
        expect(events.indexOf('draw:tree')).toBeLessThan(events.indexOf('shroud:explored'));
        expect(events.lastIndexOf('draw:tree')).toBeGreaterThan(events.lastIndexOf('shroud:unexplored'));

        // Picking lists exclude hidden enemies and include visible enemy
        const lastUnits = (renderer as unknown as { lastUnits: Array<{ unit: { id: number } }> }).lastUnits;
        const lastBuildings = (renderer as unknown as { lastBuildings: Array<{ building: { id: number } }> }).lastBuildings;
        expect(lastUnits.some((u) => u.unit.id === visibleEnemy.id)).toBe(true);
        expect(lastUnits.some((u) => u.unit.id === exploredEnemy.id)).toBe(false);
        expect(lastBuildings.some((b) => b.building.id === hiddenBuilding.id)).toBe(false);

        // Hidden enemy building HP bar is NOT drawn, while visible enemy HP bar IS drawn
        expect(fillRectStyles.filter((s) => s === '#e05a4a')).toHaveLength(1);

        // Culled bullet/cannonball/smoke/spark styles are NOT emitted; player arrow IS emitted
        expect(strokeStyles.some((s) => s.toLowerCase() === '#fff5a8')).toBe(false);
        expect(strokeStyles.some((s) => s.startsWith('rgba(255, 132, 32'))).toBe(false);
        expect(strokeStyles.some((s) => s.toLowerCase() === '#f5e6b3')).toBe(true);
        expect(fillRectStyles).not.toContain('#ffffff');
      }

      renderer.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('renders neutral unexplored placement tiles without green/red obstacle leak', () => {
    const stubs = installDomStubs();
    try {
      const map = new GameMap(48, 48);
      map.tiles.fill(Terrain.Grass);
      const world = new World({ seed: 1, map });
      world.placeBuilding('curte', 'moldova', 4, 4, true);
      const renderer = makeRenderer(world);

      const ctx = (renderer as unknown as {
        ctx: { fill: () => void; fillStyle: string; stroke: () => void; strokeStyle: string };
      }).ctx;
      const fills: string[] = [];
      const strokes: string[] = [];
      const origFill = ctx.fill;
      const origStroke = ctx.stroke;
      ctx.fill = () => {
        fills.push(ctx.fillStyle);
        origFill();
      };
      ctx.stroke = () => {
        strokes.push(ctx.strokeStyle);
        origStroke();
      };

      renderer.controls.centerOnTile(36, 36, 1.0);
      renderer.render({
        world,
        player: 'moldova',
        fogViewer: 'moldova',
        alpha: 0,
        now: 1000,
        frame: 1,
        selectedUnits: new Set(),
        selectedBuilding: null,
        placement: {
          kind: 'casa',
          tx: 36,
          ty: 36,
          tiles: [{ tx: 36, ty: 36, ok: false, unexplored: true }],
        },
      });

      expect(fills).not.toContain('rgba(126, 224, 129, 0.38)');
      expect(fills).not.toContain('rgba(224, 90, 74, 0.42)');
      expect(strokes).not.toContain('#7ee081');
      expect(strokes).not.toContain('#e05a4a');
      renderer.destroy();
    } finally {
      stubs.cleanup();
    }
  });

  it('caches fogged Minimap pixels per fogVersion/viewer, hides fogged enemies, and pulses Faith countdown through fog', () => {
    const stubs = installDomStubs();
    try {
      // 1) Downsampled 432x312 map (displayScale = 0.5 -> 216x156)
      const world432 = new World({ seed: 1600, mapScale: 3, includeOltenia: true });
      const enemyChurch = world432.placeBuilding('biserica', 'ardeal', 20, 20, true);
      world432.faithCountdown.ardeal = 300;
      expect(world432.fogState('moldova', 20, 20)).toBe(0);

      const canvas = document.createElement('canvas');
      const minimap = new Minimap(canvas, world432, () => {});
      const ctx = (minimap as unknown as {
        ctx: {
          putImageData: (img: ImageData, x: number, y: number) => void;
          fillRect: (x: number, y: number, w: number, h: number) => void;
          fillStyle: string;
          arc: (x: number, y: number, r: number, a: number, b: number) => void;
          strokeStyle: string;
        };
      }).ctx;
      const baseData = (minimap as unknown as { base: ImageData }).base.data;

      let lastImg = null as ImageData | null;
      const rectColors: string[] = [];
      const arcColors: string[] = [];
      const origPut = ctx.putImageData;
      const origFillRect = ctx.fillRect;
      const origArc = ctx.arc;
      ctx.putImageData = (img: ImageData, x: number, y: number) => {
        lastImg = img;
        origPut(img, x, y);
      };
      ctx.fillRect = (x: number, y: number, w: number, h: number) => {
        rectColors.push(ctx.fillStyle);
        origFillRect(x, y, w, h);
      };
      ctx.arc = (x: number, y: number, r: number, a: number, b: number) => {
        arcColors.push(ctx.strokeStyle);
        origArc(x, y, r, a, b);
      };

      const getFoggedBaseSpy = vi.spyOn(minimap as unknown as { getFoggedBase: (v: string) => ImageData }, 'getFoggedBase');
      const fogVersionForSpy = vi.spyOn(world432, 'fogVersionFor');
      const quad = [{ tx: 100, ty: 80 }, { tx: 140, ty: 80 }, { tx: 140, ty: 110 }, { tx: 100, ty: 110 }];

      // 1st render for 'moldova': builds foggedBase once
      minimap.render({ quad }, 0, 'moldova');
      const firstImg = lastImg;
      expect(firstImg).not.toBeNull();
      expect(getFoggedBaseSpy).toHaveBeenCalledTimes(1);
      expect(fogVersionForSpy).toHaveBeenCalledWith('moldova');

      // Unexplored pixel [20, 18, 16] at (dx=10, dy=10)
      const oiUnexp = (10 * 216 + 10) * 4;
      expect([firstImg!.data[oiUnexp], firstImg!.data[oiUnexp + 1], firstImg!.data[oiUnexp + 2]]).toEqual([20, 18, 16]);

      // Visible pixel near Moldova court matches full base RGB
      const court = world432.courtOf('moldova')!;
      const dxVis = Math.floor(court.tx * 0.5);
      const dyVis = Math.floor(court.ty * 0.5);
      const oiVis = (dyVis * 216 + dxVis) * 4;
      expect([firstImg!.data[oiVis], firstImg!.data[oiVis + 1], firstImg!.data[oiVis + 2]]).toEqual([
        baseData[oiVis],
        baseData[oiVis + 1],
        baseData[oiVis + 2],
      ]);

      // Hidden Ardeal buildings/units must not draw faction fillRects, while Faith countdown arc MUST draw!
      const ardealColor = `#${FACTIONS.ardeal.color.toString(16).padStart(6, '0')}`;
      expect(rectColors).not.toContain(ardealColor);
      expect(arcColors).toContain('#fff176');

      // 2nd render at identical fogVersion: reuses cached foggedBase without allocating or rebuilding
      lastImg = null;
      minimap.render({ quad }, 1, 'moldova');
      expect(lastImg).toBe(firstImg);

      // Enemy movement does NOT invalidate 'moldova' minimap cache
      const ardealUnit = world432.units.find((u) => u.faction === 'ardeal')!;
      const ax = Math.floor(ardealUnit.x / 256);
      const ay = Math.floor(ardealUnit.y / 256);
      world432.issue({ type: 'move', faction: 'ardeal', unitIds: [ardealUnit.id], tx: ax + 4, ty: ay + 3 });
      for (let i = 0; i < 10; i++) world432.step();
      lastImg = null;
      minimap.render({ quad }, 1, 'moldova');
      expect(lastImg).toBe(firstImg);

      // Switching viewer invalidates cache and reveals Ardeal's church/units
      rectColors.length = 0;
      minimap.render({ quad }, 0, 'ardeal');
      expect(rectColors).toContain(ardealColor);

      expect(enemyChurch.done).toBe(true);
      minimap.destroy();

      // 2) Full-scale 64x64 map (displayScale = 1): verify Explored floor(rgb * 0.48) dimming
      const map64 = new GameMap(64, 64);
      map64.tiles.fill(Terrain.Grass);
      const world64 = new World({ seed: 1, map: map64 });
      world64.placeBuilding('curte', 'moldova', 4, 4, true);
      const expScout = world64.spawnUnit('moldova', 40, 40, 'taran');
      expect(world64.fogState('moldova', 40, 40)).toBe(2);
      expScout.hp = 0;
      world64.step();
      expect(world64.fogState('moldova', 40, 40)).toBe(1);

      const canvas64 = document.createElement('canvas');
      const minimap64 = new Minimap(canvas64, world64, () => {});
      const ctx64 = (minimap64 as unknown as {
        ctx: { putImageData: (img: ImageData, x: number, y: number) => void };
      }).ctx;
      const base64 = (minimap64 as unknown as { base: ImageData }).base.data;
      let img64 = null as ImageData | null;
      const origPut64 = ctx64.putImageData;
      ctx64.putImageData = (img: ImageData, x: number, y: number) => {
        img64 = img;
        origPut64(img, x, y);
      };
      minimap64.render({ x: 0, y: 0, width: 64, height: 64 }, 0, 'moldova');
      const oiExp = (40 * 64 + 40) * 4;
      expect([img64!.data[oiExp], img64!.data[oiExp + 1], img64!.data[oiExp + 2]]).toEqual([
        Math.floor(base64[oiExp]! * 0.48),
        Math.floor(base64[oiExp + 1]! * 0.48),
        Math.floor(base64[oiExp + 2]! * 0.48),
      ]);

      // Mutating terrain + refreshBase() invalidates foggedBase even when fogVersion is unchanged
      map64.tiles[map64.index(5, 5)] = Terrain.Water;
      minimap64.refreshBase();
      minimap64.render({ x: 0, y: 0, width: 64, height: 64 }, 0, 'moldova');
      const oiWater = (5 * 64 + 5) * 4;
      expect([img64!.data[oiWater], img64!.data[oiWater + 1], img64!.data[oiWater + 2]]).toEqual([47, 111, 176]);
      minimap64.destroy();
    } finally {
      stubs.cleanup();
    }
  });
});

describe('mina and uzina isometric sprites & active VFX (#4c)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('evolves mina look in Era 4 (Centru de Fier Vechi), keeps uzina single-tier, and draws procedural sprites', () => {
    expect(buildingLookForEra('mina', 0)).toBe(0);
    expect(buildingLookForEra('mina', 1)).toBe(0);
    expect(buildingLookForEra('mina', 2)).toBe(0);
    expect(buildingLookForEra('mina', 3)).toBe(0);
    expect(buildingLookForEra('mina', 4)).toBe(1);

    expect(buildingLookForEra('uzina', 2)).toBe(0);
    expect(buildingLookForEra('uzina', 4)).toBe(0);

    expect(thumbnailCacheKey('mina', 'moldova', 1)).not.toBe(thumbnailCacheKey('mina', 'moldova', 4));

    const stub = installCanvasDocumentStub();
    try {
      const minaOld = buildProceduralBuildingSprite('mina', FACTIONS.moldova, 0);
      const minaScrap = buildProceduralBuildingSprite('mina', FACTIONS.moldova, 1);
      const uzina = buildProceduralBuildingSprite('uzina', FACTIONS.moldova, 0);

      const oldOps = stub.opsByCanvas.get(minaOld.image as object) ?? [];
      const scrapOps = stub.opsByCanvas.get(minaScrap.image as object) ?? [];
      const uzinaOps = stub.opsByCanvas.get(uzina.image as object) ?? [];

      expect(oldOps.length).toBeGreaterThan(8);
      expect(scrapOps.length).toBeGreaterThan(8);
      expect(uzinaOps.length).toBeGreaterThan(8);
      expect(oldOps.join('|')).not.toBe(scrapOps.join('|'));

      expect(getBuildingThumbnailUrl('mina', FACTIONS.moldova, 1)).toContain('data:image/png');
      expect(getBuildingThumbnailUrl('mina', FACTIONS.moldova, 4)).toContain('data:image/png');
      expect(getBuildingThumbnailUrl('uzina', FACTIONS.moldova, 2)).toContain('data:image/png');
    } finally {
      stub.cleanup();
    }
  });

  it('renders uzina furnace glow + rising smoke puff when smelting and mina ore glint unless panaCurent is active', () => {
    const stub = installDomStubs();
    try {
      const map = new GameMap(24, 24);
      map.tiles.fill(Terrain.Grass);
      const world = new World({ seed: 1, map });
      world.era.moldova = 2;
      world.placeBuilding('curte', 'moldova', 2, 2, true);
      const mina = world.placeBuilding('mina', 'moldova', 6, 4, true);
      const uzina = world.placeBuilding('uzina', 'moldova', 9, 4, true);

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

      const fillRectCalls: Array<{ style: string; w: number; h: number }> = [];
      const arcCalls: Array<{ style: string; r: number }> = [];
      const ctx = (renderer as unknown as {
        ctx: {
          fillStyle: string;
          fillRect: (x: number, y: number, w: number, h: number) => void;
          arc: (x: number, y: number, r: number, ...rest: unknown[]) => void;
        };
      }).ctx;
      const origFillRect = ctx.fillRect;
      const origArc = ctx.arc;
      ctx.fillRect = (x: number, y: number, w: number, h: number) => {
        fillRectCalls.push({ style: String(ctx.fillStyle), w, h });
        origFillRect(x, y, w, h);
      };
      ctx.arc = (x: number, y: number, r: number, ...rest: unknown[]) => {
        arcCalls.push({ style: String(ctx.fillStyle), r });
        origArc(x, y, r, ...rest);
      };

      renderer.controls.centerOnTile(8, 5, 1.0);
      const baseFrame = {
        world,
        player: 'moldova' as const,
        alpha: 0,
        now: 1000,
        frame: 15,
        selectedUnits: new Set<number>(),
        selectedBuilding: null,
        placement: null,
      };

      // Active smelting uzina + powered mina -> orange glow + smoke arc + white glint
      uzina.distillLeft = 40;
      world.debuffs.moldova.panaCurent = 0;
      fillRectCalls.length = 0;
      arcCalls.length = 0;
      renderer.render(baseFrame);

      expect(fillRectCalls.some((c) => c.style.startsWith('rgba(255, 148, 48'))).toBe(true);
      expect(arcCalls.some((c) => c.style.startsWith('rgba(242, 242, 242') && c.r >= 3)).toBe(true);
      expect(fillRectCalls.some((c) => c.style === 'rgba(255, 255, 255, 0.9)' && c.w === 3 && c.h === 2)).toBe(true);

      // Idle uzina + mina during panaCurent -> neither uzina VFX nor mina glint
      uzina.distillLeft = 0;
      world.debuffs.moldova.panaCurent = 100;
      fillRectCalls.length = 0;
      arcCalls.length = 0;
      renderer.render({ ...baseFrame, frame: 16 });

      expect(fillRectCalls.some((c) => c.style.startsWith('rgba(255, 148, 48'))).toBe(false);
      expect(arcCalls.some((c) => c.style.startsWith('rgba(242, 242, 242'))).toBe(false);
      expect(fillRectCalls.some((c) => c.style === 'rgba(255, 255, 255, 0.9)' && c.w === 3 && c.h === 2)).toBe(false);
      expect(mina.done).toBe(true);

      renderer.destroy();
    } finally {
      stub.cleanup();
    }
  });
});
