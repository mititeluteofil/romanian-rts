# Design: Categorized Radial Build Menu & Modernized Web HUD

**Date:** 2026-12-11  
**Branch:** `plan/new-features-december`  
**Status:** Ready for user approval (builder check completed)  
**Project Order:** 1 of 5 (1. Categorized Radial HUD → 2. Churches, Faith & Priests → 3. Monuments per Era → 4. Military & Campaign → 5. Separate Android UI)

---

## 1. Intent & Why

*Unirea* currently presents all unlocked buildings in one flat wrapped row inside `#actions` (`BUILD_MENU` in `src/data/buildings.ts`), wrapped inside an older boxy Courier-New HUD (`src/ui/hud.css`). As the game grows to 20+ buildings across Churches, Monuments per Era, Stables, Ranged, and Siege workshops, a flat list breaks down and clutters the isometric viewport.

This design solves both problems at once:
1. **Categorize buildings in data** so every upcoming content expansion slots into a predictable group without HUD redesigns.
2. **Introduce a modern two-step Floating Peasant Radial build menu (Version C)** anchored directly around the selected peasant on the isometric map.
3. **Modernize the entire Web HUD** to match that sleek dark-glass & gold aesthetic while keeping the **bottom-right structured command card** for non-build actions (`Construiește`, `La adăpost`, train, tech, rally, faction ability).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Add `BuildingCategory` metadata to every `BuildingDef` in `src/data/buildings.ts` (`economie`, `militar`, `aparare`, `cultura`).
- Replace the flat build button list with a **2-step Floating Peasant Radial** (`Step 1: Categories → Step 2: Buildings in category`, center `← Înapoi` / `✕ Închide`).
- Show future-era buildings inside a category **dimmed with a dashed border & era tag** (e.g. `Ep.2`) so players can preview upcoming progression; keep faction-exclusive buildings (`only: 'dobrogea'`) hidden for other factions; hide any category that has zero visible buildings (e.g. `cultura` until Churches/Monuments are added in Projects #2–#3).
- Render cached **mini isometric building thumbnails** (generated from `buildProceduralBuildingSprite` in `src/render/isoSprites.ts`) inside radial building nodes, plus a clean floating hover tooltip showing cost, effect, and Romanian description/joke.
- Modernize the Web HUD into a **Style 1 + Style 2 hybrid**:
  - **Style 1 floating dark-glass & gold pills** for the top bar (left: faction + era pill; center: tabular-num resource pill; right: compact control pills), bottom-left gold-bordered minimap, and top-right Haraci alert card.
  - **Style 2 structured bottom-right command card** (sharp-rounded gold-framed translucent card with clear action buttons for `Construiește`, `La adăpost`, training, research, garrison, rally, attack-move, and faction ability).
  - Modernized styling for `#toast`, `#info` (objective/selection), `#pause-banner`, `#net-banner`, and `#menu` so the whole game shares one cohesive visual language.
- Preserve **100% simulation determinism** (zero changes to `src/sim/`, `World.issue()`, `src/save.ts`, or `world.checksum()`) and preserve **all existing DOM IDs** used by Playwright E2E tests (`#hud-title`, `#hud-stock`, `#btn-speed`, `#btn-pause`, `#pause-banner`, `#btn-resume`, `#btn-save`, `#btn-menu`, `#btn-box`, `#btn-idle`, `#btn-mute`, `#minimap`, `#haraci-box`, `#actions`, `#menu`, `#btn-continue-save`, `#btn-delete-save`, `#menu-continue`).

### Non-Goals
- **Separate Android / mobile touch shell** — explicitly postponed to Project #5 (this project must keep current touch/responsive usability intact without regressing mobile viewport rendering, and keep `Hud` presentation cleanly decoupled so Project #5 can plug in a mobile shell later).
- **Adding new buildings/units/mechanics** — Churches, Monuments, Stables, Ranged, and Siege are Projects #2–#4. This project only categorizes existing buildings and prepares the `cultura` slot.
- **Changing map rendering or camera mechanics** (`IsoRenderer.ts` and `IsoCameraControls.ts` stay untouched except reading screen projection for the radial anchor).

### Anti-Goals (What Would Make This a Failure)
- Radial wheel clipping off screen edges when the selected peasant stands near the viewport border.
- Radial wheel blocking or swallowing map clicks after it closes, or staying stuck open when the peasant dies, is deselected, or enters placement mode.
- Breaking existing keyboard shortcuts (`KeyB` is already bound to box-select; `Space`/`P` pause; `Tab`/`I` idle peasant; `G` garrison; `1`–`3` control groups).
- Adding external icon font or CDN dependencies (must work 100% offline / PWA / Capacitor bundle).

---

## 3. Constraints

- **Headless simulation boundary**: `src/data/buildings.ts` remains pure TypeScript data (no DOM or renderer imports).
- **Offline & zero runtime external fonts**: Use a crisp system sans-serif stack (`system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`) with `font-variant-numeric: tabular-nums` for resource counters, plus inline SVG icons for the 4 category symbols and utility icons.
- **Deterministic tests & E2E gates**: Must pass `npm run verify` (`typecheck`, `test`, `test:perf:sim`, `build`) and `npm run test:e2e`.

---

## 4. Approaches Considered

### Approach 1 — DOM/CSS Floating Radial Component + Refactored `Hud` *(Selected)*
- Add a dedicated `RadialBuildMenu` DOM/CSS component (`src/ui/radialMenu.ts`) inside `#hud`, positioned each frame via `transform: translate(x, y)` from the selected peasant's projected screen coordinates (`worldToScreen` — the exact same anchoring pipeline speech bubbles already use in `src/ui/hud.ts`).
- Cache building thumbnails once per `(faction, kind, eraLook)` as offscreen `<canvas>` data URLs from `buildProceduralBuildingSprite()`.
- Modernize `index.html` and `src/ui/hud.css` around the Style 1 floating pills + Style 2 bottom-right command card.
- **Tradeoffs:** Crisp Romanian diacritics, native CSS `backdrop-filter: blur`, effortless hover tooltips and keyboard/ARIA accessibility, trivial Playwright E2E selectors (`[data-radial-cat]`, `[data-radial-build]`), and clean separation for Project #5 (Android UI). Minor DOM transform updates each frame only while the wheel is open.

### Approach 2 — Canvas-Drawn Radial in `IsoRenderer.ts` + Modernized DOM Chrome *(Rejected)*
- Draw the floating wheel directly on the isometric `<canvas>` synced to the peasant's world coordinates while modernizing the remaining HUD in CSS.
- **Tradeoffs:** Avoids DOM coordinate sync during fast camera pan, but splits UI interaction across two rendering systems, forces custom canvas hit-testing and text wrapping for Romanian tooltips, loses native CSS blur/focus states, and makes Playwright E2E interaction brittle.

**Why Approach 1 won:** `hud.ts` already tracks screen-anchored speech bubbles smoothly every frame in `hud.update()`, and keeping the entire HUD in semantic HTML/CSS makes both visual polish and future Android layout switching dramatically cleaner.

---

## 5. Detailed Design

### 5.1 Building Categories (`src/data/buildings.ts`)
Add:
```ts
export type BuildingCategory = 'economie' | 'militar' | 'aparare' | 'cultura';

export interface BuildingCategoryDef {
  readonly id: BuildingCategory;
  readonly label: string;
}
```
Category definitions (in ring order, clockwise starting top-right / 4 cardinal-diagonal slots):
1. `economie` — **Economie**: `livada`, `casa`, `han`, `cherhana`, `cazan`, `gater`, `bloc`, `mall`
2. `militar` — **Militar**: `tabara` *(ready for `grajd`, `poligon`, `asediu`)*
3. `aparare` — **Apărare**: `zid`, `poarta`, `turn` *(ready for `pod`)*
4. `cultura` — **Cultură**: *(empty until Projects #2 & #3 add Churches & Monuments)*

Each `BuildingDef` receives `readonly category: BuildingCategory`. `curte` gets `category: 'economie'` for type completeness (it is never in `BUILD_MENU`).

**Visibility rules for a player faction & current era:**
- Exclude `kind` if `def.only && def.only !== faction`.
- Exclude `cazan` if `!drinks` (matches existing game rule in `GameSession.ts`).
- Remaining items in a category are split into:
  - **Unlocked** (`def.era <= currentEra`): clickable if affordable (`world.canAfford(player, kind)`), dimmed-unaffordable if not enough wood (still shows tooltip with cost).
  - **Locked (future era)** (`def.era > currentEra`): rendered in the radial ring as **dimmed with a dashed border and era badge** (e.g. `Ep.2 · 1918`), disabled for clicking, with hover tooltip explaining which era unlocks it (`ERAS[def.era].name`).
- A category appears in Step 1 **only if it has at least 1 visible building** (so `cultura` stays hidden until Project #2 adds Churches, and automatically appears the moment a `cultura` building is added to `BUILD_MENU`).

### 5.2 Floating Peasant Radial (`src/ui/radialMenu.ts`)
- **Opening & Closing:**
  - Opens when at least one peasant (`taran`) is selected and the player clicks **`Construiește`** in the bottom-right command card OR presses **`C`** (`KeyC` — keeping `KeyB` untouched for box-select).
  - Closes automatically on: selecting a building (transitions to placement mode), clicking center `✕` (in Step 1), pressing `Escape` (Step 2 → Step 1; Step 1 → close), clicking/tapping the map canvas outside the wheel, losing peasant selection (deselect or peasant death), or opening pause/menu.
  - **Outside-click contract (dismiss-only):** While the radial wheel is open, tapping/clicking the map outside the wheel **consumes that tap** (early-return in `GameSession.handleTap`) so closing the wheel never accidentally issues a move/gather order or changes unit selection. Drag-pan and scroll-wheel zoom remain completely unblocked so the camera can still move freely while the wheel tracks the peasant. Once closed, all subsequent clicks behave normally.
- **Screen Anchoring & Edge Clamping:**
  - Anchor world point: average screen position of the currently selected peasants that are inside the viewport (or the first selected peasant if only one). If all selected peasants are off-screen, anchor smoothly at viewport center `(vw / 2, vh / 2)`.
  - Clamp anchor `(cx, cy)` inside `[margin, vw - margin]` × `[topSafe, vh - bottomSafe]` where `margin = wheelRadius + nodeRadius + 16` so no radial node or tooltip ever clips off screen or hides under the top pills or bottom-right command card.
  - Anchor follows camera pan/zoom smoothly via `hud.update()` each animation frame (same frame hook as speech bubbles).
- **Two-Step Flow:**
  - **Step 1 (Categories):** Dark-glass translucent ring (`backdrop-filter: blur(10px)`), warm-gold hairline border, center `✕` close button (styled subtly over the peasant ring). Category nodes evenly distributed around the circle with crisp inline SVG icon + short label.
  - **Step 2 (Buildings):** Clicking a category transitions the ring in place to that category's buildings (evenly spaced around the circle, radius gently expands if a category has > 6 items, e.g. Economie in Era 4 with 7–8 buildings, so nodes never overlap).
    - Center button becomes **`← Înapoi`** (returns to Step 1).
    - Each building node displays: cached mini isometric sprite (`~28×28` rendered cleanly via `image-rendering: pixelated`), short name, and wood cost pill (or `Ep.N` lock tag if future era).
    - Hovering (or focusing) any node displays a sleek floating pill tooltip directly above the wheel: `Name · Cost · Description` (e.g. `Casă țărănească · 30 lemn — O casă cu prispă și cuptor. Mai încap patru oameni.`).
- **E2E & Accessibility Hooks:**
  - Root element `#radial-menu` (hidden via `.hidden` when closed).
  - Category buttons carry `data-radial-cat="<categoryId>"`.
  - Building buttons carry `data-radial-build="<kind>"` and `data-locked="true|false"`.
  - Center button carries `data-radial-center="back|close"`.

### 5.3 Modernized Web HUD (`index.html`, `src/ui/hud.ts`, `src/ui/hud.css`)
Visual language (**Style 1 + Style 2 hybrid**):
- **Palette & Surfaces:**
  - Deep smoked forest-obsidian glass: `rgba(14, 18, 15, 0.80)` with `backdrop-filter: blur(12px)`.
  - Warm heraldic gold accent: `#c9a227` / `#f2c230` (hairline `1px` borders on floating pills, `1.5px` frame on minimap and bottom-right command card).
  - Crisp off-white ink `#f5efe0`, muted gold secondary `#ffe082`, danger coral `#ef5350`.
  - Typography: system sans-serif stack with `font-variant-numeric: tabular-nums` for all resource & timer displays.
- **Layout Zones (Desktop / Web — preserving all existing gameplay info without wrapping at `1280×720`):**
  - **Top-left floating pill**: Faction color beacon dot + `#hud-title` (Principality + Era/Year pill; includes nickname when set, keeping existing `#hud-title` E2E assertions passing).
  - **Top-center floating pill**: `#hud-stock` showing `🪵 Lemn · 🫐 Prune/Perje/Pește/Praz · [🍺 Pălincă when relevant] · 🧑‍🌾 Țărani / ⚔️ Oșteni (loc: cap)` with tabular numerals so worker vs. army counts and cap stay visible at a glance.
  - **Top-right floating pills (`#hud-controls`)**: Compact pill buttons (`Chenar`, `Liberi: N`, `1×`, `Pauză`, `Salvează`, `Sonor`, `Meniu`) — preserving all existing `#btn-*` IDs and online-mode hide behavior.
  - **Top-left sub-card (`#info`)**: Sleek compact translucent card below the faction pill showing the **live camera map region** (e.g. `Regiune: Ardeal`), `#hud-objective`, and `#hud-selection` (collapses gracefully when empty).
  - **Top-right alert card (`#haraci-box`)**: Translucent deep-crimson glass card with coral border and urgent glow when `<= 10s`.
  - **Bottom-left (`#minimap`)**: Gold-framed rounded minimap (`border-radius: 12px`, subtle elevation shadow) moved to the classic RTS bottom-left anchor! *(Leaves the entire top-right free for Haraci alerts and clean map space.)*
  - **Bottom-right structured command card (`#actions`, Style 2)**: Gold-bordered dark-glass panel (`border-radius: 10px`, `1.5px` gold border) with crisp tactile action buttons (`Construiește`, `La adăpost`, `Atacă în drum`, unit training, tech research, rally point, garrison, faction ability, and placement confirm/cancel).
  - **Toast (`#toast`)**: Floating centered pill just above the bottom edge (clear of both minimap and command card).
  - **Modals & Menus (`#pause-banner`, `#net-banner`, `#menu-box`)**: Updated to the same dark-glass + warm-gold radius/typography tokens so entry, pause, and gameplay feel like one unified modern game.

### 5.4 Cached Building Thumbnails (`src/render/isoSprites.ts`)
- Export a lightweight helper (e.g. `getBuildingThumbnailUrl(kind, faction, era): string`) that lazily renders `buildProceduralBuildingSprite(kind, faction, buildingLookForEra(kind, era))` onto a small square canvas (preserving aspect ratio, crisp nearest-neighbor scaling) and caches the resulting data URL in a `Map<string, string>`.
- Keeps sprite generation 100% single-source-of-truth: when Projects #2–#4 add Churches, Monuments, or Stables sprites to `isoSprites.ts`, radial thumbnails appear automatically!

---

## 6. Left to the Builder

- Exact pixel radii, animation timings (`120–160ms` ease-out scale/opacity transitions), and exact SVG path drawings for the 4 category icons (`Economie`, `Militar`, `Apărare`, `Cultură`).
- Exact responsive breakpoint tuning for narrow windows so desktop remains crisp while small viewports don't overlap minimap and bottom-right command card (full mobile/Android layout comes in Project #5).
- Exact test assertions added to `tests/sim.test.ts` (data invariant: every building in `BUILD_MENU` has a valid `category`) and `tests/e2e/boot-and-ui.spec.ts` (opening radial via `Construiește` / `KeyC`, drilling into a category, verifying dimmed next-era nodes, returning via `← Înapoi`, entering placement mode, and closing via `Escape`).
