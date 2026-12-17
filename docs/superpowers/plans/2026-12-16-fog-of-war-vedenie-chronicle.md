# Feature #4b-1 — Fog of War, Church `Vedenie` Reveal Charm & Chronicle Joke Queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build 3-state Fog of War (`Unexplored` → `Explored` → `Visible`) across all modes with chunk skipping & batched shroud rendering, add the `Biserică` `Vedenie` reveal charm (`35 Credință`, `15s`, `90s` cooldown), and add the `Cronica` queued milestone/joke side-banner (`src/ui/chronicle.ts`).

**Architecture:** `src/sim/fog.ts` owns a bitpacked `Uint16Array(width * height)` updated lazily via dirty flags and precomputed integer disk masks inside `World`, serialized compactly via RLE into `WorldSnapshot` and hashed in `World.checksum()`. `IsoRenderer.render(state: IsoFrameState)` uses `state.player` to skip 100%-unexplored terrain chunks, draw batched fog shroud paths across all 4 rotations, and cull fogged enemy entities/VFX; `Minimap` caches a dimmed terrain image keyed by `world.fogVersion()`; and `src/ui/chronicle.ts` drives a standalone FIFO queue mounted in `#chronicle` (grid row 3, col 3 below `#haraci-box`).

**Tech Stack:** TypeScript, Vite 8, Canvas 2D Isometric Renderer, Vitest, Playwright (Windows PowerShell 5.1 using `npm.cmd` / `npx.cmd`).

**Spec:** `docs/superpowers/specs/2026-12-16-fog-of-war-vedenie-chronicle-design.md` (Status: `Approved`)

## Global Constraints

- `src/sim/` and `src/ai/` stay 100% headless and deterministic: never import DOM/Canvas/browser globals or call `Math.random()`, `Date.now()`, or `performance.now()`. Route integer visibility masks deterministically in `src/sim/fog.ts`.
- Persist `exploredRle`, `vedenieTicks`, and `vedenieCooldown` in `WorldSnapshot` (all optional with backward-compatible defaults for legacy saves) and fold `vedenieTicks`, `vedenieCooldown`, and `fog.exploredChecksum()` into `World.checksum()`.
- `World.canPlace(kind, tx, ty, faction, ...)` (when `faction` is supplied, preserving 3-arg headless calls without `faction`) requires every tile of the footprint to be `Explored` or `Visible` (`fogState >= 1`); `move` and `attackMove` remain unrestricted onto `Unexplored` tiles.
- `#chronicle` owns the 8 global milestone broadcasts (`monumentFinished`, `built` Church/Mall/Era-4 Service Auto, `era`, `vedenie`, `faithCountdown` `started: true`, `eliminated`) without firing duplicate `#toast` banners; `#toast` keeps local prompts, errors, `monumentStarted`, `faithCountdown` interrupted, and persistent Victory/Defeat banners.
- Invoke npm/npx with `npm.cmd` / `npx.cmd`; commit explicit file paths only (`NEVER` stage `public/voices/core/`).

## Review Focus

1. **Legacy pre-#4b-1 `WorldSnapshot` backward compatibility:** Snapshots omitting `exploredRle`, `vedenieTicks`, and `vedenieCooldown` restore cleanly with explored vision initialized around existing living units/buildings, zero active/cooldown `vedenie`, and match `world.checksum()` across a second snapshot round-trip (pinned in **Task 1**).
2. **`Vedenie` expiry restores unscouted darkness:** When `vedenieTicks[faction]` counts down from `150` to `0`, previously `Unexplored` tiles revert immediately to `FogState = 0` (NOT permanently marked `Explored`), bumping `world.fogVersion()` so `IsoRenderer` and `Minimap` snap back cleanly (pinned in **Task 1** & **Task 2**).
3. **`Explored`-only placement without black-fog terrain leaks:** `World.canPlace(..., faction)` rejects placing onto `Unexplored` tiles (`0`) while allowing `Explored` shroud (`1`) and `Visible` (`2`), and `IsoRenderer` renders `Unexplored` preview tiles with neutral fog shading instead of green/red obstacle hints (pinned in **Task 1**, **Task 2**, & **Task 4**).
4. **Rotated chunk skipping & multi-angle fog shroud:** Across all 4 camera rotations (`0..3`) and wide `432×312` zoom, 100%-unexplored rotated chunks never allocate/paint, visible chunks stay cached without unit-walk invalidation, and `tileToIso(..., rot)` fog diamonds align seamlessly with tile elevation/boundaries (pinned in **Task 2**).
5. **Simultaneous Chronicle FIFO bursts:** Two milestones occurring on the same tick queue in FIFO order inside `ChronicleQueue` / `#chronicle`, render the first with `+1 în coadă`, allow early tap-to-dismiss advance, suppress duplicate `id`s while active/queued, and enforce `MAX_CHRONICLE_QUEUE = 12` (pinned in **Task 3** & **Task 4**).

