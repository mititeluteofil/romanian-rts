# Feature #4b-1 — Fog of War, Church `Vedenie` Reveal Charm & Chronicle Joke Queue

> **Status:** Approved  
> **Scope:** Feature **#4b-1** (foundation under **#4b-2 Satirical Campaign**). Built cleanly after PR #12 (`feat/military-roster` / `milestone-1-scaffold`).

---

## 1. Intent, Goals, Non-Goals & Anti-Goals

### Intent & Why
Right now every player sees the entire Romania map and every enemy unit or monument under construction from tick 0—making **`Iscoada`** (`speedPercent: 145`, low combat stats) and **`Turn de veghe`** feel decorative once defense isn't active, while hiding monumental milestones inside small ephemeral toasts that overwrite one another. Adding **performance-first 3-state Fog of War**, the Church **`Vedenie`** full-map reveal charm, and the **`Cronica` queued side-banner** gives scouting, towers, churches, and regional jokes real game-wide impact across **Skirmish, Peaceful, Multiplayer, and the upcoming `#4b-2` Campaign**.

### Goals
1. **3-State Fog of War (`Unexplored` → `Explored Shroud` → `Live Vision`)** across all game modes (`Skirmish`, `Peaceful`, `Multiplayer`, and `#4b-2` Campaign), powered by a fast bitpacked `FogOfWar` engine (`src/sim/fog.ts`) owned by `World` so unexplored chunks are skipped and fog overlays render in ~2 batched paths even on `432×312` maps.
2. **Church `Vedenie` Charm (`Biserică`):** A `35 Credință` active ability (`15s` duration, `90s` cooldown) that reveals the entire map for the casting faction while alerting rivals (*„Te spionează popa vecinului!”*).
3. **Chronicle (`Cronica`) Achievement & Joke Side-Banner Queue (`src/ui/chronicle.ts`):** A non-blocking FIFO queue of readable banner cards (`6.5s` each, tap-to-dismiss) broadcasting Monuments + jokes, Churches, Era advances, Mall / Era 4 `Service Auto`, Faith countdowns, `Vedenie` alerts, and Eliminations to every player.

### Non-Goals
- **#4b-2 Satirical Campaign:** Scenario definitions, objective scripting, and Campaign menu belong in the immediately following spec (`#4b-2`), which will use `#4b-1`'s `FogOfWar` and `ChronicleQueue`.
- **Explored Ghost-Building Snapshots:** Keeping explored shroud showing dimmed terrain/trees while hiding fogged enemy buildings & units avoids per-faction ghost snapshot arrays and complex invalidation.
- **Changing AI Decision Logic:** `SkirmishAi` stays untouched and deterministic (no maphack/fog changes needed to keep deterministic bots fast).

### Anti-Goals (Must Avoid)
- Re-painting terrain chunks when units walk (fog must render as a fast lightweight pass on top of cached terrain chunks, and completely unexplored chunks must skip painting).
- Calling `Math.random()`, `Date.now()`, DOM, or Canvas inside `src/sim/fog.ts` or `World`.
- Overlapping `#haraci-box`, `#minimap`, `#info`, or `#actions` with `#chronicle` on desktop (`1280×720`) or mobile (`360×640`).
- Blocking movement/attack orders onto unexplored/fogged tiles, or breaking existing `World` / Playwright E2E tests.

---

## 2. Approaches Considered & Chosen

### Approach 1A (Chosen) — Deterministic `src/sim/fog.ts` + Dedicated `src/ui/chronicle.ts`, Shipped Ahead of `#4b-2`
- **`src/sim/fog.ts`:** A single `Uint16Array(width * height)` stores Explored + Live Vision bits for all 6 factions using cached integer disk offsets and dirty-flagged recomputation, serialized compactly via RLE into `WorldSnapshot` and hashed in `World.checksum()`.
- **`src/render/IsoRenderer.ts` & `src/ui/minimap.ts`:** Skip painting 100%-unexplored terrain chunks, draw visible fog shrouds in two batched Canvas paths (compatible with all 4 camera rotations `0..3`), cache the darkened minimap image per `fog.version`, and filter non-visible enemy units, buildings, projectiles, sparks, smoke, and bubbles.
- **`src/ui/chronicle.ts`:** Headless-testable FIFO queue wired into `#chronicle` (grid row 3, column 3 — cleanly beneath `#haraci-box` and above `#actions`).
- **Why chosen:** Fastest runtime on `432×312` + Android WebView, 100% deterministic across multiplayer Lockstep and Save/Resume, and gives `#4b-2` Campaign ready-made scouting & story-announcement rails.

