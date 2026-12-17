# `#4c` Metal Industry (`Fier`, `Mină de fier`, `Tablă`, `Uzină`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a deterministic two-stage metal economy (`Fier` via `Mină de fier` / Era 4 `Centru de Fier Vechi`, and `Tablă` via `Uzină`) for mid/late-game units, vehicles, buildings, and tech across simulation, `SkirmishAi`, Campaign, HUD/Radial UI, and isometric rendering.

**Architecture:** Follow the existing zero-micro `Gater`/`Cazan` auto-production pattern in `World` (`src/sim/world.ts`) with era-aware pure cost helpers in `src/data/military.ts`, optional building metal costs in `src/data/buildings.ts`, exact unit/research queue refund tracking, zero new `Command` types in `LockstepSink`, mountain-preferring AI placement, progressive `#hud-stock`, and procedural isometric sprites in `src/render/isoSprites.ts`.

**Tech Stack:** TypeScript, Vite 8, Vitest, Canvas2D Isometric Renderer (`IsoRenderer.ts` / `isoSprites.ts`), Playwright.

**Spec:** [2026-12-17-metal-industry-design.md](../specs/2026-12-17-metal-industry-design.md) · **ADR:** [0001-metal-industry-auto-vs-staffed.md](../../adr/0001-metal-industry-auto-vs-staffed.md)

## Global Constraints
- `src/data/`, `src/sim/`, and `src/ai/` MUST stay 100% headless and deterministic: no DOM/Canvas imports, no `Math.random()` / `Date.now()` / `performance.now()`, integer arithmetic only (`Math.floor` / `Math.ceil`).
- Zero new `Command` types in `World` or `LockstepSink`.
- `Ostaș`, `Țăran`, `Stegar`, `Iscoadă`, `Preot`, `Șmecher`, `mina`, and `uzina` MUST NEVER cost `fier` or `tabla` (anti-soft-lock).
- `Uzină` auto-smelting stops starting batches once `stock.tabla >= MAX_TABLA` (`40`) and pauses during `debuffs[faction].panaCurent > 0` (alongside `mina`, `gater`, `cazan`).
- Skirmish baseline starting stock stays `{ lemn: 50, prune: 30, palinca: 0, credinta: 0, fier: 0, tabla: 0 }`.
- Pre-`#4c` `WorldSnapshot` saves missing `fier`, `tabla`, `queueFier`, or `queueTabla` restore cleanly to `0` / `undefined`; `World.checksum()` includes all new stateful fields.
- Windows PowerShell commands use `npm.cmd` / `npx.cmd`; NEVER stage `public/voices/core/`.

## Review Focus
1. **In-progress research refund leak:** Cancelling in-progress `potcoave_foc`, `fara_autorizatie`, or `cincinal` (`applyCancelQueue`) must refund `cost.fier` (and `cost.tabla`) alongside `lemn`/`prune`/`credinta`. *(Pinned in Task 1)*
2. **Cross-era unit cancel refund drift:** Queueing `arcas` (Era 1 `0F` → cancel Era 2 `4F`), `berbec` (Era 2 `8F/0T` → cancel Era 3 `0F/2T`), or `calaras` (Era 3 `0T` → cancel Era 4 `3T/5T`) must refund exact `queueFier`/`queueTabla` paid at enqueue time, never minting resources. *(Pinned in Task 1)*
3. **`MAX_TABLA = 40` wood protection:** `Uzină` finishing a batch from `39 → 40` increments to `40`, emits `{ type: 'smelted' }`, and refuses to consume `3 fier + 2 lemn` on subsequent ticks while `stock.tabla >= 40`. *(Pinned in Task 1)*
4. **Legacy snapshot compatibility & checksum coverage:** `World.fromSnapshot` with `fier: undefined` / `tabla: undefined` / missing `queueFier` / `queueTabla` yields valid `0` integers, and `World.checksum()` diverges when `fier`, `tabla`, `queueFier`, or `queueTabla` changes. *(Pinned in Task 1)*
5. **Real-map Campaign `M6`/`M7` placement validity:** Prebuilt `mina` / `uzina` offsets in `m6_unire` and `m7_prezent` land on valid passable tiles without overlapping existing buildings on `generateRomania(seed, mapScale)`. *(Pinned in Task 2)*