---

### Task 1: Deterministic `FogOfWar`, `Vedenie` Command, `Explored`-Only Placement & Snapshots

**Files:**
- Create: `src/sim/fog.ts`
- Modify: `src/data/churches.ts`
- Modify: `src/sim/world.ts`
- Test: `tests/sim.test.ts`, `tests/net.test.ts`, `tests/perf/sim.perf.ts`

**Interfaces:**
- Produces in `src/sim/fog.ts`:
  - `export type FogState = 0 | 1 | 2;`
  - `export function unitSightRadius(kind: UnitKind, hasTintaSticla: boolean): number`
  - `export function buildingSightRadius(kind: BuildingKind, done: boolean): number`
  - `export function encodeExploredRle(cells: Uint16Array): number[]`
  - `export function decodeExploredRle(rle: readonly number[], cells: Uint16Array): void`
  - `export function exploredChecksum(cells: Uint16Array): number`
  - `export class FogOfWar { readonly width: number; readonly height: number; readonly cells: Uint16Array; version: number; recompute(units, buildings, hasTechFn): void; stateOf(faction: FactionId, tx: number, ty: number, revealAll?: boolean): FogState; isExploredOrVisible(faction: FactionId, tx: number, ty: number): boolean; bumpVersion(): void; }`
- Produces in `src/data/churches.ts`:
  - `VEDENIE_COST = 35`, `VEDENIE_DURATION_TICKS = 150`, `VEDENIE_COOLDOWN_TICKS = 900`
- Produces on `World` (`src/sim/world.ts`):
  - `Command` union extended with `{ readonly type: 'vedenie'; readonly faction: FactionId; readonly buildingId: number }`
  - `SimEvent` union extended with `{ readonly type: 'vedenie'; readonly faction: FactionId; readonly buildingId: number }`
  - `WorldSnapshot` optional `exploredRle?`, `vedenieTicks?`, `vedenieCooldown?`
  - Public methods: `ensureFog(): void`, `fogVersion(): number`, `fogState(faction: FactionId, tx: number, ty: number): FogState`, `isTileExploredOrVisible(faction: FactionId, tx: number, ty: number): boolean`, `isUnitVisibleTo(viewer: FactionId, target: Unit): boolean`, `isBuildingVisibleTo(viewer: FactionId, b: Building): boolean`, `canVedenie(faction: FactionId, building: Building): boolean`

- [ ] **Step 1: Write failing Fog, Vedenie, RLE & Lockstep tests in `tests/sim.test.ts`, `tests/net.test.ts`, and `tests/perf/sim.perf.ts`**

Add tests pinning:
- Vision radii & 3-state transitions (`0 -> 2 -> 1`): `iscoada` (`11`) > `tun` (`8`) = `calaras` (`8`) = `arcas` w/ `tinta_sticla` (`8`) > `ostas`/`arcas`/`preot`/`stegar`/`smecher` (`7`) > `taran`/`berbec` (`6`); buildings `turn` (`12`) > `curte`/`monument_0..4` (`9`) > `biserica`/`mall` (`8`) > military (`7`) > eco (`6`) > `zid`/`poarta`/`pod`/unfinished (`4`). Walking `iscoada` away downgrades tiles `2 -> 1` cleanly.
- `Explored`-only `canPlace(..., faction)`: `canPlace('casa', tx, ty, 'moldova')` returns `false` on `Unexplored` (`0`), `true` on `Explored` (`1`) and `Visible` (`2`), while 3-arg `canPlace(kind, tx, ty)` without `faction` stays backward-compatible. *(Check existing `tests/sim.test.ts` lines 2939, 3644–3667 where 4-arg `canPlace(..., 'moldova')` is called — ensure test fixtures explore/place a unit near those coordinates if any fell outside starting court vision.)*
- `Vedenie` lifecycle & Review Focus #2: `canVedenie` requires finished friendly `'biserica'`, `35` `credinta`, and `vedenieCooldown === 0`; issuing `'vedenie'` deducts `35 Credință`, sets `vedenieTicks = 150`, `vedenieCooldown = 900`, emits `'vedenie'`, makes `fogState` return `2` map-wide, and on tick `150` drops previously unseen tiles back to `0` while bumping `fogVersion()`.
- Serialization & Review Focus #1: `encodeExploredRle`/`decodeExploredRle` round-trip preserves exact bits & shrinks `432×312` cells cleanly; pre-#4b-1 legacy `WorldSnapshot` omitting `exploredRle`/`vedenieTicks`/`vedenieCooldown` loads cleanly and preserves `world.checksum()` on a second round-trip; `checksum()` detects `explored` & `vedenieTicks` changes.
- Lockstep parity (`tests/net.test.ts`): 2 peers issue scouting movement + `vedenie` charm and match `checksum()` & `fogVersion()` bit-identically.
- Perf benchmark (`tests/perf/sim.perf.ts`): `432×312` `FogOfWar.recompute` + `encodeExploredRle` stays well under `< 5ms` budget (`expected < 3ms` typical).

