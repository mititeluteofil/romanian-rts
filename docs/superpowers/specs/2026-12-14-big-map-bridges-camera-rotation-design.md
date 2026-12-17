# Design: Bigger Maps (Land & Water), Bridges & 90° Camera Rotation (`#3b`)

**Date:** 2026-12-14  
**Branch:** `feat/monuments-per-era`  
**Status:** Approved (companion spec to `#3` Monuments per Era)

---

## 1. Intent & Why

Once players build Homes, Churches, Watchtowers, Sawmills, Malls, and 5 Era Landmarks per principality, even the current large map (`216×156`) starts to feel cramped — and tactical choke points over rivers or angled mountainsides benefit hugely from **buildable bridges** and **90° camera rotation**.

This design upgrades map scale, river crossing strategy, and isometric viewport control without sacrificing 60fps performance or deterministic simulation:
1. **Bigger Maps (Land & Water):** Promote the current large map (`scale = 1.5`, `216×156`, 5 principalities) to **Small / Default (`Mică`)**, and add a **Big (`Mare`, `scale = 3.0`, `432×312` = 4× area of Small, right inside 3–5×)** map option with expanded Black Sea water margin and broader river basins. Keep `scale = 1` supported in the engine for legacy v1 saves and fast unit tests.
2. **Buildable Bridges (`pod`):** Add an era-tiered bridge (`Apărare` category, supports line-drag across rivers & fords) so players can construct fast crossing points over water and fords instead of crawling at `1/3` speed.
3. **4-Way 90° Isometric Camera Rotation:** Rotate the entire isometric world (`0 / 90° / 180° / 270°`) with `Q` / `E` hotkeys and compact HUD rotate pills (`⟲` / `⟳`), keeping crisp 2:1 diamond geometry, exact tile picking, Painter's depth sorting, and a live rotated camera quad + North compass arrow on the minimap.

---

## 2. Detailed Design

### 2.1 Bigger Maps (`src/data/romania.ts`, `src/sim/map.ts`, `src/sim/pathfinding.ts`, `src/ai/skirmish.ts`, `src/ui/minimap.ts`, `index.html`, `src/main.ts`)

#### Map Scale Presets
- **Simulation default:** Keep `generateRomania(seed, scale = 1)` default unchanged in `src/sim/map.ts` / `new World({ scale: 1 })` so existing deterministic simulation & checksum tests keep running fast at `144×104`.
- **Game / Menu Presets (`index.html`, `src/main.ts`):**
  - Replace the single `#menu-map-large` checkbox with a clean toggle / radio preset:
    - **`Mică (216×156)` (`scale = 1.5`, default):** All 5 playable principalities (including Oltenia), `33,696` tiles.
    - **`Mare (432×312 · 4×)` (`scale = 3.0`):** `134,784` tiles (`4×` tile area of `216×156`, `9×` of `144×104`) with ample space for 5-era Monument skylines, fortifications, naval/coastal bases, and long marches.
  - **Expanded Land & Water Geometry (`src/data/romania.ts` / `src/sim/map.ts`):**
    - Add a small eastern sea buffer (`SEA_EXTRA_LON` / `MAP_WIDTH` padding or extended `seaX` east margin on `scale >= 1.5` or proportionally via `LON_WEST`/`MAP_WIDTH`) — wait: preserve `MAP_WIDTH = 144, MAP_HEIGHT = 104` at `scale = 1` so existing `scale = 1` tests pass unmodified, and when `scale > 1`, ensure the Black Sea (`Terrain.Water`) along the Dobrogea coast spans generously out to the eastern/southern map border so Cherhana + coastal landmarks + river bridges over Danube/Siret/Prut/Olt/Mureș have wide water frontage!
    - Also scale town clearing radius (`Math.round(4 * scale)` when `scale > 1`) and add subtle extra forest clusters on plains on `scale >= 2.5` so big maps have proportional timber.