### Approach 2 (Rejected) — Client-Only Fog in `IsoRenderer`
- Computing visibility only in `IsoRenderer` would lose explored fog on Save/Resume and prevent `#4b-2` Campaign scripts or `world.checksum()` from inspecting scouted vision cleanly.

---

## 3. Fog of War Architecture & Performance (`src/sim/fog.ts`, `src/sim/world.ts`)

### 3.1 Bitpacked Data Layout
- `export type FogState = 0 | 1 | 2;` where `0 = Unexplored`, `1 = Explored`, `2 = Visible`.
- Single `readonly cells: Uint16Array` of length `width * height` (up to `432 × 312 = 134,784` entries ≈ `263 KB`):
  - **Low bits (`0..5`):** Explored bit per `ALL_FACTION_IDS` index (`bit = 1 << factionIndex`). Once explored, remains `1`.
  - **High bits (`8..13`):** Currently visible bit per `ALL_FACTION_IDS` index (`bit = 1 << (factionIndex + 8)`). Cleared and stamped on recompute.
- Precomputed static disk table `diskOffsets(radius: number): ReadonlyArray<readonly [number, number]>` cached by integer radius (`dx * dx + dy * dy <= radius * radius`), allocating zero arrays per tick.

### 3.2 Vision Radii Table
Computed deterministically from living units (`u.hp > 0`) and buildings (`b.hp > 0`):

| Source | Kind | Vision Radius (tiles) | Notes |
| :--- | :--- | :---: | :--- |
| **Units** | `iscoada` | **`11`** | Primary mobile scout |
| | `calaras`, `tun` | **`8`** | Fast raiders & long-range siege spotter |
| | `ostas`, `arcas`, `preot`, `stegar`, `smecher` | **`7`** | **`arcas` gets `+1` (`8`)** when faction researched `tinta_sticla` |
| | `berbec`, `taran` | **`6`** | Workers & slow melee rams |
| **Buildings** (`done: true`) | `turn` | **`12`** | Watchtower frontier vision |
| | `curte`, `monument_0..4` | **`9`** | Town centers & grand landmarks (center of `3×3` footprint) |
| | `biserica`, `mall` | **`8`** | Tall centers |
| | `tabara`, `poligon`, `grajd`, `asediu` | **`7`** | Military hubs |
| | `han`, `bloc`, `casa`, `cazan`, `gater`, `cherhana`, `livada` | **`6`** | Economy & housing |
| | `zid`, `poarta`, `pod` | **`4`** | Perimeter walls, gates & bridges |
| **Building Sites** (`done: false`) | Any unfinished blueprint | **`4`** | Construction site sight |

- **Center rounding:**
  - Unit tile: `Math.floor(u.x / SUB)`, `Math.floor(u.y / SUB)` clamped to map bounds.
  - Multi-tile building center tile: `b.tx + (BUILDINGS[b.kind].size >> 1)`, `b.ty + (BUILDINGS[b.kind].size >> 1)`.
- **Church `Vedenie` Reveal (`vedenieTicks[faction] > 0`):**
  - While `vedenieTicks[faction] > 0`, `world.fogState(faction, tx, ty)` returns **`2` (`Visible`)** for every in-bounds tile (`0..width-1`, `0..height-1`) **without** permanently setting `explored` bits across the whole map *(Design call — keeps `Iscoada` and repeat casts valuable after the 15s reveal fades)*.