- [ ] **Step 2: Run targeted tests to verify RED**

Run: `npx.cmd vitest run tests/sim.test.ts -t "fog of war|vedenie"`  
Expected: FAIL because `src/sim/fog.ts` and `World` fog methods do not exist yet.

- [ ] **Step 3: Implement `src/sim/fog.ts`, `src/data/churches.ts` constants, and `src/sim/world.ts` integration**

- Implement bitpacked `Uint16Array` `FogOfWar`, cached integer `diskOffsets`, `encodeExploredRle`/`decodeExploredRle`, and FNV-1a `exploredChecksum` in `src/sim/fog.ts`.
- Export `VEDENIE_COST`, `VEDENIE_DURATION_TICKS`, `VEDENIE_COOLDOWN_TICKS` in `src/data/churches.ts`.
- Integrate `fog: FogOfWar`, `fogDirty`, `vedenieTicks`, `vedenieCooldown`, `applyVedenie`, dirty flags in `walk()`/`spawnUnit`/`placeBuilding`/`finishBuilding`/`stepConvert`/`removeDead`/`completeResearch('tinta_sticla')`/`step()` (`vedenieTicks` decrement), `canPlace` `fogState >= 1` guard when `faction` is passed, `toSnapshot`/`fromSnapshot` RLE + legacy fallback, and `checksum()` in `src/sim/world.ts`.

- [ ] **Step 4: Run Gate 1 (`typecheck` + `test` + `test:perf:sim`)**

Run: `npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }; if ($LASTEXITCODE -eq 0) { npm.cmd run test:perf:sim }`  
Expected: `tsc --noEmit` clean, all Vitest tests pass, and all perf benchmarks pass within budget.

- [ ] **Step 5: Commit Task 1**

```powershell
git add src/sim/fog.ts src/data/churches.ts src/sim/world.ts tests/sim.test.ts tests/net.test.ts tests/perf/sim.perf.ts
git commit -m "feat(sim): add bitpacked 3-state fog of war, church vedenie charm and RLE snapshots"
```

---

### Task 2: Fog-Aware Chunk Culling, Batched Shroud & Cached Minimap (`src/render/IsoRenderer.ts`, `src/ui/minimap.ts`)

**Files:**
- Modify: `src/render/IsoRenderer.ts`
- Modify: `src/ui/minimap.ts`
- Test: `tests/iso.test.ts`

**Interfaces:**
- Consumes: `World.ensureFog()`, `World.fogVersion()`, `World.fogState()`, `World.isTileExploredOrVisible()`, `World.isUnitVisibleTo()`, `World.isBuildingVisibleTo()`, `IsoFrameState.player`.
- Produces:
  - `PlacementPreview` tiles carry optional `readonly unexplored?: boolean` (for neutral unexplored rendering without green/red terrain leaks).
  - `IsoRenderer.render(state: IsoFrameState & { readonly showFog?: boolean })` — uses `state.player` when `state.showFog !== false` (or `IsoFrameState.fogViewer?: FactionId` optional field so existing unit tests passing mock `player` keep working cleanly, while `GameSession` always passes `fogViewer: this.player`! **Design note:** Using `fogViewer?: FactionId` on `IsoFrameState` makes existing 20+ unit tests in `tests/iso.test.ts` pass unmodified AND cleanly isolates opt-out in tests, while `GameSession` ALWAYS passes `fogViewer: this.player`!).
  - `Minimap.render(view, rotation = 0, viewer?: FactionId)` — keeps 1–2 arg compatibility, caches darkened `foggedBase` per `world.fogVersion()`, hides fogged enemy units/buildings, keeps Faith Victory 60s countdown pulse visible through fog.