- **Performance Architecture for `432×312` (`134,784` tiles):**
  - **Zero-Allocation A\* (`src/sim/pathfinding.ts`):** Replace per-call `new Int32Array(size)` / `new Uint8Array(size)` inside `findPath()` with reusable module-level typed arrays + an incrementing `visitedGen: number` generation counter (`seen[i] === gen`) so `findPath` on a `134,784`-tile grid creates **zero GC pressure**.
  - **Scaled AI BFS (`src/ai/skirmish.ts`):** Scale the `forestByFoot` BFS cap proportionally (`Math.round(4000 * (map.width * map.height) / (144 * 104))`, capped reasonably e.g. `18000`) and keep `nearestPassable` / `nearestTile` bounded so 4-AI games on `432×312` stay snappy.
  - **Minimap Downsampling (`src/ui/minimap.ts`):** For `map.width > 240`, downsample terrain/building/unit rendering onto a capped `maxWidth = 216` canvas (`scaleFactor`) instead of creating a `432×312` `ImageData` per frame.
  - **Camera Zoom (`src/input/IsoCameraControls.ts`):** Allow `minZoom` to scale smoothly down to `0.35` on `432×312` so players can survey huge regions, while capping offscreen terrain chunk cache (`IsoRenderer.ts` LRU eviction at e.g. `120` chunks) so WebGL/Canvas2D memory stays bounded.

### 2.2 Buildable Bridges (`pod`) (`src/data/buildings.ts`, `src/sim/map.ts`, `src/sim/world.ts`, `src/render/isoSprites.ts`)

- **Definition (`src/data/buildings.ts`):**
  - Add `'pod'` to `BuildingKind`, `BUILDINGS`, and `BUILD_MENU`:
    - `name: 'Pod'`, `category: 'aparare'`, `era: 0`, `size: 1`, `costLemn: 20`, `buildTicks: 35`, `hp: 300`, `blocks: false`, `needsWaterOrFord: true` (new optional flag on `BuildingDef`), `trains: []`.
    - Description: *„Punte peste apă sau vad: treci cu oastea fără să înoți.”*
- **Placement Rules (`World.canPlace` / `src/sim/map.ts`):**
  - Valid ONLY on `Terrain.Water` or `Terrain.Ford` tiles (where `map.inBounds(tx, ty)`, not already occupied by a building, and not open deep ocean far from any shore: must be 4-way adjacent to either a passable tile (`Terrain.Grass` / `Terrain.Forest` / `Terrain.Ford`) OR an existing `'pod'` building — including an earlier blueprint in the same line-drag!).
  - Supports **line-drag placement** (`isWall` or `size === 1 && !def.blocks` / `kind === 'pod'`) so dragging across a river lays a continuous bridge span in one gesture!
- **Passability & Movement (`src/sim/map.ts`, `src/sim/world.ts`):**
  - Add `readonly bridge: Uint8Array` to `GameMap` (set `map.bridge[idx] = 1` when a `'pod'` finishes construction; cleared to `0` when destroyed).
  - Update `GameMap.costAt(x, y, forFactionCode?)`: if `this.bridge[i] === 1` (and not blocked by another building/enemy gate), return **`1`** (full grass movement speed even over `Terrain.Water` or `Terrain.Ford`!).
  - **Destruction safety:** When a finished `'pod'` is destroyed in `World.removeDead()`, clear `map.bridge[idx] = 0` and immediately check all living units standing on now-impassable `Terrain.Water` tiles, nudging them safely to `nearestPassable(this.map, tx, ty)` (preventing permanently trapped units!).
  - Rebuild `map.bridge` from finished `'pod'` buildings in `World.fromSnapshot()`, and hash `bridge` / `'pod'` state via existing `buildings` in `world.checksum()`.
- **Visuals (`src/render/isoSprites.ts`):**
  - Add era-tiered `'pod'` sprites (`buildingLookForEra('pod', era)`: `0` = wooden timber plank bridge with posts, `1` = stone arch bridge in Era 1–2, `2` = steel/concrete highway deck in Era 3–4).