### 3.3 Dirty Recompute & Public `World` Queries
- Track `private fogDirty = true` (and monotonic `version` counter inside `FogOfWar`, incremented only on recompute or `vedenie` toggle).
- Mark `this.fogDirty = true` inside `World` when:
  - Constructor / `fromSnapshot` initializes the map
  - A unit crosses into a new tile inside `walk()`, or a unit spawns (`spawnUnit`), converts (`stepConvert`), or dies (`removeDead`)
  - A building is placed (`placeBuilding`), finished (`finishBuilding`), or destroyed (`removeDead`)
  - `completeResearch` unlocks `'tinta_sticla'`
  - `vedenie` activates or `vedenieTicks[f]` counts down to `0` (`step()`)
- `ensureFog()` runs `this.fog.recompute(this.units, this.buildings, this.era, this.researched)` lazily before rendering/queries or once at the end of `step()` whenever `fogDirty` is true (zero cost on calm ticks; `< 0.2ms` when recomputed).
- Public read helpers on `World`:
  - `fogState(faction: FactionId, tx: number, ty: number): FogState` (respects `vedenieTicks[faction] > 0`).
  - `isUnitVisibleTo(viewer: FactionId, target: Unit): boolean` (`target.faction === viewer || this.fogState(viewer, Math.floor(target.x / SUB), Math.floor(target.y / SUB)) === 2`).
  - `isBuildingVisibleTo(viewer: FactionId, b: Building): boolean` (`b.faction === viewer`, OR `vedenieTicks[viewer] > 0`, OR any tile `(b.tx + dx, b.ty + dy)` in its `size × size` footprint has `fogState(viewer, ...) === 2`).
  - *(Garrison / chunk helpers)* `isTileExploredOrVisible(viewer: FactionId, tx: number, ty: number): boolean`.

### 3.4 RLE Serialization & Checksum (`src/sim/fog.ts`, `src/sim/world.ts`)
- Add compact pure-TS RLE codec in `src/sim/fog.ts`:
  - `encodeExploredRle(cells: Uint16Array): number[]` → pairs `[low6BitMask, runLength, ...]` across `0..cells.length - 1`.
  - `decodeExploredRle(rle: readonly number[], cells: Uint16Array): void` → restores low 6 explored bits deterministically (ignoring truncated/out-of-bounds input cleanly).
  - `exploredChecksum(cells: Uint16Array): number` → FNV-1a integer hash of explored masks across `cells` (independent of live temporary `vedenie` override).
- `WorldSnapshot` adds optional fields:
  ```ts
  readonly exploredRle?: readonly number[];
  readonly vedenieTicks?: Record<FactionId, number>;
  readonly vedenieCooldown?: Record<FactionId, number>;
  ```
- Backward compatibility (`fromSnapshot()`):
  - `vedenieTicks[f] = snap.vedenieTicks?.[f] ?? 0`
  - `vedenieCooldown[f] = snap.vedenieCooldown?.[f] ?? 0`
  - If `snap.exploredRle` exists, decode it before calling `fogDirty = true; ensureFog()`. If omitted (legacy v1 save), `ensureFog()` cleanly initializes explored + visible tiles around all living units & buildings.
- `World.checksum()` folds in `vedenieTicks[f]`, `vedenieCooldown[f]`, and `this.fog.exploredChecksum()`.

---

## 4. Church `Vedenie` Reveal Charm (`src/data/churches.ts`, `src/sim/world.ts`, `src/render/GameSession.ts`)

### 4.1 Constants & Simulation API
- Export in `src/data/churches.ts`:
  - `export const VEDENIE_COST = 35;`
  - `export const VEDENIE_DURATION_TICKS = 150;` *(15s at `TICK_RATE = 10`)*
  - `export const VEDENIE_COOLDOWN_TICKS = 900;` *(90s cooldown)*
- Add command union to `Command` (`src/sim/world.ts`):
  - `| { readonly type: 'vedenie'; readonly faction: FactionId; readonly buildingId: number }`
