# Design: Monuments per Era (`#3`)

**Date:** 2026-12-14  
**Branch:** `feat/monuments-per-era` (from `origin/milestone-1-scaffold` `06e719e`)  
**Status:** Approved (Design Checkpoint — builder check completed)  
**Project Order:** 3 of 5 (1. Categorized Radial HUD ✅ PR #9 → 2. Churches, Faith & Priests ✅ PR #10 → **3. Monuments per Era** → 4. Military & Campaign → 5. Separate Android UI)

---

## 1. Intent & Why

With **#1 (Categorized Radial Build Menu)** and **#2 (Churches, Faith & Priests)** landed, *Unirea* has a full economic/military/Faith RTS loop. Now we add **#3: Monuments per Era** — **25 unique Romanian landmarks (5 principalities × 5 historical ages, including *Bojdeuca lui Creangă*)** so every era milestone visibly transforms your settlement and rewards long-term strategy with satirical **curse ↔ buff** tradeoffs.

Design direction locked in during brainstorming:
1. **Era Buff Landmarks Only (Option B):** Monuments do **not** add a new victory countdown; **Conquest** and **Faith** remain the two RTS win conditions (plus Peaceful milestones). Monuments are major strategic investments that grant era-defining economic, defensive, tempo, or satirical perks — and carry `civBonus` metadata for the future *Unirea Civ* turn-based side-track.
2. **Clean 5-Category Radial Split (`Religie` vs. `Cultură`):**
   - Split `'religie'` (`Religie`) out of `'cultura'` in `BuildingCategory`: `'biserica'` moves to `'religie'` (keeping the cross/chapel SVG icon), while `'cultura'` (`Cultură`, given a classical columned monument SVG icon) holds **strictly the 5 Era Monument slots** (`monument_0`..`monument_4` — Choice 1).
   - Step 1 of the Floating Peasant Radial becomes a clean 5-node pentagon: **Economie · Militar · Apărare · Religie · Cultură**.
3. **Catch-up & Preview Friendly (Choice 1):** In `Cultură`, all 5 Era Monument slots are always visible: unlocked unbuilt slots can be built (even if you skipped an earlier era's Monument), future eras show dimmed with `Ep.N` & tooltip previews, and already-built Monuments show a golden **`✓`** badge and **jump the camera to that landmark** on click. If an enemy destroys a Monument, its slot unlocks so you can rebuild it.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Add `'religie'` to `BuildingCategory` (`src/data/buildings.ts`) and update `radialMenu.ts` with inline SVG icons for all 5 categories (`religie` takes the cross/chapel icon; `cultura` gets a classical columned monument pediment icon).
- Add `'monument_0' | 'monument_1' | 'monument_2' | 'monument_3' | 'monument_4'` to `BuildingKind` (`category: 'cultura'`, `era: 0..4`, `size: 3`, `blocks: true`, `trains: []`), enforcing **limit 1 per faction per Monument slot** (living + under construction).
- Create `src/data/monuments.ts` defining `MONUMENTS: Readonly<Record<FactionId, readonly [MonumentProfile, MonumentProfile, MonumentProfile, MonumentProfile, MonumentProfile]>>` (plus neutral fallback for `'otomani'`) with composable integer curse ↔ buff modifier fields, Romanian descriptions, jokes, and `civBonus` metadata.
- Wire every Monument passive buff, defensive tower behavior, on-start/on-finish fee/pause, periodic trickle/wear/pause, and Era 4 quirks cleanly into deterministic integer `World` simulation (`src/sim/world.ts`), persisted in `WorldSnapshot` (with safe defaults for v1 saves) and reflected in `world.checksum()`.
- Generate **25 distinct procedural isometric `3×3` silhouettes** in `src/render/isoSprites.ts` (keyed by `(faction, monument_k)`) so radial thumbnails (`getBuildingThumbnailUrl()`) and the live map show every landmark uniquely, plus map-wide start/finish announcements & fanfare SFX.
- Add conservative `SkirmishAi` Monument construction (Era 0–4, only when `attacks: true` or peaceful economy has comfortable wood/food surplus above `ERA_RESERVE`) without breaking existing 4-AI determinism or `test:perf:sim` CPU budgets.

### Non-Goals
- **No Cultural Victory countdown** (Option B explicitly excludes a Monument win timer).
- **No new military units/buildings (`Grajd`, `Poligon`, `Asediu`) or Campaign** — Project #4.
- **No separate Android touch HUD** — Project #5.

### Anti-Goals
- **Stacking / duplicate-building exploits:** A player must never be able to queue or place two copies of the same Era Monument simultaneously (including via multi-line placement or concurrent build commands).
- **Hidden/unbounded float drift:** All percentage modifiers, trickles, wear, and pauses must stay pure integer arithmetic using `this.rng` only.
- **Overpowered runaway Era 0/1 Monuments or breaking existing AI tests:** Base build & skirmish pacing must remain balanced across all 5 principalities, and existing `tests/sim.test.ts` + `tests/perf/sim.perf.ts` budgets must stay green.
- **Cluttered `Cultură` wheel:** Keep `biserica` strictly in `Religie` and strictly the 5 Monument slots in `Cultură`.

---

## 3. Constraints

- **Headless & deterministic simulation:** Zero DOM/renderer imports and zero `Math.random()` / `Date.now()` / `performance.now()` inside `src/sim/` or `src/ai/`.
- **Single command path & lockstep safety:** Monument placement (`Command` `'build'`) and any fee/limit checks execute deterministically inside `World.apply()` so `LocalSink` and `LockstepSink` stay bit-identical.
- **Save & checksum completeness:** Every new stateful field (`Building.monumentTick` / `Building.sawLeft`, `Unit.bowPause`, `World` counters/checksums) must serialize in `WorldSnapshot` (backward-compatible defaults) and update `world.checksum()`.
- **Offline-first procedural art:** All 25 landmarks + radial thumbnails are generated purely via Canvas 2D in `src/render/isoSprites.ts` with zero external image/font CDNs.

---

## 4. Approaches Considered

### Approach 1 — Five Era-Slot `BuildingKind`s (`monument_0`..`monument_4`) + Data-Driven `MONUMENTS[faction][era]` Table *(Selected)*
- Add `'monument_0' | 'monument_1' | 'monument_2' | 'monument_3' | 'monument_4'` to `BuildingKind` and back them with `src/data/monuments.ts` (`MONUMENTS[faction][eraIndex]`).
- **Tradeoffs:** Plugs directly into `buildingsInCategory()`, `RadialBuildMenu`, `Command('build')`, `BuildingSnapshot`, `World.canBuild()`, and `getBuildingThumbnailUrl()` with zero extra `monumentEra` plumbing across 7+ modules, while giving all 25 landmarks unique names, sprites, jokes, and composable curse ↔ buff mechanics.

### Approach 2 — Single `'monument'` `BuildingKind` + `monumentEra` Parameter Everywhere *(Rejected)*
- **Tradeoffs:** 4 fewer strings in `BuildingKind`, but forces `monumentEra` special-casing across `Command`, `Building`, `BuildingSnapshot`, `GameSession.placing`, `buildingsInCategory()`, `RadialBuildMenu`, and `isoSprites.ts`.

**Why Approach 1 won:** Matches the proven `ostas` & `biserica` specialization pattern cleanly and keeps `BuildingKind` as the single key for placement, snapshots, sprites, and radial UI.

---

## 5. Detailed Design

### 5.1 Radial Category Split (`src/data/buildings.ts`, `src/ui/radialMenu.ts`)
- Extend `BuildingCategory` to `'economie' | 'militar' | 'aparare' | 'religie' | 'cultura'`.
- `BUILDING_CATEGORIES` order:
  1. `economie` (`Economie`)
  2. `militar` (`Militar`)
  3. `aparare` (`Apărare`)
  4. `religie` (`Religie`) — `'biserica'` moves here!
  5. `cultura` (`Cultură`) — `'monument_0'`, `'monument_1'`, `'monument_2'`, `'monument_3'`, `'monument_4'`!
- In `src/ui/radialMenu.ts`:
  - `CATEGORY_ICON_PATHS`: give `'religie'` the chapel/cross icon (formerly on `'cultura'`) and give `'cultura'` a clean classical monument/columns pediment icon.
  - Extend `RadialBuildingItem` with `readonly built?: boolean; readonly builtBuildingId?: number;`.
  - When `item.built` is true:
    - Render a crisp golden **`✓`** badge on the radial node (styled `.radial-node.built`) with cost pill `'Construit'` (or `'Șantier'` if under construction) and keep the button **clickable** (NOT `aria-disabled`!) so clicking it calls `onSelectBuiltBuilding(buildingId)` (panning the camera straight to that landmark and closing the radial!).
    - Hover/focus tooltip still displays the full Monument description + joke + `Click pentru a sări la monument`.

### 5.2 Base Monument Slots (`src/data/buildings.ts`)
All 5 slots have `category: 'cultura'`, `size: 3`, `blocks: true`, `trains: []`, and `era: 0..4`:

| `BuildingKind` | `era` | Base `costLemn` | Base `costPrune` | Base `buildTicks` | Base `hp` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `'monument_0'` | `0` | `90` | `40` | `150` | `700` |
| `'monument_1'` | `1` | `120` | `60` | `180` | `850` |
| `'monument_2'` | `2` | `160` | `80` | `210` | `1000` |
| `'monument_3'` | `3` | `200` | `100` | `250` | `1250` |
| `'monument_4'` | `4` | `260` | `130` | `280` | `1400` |

*Placement & uniqueness rule:*
- `World.canBuild(faction, kind)` returns `false` for `monument_0..4` if the faction **already owns any living Monument of that same `kind`** (finished OR unfinished construction blueprint).
- `World.canPlace(kind, tx, ty, faction?)`: when checking via `applyBuild` / `canPlace`, also respect uniqueness per faction; `applyBuildLine` is never used for `size: 3` buildings (`isWall` only allows `size === 1`).
- If an enemy destroys a Monument (`removeDead()`), that faction owns 0 of that `kind` again, so the slot unlocks and can be rebuilt.
- **Helper:** `isMonumentKind(kind: BuildingKind): boolean` and `monumentEraIndex(kind: BuildingKind): 0 | 1 | 2 | 3 | 4 | null`.

### 5.3 Composable `MonumentProfile` Schema (`src/data/monuments.ts`)
Rather than 25 bespoke `if (faction === ... && era === ...)` branches inside `World`, every landmark expresses its curse ↔ buff mechanics through explicit optional fields on `MonumentProfile` (defaulting to `0` / `100` / `false`):

- **Identity & Flavor:** `faction`, `era` (`0..4`), `name`, `displaySuffix?` (e.g. `' (Șantier etern · 12%)'` for *Autostrada A8*), `description`, `joke`, `civBonus` (future Civ-TBS hook).
- **Base Stat Modifiers (applied on placement / pricing):**
  - `costPercent?: number` (scales both wood and food cost before `this.price(...)`; default `100`)
  - `buildTimePercent?: number` (default `100`; stacks multiplicatively with `FACTIONS[faction].buildTimePercent` just like `'biserica'`, mirrored by `IsoRenderer.totalBuildTicks()`)
  - `hpPercent?: number` (default `100`) or `hpOverride?: number` (replaces pre-faction base `def.hp` before multiplying by `FACTIONS[faction].buildingHpPercent` — so *Cetatea Alba Carolina* gets `1200 × 1.5 = 1800 HP` for Ardeal and *Casa Poporului* gets `2200 HP` for Țara Românească)
  - `garrisonCap?: number` (default `0`; e.g. `4` for *Cetatea Neamțului* & *Castelul Corvinilor*)
  - `firesArrows?: boolean` (tower-style passive arrow fire at range `6 * SUB` even without garrison, or stronger with garrison, for Era 0 defensive fortresses!)
  - `towerRangeBonus?: number` (e.g. `+2` tiles for *Turnul Chindiei* — increases watchtower range from `6` to `8` tiles)
- **Active Aura & Global Buffs (computed dynamically from **finished** Monuments owned by `faction`, so buffs disappear if destroyed!):**
  - `wallTowerHpPercent?: number` (e.g. `+20%` effective damage reduction / HP boost on `zid`, `poarta`, `turn`)
  - `nearbyBuildingArmorPercent?: number` (within `6 * SUB`, reduces damage taken by friendly buildings, e.g. `15` for *Cula de la Măldărești*)
  - `nearbyFighterArmorPercent?: number` (within `6 * SUB`, reduces damage taken by friendly fighters, e.g. `15` for *Castelul Corvinilor* & *Casa Poporului*)
  - `buildSpeedBonusPercent?: number` (adds `+X%` to friendly builder speed — e.g. `20` for *Cetatea Alba Carolina*, offsetting Ardeal's slowness!)
  - `moveSpeedBonusPercent?: number` (adds `+X%` to unit move speed — e.g. `25` for *Transfăgărășan*, `20` for *Canalul Dunăre–Marea Neagră* & *Autostrada A8*, `15` fighter-only `fighterSpeedBonusPercent` for *Ion Oblemenco*)
  - `gatherBonusPercent?: number` (e.g. `15` for *Palatul Culturii*)
  - `carryBonus?: number` (e.g. `+2` carry for *Catedrala Încoronării*, `+1` for *Podul lui Dumnezeu* via `carryBonus: 1` ~+20% / `+10%`)
  - `fordFullSpeed?: boolean` (*Podul lui Dumnezeu*: friendly units cross `Terrain.Ford` at full grass speed instead of `1/3`)
  - `faithBonusPercent?: number` (`+15` or `+20` additive to Church Faith generation)
  - `armyDamageBonusPercent?: number` (e.g. `+15%` for *Coloana Infinitului*, applied via `Math.floor` in `World.hit()` to `isFighter` units with `baseDamage > 0` so Oltenia *Pandurs* cleanly jump `8 → 9` even against non-rivals)
  - `techTimeDiscountPercent?: number` (e.g. `-20%` research ticks for *Bojdeuca lui Creangă*)
  - `eraTechCostDiscountPercent?: number` (e.g. `-20%` Era advance & Tech costs for *Ateneul Român*)
  - `bribeCostDiscountPercent?: number` + `bribeSuccessOverride?: number` (e.g. `-25%` bribe prune cost & `9` out of `10` success for *Palatul Mogoșoaia*)
  - `cherhanaSpeedBonusPercent?: number` (e.g. `+20%` Enisala, `+25%` Farul Genovez)
  - `gaterCazanSpeedBonusPercent?: number` (e.g. `+35%` for *Barajul Bicaz*)
  - `euFundsBonusPercent?: number` (e.g. `+35%` EU Funds for *Metroul din Cluj*)
  - `popCapBonus?: number` (adds directly to `unitCap()` **above** `MAX_UNIT_CAP` ceiling so *Barajul Bicaz* `+10` and *Casa Poporului* `+12` always grant real pop room!)
  - `removeTraffic?: boolean` (*Pasajul Basarab*: neutralizes Bucharest traffic slowdown near `tara`'s court!)
  - `smecherTrainDiscountPercent?: number` (`25%` faster `smecher` training for *Pasajul Basarab*)
  - `iuresCooldownDiscountPercent?: number` (`35%` shorter *Iureș* cooldown for *Stadionul Ion Oblemenco*)
  - `plajaRadiusBonusPercent?: number` + `plajaFeeMultiplier?: number` (`+50%` radius & `2×` beach fees for *Scena de la Vama Veche*)
  - `healAuraPer10?: number` (e.g. `+2` HP every 10 ticks within `5 * SUB` for *Farul Genovez*)
- **Curse ↔ Buff Quirks & Trickles (deterministic integer rules):**
  - `onStartPruneFee?: number` (extra prune fee deducted on starting construction — e.g. `15` for *Ateneul Român* *„Dați un leu!”*, refunded if placement invalid/never started; checked in `canAfford`!)
  - `onFinishPruneFee?: number` (e.g. `10` for *Palatul Mogoșoaia* protocol fee — capped at `stock.prune`, never goes negative)
  - `onFinishPauseTicks?: number` (nearby friendly units within `6 * SUB` pause on completion — e.g. `10` ticks *Cula* gossip, `25` ticks *Catedrala Încoronării* ceremony, `20` ticks *Pasajul Basarab* horn honk)
  - `periodicWearHp?: number` + `periodicWearIntervalTicks?: number` (*Cazinoul din Constanța*: `-6 HP` every `80` ticks down to minimum `150 HP` — *„În renovare din 1918”* — can be repaired by peasants and never self-destructs!)
  - `periodicPauseTicks?: number` + `periodicPauseIntervalTicks?: number` + `periodicPauseText?: string` (deterministic timer on that finished Monument: pauses nearby friendly units within `6 * SUB` briefly for comedic flavor — *Bojdeuca* `20`t every `600`t *„La cireșe!”*, *Coloana* `15`t every `550`t *„Asta-i artă?!”*, *Bicaz* `15`t every `600`t, *Metrou Cluj* `10`t every `550`t *„Gata la anul!”*, *Oblemenco* `15`t every `550`t *„Știința!”*, *Vama Veche* `20`t every `600`t *„Răsărit la Vama…”*)
  - `trickleLemn?: number` + `tricklePrune?: number` + `trickleIntervalTicks?: number` (periodic resource burst with speech bubble: *Bojdeuca* `+15L/+15P` every `500`t *„Punguța cu doi bani!”*, *Cazinoul* `+10L/+25P` every `450`t, *Porțile de Fier* `+15L/+15P` every `400`t, *Canalul* `+10L/+12P` every `400`t).

### 5.4 Complete 5×5 Monument Roster

| Era | **Moldova** | **Ardeal** | **Țara Românească** | **Oltenia** | **Dobrogea** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **0 · Voievodat (1600)** | **Cetatea Neamțului** (`costPercent: 115`, `garrisonCap: 4`, `firesArrows: true`, `wallTowerHpPercent: 20`) | **Castelul Corvinilor** (`buildTimePercent: 125`, `garrisonCap: 4`, `firesArrows: true`, `nearbyFighterArmorPercent: 15`) | **Turnul Chindiei** (`hpPercent: 85`, `firesArrows: true`, `towerRangeBonus: 2`) | **Cula de la Măldărești** (`onFinishPauseTicks: 10`, `firesArrows: true`, `nearbyBuildingArmorPercent: 15`) | **Cetatea Enisala** (`hpPercent: 90`, `firesArrows: true`, `cherhanaSpeedBonusPercent: 20`) |
| **1 · Fanariotă (1750)** | **Bojdeuca lui Creangă** (`periodicPauseTicks: 20/600t` *„La cireșe!”*, `techTimeDiscountPercent: 20`, `trickle: +15L/+15P per 500t` *„Punguța cu doi bani!”*) | **Cetatea Alba Carolina** (`buildTimePercent: 130`, `hpOverride: 1200`, `buildSpeedBonusPercent: 20`) | **Palatul Mogoșoaia** (`onFinishPruneFee: 10`, `bribeCostDiscountPercent: 25`, `bribeSuccessOverride: 9`) | **Podul lui Dumnezeu** (`costPercent: 115`, `fordFullSpeed: true`, `carryBonus: 1`) | **Farul Genovez** (`cherhanaSpeedBonusPercent: 25`, `healAuraPer10: 2`) |
| **2 · România Mare (1918)** | **Palatul Culturii (Iași)** (`costPercent: 115` on `costPrune` / `costPercent: 110`, `faithBonusPercent: 15`, `gatherBonusPercent: 15`) | **Catedrala Încoronării** (`onFinishPauseTicks: 25`, `carryBonus: 2`, `faithBonusPercent: 20`) | **Ateneul Român** (`onStartPruneFee: 15` *„Dați un leu!”*, `eraTechCostDiscountPercent: 20`) | **Coloana Infinitului** (`periodicPauseTicks: 15/550t` *„Asta-i artă?!”*, `armyDamageBonusPercent: 15`, `faithBonusPercent: 15`) | **Cazinoul din Constanța** (`periodicWearHp: 6/80t` min 150 HP *„În renovare din 1918”*, `trickle: +10L/+25P per 450t`) |
| **3 · Epoca de Aur (1975)** | **Barajul Bicaz** (`periodicPauseTicks: 15/600t`, `gaterCazanSpeedBonusPercent: 35`, `popCapBonus: 10`) | **Transfăgărășan** (`buildTimePercent: 130`, `moveSpeedBonusPercent: 25`) | **Casa Poporului** (`costPercent: 140`, `buildTimePercent: 140`, `hpOverride: 2200`, `popCapBonus: 12`, `nearbyFighterArmorPercent: 15`) | **Porțile de Fier** (`costPercent: 120`, `trickle: +15L/+15P per 400t`) | **Canalul Dunăre–Marea Neagră** (`buildTimePercent: 125`, `moveSpeedBonusPercent: 20`, `trickle: +10L/+12P per 400t`) |
| **4 · Prezent (2024)** | **Autostrada A8** (`displaySuffix: ' (Șantier etern · 12%)'`, `costPercent: 115`, `moveSpeedBonusPercent: 20`) | **Metroul din Cluj** (`periodicPauseTicks: 10/550t` *„Gata la anul!”*, `euFundsBonusPercent: 35`, `wallTowerHpPercent: 20`) | **Pasajul Basarab** (`onFinishPauseTicks: 20`, `removeTraffic: true`, `smecherTrainDiscountPercent: 25`) | **Stadionul Ion Oblemenco** (`periodicPauseTicks: 15/550t` *„Știința!”*, `iuresCooldownDiscountPercent: 35`, `fighterSpeedBonusPercent: 15`) | **Scena de la Vama Veche** (`periodicPauseTicks: 20/600t`, `plajaRadiusBonusPercent: 50`, `plajaFeeMultiplier: 2`) |

### 5.5 Simulation, Save & Checksum Plumbing (`src/sim/world.ts`)
- Add `monumentTick: number` to `Building` (and optional `monumentTick?: number` in `BuildingSnapshot`, default `0`, hashed in `world.checksum()`).
- Add `SimEvent` variants:
  - `{ readonly type: 'monumentStarted'; readonly faction: FactionId; readonly kind: BuildingKind; readonly buildingId: number }`
  - `{ readonly type: 'monumentFinished'; readonly faction: FactionId; readonly kind: BuildingKind; readonly buildingId: number }`
  - `{ readonly type: 'monumentQuirk'; readonly faction: FactionId; readonly kind: BuildingKind; readonly buildingId: number; readonly kindTag: 'trickle' | 'pause' | 'fee' }`
- Note on `towerRangeBonus` (*Turnul Chindiei*): add `towerRangeFor(faction)` returning `(6 + bonus) * SUB` and use it in `stepBuilding()` for `turn`, garrisoned `curte`/`biserica`, and firing Monuments.
- Note on `wallTowerHpPercent` (*Cetatea Neamțului*, *Metroul din Cluj*): instead of mutating live `maxHp`/`hp` on every existing wall/tower dynamically when built/destroyed, apply `-percent` incoming damage reduction (`applyBuildingDamage`) when defending `zid`, `poarta`, or `turn` — deterministic, instant, and reversible if the Monument is destroyed!
- Note on *Casa Poporului* / *Barajul Bicaz* `popCapBonus`: `unitCap(faction)` computes base cap capped at `maxCap` (`48` or `60`), **then** adds `monumentPopCapBonus(faction)` on top so `+10`/`+12` always expands real population headroom.
- Note on `applyAdvance` (*Ateneul Român*): `eraCost(faction)` scales `advanceLemn` and `advancePrune` by `(100 - discount) / 100` (applied after Era pricing, integer floor).
- Note on `walk()` (*Podul lui Dumnezeu*): when `terrain === Terrain.Ford` and `hasMonumentBonus(unit.faction, 'fordFullSpeed')`, treat move cost as `1` (full grass speed!).

### 5.6 Sprites, HUD & AI (`src/render/`, `src/ai/`)
- **`src/render/isoSprites.ts`**:
  - Add `drawMonumentSprite(d, kind, faction)` dispatching across all 25 `(faction, monument_0..4)` silhouettes on a `3×3` isometric canvas (`164×188`px) with unmistakable landmark shapes: e.g., *Cetatea Neamțului* stone keep, *Bojdeuca lui Creangă* cozy whitewashed cottage with reed/shingle porch & cherry tree beside it, *Palatul Culturii* neo-Gothic clock tower, *Casa Poporului* monumental tiered white marble palace, *Coloana Infinitului* stacked golden rhomboids, *Cazinoul* Art Nouveau seaside rotunda with scaffolding edge, *Transfăgărășan* winding hairpin stone viaduct, *Autostrada A8* yellow traffic cones & unfinished asphalt ramp!
  - `getBuildingThumbnailUrl()` automatically generates crisp `36×36` radial thumbnails for all 25 landmarks.
- **`src/render/GameSession.ts`**:
  - `buildingName(building)`: uses `MONUMENTS[building.faction][eraIdx].name` + optional `displaySuffix` when finished (so *Autostrada A8* humorously reads `Autostrada A8 (Șantier etern · 12%)`).
  - `radialMenuState()`: for `monument_0..4`, reads `MONUMENTS[player][eraIdx]`. If the faction already has a living building of that `kind`, passes `built: true, builtBuildingId: existing.id, enabled: true, costLabel: existing.done ? 'Construit' : 'Șantier'`. Clicking a built Monument pans the camera smoothly to it (`this.renderer.controls.centerOn(...)`), selects it, and closes the radial!
  - `handleEvent`: on `'monumentStarted'` / `'monumentFinished'`, show map-wide toast + `'built'`/`'era'` fanfare SFX + speech bubble on the Monument; on `'monumentQuirk'`, show comedic speech bubble (*„La cireșe!”*, *„Punguța cu doi bani!”*, *„Dați un leu!”*, *„Gata la anul!”*, *„Știința!”*).
  - Arrow streaks: include firing Era 0 Monuments (`firesArrows === true`) in `case 'hit'` VFX alongside `turn`, `curte`, and `biserica`.
- **`src/ai/skirmish.ts`**:
  - In `stepBuild()`, after core economy & military (`tabara`, `biserica`, `gater`, `mall`), AI can build its current Era Monument `monument_${era}` if `world.canBuild` & `world.canAfford` with comfortable surplus (`stock.lemn >= cost + 60 && stock.prune >= foodCost + 40`), keeping existing early-game AI build order & perf budgets intact.

---

## 6. Left to the Builder

- Exact RGB hex colors and polygon coordinates for the 25 procedural isometric landmark silhouettes in `src/render/isoSprites.ts`.
- Exact SVG path coordinates for the classical monument icon on `'cultura'` in `src/ui/radialMenu.ts`.
- Exact integer tuning of `SkirmishAi` surplus threshold so existing 4-AI determinism & `test:perf:sim` budgets remain comfortable.
- Exact Vitest unit/save/checksum/lockstep tests (`tests/sim.test.ts`, `tests/iso.test.ts`, `tests/net.test.ts`) and Playwright E2E assertions verifying the 5-category radial wheel (`Religie` vs `Cultură`), Era 0 Monument build + jump-to-built `✓` flow, and Era 1 *Bojdeuca lui Creangă* preview/effects.
