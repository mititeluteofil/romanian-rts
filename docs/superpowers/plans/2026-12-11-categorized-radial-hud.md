# Categorized Radial Build Menu & Modernized Web HUD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Categorize all buildings in data, replace the flat build bar with a 2-step Floating Peasant Radial menu (Version C), and modernize the Web HUD into the approved Style 1 + Style 2 dark-glass & gold hybrid.

**Architecture:** Pure building category & visibility helpers live in `src/data/buildings.ts`; cached mini isometric thumbnails are exposed from `src/render/isoSprites.ts`; a new DOM/CSS component `src/ui/radialMenu.ts` renders the 2-step radial anchored via `IsoRenderer.unitToScreen()` (same frame-sync hook as speech bubbles); `Hud` and `GameSession` coordinate open/step/dismiss state and structured top-bar/info updates while `index.html` and `src/ui/hud.css` apply the modernized floating-pill + bottom-right command card layout.

**Tech Stack:** TypeScript, Vite 8, HTML5 Canvas (`IsoRenderer`), Vanilla DOM/CSS (`backdrop-filter`, inline SVGs, system sans-serif `tabular-nums`), Vitest, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-11-categorized-radial-hud-design.md](../specs/2026-12-11-categorized-radial-hud-design.md)  
**Design Checkpoint:** git commit `8db0734` on branch `plan/new-features-december` (DESIGN APPROVED)

---

## Global Constraints

- `src/sim/` and `src/ai/` stay 100% untouched, headless, and deterministic (zero changes to `World.issue()`, `src/save.ts`, or `world.checksum()`).
- `src/data/buildings.ts` remains pure TypeScript with zero DOM or renderer imports.
- Offline-first: zero external CDN fonts or icon packs; use system sans-serif + `font-variant-numeric: tabular-nums` and inline SVGs.
- Preserve all existing keyboard bindings (`Space`/`P` pause, `KeyB` box-select, `Tab`/`I` idle peasant, `KeyG` garrison, `Digit1–3` control groups); bind radial toggle to `KeyC` and step-back/close to `Escape`.
- Preserve all existing DOM IDs asserted by Playwright E2E (`#hud-title`, `#hud-stock`, `#btn-speed`, `#btn-pause`, `#pause-banner`, `#btn-resume`, `#btn-save`, `#btn-menu`, `#btn-box`, `#btn-idle`, `#btn-mute`, `#minimap`, `#haraci-box`, `#actions`, `#menu`, `#btn-continue-save`, `#btn-delete-save`, `#menu-continue`).
- Every task ends with an explicit **Verification Gate** that must pass before moving to the next task.

## Review Focus

1. **Selected peasant near viewport edge or panned off-screen while radial is open** — `computeRadialLayout` must clamp the anchor inside `[margin, vw - margin] × [topSafe, vh - bottomSafe]` and fall back to viewport center `(vw / 2, vh / 2)` if no selected peasant is on-screen (pinned in Task 3 & Task 5).
2. **High item count in Step 2 (e.g. Dobrogea `economie` with 8 buildings in Era 4)** — ring radius must expand dynamically when `count > 6` so circular nodes never overlap (pinned in Task 3).
3. **Outside click dismisses open radial without issuing a move/gather order** — clicking map canvas while radial is open closes it and returns early from `GameSession.handleTap`, while drag-pan and scroll-zoom stay active (pinned in Task 4 & Task 5).
4. **Last selected peasant dies or is deselected while radial is open** — `GameSession.refreshHud()` detects zero selected peasants and closes the radial immediately so no ghost wheel lingers (pinned in Task 4).
5. **Non-Dobrogea faction & `drinks: false` visibility rules** — `cherhana` never leaks to other factions (even as a locked node), `cazan` hides when `!drinks`, future-era buildings render dimmed (`locked: true`), and empty categories (`cultura`) stay hidden in Step 1 (pinned in Task 1 & Task 5).

---

## File Structure