- Add per-faction state on `World`:
  - `readonly vedenieTicks: Record<FactionId, number> = perFaction(() => 0);`
  - `readonly vedenieCooldown: Record<FactionId, number> = perFaction(() => 0);`
  - Decremented every tick in `World.step()`. When `vedenieTicks[f]` hits `0`, set `this.fog.bumpVersion()` (or `this.fogDirty = true`) so renderer & minimap snap back immediately!
- Add `World.canVedenie(faction: FactionId, building: Building): boolean`:
  - `building.done && building.hp > 0 && building.kind === 'biserica' && building.faction === faction && this.stock[faction].credinta >= VEDENIE_COST && this.vedenieCooldown[faction] === 0` *(allows recasting even after earlier cooldown ends; button also displays remaining active seconds if `vedenieTicks > 0`)*.
- `applyVedenie(faction, buildingId)`:
  - Deducts `VEDENIE_COST`, sets `vedenieTicks[faction] = VEDENIE_DURATION_TICKS`, `vedenieCooldown[faction] = VEDENIE_COOLDOWN_TICKS`, bumps fog version (`fogDirty = true`), and pushes `{ type: 'vedenie', faction, buildingId }`.
- Add `| { readonly type: 'vedenie'; readonly faction: FactionId; readonly buildingId: number }` to `SimEvent`.

### 4.2 HUD, Controls & Audio
- In `GameSession.actionButtons()` for a selected friendly finished `'biserica'`:
  - Alongside `'bless'` (*Slujbă de protecție*), add button `'vedenie'`:
    - `label`: `'Vedenie'`
    - `detail`: `world.vedenieCooldown[player] > 0 ? \`Aștepți \${Math.ceil(world.vedenieCooldown[player] / TICK_RATE)}s\` : \`\${VEDENIE_COST} Credință · 15s\``
    - `enabled`: `world.canVedenie(player, building)`
- Handle `'vedenie'` in `GameSession.handleAction()`: issues `{ type: 'vedenie', faction: this.player, buildingId }`, closes/plays `'select'`.
- While `world.vedenieTicks[this.player] > 0`, show `Vedenie: ${sec}s` in `GameSession.objectiveText()` alongside Faith countdown info.
- In `GameSession.handleEvent()` on `'vedenie'`:
  - Plays `'blessing'` SFX & Priest `'chant'` voice if caster is `this.player` (or plays subtle `'haraci'` / bell chime + rival spying `#chronicle` card if another live faction cast it — no duplicate `#toast`).

---

## 5. Performance-First Fog Rendering (`src/render/IsoRenderer.ts`, `src/ui/minimap.ts`, `src/render/GameSession.ts`)

### 5.1 Terrain Chunk Culling & Batched Fog Shroud (`src/render/IsoRenderer.ts`)
- Extend `IsoRenderer.render(world, selectedUnits, selectedBuilding, now, placement?, viewerFaction?: FactionId)`:
  - Call `world.ensureFog()` if needed. Resolve active `viewer = viewerFaction` (optional param so unit tests / callers omitting it see everything cleanly for backward compatibility).
  - **Chunk skipping:** Inside the terrain chunk visibility pass, if `viewer` is provided and `world.vedenieTicks[viewer] === 0`, check whether any tile `(tx, ty)` inside chunk `(cx, cy)` (unrotated via `unrotateTile`) has `world.isTileExploredOrVisible(viewer, tx, ty)`. If ALL tiles in the chunk are `Unexplored`, **skip building and drawing that terrain chunk**! *(Zero wasted canvas allocations on unseen halves of `432×312` maps!)*
  - **Visible entity & VFX culling:** When `viewer` is provided:
    - Forest tree clusters (`Terrain.Forest` outside chunks? Note trees draw per-tile or in entity sort): draw a tree cluster at `(tx, ty)` ONLY if `world.fogState(viewer, tx, ty) !== 0` (`Explored` trees stay dimmed by the shroud pass!).
    - Units (`world.units`), buildings (`world.buildings`), arrows (`this.arrows`), smoke (`this.smokePuffs`), sparks (`this.sparks`), and HUD speech bubbles (`GameSession.bubblePosition`): render/show **only** if `isUnitVisibleTo` / `isBuildingVisibleTo` / `fogState(viewer, tx, ty) === 2` (for enemy projectiles/sparks/smoke; friendly projectiles remain visible!).
  - **2-Pass Batched Fog Shroud Overlay:**
    - After terrain, trees, and entities (or right after ground buildings/units & before screen overlays/markers), over ONLY the visible viewport rotated bounds `[minRx..maxRx] × [minRy..maxRy]`:
      - Build **one** Canvas `Path2D` (or `ctx.beginPath()`) for `fogState === 0` (`Unexplored`, filled with solid `#141210` matching background + tiny padding to eliminate subpixel seams) and **one** batched path for `fogState === 1` (`Explored`, filled with `rgba(14, 12, 10, 0.52)`), projecting corners via `tileToIso(..., rot)`!
      - Works cleanly at `zoom = 0.32..2.0` and all 4 rotations `rot = 0..3`, with zero terrain chunk invalidation when units move.