- [ ] **Step 1: Write failing renderer & minimap fog tests in `tests/iso.test.ts`**

Add tests pinning Review Focus #2, #3, #4:
- **Chunk culling across rotations (`0..3`):** Rendering with `fogViewer: 'moldova'` only paints/caches terrain chunks intersecting `Explored`/`Visible` tiles and skips 100%-unexplored chunks; enabling `vedenieTicks.moldova = 10` paints the rest, and letting `vedenieTicks` expire to `0` restores fog shroud on previously unseen tiles (`fogVersion` bumped).
- **Entity & placement filtering:** Enemy units & buildings on `Explored`/`Unexplored` tiles are excluded from `lastUnits`/`lastBuildings` picking lists, while friendly units & buildings remain pickable; `PlacementPreview` tiles marked `unexplored: true` skip green/red obstacle tinting.
- **Minimap fog cache:** `Minimap.render(..., rot, 'moldova')` rebuilds darkened pixels only when `fogVersion()` changes, hides fogged enemy units/buildings, and still draws Faith Victory `faithCountdown > 0` church golden pulse through fog.

- [ ] **Step 2: Run targeted tests to verify RED**

Run: `npx.cmd vitest run tests/iso.test.ts -t "fog of war"`  
Expected: FAIL because chunk skipping, batched shroud, and minimap fog do not exist yet.

- [ ] **Step 3: Implement Fog rendering in `src/render/IsoRenderer.ts` and `src/ui/minimap.ts`**

- In `src/render/IsoRenderer.ts`:
  - Check `const viewer = state.fogViewer;` (`world.ensureFog()` if `viewer`).
  - Before `getOrBuildChunk` in `render()`, when `viewer && world.vedenieTicks[viewer] === 0`, test chunk `(cx, cy)`'s unrotated tiles `(tx, ty)` via `world.isTileExploredOrVisible(viewer, tx, ty)` — skip completely unexplored chunks without allocating/painting canvas!
  - Cull trees (`world.fogState(viewer, tx, ty) === 0`), enemy buildings (`!world.isBuildingVisibleTo`), enemy units (`!world.isUnitVisibleTo`), enemy arrows/smoke/sparks cleanly.
  - Render the 2-pass batched Fog Shroud (`#141210` for `Unexplored`, `rgba(14, 12, 10, 0.52)` for `Explored` non-`Visible`) over `[minRx..maxRx] × [minRy..maxRy]` using `tileToIso(..., rot)`.
  - Draw `placement.tiles` with neutral muted overlay when `t.unexplored` is true.
- In `src/ui/minimap.ts`:
  - Cache `foggedBase` rebuilt on `world.fogVersion()` or `viewer` change (`Unexplored` `[20, 18, 16]`, `Explored` `floor(rgb * 0.48)`, `Visible` full RGB); filter hidden enemy buildings/units; preserve Faith countdown golden pulse.

- [ ] **Step 4: Run Gate 2 (`typecheck` + `test` + `build`)**

Run: `npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }; if ($LASTEXITCODE -eq 0) { npm.cmd run build }`  
Expected: `tsc --noEmit`, Vitest, and `vite build` all pass.

- [ ] **Step 5: Commit Task 2**

```powershell
git add src/render/IsoRenderer.ts src/ui/minimap.ts tests/iso.test.ts
git commit -m "feat(render): add unexplored chunk culling, batched fog shroud and fogged minimap"
```

---

### Task 3: Chronicle Achievement & Joke Banner Queue (`src/ui/chronicle.ts`, `index.html`, `src/ui/hud.ts`, `src/ui/hud.css`)

**Files:**
- Create: `src/ui/chronicle.ts`
- Modify: `index.html`
- Modify: `src/ui/hud.ts`
- Modify: `src/ui/hud.css`
- Test: `tests/chronicle.test.ts`

**Interfaces:**
- Produces in `src/ui/chronicle.ts`:
  - `export type ChronicleTone = 'monument' | 'church' | 'era' | 'vedenie' | 'faith' | 'elimination';`
  - `export interface ChronicleEntry { readonly id?: string; readonly faction: FactionId; readonly factionName: string; readonly color: string; readonly title: string; readonly joke: string; readonly tone: ChronicleTone; readonly durationMs?: number; }`
  - `export const CHRONICLE_DEFAULT_MS = 6500;`
  - `export const MAX_CHRONICLE_QUEUE = 12;`
  - `export class ChronicleQueue` (`enqueue(entry, nowMs)`, `tick(nowMs)`, `dismissActive(nowMs)`, `clear()`, `get active()`, `get pendingCount()`)