| File | Responsibility |
| :--- | :--- |
| `src/data/buildings.ts` | Add `BuildingCategory`, `BUILDING_CATEGORIES`, `category` on every `BuildingDef`, and pure query helpers `buildingsInCategory()` & `visibleBuildCategories()`. |
| `src/render/isoSprites.ts` | Add `thumbnailCacheKey()` and cached `getBuildingThumbnailUrl()` rendering crisp mini building icons from `buildProceduralBuildingSprite()`. |
| `src/ui/radialMenu.ts` *(new)* | Pure layout math `computeRadialLayout()` + DOM component `RadialBuildMenu` for the 2-step floating wheel (`#radial-menu`) with inline SVG category icons, cached thumbnails, dimmed locked nodes, and floating tooltip. |
| `src/ui/hud.ts` | Integrate `RadialBuildMenu`, add `setFactionColor()` and `setRegion()`, expose `setRadial()` / `isRadialOpen()`, and reposition the radial every frame inside `Hud.update()`. |
| `src/render/GameSession.ts` | Replace flat build list in `actionButtons()` with radial state (`radialOpen`, `radialCategory`), bind `KeyC` / `Escape`, enforce outside-click dismiss-only gate in `handleTap()`, auto-close when peasant selection empties, and feed structured title/stock/region to `Hud`. |
| `index.html` | Add `#hud-faction-dot`, `#hud-region`, `#radial-menu` mount point, and clean floating pill wrappers while preserving every existing `#hud-*` / `#btn-*` / `#menu-*` ID. |
| `src/ui/hud.css` | Modernize HUD to Style 1 floating dark-glass & gold pills + bottom-left `#minimap` + Style 2 bottom-right command card (`#actions`) + `#radial-menu` styling + cohesive dark-glass modals/menu. |
| `tests/sim.test.ts` | Data invariants & unit tests for `BuildingCategory`, `visibleBuildCategories()`, and `buildingsInCategory()`. |
| `tests/iso.test.ts` | Unit tests for `thumbnailCacheKey()` determinism and era-tier look invalidation. |
| `tests/radial.test.ts` *(new)* | Unit tests for `computeRadialLayout()` clamping, off-screen fallback, and non-overlapping ring radius for 8+ nodes. |
| `tests/e2e/boot-and-ui.spec.ts` | End-to-end verification of modernized HUD, 2-step radial flow (`Construiește` / `KeyC`), locked next-era nodes, outside-click dismiss-only gate, `Escape` navigation, and viewport bounds. |

---

### Task 1: Building Categories & Visibility Helpers

**Files:**
- Modify: `src/data/buildings.ts:1-230`
- Test: `tests/sim.test.ts`

**Interfaces:**
- Produces in `src/data/buildings.ts`:
  - `export type BuildingCategory = 'economie' | 'militar' | 'aparare' | 'cultura';`
  - `export interface BuildingCategoryDef { readonly id: BuildingCategory; readonly label: string; }`
  - `export const BUILDING_CATEGORIES: readonly BuildingCategoryDef[]` (order: `economie`, `militar`, `aparare`, `cultura`)
  - `BuildingDef.category: BuildingCategory`
  - `export interface CategoryBuildingEntry { readonly kind: BuildingKind; readonly locked: boolean; readonly unlockEra: number; }`
  - `export function buildingsInCategory(category: BuildingCategory, faction: FactionId, era: number, drinks: boolean): CategoryBuildingEntry[]`
  - `export function visibleBuildCategories(faction: FactionId, era: number, drinks: boolean): BuildingCategoryDef[]`

- [ ] **Step 1: Write failing category invariant & filtering tests in `tests/sim.test.ts`**

Add a `describe('building categories', ...)` block to `tests/sim.test.ts` asserting:
1. Every `kind` in `BUILD_MENU` has a `category` listed in `BUILDING_CATEGORIES`.
2. In Era 0 for `'moldova'` with `drinks = true`:
   - `visibleBuildCategories('moldova', 0, true).map(c => c.id)` equals `['economie', 'militar', 'aparare']` (`cultura` hidden while empty).
   - `buildingsInCategory('economie', 'moldova', 0, true)` excludes `'cherhana'`, marks `'livada'`, `'casa'`, `'cazan'` as `locked: false`, and marks `'han'`, `'gater'`, `'bloc'`, `'mall'` as `locked: true` with their exact `unlockEra`.