### 5.2 Fog-Aware Entity Picking, Building Placement & Tap Orders (`src/sim/world.ts`, `src/render/IsoRenderer.ts`, `src/render/GameSession.ts`)
- Pass `this.player` into `this.renderer.render(...)` (`IsoRenderer` already excludes hidden enemies from `this.lastUnits` / `this.lastBuildings` during `render()`).
- Additionally, in `GameSession.handleTap()`: guard `groundBuilding` (`this.world.buildingAt(tx, ty)`) with `if (groundBuilding && !this.world.isBuildingVisibleTo(this.player, groundBuilding))` so tapping a fogged tile with an undiscovered enemy court does **not** select/target that hidden building—instead, selected units receive a normal `move` order toward `(tx, ty)`.
- **Explored-only Building Placement:** `World.canPlace(kind, tx, ty, faction, ...)` (when `faction` is supplied, preserving 3-arg headless calls without `faction`) requires every tile in the building's `size × size` footprint to have `this.fogState(faction, tx + dx, ty + dy) >= 1` (`Explored` or `Visible`). In `IsoRenderer` / `GameSession.placementPreview()`, render any `Unexplored` preview tile in neutral muted fog shading (never showing green/red terrain or obstacle leaks across pitch-black `Unexplored` tiles), while keeping `move` and `attackMove` orders unrestricted onto `Unexplored` tiles.
- Guard `GameSession.bubblePosition(key)` so bubbles keyed to non-visible enemy units/buildings return `undefined`.