---

### Task 1: Metal Data, Resources & Deterministic `World` Engine

**Files:**
- Modify: `src/data/buildings.ts` (`BuildingKind`, `BuildingDef`, `BUILDINGS`, `BUILD_MENU`, `TechId`, `TechDef`, `TECHS`)
- Modify: `src/data/eras.ts` (`ERAS[2].announcement`)
- Modify: `src/data/military.ts` (`eraBuildingName`, `militaryBuildingName`, `unitMetalBaseCost`)
- Modify: `src/sim/fog.ts` (`buildingSightRadius`)
- Modify: `src/sim/world.ts` (`Stock`, `Building`, `BuildingSnapshot`, `SimEvent`, `MINA_TICKS`, `MINA_MOUNTAIN_TICKS`, `UZINA_TICKS`, `SMELT_FIER`, `SMELT_LEMN`, `MAX_TABLA`, `World` cost/refund/production/stegar/snapshot/checksum methods)
- Create: `tests/metal.test.ts`

**Interfaces:**
- Produces in `src/data/buildings.ts`:
  - `BuildingKind` includes `'mina' | 'uzina'`; `BuildingDef` adds `readonly costFier?: number; readonly costTabla?: number;`
  - `TechId` includes `'cincinal'`; `TechDef` adds `readonly costFier?: number; readonly costTabla?: number;`
- Produces in `src/data/military.ts`:
  - `eraBuildingName(kind: BuildingKind, era: number): string | undefined` (`grajd` Era `>= 4` → `'Service Auto'`; `mina` Era `>= 4` → `'Centru de Fier Vechi'`)
  - `militaryBuildingName(kind: BuildingKind, era: number): string | undefined` (delegates to `eraBuildingName`)
  - `unitMetalBaseCost(faction: FactionId, kind: UnitKind, era: number): { readonly fier: number; readonly tabla: number }`
- Produces in `src/sim/world.ts`:
  - `Stock` with `fier: number; tabla: number`
  - `export const MINA_TICKS = 24; MINA_MOUNTAIN_TICKS = 16; UZINA_TICKS = 80; SMELT_FIER = 3; SMELT_LEMN = 2; MAX_TABLA = 40;`
  - `SimEvent` includes `{ readonly type: 'smelted'; readonly buildingId: number }`
  - `World.isFootprintNearMountain(tx: number, ty: number, size: number): boolean`
  - `World.isBuildingNearMountain(building: Building): boolean`
  - `World.buildingFierCost(faction: FactionId, kind: BuildingKind): number`
  - `World.buildingTablaCost(faction: FactionId, kind: BuildingKind): number`
  - `World.unitCost(faction: FactionId, kind: UnitKind): { prune: number; lemn: number; credinta: number; fier: number; tabla: number }`
  - `World.researchCost(faction: FactionId, techId: TechId): { lemn: number; prune: number; credinta: number; fier: number; tabla: number }`

- [ ] **Step 1: Write failing deterministic tests in `tests/metal.test.ts`**

Create `tests/metal.test.ts` testing:
1. Initial skirmish stock is `{ lemn: 50, prune: 30, palinca: 0, credinta: 0, fier: 0, tabla: 0 }` and `mina`/`uzina` sight radii (`6` done, `4` blueprint) + `BUILDINGS.mina` (`era: 1`, `costLemn: 65`), `BUILDINGS.uzina` (`era: 2`, `costLemn: 95`), `BUILDINGS.bloc.costTabla === 2`, `BUILDINGS.mall.costTabla === 4`, `BUILD_MENU` contains `'mina'`, `'uzina'` under `'economie'`.
2. `mina` auto-extraction: extracts `1 fier` every `MINA_TICKS` (`24`) on grass and every `MINA_MOUNTAIN_TICKS` (`16`, `+50%` faster) adjacent to `Terrain.Mountain`, stacks with monument `gaterCazanSpeedBonusPercent`, and pauses when `debuffs[f].panaCurent > 0`.
3. `uzina` smelting & `MAX_TABLA` cap: consumes `SMELT_FIER` (`3`) + `SMELT_LEMN` (`2`) to produce `1 tabla` every `UZINA_TICKS` (`80`), accelerated to `59` (`Math.floor(80 * 100 / 135)`) with `cincinal`, emits `{ type: 'smelted' }`, pauses under `panaCurent`, and **never drains `lemn`/`fier` once `stock.tabla >= 40`** (test `39 → 40` batch finishes cleanly then stalls).
4. Era-aware unit, building & tech costs + exact scaling:
   - `ostas`, `taran`, `stegar`, `iscoada`, `preot`, `smecher`, `mina`, `uzina` cost `0 fier, 0 tabla` in every era.
   - `arcas` (`0F` Era 1 → `4F` Era 2 → `2F` Era 3 → `6F` Era 4); `calaras` (`0T` Era 3 → `5T` Era 4, `tara` Era 4 = `3T`); `berbec` (`8F/0T` Era 1–2 → `0F/2T` Era 3 → `0F/6T` Era 4); `tun` (`3T` Era 2 → `2T` Era 3 → `5T` Era 4); `bloc` (`1T` Era 3 → `3T` Era 4); `mall` (`6T` Era 4); `potcoave_foc` (`6F`), `fara_autorizatie` (`10F`), `cincinal` (`10F`, unscaled by Era `costPercent`, Monument discount applies).