- Produces in `src/ui/hud.ts`:
  - `HudCallbacks`: optional `onVedenie?: () => void` or uses existing `onAction('vedenie')` cleanly
  - `Hud.pushChronicle(entry: ChronicleEntry, nowMs: number): boolean`
  - `Hud.updateChronicle(nowMs: number): void`
  - `Hud.clearChronicle(): void`
  - `Hud.chronicleState(): { active: ChronicleEntry | null; pendingCount: number }`

- [ ] **Step 1: Write failing unit tests in `tests/chronicle.test.ts`**

Add tests pinning Review Focus #5:
- Single `enqueue` activates immediately for `6500ms` (`pendingCount === 0`), expires cleanly when `tick(now + 6500)` runs.
- Enqueuing 2 simultaneous entries activates #1 with `pendingCount === 1`, automatically advances to #2 on expiry, and supports early advance via `dismissActive(now)`.
- Duplicate `id` rejection while active or queued, re-enqueue allowed once expired/dismissed.
- Queue cap `MAX_CHRONICLE_QUEUE = 12` drops oldest pending entry without dropping `active`.

- [ ] **Step 2: Run targeted tests to verify RED**

Run: `npx.cmd vitest run tests/chronicle.test.ts`  
Expected: FAIL because `src/ui/chronicle.ts` does not exist yet.

- [ ] **Step 3: Implement `src/ui/chronicle.ts`, `#chronicle` DOM container & `Hud` integration**

- Implement pure `ChronicleQueue` in `src/ui/chronicle.ts` (zero DOM dependency).
- Add `<aside id="chronicle" class="hidden" aria-live="polite" aria-label="Cronica Țării"></aside>` in `index.html` right after `#haraci-box`.
- Style `#chronicle` in `src/ui/hud.css` in `grid-row: 3; grid-column: 3; justify-self: end; align-self: start;` (desktop) and `grid-row: 3; grid-column: 1 / 4; justify-self: end;` on `@media (max-width: 900px)` so it never collides with `#topbar`, `#info`, `#haraci-box`, `#minimap`, `#toast`, or `#actions`, rendering title, joke body, faction accent bar, `+N în coadă` badge, and tap-to-dismiss interaction cleanly.
- Wire `ChronicleQueue` DOM rendering into `Hud` (`pushChronicle`, `updateChronicle`, `clearChronicle`, `chronicleState`, click listener on `#chronicle` dismissing active entry cleanly via `performance.now()`).

- [ ] **Step 4: Run Gate 3 (`typecheck` + `test` + `build`)**

Run: `npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }; if ($LASTEXITCODE -eq 0) { npm.cmd run build }`  
Expected: `tsc --noEmit`, Vitest (all 6 files), and `vite build` pass.

- [ ] **Step 5: Commit Task 3**

```powershell
git add src/ui/chronicle.ts index.html src/ui/hud.ts src/ui/hud.css tests/chronicle.test.ts
git commit -m "feat(ui): add Cronica FIFO joke & milestone side-banner queue"
```

---

### Task 4: Wire Fog, `Vedenie`, `Cronica` Broadcasts & Playwright E2E (`src/render/GameSession.ts`, `tests/e2e/boot-and-ui.spec.ts`)

**Files:**
- Modify: `src/render/GameSession.ts`
- Test: `tests/e2e/boot-and-ui.spec.ts`

**Interfaces:**
- Consumes: `World` fog/vedenie APIs (Task 1), `IsoRenderer.render(..., { fogViewer })`, `Minimap.render(..., viewer)` (Task 2), `Hud.pushChronicle`/`updateChronicle`/`chronicleState` (Task 3), `VEDENIE_COST` (`src/data/churches.ts`), `CHURCHES`, `monumentProfile`, `ERAS`.
- Produces:
  - `window.__unirea.getState()` extended with `vedenieTicks`, `chronicleActive`, `chroniclePending`.

- [ ] **Step 1: Wire Fog, Placement, `Vedenie` & `Cronica` in `src/render/GameSession.ts`**

