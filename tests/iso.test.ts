import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipForLine, SoundEngine } from '../src/audio/sound';
import { FACTIONS } from '../src/data/factions';
import {
  computeElevationField,
  isoToTile,
  LEGACY_SAVE_TILE_PX,
  tileToIso,
} from '../src/render/elevation';
import { buildingLookForEra, getBuildingThumbnailUrl, thumbnailCacheKey, type SpriteAsset } from '../src/render/isoSprites';
import { SpriteRegistry } from '../src/render/spriteRegistry';
import { generateRomania, Terrain } from '../src/sim/map';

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