5. Cancel refunds: in-progress `cincinal`/`potcoave_foc` research cancel refunds exact `fier` (Review Focus #1); cross-era queued unit cancel (`berbec` Era 2→3, `arcas` Era 1→2, `calaras` Era 3→4) refunds exact `queueFier`/`queueTabla` paid at enqueue (Review Focus #2).
6. Stegar `'metal'` quirk: still triggers inside `hit()` for friendly/hostile siege, and also fires passively with `STEGAR_METAL_COOLDOWN` (`180`) when a `stegar` is within `STEGAR_METAL_RADIUS_SUB` (`8` tiles) of an enemy finished `uzina`.
7. Snapshot, legacy compatibility & checksum parity (Review Focus #4): stripped pre-`#4c` snapshot (`fier: undefined`, `tabla: undefined`, no `queueFier`/`queueTabla`) restores cleanly (`0`), live snapshot preserves `fier`/`tabla`/`queueFier`/`queueTabla`, and `world.checksum()` changes when `fier`, `tabla`, `queueFier`, or `queueTabla` is mutated.

- [ ] **Step 2: Run the new test file to confirm it fails**

Run: `npx.cmd vitest run tests/metal.test.ts`
Expected: FAIL (missing symbols/properties `MINA_TICKS`, `MAX_TABLA`, `eraBuildingName`, `'mina'`, `'uzina'`, `fier`, `tabla`).

- [ ] **Step 3: Implement data definitions in `src/data/buildings.ts`, `src/data/eras.ts`, `src/data/military.ts`, and `src/sim/fog.ts`**

- `src/data/buildings.ts`:
  - Add `'mina' | 'uzina'` to `BuildingKind`, optional `costFier?: number; costTabla?: number;` to `BuildingDef` & `TechDef`, `'cincinal'` to `TechId`.
  - Add `BUILDINGS.mina` (`era: 1`, `size: 2`, `costLemn: 65`, `buildTicks: 100`, `hp: 400`, `blocks: true`, `category: 'economie'`), `BUILDINGS.uzina` (`era: 2`, `size: 2`, `costLemn: 95`, `buildTicks: 130`, `hp: 520`, `blocks: true`, `category: 'economie'`), `costTabla: 2` on `bloc`, `costTabla: 4` on `mall`.
  - Add `'mina'` (after `'cazan'`) and `'uzina'` (after `'gater'`) to `BUILD_MENU`.
  - Update `TECHS.potcoave_foc.costFier = 6`, `TECHS.fara_autorizatie.costFier = 10`, `TECHS.pana_curent.description = 'Oprește gaterul, cazanul, mina și uzina rivalului timp de 30s.'`, and add `TECHS.cincinal` (`era: 3`, `building: 'uzina'`, `costLemn: 45`, `costPrune: 30`, `costFier: 10`, `researchTicks: 90`).
- `src/data/eras.ts`: update `ERAS[2].announcement` to `'România Mare: s-o făcut industrie. Gaterul taie lemne, iar Uzina bate tablă!'`.
- `src/data/military.ts`: implement `eraBuildingName(kind, era)` (`grajd` Era `>= 4` → `'Service Auto'`, `mina` Era `>= 4` → `'Centru de Fier Vechi'`), make `militaryBuildingName` delegate to it, and add `unitMetalBaseCost(faction, kind, era)`.
- `src/sim/fog.ts`: add `'mina'` and `'uzina'` cases returning `6` in `buildingSightRadius`.

- [ ] **Step 4: Implement `Stock`, `Building`, cost/refund, `mina`/`uzina`, `stegar` proximity, snapshot & checksum in `src/sim/world.ts`**

- Export `MINA_TICKS = 24`, `MINA_MOUNTAIN_TICKS = 16`, `UZINA_TICKS = 80`, `SMELT_FIER = 3`, `SMELT_LEMN = 2`, `MAX_TABLA = 40`.
- Extend `Stock` (`fier: number; tabla: number;`), `Building` & `BuildingSnapshot` (`queueFier?: number[]; queueTabla?: number[];`), `SimEvent` (`{ readonly type: 'smelted'; readonly buildingId: number }`).
- Implement `isFootprintNearMountain`, `isBuildingNearMountain`, `buildingFierCost`, `buildingTablaCost`, updated `canAfford`, `applyBuild`, `applyBuildLine`, `unitCost`, `canTrain`, `applyTrain`, `researchCost`, `canResearch`, `applyResearch`, `applyCancelQueue`.
- Update `stepBuilding` for `'mina'` (`sawLeft`, mountain speed, `gaterCazanSpeedBonusPercent`, `panaCurent`) and `'uzina'` (`distillLeft`, `cincinal` `+35%`, `gaterCazanSpeedBonusPercent`, `MAX_TABLA`, `panaCurent`, `{ type: 'smelted' }`), plus enemy finished `uzina` proximity check inside `stegar` unit stepping (`u.quirkTick === 0`).
- Update `setFactionStock` (preserve existing/default `fier`/`tabla`), `toSnapshot` / `fromSnapshot` (`fier ?? 0`, `tabla ?? 0`, `queueFier`, `queueTabla`), and `checksum()` (`s.fier`, `s.tabla`, `b.queueFier`, `b.queueTabla`).
- Ensure any existing tests importing `Stock` or asserting exact `BUILD_MENU` / `TECH_IDS` lengths stay green.

- [ ] **Step 5: Run tests & commit**

Run: `npx.cmd vitest run tests/metal.test.ts tests/sim.test.ts tests/net.test.ts`
Expected: PASS (all assertions green).
```powershell
git add src/data/buildings.ts src/data/eras.ts src/data/military.ts src/sim/fog.ts src/sim/world.ts tests/metal.test.ts
git commit -m "feat(sim,data): add fier and tabla resources, mina, uzina, and era-aware metal costs"
```

---

### Task 2: `SkirmishAi` Industrial Strategy & Campaign `M6`/`M7` Compatibility

**Files:**
- Modify: `src/ai/skirmish.ts` (`manageEconomy`, `maybeResearchMilitary`, `trainArmy`)
- Modify: `src/data/campaign.ts` (`CampaignMissionDef.stock`, `CampaignRivalDef.stock`, `m6_unire`, `m7_prezent`)
- Modify: `src/sim/campaign.ts` (`setup` stock application)
- Modify: `tests/metal.test.ts`, `tests/campaign.test.ts`

**Interfaces:**
- Consumes: `BUILDINGS.mina`, `BUILDINGS.uzina`, `TECHS.cincinal`, `World.isFootprintNearMountain`, `World.unitCost`, `World.researchCost`, `World.buildingFierCost`, `World.buildingTablaCost`, `World.canAfford`, `World.canTrain`.
- Produces: Optional `fier?: number; tabla?: number;` on campaign `stock` records (`src/data/campaign.ts`), mountain-preferring `mina` + `uzina` + `cincinal` logic in `SkirmishAi` (`src/ai/skirmish.ts`).

- [ ] **Step 1: Write failing AI & Campaign tests**

Add to `tests/metal.test.ts` and `tests/campaign.test.ts`:
1. `SkirmishAi` in Era 1+ prefers a `world.isFootprintNearMountain(tx, ty, 2)` tile (searching radius `18`) when placing `mina` if a mountain is reachable, falls back to standard court-adjacent `radius 14` otherwise, builds `uzina` in Era 2+ once `mina` exists, researches `cincinal` at finished `uzina` in Era 3+, and continues training `ostas` when `fier === 0` / `tabla === 0`.
2. **Review Focus #5:** Running `CampaignRunner.setup()` across all 7 missions (`m1_dobrogea`..`m7_prezent`) on `generateRomania(mission.seed, mission.mapScale)` seeds `m6_unire` (`fier: 20, tabla: 6` + valid prebuilt `mina`) and `m7_prezent` (`fier: 25, tabla: 12` + valid prebuilt `mina` & `uzina`), rivals receive starting metal (`m6`: `12F/4T`, `m7`: `15F/8T` + `mina`), and zero prebuilt footprints overlap or land on impassable tiles.

- [ ] **Step 2: Run tests to confirm failure**

Run: `npx.cmd vitest run tests/metal.test.ts tests/campaign.test.ts`
Expected: FAIL on missing AI `mina`/`uzina`/`cincinal` behavior and missing `M6`/`M7` starting metal & prebuilts.

- [ ] **Step 3: Update `src/ai/skirmish.ts`**

- In `manageEconomy`: add Era 1+ `mina` (`count('mina') === 0`) and Era 2+ `uzina` (`count('uzina') === 0 && count('mina') > 0`) to build priority alongside `gater`.
- When `kindNext === 'mina'`, search `nearestTile(world.map, court.tx + 1, court.ty + 1, (i, x, y) => acceptSite(i, x, y) && world.isFootprintNearMountain(x, y, size), 18)` before falling back to `acceptSite` within radius `14`.
- Ensure affordability checks in `manageEconomy`, `maybeResearchMilitary` (including `cincinal`), and `trainArmy` account for `fier` and `tabla` via `world.canAfford` / `world.canResearch` / `world.canTrain`.

- [ ] **Step 4: Update `src/data/campaign.ts` and `src/sim/campaign.ts`**

- Extend `CampaignMissionDef.stock` and `CampaignRivalDef.stock` types with optional `fier?: number; tabla?: number;`.
- Pass `fier` and `tabla` into `world.setFactionStock(...)` in `CampaignRunner.setup()` (`src/sim/campaign.ts`).
- Update `m6_unire` (player `fier: 20, tabla: 6` + `mina`; rivals `fier: 12, tabla: 4`) and `m7_prezent` (player `fier: 25, tabla: 12` + `mina` + `uzina`; rivals `fier: 15, tabla: 8` + `mina`), verifying offsets against the real map terrain!

- [ ] **Step 5: Run tests & commit**

Run: `npx.cmd vitest run tests/metal.test.ts tests/campaign.test.ts tests/sim.test.ts`
Expected: PASS.
```powershell
git add src/ai/skirmish.ts src/data/campaign.ts src/sim/campaign.ts tests/metal.test.ts tests/campaign.test.ts
git commit -m "feat(ai,campaign): teach SkirmishAi metal industry and balance M6-M7 campaign stocks"
```

---

### Task 3: Isometric Sprites, Animated VFX, Progressive HUD, Radial Menu & *Cronica* Humor

**Files:**
- Modify: `src/render/isoSprites.ts` (`buildingLookForEra`, `drawBuildingSprite`, `drawMinaSprite`, `drawUzinaSprite`)
- Modify: `src/render/IsoRenderer.ts` (`uzina` smokestack/glow VFX, `mina` ore glint VFX)
- Modify: `src/render/GameSession.ts` (`buildingName`, `placingName`, progressive `#hud-stock`, preserved localized unit/research/radial cost tokens + metal suffixes, `mina` placement hint, `mina`/`uzina` selection details, Fog-aware first-`Uzină` *Cronica* beat + Era 4 `Centru de Fier Vechi` toast + `cincinal` toast)
- Modify: `src/ui/hud.css` (`.radial-cost` width / `#hud-stock` responsive fit)
- Modify: `tests/iso.test.ts`, `tests/radial.test.ts`

**Interfaces:**
- Consumes: `eraBuildingName`, `MAX_TABLA`, `World.isFootprintNearMountain`, `World.isBuildingNearMountain`, `World.buildingFierCost`, `World.buildingTablaCost`, `World.unitCost`, `World.researchCost`, `{ type: 'smelted' }` event.
- Produces: Complete sprite rendering + HUD/radial/chronicle integration for `mina` & `uzina`.

- [ ] **Step 1: Write failing render & radial tests in `tests/iso.test.ts` and `tests/radial.test.ts`**

1. `tests/iso.test.ts`: assert `buildingLookForEra('mina', 1..3) === 0` and `buildingLookForEra('mina', 4) === 1`, and verify `buildProceduralBuildingSprite` executes cleanly (returning non-empty `width`/`height` `SpriteAsset`) for `'mina'` (`look = 0` and `look = 1`) and `'uzina'`.
2. `tests/radial.test.ts`: assert `'mina'` and `'uzina'` resolve under `'economie'` in `getBuildingsByCategory`, and verify `eraBuildingName('mina', 4) === 'Centru de Fier Vechi'` (vs `undefined` at Era 1–3).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx.cmd vitest run tests/iso.test.ts tests/radial.test.ts`
Expected: FAIL on missing `'mina'` Era 4 look and missing sprite switch cases.

- [ ] **Step 3: Implement procedural sprites & VFX in `src/render/isoSprites.ts` and `src/render/IsoRenderer.ts`**

- `src/render/isoSprites.ts`:
  - `if (kind === 'mina') return era >= 4 ? 1 : 0;` inside `buildingLookForEra`.
  - Add `'mina'` (`drawMinaSprite`: Era 1–3 wooden timber headframe + dark shaft + iron ore cart; Era 4 *Centru de Fier Vechi* corrugated fence + scrap iron pile + rusted barrel/radiators) and `'uzina'` (`drawUzinaSprite`: red-brick sawtooth industrial hall + tall smokestack) in `drawBuildingSprite`.
- `src/render/IsoRenderer.ts`:
  - When `b.done && b.kind === 'uzina' && b.distillLeft > 0`, draw warm furnace glow + rising dark-gray smokestack puff.
  - When `b.done && b.kind === 'mina' && world.debuffs[b.faction].panaCurent === 0`, draw subtle iron glint animation.

- [ ] **Step 4: Wire HUD, radial menu, tooltips, *Cronica*, and sounds in `src/render/GameSession.ts` & `src/ui/hud.css`**

- Replace `militaryBuildingName` calls with `eraBuildingName` in `placingName`, `buildingName`, and radial menu item building.
- Progressive `#hud-stock`:
  - `showFier = eraIndex >= 1 || stock.fier > 0` → `· ⛏ ${stock.fier}`
  - `showTabla = eraIndex >= 2 || stock.tabla > 0` → `· 🔩 ${stock.tabla}`
- Preserve existing cost strings while appending metal amounts:
  - Radial items: append `·${fierCost}F` / `·${tablaCost}T` only when non-zero; widen `.radial-cost` `max-width` slightly (e.g. `62px`) in `src/ui/hud.css` and ensure `#topbar` / `#hud-stock` doesn't overflow.
  - Unit & research buttons in `actionButtons()`: keep `${cost.prune} ${this.food}` / `${cost.lemn} lemn` / `${cost.credinta} 🙏` and append `${cost.fier} fier` and/or `${cost.tabla} tablă` when `> 0`.
- Live placement hint in `selectionText()` when `this.placing?.kind === 'mina'` and site is accepted: include `+50% lângă munte!` when `world.isFootprintNearMountain(first.tx, first.ty, 2)`.
- Selection status in `selectionText()`:
  - `mina`: shows `(Pană de curent!)` when stalled, otherwise `(Munte +50%)` vs `(Fier vechi din curte)`.
  - `uzina`: shows `${stock.tabla}/${MAX_TABLA} tablă (3F + 2L → 1T)` + `(Pană de curent!)` / `(Stoc plin)` / smelting countdown.
- Satirical events in `handleEvent`:
  - `built`: on `building.kind === 'uzina'`, call `announceChronicle(..., 'era', ..., 'Fum pe coș, tablă la normă ca la Combinatul din Galați — de-acum nu mai batem turcii cu bâta, ci cu șaibe!', time, `uzina:${building.faction}`)` (only if `building.faction === this.player || this.world.isBuildingVisibleTo(this.player, building)`).
  - `built`: on `building.faction === this.player && building.kind === 'mina' && this.world.era[this.player] >= 4`, show toast `'Centru de Fier Vechi deschis! Cineva tot lasă calorifere pe lângă poartă.'`.
  - `smelted`: show floating `'+1 tablă'` bubble on player's `uzina`.
  - `researched`: on `event.faction === this.player && event.techId === 'cincinal'`, show toast `'Cincinalul în 4 ani! Uzina duduie cu +35% — ce șuruburi rămân pe banc sunt piese de schimb.'`.

- [ ] **Step 5: Run tests & commit**

Run: `npx.cmd vitest run tests/iso.test.ts tests/radial.test.ts tests/metal.test.ts`
Expected: PASS.
```powershell
git add src/render/isoSprites.ts src/render/IsoRenderer.ts src/render/GameSession.ts src/ui/hud.css tests/iso.test.ts tests/radial.test.ts
git commit -m "feat(render,ui): add mina/uzina isometric sprites, progressive HUD, and industrial humor"
```

---

### Task 4: Playwright E2E Coverage & Full Verification Gate

**Files:**
- Modify: `tests/e2e/boot-and-ui.spec.ts`

**Interfaces:**
- Consumes: Task 1–3 complete implementation + `__unirea` test hooks (`setEra`, `giveStock`, `radial`, `getState`).

- [ ] **Step 1: Write Playwright E2E test for Metal Industry progression in `tests/e2e/boot-and-ui.spec.ts`**

Add a deterministic browser test verifying:
1. Era 0 start: `#hud-stock` shows `🪵` and `🫐`, and does **not** show `⛏` or `🔩`.
2. Advance to Era 1 (`Epoca fanariotă`): `#hud-stock` shows `⛏`, opening radial `Economie` includes `Mină de fier` (`65 lemn`) and shows `Uzină` locked (`Ep.2`).
3. Advance to Era 2 (`România Mare`): `#hud-stock` shows `🔩`; building & finishing `Mină de fier` + `Uzină` updates stock and displays `cincinal` / selection details cleanly.
4. Advance to Era 4 (`Prezent`): radial `Economie` rebrands `Mină de fier` → `Centru de Fier Vechi`, `Mall` displays `6T` (`tablă`), `Service Auto` displays `tablă` vehicle costs, and `Uzină` lists `Cincinalul în 4 ani` research — with zero `console.error`, `pageerror`, or 4xx asset failures.

- [ ] **Step 2: Run targeted Playwright test**

Run: `npx.cmd playwright test tests/e2e/boot-and-ui.spec.ts -g "metal"` *(or matching title)*
Expected: PASS.

- [ ] **Step 3: Run full local verification gate**

Run:
1. `npm.cmd run verify` (`tsc --noEmit`, all Vitest suites, `test:perf:sim`, `vite build`)
2. `npx.cmd playwright test`
Expected: `npm.cmd run verify` exits `0` with all Vitest & perf suites green; `npx.cmd playwright test` passes all local tests (only remote-only CF lockstep test skipped).

- [ ] **Step 4: Commit E2E coverage**

```powershell
git add tests/e2e/boot-and-ui.spec.ts
git commit -m "test(e2e): verify metal industry HUD progression, radial labels, and Era 4 scrapyard"
```

---

## Self-Review Check Summary
- **Spec Coverage:** §5.1–§5.8 mapped 1:1 across Tasks 1–4 (`Stock`, `mina`/`uzina`, mountain bonus, `cincinal`, Era 1–4 unit/building/tech costs + refunds, `Centru de Fier Vechi`, *Cronica* & Auraș quirks, `SkirmishAi`, Campaign `M6`/`M7`, progressive HUD, cost formatting, sprites/VFX, tests & E2E).
- **Review Focus Coverage:** All 5 edge cases have explicit failing tests in Tasks 1 and 2.
- **Consistency Check:** Method names (`isFootprintNearMountain`, `isBuildingNearMountain`, `buildingFierCost`, `buildingTablaCost`, `eraBuildingName`, `unitMetalBaseCost`, `MINA_TICKS`, `MINA_MOUNTAIN_TICKS`, `UZINA_TICKS`, `MAX_TABLA`) match across Tasks 1, 2, and 3.