### 2.3 4-Way 90° Isometric Camera Rotation (`src/render/elevation.ts`, `IsoCameraControls.ts`, `IsoRenderer.ts`, `minimap.ts`, `hud.ts`, `save.ts`)

- **Discrete Rotation Algebra (`src/render/elevation.ts`):**
  - Export `export type CameraRotation = 0 | 1 | 2 | 3;` (`0 = N up`, `1 = E up / 90° CW`, `2 = S up / 180°`, `3 = W up / 270°`).
  - Export `rotateTile(tx, ty, width, height, rot)` and `unrotateTile(rx, ry, width, height, rot)` mapping `[0..width] × [0..height]` deterministically across all 4 orientations (preserving fractional positions for smooth unit movement & exact cursor hit-testing!):
    - `rot = 0`: `(tx, ty)`
    - `rot = 1`: `(ty, width - tx)` (rotated bounds: `rw = height, rh = width`)
    - `rot = 2`: `(width - tx, height - ty)` (rotated bounds: `rw = width, rh = height`)
    - `rot = 3`: `(height - ty, tx)` (rotated bounds: `rw = height, rh = width`)
  - Overload or pass optional `rot: CameraRotation = 0` + `mapWidth, mapHeight` to `tileToIso` / `isoToTile` (keeping the 3-arg signature `tileToIso(tx, ty, elev, elevOverride?)` default `rot = 0` backward-compatible with `tests/iso.test.ts` and `tests/perf/sim.perf.ts`!).
- **Controls & Preservation of Camera Center (`src/input/IsoCameraControls.ts`):**
  - Store `private _rotation: CameraRotation = 0`, `get rotation()`, `setRotation(rot)` / `rotateBy(delta: -1 | 1)`: captures `const prevCenter = this.centerTile`, updates `_rotation`, recomputes `camIsoX / camIsoY` via `tileToIso(prevCenter.tx, prevCenter.ty, ...)` so the exact tile under the center of the player's screen stays locked in place when rotating!
  - Persist optional `rotation?: CameraRotation` in `toSaveCamera()` / `fromSaveCamera()` (and `SaveGame.camera` in `src/save.ts`, defaulting to `0` for older saves).
- **Renderer (`src/render/IsoRenderer.ts`):**
  - When `controls.rotation` changes, clear the terrain `chunks` cache so visible `16×16` chunks re-bake seamlessly in the new isometric orientation (with an LRU chunk cap of `120` chunks so `432×312` maps don't blow canvas memory).
  - Compute Painter's depth sorting (`rx + ry`) in rotated tile coordinates so buildings, trees, bridges, and units always depth-sort front-to-back accurately from every angle!
  - *(Note: building & unit sprites themselves stay clean stylized 2:1 isometric icons anchored at footprint center so no 25×4 multi-angle sprite art is required.)*
- **Minimap & HUD (`src/ui/minimap.ts`, `src/ui/hud.ts`, `index.html`, `src/render/GameSession.ts`):**
  - Draw the live 4-corner rotated camera quad accurately on `Minimap` (using unrotated `screenToTile` on all 4 viewport corners — already supported via `quad`!) plus a crisp mini **`N`** north-direction arrow badge on the minimap corner reflecting `rotation`.
  - Add compact `#btn-rot-left` (`⟲` · hotkey `Q`) and `#btn-rot-right` (`⟳` · hotkey `E`) pill buttons inside `#hud-controls` (no conflict with existing hotkeys: `Space`/`P`, `B`, `C`, `Tab`/`I`, `G`, `1–3`).

---

## 3. Left to the Builder

- Exact `scale` / sea-margin coordinates for expanded water frontage on `scale = 3.0` (`432×312`).
- Exact LRU eviction order on `IsoRenderer.chunks` and `Minimap` downsample integer factor.
- Exact procedural pixel art for the 3 visual eras of `'pod'` (wood / stone / steel-concrete).
- Exact Vitest unit/perf/rotation tests and Playwright E2E assertions.