- Pass `fogViewer: this.player` inside `renderer.render(...)` and `this.player` inside `minimap.render(...)`.
- In `placementPreview()` & `validateLineTiles()`: check `this.world.fogState(this.player, tx, ty) === 0` to mark `unexplored: true` (suppressing red/green obstacle leaks over `Unexplored` tiles and disabling placement/line-drag onto `Unexplored` tiles).
- In `handleTap()` & `bubblePosition()`: ignore hidden `groundBuilding` when `!this.world.isBuildingVisibleTo(this.player, groundBuilding)` so tapping fogged tiles issues normal movement, and return `undefined` in `bubblePosition()` for hidden enemy units/buildings.
- In `actionButtons()` & `handleAction()`: add `'vedenie'` button on selected finished friendly `'biserica'` alongside `'blessing'` (`label: 'Vedenie'`, cooldown or `'35 Credință · 15s'`), handling `{ type: 'vedenie', faction: this.player, buildingId }`; include `Vedenie: Xs` in `objectiveText()` while `vedenieTicks[this.player] > 0`.
- In `handleEvent()` & `step()`/`frame()`:
  - Call `this.hud.updateChronicle(now)` in frame loop.
  - Route the 8 global milestone events (`monumentFinished`, `built` Church / Mall / Era 4 `grajd` Service Auto, `era` advance, `vedenie`, `faithCountdown` `started: true`, `eliminated`) into `this.hud.pushChronicle(...)` per Spec §6.2, removing duplicate `#toast` calls for those 8 while keeping `#toast` for local action prompts, `monumentStarted`, `faithCountdown` interrupted, and persistent Victory/Defeat banners (including local player defeat when `this.player` is eliminated).

- [ ] **Step 2: Update & add Playwright E2E coverage in `tests/e2e/boot-and-ui.spec.ts`**

- Update existing `faithCountdown` (`line 806`) and `monumentFinished` (`line 920`) assertions to check `#chronicle` (instead of overwritten `#toast`), and reveal the target court (e.g., via `iscoada` or `vedenie`) in the Priest escort test (`lines 750–796`) before tapping the rival court.
- Add comprehensive E2E test verifying:
  - Distant rival court/units start hidden under Fog of War (`fogState === 0`), placement ghost over unexplored tile reports blocked/`unexplored`, and scouting with `iscoada` reveals them.
  - Casting `Vedenie` from selected `Biserică` deducts `35 Credință`, lifts Fog of War for `15s` (`vedenieTicks`), displays `#chronicle`, and reverts unscouted tiles back to `0` on expiry.
  - Two simultaneous global milestones (e.g. `monumentFinished` + `built` `biserica`) queue in FIFO order (`#chronicle` visible with `+1 în coadă` badge, does not overlap `#minimap`/`#haraci-box`/`#actions`), and clicking `#chronicle` advances cleanly to the second joke—with zero `pageerror`, `console.error`, or `/voices/` 4xx HTTP errors.

- [ ] **Step 3: Run Final Gate 4 (`npm run verify` + `npm run test:e2e`)**

Run: `npm.cmd run verify; if ($LASTEXITCODE -eq 0) { npm.cmd run test:e2e }`  
Expected: `tsc --noEmit` clean, all Vitest & perf benchmarks pass, `vite build` succeeds, and all active Chromium E2E tests in `tests/e2e/boot-and-ui.spec.ts` pass (`multiplayer-lockstep.spec.ts` skipped locally without `E2E_ENABLE_RELAY=1`).

- [ ] **Step 4: Commit Task 4**

```powershell
git add src/render/GameSession.ts tests/e2e/boot-and-ui.spec.ts
git commit -m "feat(hud,e2e): wire fog picking, vedenie controls, cronica broadcasts and E2E"
```

---

## Self-Review Check (Completed Inline)
- **Spec coverage:** Spec §1–§7 (`src/sim/fog.ts`, RLE snapshots, vision radii, `Explored`-only placement, `vedenie`, chunk culling, batched shroud, minimap cache, `#chronicle` queue & 8 events, `#toast` separation, Vitest/Perf/Lockstep/E2E) map completely across Tasks 1–4.
- **Type & signature consistency:** Verified `FogOfWar`, `fogState`, `fogVersion`, `isUnitVisibleTo`, `isBuildingVisibleTo`, `IsoFrameState.fogViewer`, `PlacementPreview.unexplored`, `Minimap.render(view, rotation, viewer)`, `ChronicleQueue`, `Hud.pushChronicle`/`updateChronicle` across producer and consumer tasks.
- **Review Focus:** All 5 edge cases have explicit deterministic unit & E2E tests in Tasks 1–4.