3. With `drinks = false`, `buildingsInCategory('economie', 'moldova', 0, false)` excludes `'cazan'`.
4. For `'dobrogea'` in Era 0, `buildingsInCategory('economie', 'dobrogea', 0, true)` includes `'cherhana'` with `locked: false`.
5. In Era 4 for `'moldova'`, every entry returned by `buildingsInCategory('economie', 'moldova', 4, true)` has `locked: false`.

- [ ] **Step 2: Run Vitest to confirm tests fail**

Run: `npx.cmd vitest run tests/sim.test.ts -t "building categories"`
Expected: FAIL (`BUILDING_CATEGORIES` / `visibleBuildCategories` / `buildingsInCategory` not exported).

- [ ] **Step 3: Implement `BuildingCategory`, `BUILDING_CATEGORIES`, `category` field, and helpers in `src/data/buildings.ts`**

Assign categories per spec:
- `economie`: `curte`, `livada`, `casa`, `han`, `cherhana`, `cazan`, `gater`, `bloc`, `mall`
- `militar`: `tabara`
- `aparare`: `zid`, `poarta`, `turn`
- `cultura`: *(none yet — automatically hidden by `visibleBuildCategories` until Projects #2–#3)*

Implement `buildingsInCategory()` iterating `BUILD_MENU` in menu order, filtering by `def.category === category`, excluding `def.only && def.only !== faction`, excluding `kind === 'cazan' && !drinks`, and returning `{ kind, locked: def.era > era, unlockEra: def.era }`. Implement `visibleBuildCategories()` returning only categories where `buildingsInCategory(...).length > 0`.

- [ ] **Step 4: Verification Gate 1**

Run: `npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }`
Expected: Exit code `0`, all Vitest tests including `building categories` PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/data/buildings.ts tests/sim.test.ts
git commit -m "feat(data): add building categories and visibility helpers"
```

---

### Task 2: Cached Isometric Building Thumbnails

**Files:**
- Modify: `src/render/isoSprites.ts:1-30, 610-628`
- Test: `tests/iso.test.ts`

**Interfaces:**
- Consumes: `buildProceduralBuildingSprite`, `buildingLookForEra` in `src/render/isoSprites.ts`
- Produces in `src/render/isoSprites.ts`:
  - `export function thumbnailCacheKey(kind: BuildingKind, factionId: FactionId, era: number): string`
  - `export function getBuildingThumbnailUrl(kind: BuildingKind, faction: FactionDef, era: number, size?: number): string`

- [ ] **Step 1: Write failing unit tests for `thumbnailCacheKey` in `tests/iso.test.ts`**

Add tests asserting:
1. `thumbnailCacheKey('casa', 'moldova', 0)` equals `thumbnailCacheKey('casa', 'moldova', 4)` (same look across eras reuses cache entry).
2. `thumbnailCacheKey('zid', 'ardeal', 0)` differs from `thumbnailCacheKey('zid', 'ardeal', 1)` and `thumbnailCacheKey('zid', 'ardeal', 3)` (era visual upgrades produce distinct keys).
3. `thumbnailCacheKey('turn', 'tara', 0)` differs from `thumbnailCacheKey('turn', 'tara', 2)`.
4. `thumbnailCacheKey('tabara', 'moldova', 0)` differs from `thumbnailCacheKey('tabara', 'ardeal', 0)` (faction colors cached separately).

- [ ] **Step 2: Run Vitest to confirm tests fail**

Run: `npx.cmd vitest run tests/iso.test.ts`
Expected: FAIL (`thumbnailCacheKey` not exported).

- [ ] **Step 3: Implement `thumbnailCacheKey` and `getBuildingThumbnailUrl` in `src/render/isoSprites.ts`**

- `thumbnailCacheKey(kind, factionId, era)` returns `` `${factionId}:${kind}:${buildingLookForEra(kind, era)}` ``.
- `getBuildingThumbnailUrl(kind, faction, era, size = 36)` maintains a module-level `Map<string, string>` keyed by `${thumbnailCacheKey(kind, faction.id, era)}:${size}`. On cache miss (and when `typeof document !== 'undefined'`), calls `buildProceduralBuildingSprite(kind, faction, buildingLookForEra(kind, era))`, draws it centered and aspect-ratio-fitted with `imageSmoothingEnabled = false` onto a `size × size` offscreen `<canvas>`, caches `canvas.toDataURL('image/png')`, and returns it (returns `''` in headless/non-DOM environments).

- [ ] **Step 4: Verification Gate 2**

Run: `npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }`
Expected: Exit code `0`, all Vitest tests including `tests/iso.test.ts` PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/render/isoSprites.ts tests/iso.test.ts
git commit -m "feat(render): add cached isometric building thumbnail generator"
```