### 5.3 Fog-Aware Minimap (`src/ui/minimap.ts`)
- Extend `Minimap.render(view, rotation = 0, viewer?: FactionId)`:
  - Preserve 1–2 arg compatibility (default `viewer = undefined` draws full un-fogged minimap).
  - When `viewer` is supplied, maintain a cached `foggedBase: ImageData` rebuilt ONLY when `world.fogVersion()` changes (`Unexplored` → `[20, 18, 16]`, `Explored` → `Math.floor(rgb * 0.48)`, `Visible` → full `this.base` RGB, respecting downsampled `displayScale`).
  - Filter minimap buildings & units via `world.isBuildingVisibleTo(viewer, b)` and `world.isUnitVisibleTo(viewer, u)`.
  - **Keep Faith Victory 60s pulsing beacon visible through fog** *(Design call — players must still see where the rival's Faith countdown church sits, just like Wonder countdown pings in classic RTSs)*.

---

## 6. Chronicle Achievement & Joke Side-Banner (`src/ui/chronicle.ts`, `index.html`, `src/ui/hud.ts`, `src/ui/hud.css`, `src/render/GameSession.ts`)

### 6.1 Queue State Machine (`src/ui/chronicle.ts`)
Pure TypeScript class `ChronicleQueue` (zero DOM dependency, independently testable) + thin DOM presenter `ChronicleBanner` (or combined cleanly with DOM optional):
```ts
export type ChronicleTone = 'monument' | 'church' | 'era' | 'vedenie' | 'faith' | 'elimination';

export interface ChronicleEntry {
  readonly id?: string;
  readonly faction: FactionId;
  readonly factionName: string;
  readonly color: string;
  readonly title: string;
  readonly joke: string;
  readonly tone: ChronicleTone;
  readonly durationMs?: number; // default 6500
}
```
- **Queue Behavior:**
  - `MAX_CHRONICLE_QUEUE = 12` (drops oldest pending entry if saturated, never drops active).
  - Deduplicates identical `id` while active or still pending (`if (entry.id && (active?.id === entry.id || queue.some(q => q.id === entry.id))) return false`).
  - `enqueue(entry, nowMs)`: if nothing is active, starts immediately (`startedAt = nowMs`, `expiresAt = nowMs + durationMs`); otherwise appends to FIFO queue.
  - `tick(nowMs)`: when `nowMs >= expiresAt`, advances to next queued item cleanly (setting `startedAt = nowMs`, `expiresAt = nowMs + durationMs`).
  - `dismissActive(nowMs)`: user clicks/taps the banner card to dismiss early and immediately advance to the next queued joke.

### 6.2 Which Events Feed `Cronica` (Broadcast to All Players)
Inside `GameSession.handleEvent(event, time)`:

| `SimEvent` | Condition | Chronicle Title | Chronicle Text / Joke |
| :--- | :--- | :--- | :--- |
| `monumentFinished` | Always (`profile` exists) | `${factionName} a inaugurat ${mProfile.name}` | `${mProfile.joke || mProfile.civBonus}` (`${mProfile.civBonus}` appended succinctly if short) |
| `built` | `b.kind === 'biserica'` | `${factionName} a sfințit ${churchName}` | `${CHURCHES[b.faction].joke}` |
| `built` | `b.kind === 'mall'` | `${factionName} a deschis Mall-ul` | `„Promoții la țăranii de azi și băieți de băieți!”` |
| `built` | `b.kind === 'grajd' && world.era[b.faction] >= 4` | `${factionName} a deschis Service Auto` | `„Mecanicii sunt gata — nu întreba de ITP!”` |
| `era` | `event.era >= 1` | `${factionName} → ${ERAS[event.era].name}` | `${ERAS[event.era].announcement}` |
| `vedenie` | `event.faction === player` vs rival | Caster: `Vedenie peste toată țara` / Rival: `${factionName} face Vedenie!` | Caster: `„Tot ce mișcă-n țară se vede 15 secunde!”` / Rival: `„Te spionează popa vecinului!”` |
| `faithCountdown` | `event.started === true` | `${factionName} aproape de Victorie prin Credință!` | `„60 de secunde până la mântuirea hărții — dărâmați-le biserica!”` |
| `eliminated` | Always | `${factionName} a rămas fără curte` | `${FACTIONS[event.faction].loseLine}` |

*(All `Cronica` items queue cleanly for all players—even if 2 AI factions finish monuments or churches on the exact same tick, players read every single card sequentially without misses!)*

**`#chronicle` vs `#toast` Ownership (Design rule):**
- `#chronicle` **replaces** duplicate bottom `#toast` banners for the 8 global milestone events above (`monumentFinished`, `built` Church / Mall / Era 4 Service Auto, `era`, `vedenie`, `faithCountdown` `started: true`, and `eliminated`).
- `#toast` remains dedicated to local action prompts, build/error feedback, `monumentStarted`, `faithCountdown` interrupted (`started: false`), and the persistent Victory/Defeat banner (including local player defeat when `this.player` is eliminated, plus `win` / `lose` SFX & voice).

### 6.3 DOM Layout & Styling (`index.html`, `src/ui/hud.ts`, `src/ui/hud.css`)
- Add `<aside id="chronicle" class="hidden" aria-live="polite" aria-label="Cronica Țării"></aside>` inside `#hud` after `#haraci-box`.
- Add `Hud.updateChronicle(now: number)` and `Hud.pushChronicle(entry: ChronicleEntry, now: number)` (and `Hud.clearChronicle()` on destroy/restart) + expose `chronicleActive` & `chroniclePending` in `window.__unirea.getState()` and `world.fogState` via `window.__unirea.world`.
- CSS in `src/ui/hud.css`:
  - `#chronicle`: `grid-row: 3; grid-column: 3; justify-self: end; align-self: start; width: min(320px, calc(100vw - 24px)); margin: 8px 12px 0 0; z-index: 14; pointer-events: auto; cursor: pointer;` with faction accent border (`border-left: 4px solid ...`), compact glass card styling matching `#info` / `#haraci-box`, header badge + `×` / `+N în coadă` pill when queued.
  - `@media (max-width: 900px)` & `480px`: `grid-row: 3; grid-column: 1 / 4; justify-self: end; width: min(290px, calc(100vw - 16px)); margin: 6px calc(8px + env(safe-area-inset-right)) 0 8px;` (never touching `#minimap`, `#haraci-box`, or `#actions`).

---

## 7. Verification Plan

1. **Vitest Simulation & Serialization (`tests/sim.test.ts`, `tests/net.test.ts`):**
   - `FogOfWar` 3-state transitions (`0 -> 2 -> 1`), circular vision radii (`iscoada = 11 > tun = 8 = tinta_sticla arcas > ostas = 7 > taran = 6`, `turn = 12 > curte = 9 > zid = 4`, unfinished blueprint `4`), `vedenie` temporary reveal (`150` ticks, does NOT permanently mark unexplored tiles `Explored`, `900`-tick cooldown, `35 Credință` cost), RLE `encodeExploredRle`/`decodeExploredRle` round-trip, legacy snapshot fallback without `exploredRle`, `world.checksum()` sensitivity, and `LockstepSink` determinism across scouting & `vedenie`.
2. **Renderer, Minimap & Chronicle Queue (`tests/iso.test.ts`, `tests/chronicle.test.ts`):**
   - `IsoRenderer` skips 100%-unexplored terrain chunks and culls fogged enemy entities/projectiles while keeping visible & player entities across rotations `0..3`.
   - `Minimap` caches darkened explored pixels and hides fogged enemy units/buildings while keeping active Faith countdown beacon pulsing.
   - `ChronicleQueue` FIFO ordering, `6500ms` expiry progression, early tap-to-dismiss advance, duplicate ID suppression, and `MAX_CHRONICLE_QUEUE = 12` overflow behavior.
3. **Perf (`tests/perf/sim.perf.ts`):**
   - Verify existing 5 benchmarks remain well under budget AND assert `FogOfWar` recompute + RLE encode on `432×312` stays under `5ms` per recompute.
4. **Playwright E2E (`tests/e2e/boot-and-ui.spec.ts`):**
   - Update existing `#toast` assertions for `faithCountdown` & `monumentFinished` (`lines 806, 920`) to verify `#chronicle`, and reveal/scout the rival court in the Priest escort test (`lines 750–796`) before tapping it.
   - Verify initial fog hides distant rival courts & units on the canvas/minimap and blocks placement on `Unexplored` tiles until scouted (`iscoada` or `Vedenie`), casting `Vedenie` reveals the rival for `15s` and enqueues a `Cronica` card, and queuing two simultaneous events (e.g. Monument + Church) renders `#chronicle` non-overlapping with `+1` queue count and advances cleanly on dismiss/timeout—all with zero `pageerror`, `console.error`, or `/voices/` 4xx responses.

---

## 8. Left to the Builder
- Exact alpha opacity / color ramp constants inside `IsoRenderer` fog shroud paths (`~#141210` unexplored, `rgba(14,12,10,0.52)` explored) and minimap explored dimming factor (`~0.48`), provided contrast cleanly distinguishes Unexplored vs Explored Shroud vs Live Vision.
- Exact slide/fade CSS transition timings for `#chronicle` cards (`~180ms` ease).
