import type { BuildingKind } from '../data/buildings';
import type { FactionDef, UnitKind } from '../data/factions';
import { unitEraTier } from '../data/military';
import {
  buildingLookForEra,
  buildProceduralBuildingSprite,
  buildProceduralTreeVariants,
  buildProceduralUnitSprite,
  type SpriteAsset,
} from './isoSprites';

export type UnitAnimState = 'idle' | 'walk' | 'work';

/**
 * Optional manifest entry in `public/art/manifest.json` so hand-drawn PNG sprites
 * can replace procedural sprites one asset at a time without modifying renderer code.
 *
 * Key conventions:
 * - Buildings: `building/<kind>/<look>` (neutral art; optional `bannerAnchor` composites faction flag)
 *              or `building/<kind>/<faction>/<look>` (faction-specific art)
 * - Units:     `unit/<kind>/tier<eraTier>/<faction>/<state>`, `unit/<kind>/tier<eraTier>/<state>`,
 *              `unit/<kind>/<faction>/<state>`, or `unit/<kind>/<state>`
 * - Trees:     `prop/tree/<variant>`
 */
export interface ArtManifestEntry {
  readonly src: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly bannerAnchor?: { readonly x: number; readonly y: number };
}

export type ArtManifest = Readonly<Record<string, ArtManifestEntry>>;

const STATE_TO_FRAME: Readonly<Record<UnitAnimState, 0 | 1 | 2>> = {
  idle: 0,
  walk: 1,
  work: 2,
};

/**
 * Unified sprite lookup with transparent hand-drawn override support and
 * lazy procedural fallback.
 */
export class SpriteRegistry {
  private readonly overrides = new Map<string, SpriteAsset>();
  private readonly buildingCache = new Map<string, SpriteAsset>();
  private readonly unitCache = new Map<string, SpriteAsset>();
  private treeVariants: SpriteAsset[] | null = null;

  /** Register a preloaded sprite override (useful for hand-drawn art packs & tests). */
  registerOverride(key: string, asset: SpriteAsset): void {
    this.overrides.set(key, asset);
  }

  hasOverride(key: string): boolean {
    return this.overrides.has(key);
  }

  /**
   * Optional non-blocking loader for `public/art/manifest.json`.
   * Silently no-ops if no hand-drawn art manifest is present yet.
   */
  async loadManifest(url = './art/manifest.json'): Promise<number> {
    if (typeof fetch !== 'function' || typeof Image === 'undefined') return 0;
    try {
      const res = await fetch(url);
      if (!res.ok) return 0;
      const manifest = (await res.json()) as ArtManifest;
      const entries = Object.entries(manifest);
      let loaded = 0;
      await Promise.all(
        entries.map(
          ([key, entry]) =>
            new Promise<void>((resolve) => {
              const img = new Image();
              img.onload = () => {
                this.overrides.set(key, {
                  image: img,
                  width: img.naturalWidth || img.width,
                  height: img.naturalHeight || img.height,
                  anchorX: entry.anchorX,
                  anchorY: entry.anchorY,
                  bannerAnchor: entry.bannerAnchor,
                });
                loaded++;
                resolve();
              };
              img.onerror = () => resolve();
              img.src = entry.src;
            }),
        ),
      );
      return loaded;
    } catch {
      return 0;
    }
  }

  getBuilding(kind: BuildingKind, faction: FactionDef, era: number): { asset: SpriteAsset; needsBannerOverlay: boolean } {
    const look = buildingLookForEra(kind, era);
    const factionKey = `building/${kind}/${faction.id}/${look}`;
    const factionOverride = this.overrides.get(factionKey);
    if (factionOverride) return { asset: factionOverride, needsBannerOverlay: false };

    const neutralKey = `building/${kind}/${look}`;
    const neutralOverride = this.overrides.get(neutralKey);
    if (neutralOverride) {
      return { asset: neutralOverride, needsBannerOverlay: Boolean(neutralOverride.bannerAnchor) };
    }

    const cacheKey = `${kind}-${faction.id}-${look}`;
    let cached = this.buildingCache.get(cacheKey);
    if (!cached) {
      cached = buildProceduralBuildingSprite(kind, faction, look);
      this.buildingCache.set(cacheKey, cached);
    }
    return { asset: cached, needsBannerOverlay: false };
  }

  getUnit(faction: FactionDef, kind: UnitKind, state: UnitAnimState, era = 0): SpriteAsset {
    const rawTier = unitEraTier(kind, era);
    // Keep otomani cavalry (Sipahiu) medieval even in Era 4 raids/scenarios.
    const eraTier: 0 | 1 | 2 = faction.id === 'otomani' && kind === 'calaras' && rawTier > 1 ? 1 : rawTier;
    const tierFactionOverride = this.overrides.get(`unit/${kind}/tier${eraTier}/${faction.id}/${state}`);
    if (tierFactionOverride) return tierFactionOverride;
    const tierNeutralOverride = this.overrides.get(`unit/${kind}/tier${eraTier}/${state}`);
    if (tierNeutralOverride) return tierNeutralOverride;
    const factionOverride = this.overrides.get(`unit/${kind}/${faction.id}/${state}`);
    if (factionOverride) return factionOverride;
    const neutralOverride = this.overrides.get(`unit/${kind}/${state}`);
    if (neutralOverride) return neutralOverride;

    const frame = STATE_TO_FRAME[state];
    const cacheKey = `${kind}-${faction.id}-${eraTier}-${frame}`;
    let cached = this.unitCache.get(cacheKey);
    if (!cached) {
      cached = buildProceduralUnitSprite(faction, kind, frame, eraTier);
      this.unitCache.set(cacheKey, cached);
    }
    return cached;
  }

  getTreeCluster(variant: number): SpriteAsset {
    const idx = Math.abs(variant) % 4;
    const override = this.overrides.get(`prop/tree/${idx}`);
    if (override) return override;
    if (!this.treeVariants) this.treeVariants = buildProceduralTreeVariants();
    return this.treeVariants[idx]!;
  }
}