---

### Task 3: Floating Peasant Radial Layout & DOM Component

**Files:**
- Create: `src/ui/radialMenu.ts`
- Test: `tests/radial.test.ts`

**Interfaces:**
- Consumes: `BuildingCategory`, `BuildingCategoryDef`, `BuildingKind` from `src/data/buildings.ts`
- Produces in `src/ui/radialMenu.ts`:
  - `export interface RadialBuildingItem { readonly kind: BuildingKind; readonly name: string; readonly costLabel: string; readonly description: string; readonly thumbnailUrl: string; readonly enabled: boolean; readonly locked: boolean; readonly eraLabel?: string; }`
  - `export interface RadialMenuState { readonly open: boolean; readonly activeCategory: BuildingCategory | null; readonly categories: readonly BuildingCategoryDef[]; readonly items: readonly RadialBuildingItem[]; }`
  - `export interface RadialLayoutInput { readonly anchor: { readonly x: number; readonly y: number } | null; readonly itemCount: number; readonly viewportWidth: number; readonly viewportHeight: number; readonly nodeDiameter?: number; readonly topSafe?: number; readonly bottomSafe?: number; }`
  - `export interface RadialLayoutResult { readonly cx: number; readonly cy: number; readonly ringRadius: number; readonly nodes: ReadonlyArray<{ readonly dx: number; readonly dy: number }>; }`
  - `export function computeRadialLayout(input: RadialLayoutInput): RadialLayoutResult`
  - `export interface RadialMenuCallbacks { readonly onSelectCategory: (cat: BuildingCategory) => void; readonly onSelectBuilding: (kind: BuildingKind) => void; readonly onBack: () => void; readonly onClose: () => void; }`
  - `export class RadialBuildMenu` with methods: `setState(state: RadialMenuState): void`, `setAnchor(anchor: { x: number; y: number } | null, viewportWidth: number, viewportHeight: number): void`, `isOpen(): boolean`, `destroy(): void`

- [ ] **Step 1: Write failing layout tests in `tests/radial.test.ts`**

Create `tests/radial.test.ts` testing `computeRadialLayout`:
1. **Viewport center fallback:** When `anchor` is `null` (or off-screen like `{ x: -200, y: 1200 }` on a `1280×720` viewport), `cx` and `cy` fall back cleanly to viewport center (`640`, `360`).
2. **Edge clamping:** When `anchor` is `{ x: 10, y: 15 }` on `1280×720`, every node's final position `(cx + dx, cy + dy)` stays inside `[nodeRadius + 16, 1280 - nodeRadius - 16]` horizontally and `[topSafe + nodeRadius, 720 - bottomSafe - nodeRadius]` vertically. Same check for bottom-right corner `{ x: 1270, y: 710 }`.
3. **Dynamic radius / non-overlap for 8 nodes:** With `itemCount = 8` and `nodeDiameter = 64`, `ringRadius` expands beyond the base radius (`>= 74`) and minimum Euclidean distance between every pair of adjacent nodes is `>= nodeDiameter + 4` (zero overlap).
4. **4-node category symmetry:** With `itemCount = 4`, returns 4 distinct evenly spaced nodes at equal distance `ringRadius` from `(0, 0)`.

- [ ] **Step 2: Run Vitest to confirm tests fail**

