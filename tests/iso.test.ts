import { describe, expect, it } from 'vitest';
import { FACTIONS } from '../src/data/factions';
import {
  computeElevationField,
  isoToTile,
  LEGACY_SAVE_TILE_PX,
  tileToIso,
} from '../src/render/elevation';
import { buildingLookForEra, type SpriteAsset } from '../src/render/isoSprites';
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