Run: `npx.cmd vitest run tests/radial.test.ts`
Expected: FAIL (`Cannot find module '../src/ui/radialMenu'`).

- [ ] **Step 3: Implement `computeRadialLayout` and `RadialBuildMenu` in `src/ui/radialMenu.ts`**

- Implement `computeRadialLayout(input)`:
  - `nodeDiameter = input.nodeDiameter ?? 64`, `nodeRadius = nodeDiameter / 2`, `topSafe = input.topSafe ?? 96`, `bottomSafe = input.bottomSafe ?? 96`.
  - Compute `minChordRadius = itemCount > 1 ? (nodeDiameter + 8) / (2 * Math.sin(Math.PI / itemCount)) : 0`; `ringRadius = Math.max(76, Math.ceil(minChordRadius))`.
  - Margin: `margin = ringRadius + nodeRadius + 16`.
  - If `anchor` is `null` or outside `[-40, viewportWidth + 40] × [-40, viewportHeight + 40]`, use `{ x: viewportWidth / 2, y: viewportHeight / 2 }`.
  - Clamp `cx` into `[Math.min(margin, viewportWidth / 2), Math.max(viewportWidth - margin, viewportWidth / 2)]` and `cy` into `[Math.min(topSafe + ringRadius + nodeRadius, viewportHeight / 2), Math.max(viewportHeight - bottomSafe - ringRadius - nodeRadius, viewportHeight / 2)]`.
  - Place `itemCount` nodes clockwise starting at `-Math.PI / 2` (12 o'clock) for buildings or `-Math.PI / 4` for 4 categories.
- Implement `RadialBuildMenu`:
  - Renders inside `#radial-menu` (toggling `.hidden` when `!state.open`).
  - Uses inline SVG icons (no external assets) for `'economie'`, `'militar'`, `'aparare'`, `'cultura'`.
  - Diffs serialized `state` key before rebuilding DOM; updates `--ring-r` CSS variable and `transform: translate(cx, cy)` cheaply in `setAnchor()`.
  - Step 1 buttons: `data-radial-cat="<id>"`, center button `data-radial-center="close"` (`✕`).
  - Step 2 buttons: `data-radial-build="<kind>"`, `data-locked="true|false"`, disabled when `locked || !enabled`, displays cached `<img class="radial-thumb">` (when non-empty), short name, and cost pill / `Ep.N` badge; center button `data-radial-center="back"` (`← Înapoi`).
  - Hovering or focusing any Step 2 node populates a floating `.radial-tooltip` pill above the wheel with `Name · Cost — Description` (or `Deblocat în <eraLabel> — Description` when locked).
  - Stops pointer/click propagation on the wheel container so clicks on radial buttons never bleed through to the map canvas underneath.

- [ ] **Step 4: Verification Gate 3**

Run: `npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }`
Expected: Exit code `0`, all Vitest suites (`sim.test.ts`, `iso.test.ts`, `net.test.ts`, `radial.test.ts`) PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/ui/radialMenu.ts tests/radial.test.ts
git commit -m "feat(ui): add floating peasant radial build menu component and layout math"
```

---

### Task 4: Wire Radial Menu, Dismiss-Only Gate & Structured HUD Data

**Files:**
- Modify: `index.html:20-62` (add `#hud-faction-dot`, `#hud-region`, `#radial-menu` mount element so DOM lookups in `Hud` work immediately)
- Modify: `src/ui/hud.ts:1-253`
- Modify: `src/render/GameSession.ts:115-135, 195-320, 955-1160, 1270-1365, 1435-1470`

**Interfaces:**
- Consumes: `visibleBuildCategories`, `buildingsInCategory`, `BuildingCategory` (`src/data/buildings.ts`); `getBuildingThumbnailUrl` (`src/render/isoSprites.ts`); `RadialBuildMenu`, `RadialMenuState` (`src/ui/radialMenu.ts`)
- Produces in `src/ui/hud.ts`:
  - Extended `HudCallbacks`: adds `onRadialCategory(cat: BuildingCategory): void`, `onRadialBuild(kind: BuildingKind): void`, `onRadialBack(): void`, `onRadialClose(): void`
  - New `Hud` methods: `setFactionColor(hex: number): void`, `setRegion(text: string): void`, `setRadial(state: RadialMenuState): void`, `isRadialOpen(): boolean`
  - Extended `Hud.update(now, screenPosition, radialAnchor?: { x: number; y: number } | null)`

- [ ] **Step 1: Add required DOM hooks in `index.html`**

Inside `#hud` in `index.html` (preserving every existing ID):
- Add `<span id="hud-faction-dot" aria-hidden="true"></span>` beside `#hud-title` inside a `#hud-identity` pill wrapper.
- Add `<div id="hud-region"></div>` inside `#info` right above `#hud-objective`.
- Add `<div id="radial-menu" class="hidden" role="menu" aria-label="Meniu construcții"></div>` inside `#hud`.

- [ ] **Step 2: Integrate `RadialBuildMenu`, `setFactionColor`, and `setRegion` into `src/ui/hud.ts`**

- Instantiate `this.radial = new RadialBuildMenu(byId('radial-menu'), { onSelectCategory, onSelectBuilding, onBack, onClose })`.
- Add `setFactionColor(hex: number)` setting `--faction-color` CSS custom property on `#hud-faction-dot`.
- Add `setRegion(text: string)` updating `#hud-region` via `Hud.set`.
- Add `setRadial(state: RadialMenuState)` and `isRadialOpen(): boolean`.
- In `Hud.update(now, screenPosition, radialAnchor)`: if `this.radial.isOpen()`, call `this.radial.setAnchor(radialAnchor ?? null, vw, vh)`.
- In `Hud.destroy()`: call `this.radial.destroy()`.

- [ ] **Step 3: Wire radial state, `KeyC`/`Escape`, outside-click dismiss gate, and structured HUD updates in `src/render/GameSession.ts`**

- Replace `private buildMenuOpen = false` with `private radialOpen = false` and `private radialCategory: BuildingCategory | null = null`.
- Wire `HudCallbacks` radial handlers:
  - `onRadialCategory(cat)` → sets `this.radialCategory = cat` and plays `'select'`.
  - `onRadialBuild(kind)` → closes radial (`this.closeRadial()`), calls `this.startPlacing(kind)`.
  - `onRadialBack()` → sets `this.radialCategory = null` and plays `'select'`.
  - `onRadialClose()` → calls `this.closeRadial()`.
- Keyboard shortcuts in `window` `keydown` listener (ignoring events when `e.target` is an `INPUT` / `TEXTAREA` / `SELECT`):
  - `KeyC`: if any selected unit is `'taran'`, toggles radial open/closed (preserving `KeyB` for `toggleBoxSelect()`!).
  - `Escape`: if `this.radialOpen`, steps back (`radialCategory !== null` → `null`, else `closeRadial()`); else if `this.placing`, cancels placement; else cancels `attackMoveMode` / `rallyMode`.
- Outside-click dismiss gate in `handleTap(...)`:
  - Right after the `if (this.placing)` block, add:
    ```ts
    if (this.radialOpen) {
      this.closeRadial();
      return;
    }
    ```
  - This guarantees clicking anywhere outside `#radial-menu` closes it without issuing a peasant move/gather order or changing selection, while drag-pan and scroll-zoom remain completely unblocked.
- In `actionButtons()`: remove the flat `BUILD_MENU` loop; keep `Construiește…` (`id: 'menu:build'`, `primary: true`) in the bottom-right command card when `hasPeasant` is true (clicking toggles `radialOpen`).
- In `refreshHud(time)`:
  - Auto-close radial if `this.radialOpen` and either `!hasSelectedPeasant`, `this.paused`, `this.lost`, or `world.winner !== null`.
  - Set `#hud-title` to `${FACTIONS[player].name} · ${era.name}, ${era.year}` (appending ` · ${this.nickname}` when `this.nickname` is non-empty and not equal to the faction name — keeping `#hud-title` containing both faction name and nickname for E2E).
  - Set `#hud-region` to `Regiune: ${REGION_NAMES[region]}`.
  - Set `#hud-stock` to `🪵 ${stock.lemn} · 🫐 ${stock.prune} ${FACTIONS[player].foodName}${this.drinks ? ` · 🍺 ${stock.palinca}` : ''} · 🧑‍🌾 ${world.unitCount(player, 'taran')} / ⚔️ ${world.fighterCount(player)} (${world.unitCap(player)})`.
  - Call `this.hud.setRadial(this.radialMenuState())` using `visibleBuildCategories`, `buildingsInCategory`, `world.buildingCost`, `world.canAfford`, `ERAS[entry.unlockEra].name`, and `getBuildingThumbnailUrl`.
  - Compute `radialAnchor`: average of `this.renderer.unitToScreen(u, alpha)` across selected peasants currently inside `[0, vw] × [0, vh]` (or `null` if none are on-screen so `computeRadialLayout` centers cleanly) and pass it into `this.hud.update(time, (key) => this.bubbleAnchor(key, alpha), radialAnchor)`.
  - Call `this.hud.setFactionColor(FACTIONS[player].color)` on session init.

- [ ] **Step 4: Verification Gate 4**

Run: `npm.cmd run verify`
Expected: `typecheck`, `test`, `test:perf:sim`, and `build` ALL exit `0` with zero errors.

- [ ] **Step 5: Commit**

```powershell
git add index.html src/ui/hud.ts src/render/GameSession.ts
git commit -m "feat(hud): wire floating peasant radial menu, KeyC/Escape and dismiss-only gate"
```

---

### Task 5: Modernized Web HUD Styling (Style 1 + Style 2 Hybrid) & Playwright E2E Verification

**Files:**
- Modify: `index.html:20-62` (final pill layout grouping for top-left, top-center, top-right, bottom-left minimap, bottom-right command card)
- Modify: `src/ui/hud.css:1-765`
- Modify: `tests/e2e/boot-and-ui.spec.ts`

**Interfaces:**
- Consumes: DOM IDs & classes from Tasks 3–4 (`#radial-menu`, `[data-radial-cat]`, `[data-radial-build]`, `[data-locked]`, `[data-radial-center]`, `.radial-tooltip`, `#hud-faction-dot`, `#hud-region`, plus all existing `#hud-*` / `#btn-*` / `#menu-*` IDs).

- [ ] **Step 1: Restructure `#hud` containers in `index.html` and modernize `src/ui/hud.css`**

Apply the approved **Style 1 + Style 2 hybrid** design tokens and layout:
- **CSS Variables (`:root`)**:
  - `--font: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;`
  - `--glass: rgba(14, 18, 15, 0.80);`
  - `--glass-strong: rgba(18, 23, 17, 0.90);`
  - `--edge: rgba(201, 162, 39, 0.55);`
  - `--gold: #f2c230;`
  - `--ink: #f5efe0;`
- **Top floating pills (Style 1)**:
  - `#topbar` transparent pointer-events-none flex row with `justify-content: space-between; align-items: center; gap: 8px; padding: 10px 12px 0;`.
  - `#hud-identity` (left pill): rounded `999px` dark-glass pill with `backdrop-filter: blur(12px)`, `1px solid var(--edge)`, `#hud-faction-dot` glow beacon, `#hud-title`.
  - `#hud-stock` (center pill): rounded `999px` dark-glass pill with `font-variant-numeric: tabular-nums`.
  - `#hud-controls` (right pills): compact rounded `999px` dark-glass buttons with hover/active gold glow.
- **Info sub-card (`#info`)**: Sleek dark-glass card tucked cleanly top-left under `#hud-identity`, showing `#hud-region` (muted gold), `#hud-objective`, and `#hud-selection`.
- **Haraci alert (`#haraci-box`)**: Top-right deep-crimson glass card (`rgba(36, 14, 14, 0.86)`) with coral border and subtle urgent pulse at `<= 10s`.
- **Minimap (`#minimap`)**: Anchored **bottom-left** (`border-radius: 12px`, `1.5px solid #c9a227`, soft shadow).
- **Bottom-right command card (`#actions`, Style 2)**: Anchored **bottom-right** as a structured translucent dark-glass card (`border-radius: 10px`, `1.5px solid rgba(212, 168, 56, 0.55)`, `backdrop-filter: blur(10px)`), housing sharp-rounded gold-bordered tactile buttons (`Construiește`, `La adăpost`, train, tech, rally, ability, placement confirm/cancel).
- **Floating Radial (`#radial-menu`)**:
  - Fixed overlay container (`position: fixed; left: 0; top: 0; z-index: 30; pointer-events: none;`) whose inner `.radial-anchor` translates to `(cx, cy)`.
  - Translucent circular ring (`.radial-ring`), circular category/building buttons (`.radial-node`, `64×64px`, hover scale `1.08`, gold ring highlight, `.locked` dashed border + `0.45` opacity + era pill), crisp pixelated `.radial-thumb` `<img>`, center `.radial-center` button (`← Înapoi` / `✕`), and floating `.radial-tooltip` pill positioned cleanly above the ring.
  - Smooth `140ms ease-out` scale/fade transition on open.
- **Toast, Pause Banner, Net Banner & Main Menu (`#toast`, `#pause-banner`, `#net-banner`, `#menu-box`)**: Updated to matching dark-glass, `border-radius`, crisp sans-serif, and gold border tokens.
- **Narrow viewport safety (`@media (max-width: 900px)`)**: Prevent overlap between top pills, bottom-left minimap, and bottom-right command card while keeping desktop `1280×720` crisp and single-row.

- [ ] **Step 2: Add Playwright E2E test for the categorized radial build menu & modernized HUD in `tests/e2e/boot-and-ui.spec.ts`**

Add a new `test('opens floating categorized radial build menu, previews locked eras, and dismisses cleanly on outside click', ...)` that:
1. Launches `/?faction=moldova&peace=1` at `1280×720`.
2. Selects an idle peasant via `#btn-idle` (`Tab` / click) so `Construiește…` appears in `#actions`.
3. Clicks `Construiește…` → asserts `#radial-menu` becomes visible and stays completely inside the `1280×720` viewport bounds.
4. Asserts Step 1 shows `[data-radial-cat="economie"]`, `[data-radial-cat="militar"]`, `[data-radial-cat="aparare"]` and does **not** render `[data-radial-cat="cultura"]` (empty category hidden).
5. Clicks `[data-radial-cat="economie"]` → asserts Step 2 shows unlocked `[data-radial-build="livada"][data-locked="false"]` and dimmed locked `[data-radial-build="gater"][data-locked="true"]` (disabled) and does **not** render `cherhana`.
6. Presses `Escape` → returns to Step 1 (`[data-radial-cat="economie"]` visible again); presses `Escape` again → `#radial-menu` gains `.hidden`.
7. Presses `KeyC` to reopen radial → records `#btn-idle` text (e.g. `Liberi: 3`) → clicks empty map canvas outside `#radial-menu` (away from HUD chrome) → asserts `#radial-menu` closes **and** `#btn-idle` text stays identical after 250ms (proving the dismiss click did not issue a move/gather order to the idle peasant).
8. Reopens with `KeyC`, clicks `economie` → clicks `[data-radial-build="casa"]` → asserts `#radial-menu` closes and placement confirm button (`Construiește aici`) appears in `#actions`.
9. Asserts zero `console.error` / `pageerror` events.

- [ ] **Step 3: Verification Gate 5 (Final Release Gate)**

Run:
```powershell
npm.cmd run verify
if ($LASTEXITCODE -eq 0) { npm.cmd run test:e2e }
```
Expected:
- `typecheck`, `test`, `test:perf:sim`, and `build` PASS.
- All Playwright E2E specs in `tests/e2e/boot-and-ui.spec.ts` (including existing solo flow + new radial HUD flow) PASS with zero console/page errors.

- [ ] **Step 4: Commit**

```powershell
git add index.html src/ui/hud.css tests/e2e/boot-and-ui.spec.ts
git commit -m "feat(ui): modernize Web HUD (Style 1 + Style 2) and add radial build menu E2E"
```
