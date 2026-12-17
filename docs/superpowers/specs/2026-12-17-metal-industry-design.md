# Design Spec: `#4c` Metal Industry (`Fier`, `Mină de fier`, `Tablă`, `Uzină`)

- **Date:** 2026-12-17
- **Branch:** `feat/metal-industry` (branched from `origin/milestone-1-scaffold` `7f7752a`)
- **ADR:** [ADR 0001 — Auto-Extracting Metal Industry vs. Staffed Mines & Regional Quirks](../../adr/0001-metal-industry-auto-vs-staffed.md)
- **Status:** Approved (2026-12-17)

---

## 1. Intent & Why

Currently in *Unirea*, all units and buildings — from medieval spearmen (`Ostaș`) up through riflemen (`Pușcaș`), heavy cannons (`Tun`), `Buldozer`, and modern Era 4 cars (`Golf 4 TDI`, `Dacia 1300 tunată`, `Bemveu de Bulgaria`) — are trained exclusively from `lemn` (wood) and `prune` (food), plus `credință` for Priests.

While simple wood-and-plums works great for Era 0–1 skirmishes, industrial-age weapons and vehicles feel far more rewarding — and funnier — when backed by a real two-stage metal supply chain:

1. **`Fier`** (raw iron), extracted automatically by **`Mină de fier`** (which humorously rebrands in Era 4 Prezent as **`Centru de Fier Vechi`**), unlocked at Era 1.
2. **`Tablă`** (refined steel / sheet metal), manufactured automatically at **`Uzină`** from `Fier + lemn` (no coal, keeping games fast for casual multiplayer with friends), unlocked at Era 2.

This feature is positioned as a side-step right before **`#8` (`Târg` / Market & Dynamic Alliances)** so `Fier` and `Tablă` immediately enrich both mid/late-game RTS matches and upcoming `#8` resource trading.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Add two deterministic integer resources to `Stock`: **`fier`** and **`tabla`**.
- Add two new `'economie'` buildings: **`mina`** (*Mină de fier* / Era 4 *Centru de Fier Vechi*, Era 1) and **`uzina`** (*Uzină*, Era 2), following the `Gater`/`Cazan` auto-production pattern.
- Reward map control without hard-locking plains factions: `Mină de fier` can be placed on any passable land tile, with **`+50%` faster extraction when adjacent to `Terrain.Mountain`**.
- Shift late-era equipment costs realistically:
  - **`Fier`:** `Berbec` (Era 1–2), `Pușcaș` bullets (`arcas` in Era 2+), and metal/industrial techs (`potcoave_foc`, `fara_autorizatie`, `cincinal`).
  - **`Tablă`:** `Tun` (Era 2+), `Buldozer` (`berbec` in Era 3+), Era 4 Cars (`calaras` in Era 4), plus small structural steel costs on `Bloc` (Era 3) and `Mall` (Era 4).
- Add one Era 3 `Uzină` tech: **`Cincinalul în 4 ani`** (`+35%` `Uzină` production speed + satirical *Cronica* punchline).
- Teach `SkirmishAi` to build `Mină` (preferring mountain-adjacent spots), build `Uzină`, research `cincinal`, and respect metal affordability.
- Keep Campaign `M1–M7` (especially Era 2 `M6` and Era 4 `M7`) smoothly balanced and playable.
- Display `Fier` and `Tablă` progressively in `#hud-stock`, format metal costs across radial build buttons, action buttons, and selection info, and render bespoke isometric sprites (including active smokestack puffs on `Uzină` and Era 4 scrapyard visual on `mina`).
- Preserve 100% determinism, full `WorldSnapshot` / `SaveGame` backward compatibility, and `World.checksum()` coverage.

### Non-Goals
- **No coal (`Cărbune`) resource:** Too slow for casual satirical matches among friends.
- **No peasant worker slots, manual `Uzină` toggle commands, or faction-unique factory quirks:** Intentionally deferred per [ADR 0001](../../adr/0001-metal-industry-auto-vs-staffed.md).
- **No new `Command` types in `LockstepSink`:** Existing commands carry everything cleanly.
- **No map-generation changes (`Terrain.Ore`):** Reuses existing `Terrain.Mountain` geography in `src/sim/map.ts`.

### Anti-Goals
- **No soft-locks:** Early/core infantry (`Ostaș`), villagers (`Țăran`), support units (`Stegar`, `Iscoadă`, `Preot`, `Șmecher`), and industry starters (`Mină de fier`, `Uzină`) must **never** cost `Fier` or `Tablă`, so a raided player can always fight and rebuild.
- **No silent wood starvation:** `Uzină` must never drain a player's entire `lemn` stockpile unattended (`MAX_TABLA = 40` cap).
- **No broken legacy saves or perf regressions:** Pre-`#4c` snapshots missing `fier`/`tabla`/`queueFier`/`queueTabla` load cleanly with `0` defaults, and `npm run test:perf:sim` remains within budget.

---

## 3. Approaches Considered

| Approach | Summary | Trade-offs | Verdict |
| :--- | :--- | :--- | :--- |
| **Approach 1: Clean Core Industry (`Gater`/`Cazan` pattern)** | Auto-extracting `Mină` + auto-refining `Uzină` capped at `MAX_TABLA = 40`, zero new network commands, Era 4 *Centru de Fier Vechi* flavor + `Cincinalul în 4 ani`. | Less per-building micromanagement; uniform factory rules across factions. | **Selected** — best fit for speed, determinism, AI leanness, and jokes. |
| **Approach 2: Deep Industry** | Peasant worker slots inside `Mină`/`Uzină`, lockstep `toggleProduction` command, coal input, and 5 faction factory quirks. | Slower pacing, extra command/UI/AI complexity, heavier micro for casual play. | **Deferred** — documented in [ADR 0001](../../adr/0001-metal-industry-auto-vs-staffed.md). |

---

## 4. Constraints & Architecture Invariants

Per `AGENTS.md`:
1. **`src/data/`, `src/sim/`, and `src/ai/` remain 100% headless and deterministic.** No DOM, Canvas, `Math.random()`, `Date.now()`, or `performance.now()`. All timers/rates use integer arithmetic (`Math.floor` / `Math.ceil`).
2. **All stateful changes go through `World.issue()`**, persist cleanly in `WorldSnapshot` (`src/sim/world.ts`) and `SaveGame` (`src/save.ts`), and are included in `World.checksum()`.
3. **`GameMap` invariants preserved:** No changes to `Terrain` enum or map generator; `Mină` mountain bonus inspects existing `Terrain.Mountain` tiles cleanly.

---

## 5. Simulation, Data & UI Design

### 5.1 Resources & Stock (`src/sim/world.ts`)

Extend `Stock` with two non-negative integer fields:

```ts
export interface Stock {
  lemn: number;
  prune: number;
  palinca: number;
  credinta: number;
  fier: number;
  tabla: number;
}
```

- **Starting stock:** Normal skirmish starts with `{ lemn: 50, prune: 30, palinca: 0, credinta: 0, fier: 0, tabla: 0 }` *(preserving existing skirmish wood/plum baseline)*.
- **Save backward compatibility (`World.fromSnapshot` & `src/save.ts`):** When restoring older snapshots where `s.fier` or `s.tabla` is `undefined`, coalesce `?? 0`. Notice `loadGame()` in `src/save.ts` currently validates save objects cleanly; accept missing `fier`/`tabla` on legacy `stock` entries as `0` if validated, and include `fier`/`tabla` in `World.checksum()`.
- **Factory storage cap constant (`src/sim/world.ts`):** `export const MAX_TABLA = 40;`.

---

### 5.2 New Buildings (`src/data/buildings.ts`, `src/sim/world.ts`, `src/sim/fog.ts`, `src/data/military.ts`)

Add `'mina'` and `'uzina'` to `BuildingKind`, both in category **`'economie'`**:

| Field | `mina` | `uzina` |
| :--- | :--- | :--- |
| **`name`** | `'Mină de fier'` *(Era 4 override: `'Centru de Fier Vechi'`)* | `'Uzină'` |
| **`category`** | `'economie'` | `'economie'` |
| **`size`** | `2` (`2×2`) | `2` (`2×2`) |
| **`costLemn`** | `65` *(no prune/metal cost)* | `95` *(no prune/metal cost)* |
| **`buildTicks`** | `100` | `130` |
| **`hp`** | `400` | `520` |
| **`blocks`** | `true` | `true` |
| **`trains`** | `[]` | `[]` |
| **`era`** | `1` *(Epoca fanariotă)* | `2` *(România Mare)* |
| **Sight radius (`src/sim/fog.ts`)** | `6` finished (`4` unfinished) | `6` finished (`4` unfinished) |
| **`description`** | `'Scoate fier singură. Lângă munte merge cu +50% mai repede — altfel strângi fier vechi din curte!'` | `'Topitorie: preface 3 fier și 2 lemn în 1 tablă, până la 40 în stoc. Necesară pentru tunuri, buldozere și mașini.'` |

#### Placement & Production Rules
- **`mina` placement:** Same as `gater` (any passable non-water, non-blocked tiles in faction reachability, checked by existing `canPlace`).
- **Mountain adjacency helper (`World.isBuildingNearMountain(building)` / tile-level `World.isFootprintNearMountain(tx, ty, size)`):**
  - Checks the 1-tile Chebyshev border around the `size × size` footprint (`dx = -1..size, dy = -1..size`, skipping interior `0 <= dx < size && 0 <= dy < size`).
  - Returns `true` if any in-bounds perimeter tile has `map.terrainAt(tx + dx, ty + dy) === Terrain.Mountain`.
  - Used identically by simulation (`stepBuilding`), `SkirmishAi` site scoring, HUD selection detail, and live blueprint hover hints.
- **`mina` auto-extraction (`stepBuilding`):**
  - Constants in `src/sim/world.ts`: `const MINA_TICKS = 24;` (`2.4s`), `const MINA_MOUNTAIN_TICKS = 16;` (`1.6s`, exactly `+50%` faster than `24`).
  - Reuses existing `building.sawLeft` countdown (initialized to `0` on placement so first tick resets & begins cleanly, or initialized deterministically).
  - Paused when `powerOut` (`this.debuffs[faction].panaCurent > 0`).
  - When `!powerOut`, decrements `building.sawLeft`. On `<= 0`:
    - `stock.fier += 1;`
    - Base interval = `this.isBuildingNearMountain(building) ? MINA_MOUNTAIN_TICKS : MINA_TICKS`.
    - Also respects existing `gaterCazanSpeedBonusPercent` monument bonus if present (e.g. *Porțile de Fier* major industrial production boost!): `bonus > 0 ? Math.max(1, Math.floor((baseInterval * 100) / (100 + bonus))) : baseInterval`.
- **`uzina` auto-smelting (`stepBuilding`):**
  - Constants exported/defined in `src/sim/world.ts`:
    - `export const UZINA_TICKS = 80;` (`8.0s`)
    - `export const SMELT_FIER = 3;`
    - `export const SMELT_LEMN = 2;`
    - `export const MAX_TABLA = 40;`
  - Reuses existing `building.distillLeft` countdown (initialized to `0`, resets to `0` on unfinished/snapshot compatibility).
  - While `!powerOut`:
    - If `building.distillLeft === 0`: when `stock.tabla < MAX_TABLA && stock.fier >= SMELT_FIER && stock.lemn >= SMELT_LEMN`, deduct `SMELT_FIER` from `stock.fier` and `SMELT_LEMN` from `stock.lemn`, and set `building.distillLeft` to:
      `Math.max(1, Math.floor((UZINA_TICKS * 100) / (100 + speedBonus)))`, where `speedBonus = (this.hasTech(faction, 'cincinal') ? 35 : 0) + monumentGaterCazanBonus`.
    - Else (`building.distillLeft > 0`): decrement `building.distillLeft`; when it reaches `0`, increment `stock.tabla += 1` and push `{ type: 'smelted', buildingId: building.id }` to `this.events`.
  - Note: Like `Cazan`, once a smelting batch starts, inputs are already consumed and finish when `distillLeft` hits `0` (even if `stock.tabla` rose to `40` mid-batch from another `Uzină`; `MAX_TABLA` gates starting new batches).

#### Era Building Rebrand (`Centru de Fier Vechi`)
- Export `eraBuildingName(kind: BuildingKind, era: number): string | undefined` in `src/data/military.ts` (keeping `militaryBuildingName` as a deprecated/compat alias or delegating to it so existing tests don't break):
  - `kind === 'grajd' && era >= 4` → `'Service Auto'`
  - `kind === 'mina' && era >= 4` → `'Centru de Fier Vechi'`
- All UI label sites (`GameSession.buildingLabel()`, radial build menu, selection panel) use `eraBuildingName(...)` so in Era 4 Prezent, players build and click **Centru de Fier Vechi**!

---

### 5.3 New Tech & Sabotage Text Updates (`src/data/buildings.ts`)

Add `'cincinal'` to `TechId` and `TECHS`:

- **`cincinal`**:
  - `name`: `'Cincinalul în 4 ani'`
  - `building`: `'uzina'`
  - `era`: `3` *(Epoca de Aur)*
  - `costLemn`: `45`, `costPrune`: `30`, `costFier`: `10`
  - `researchTicks`: `90`
  - `description`: `'Uzinele produc tablă cu +35% mai repede — șuruburile rămase după montaj sunt de rezervă!'`
- Update **`pana_curent`** (`Era 3` sabotage tech) description so it reflects reality: `'Oprește gaterul, cazanul, mina și uzina rivalului timp de 30s.'`

---

### 5.4 Era-Aware Costs, Refunds & Snapshot Parity (`src/data/buildings.ts`, `src/data/factions.ts`, `src/data/military.ts`, `src/sim/world.ts`)

#### Base Metal Costs (Before Era `costPercent` Scaling)
Recall `World.price(faction, base)` scales costs by `ERAS[era].costPercent`: `100%` in Era 0–2, **`50%` (`Math.ceil`) in Era 3**, and **`150%` (`Math.ceil`) in Era 4**.

1. **Units** (`unitMetalBaseCost(faction, kind, era)` pure helper in `src/data/military.ts` + `World.unitCost(faction, kind)` in `src/sim/world.ts`):
   - `taran`, `ostas`, `stegar`, `iscoada`, `preot`, `smecher`: `{ fier: 0, tabla: 0 }` in all eras.
   - `arcas`:
     - Era `0–1`: `{ fier: 0, tabla: 0 }` *(arrows: wood + feathers)*
     - Era `2+` (*Pușcaș / Carabinier / Matelot*): `{ fier: 4, tabla: 0 }` *(4 in Era 2, 2 in Era 3, 6 in Era 4)*
   - `calaras`:
     - Era `0–3`: `{ fier: 0, tabla: 0 }` *(horses)*
     - Era `4` (*Golf 4 TDI / Bemveu / Dacia 1300 / SUV / ATV*): `{ fier: 0, tabla: 3 }` *(5 in Era 4; for `tara` apply existing `TARA_ERA4_CAR_COST_PERCENT` = `75%` first → `Math.floor((3 * 75) / 100) = 2`, scaled by `150%` → `3 tabla`, matching `tara`'s cheaper Bemveu quirk!)*
   - `berbec`:
     - Era `1–2` (*Berbec*): `{ fier: 8, tabla: 0 }` *(8 in Era 1–2)*
     - Era `3+` (*Buldozer*): `{ fier: 0, tabla: 4 }` *(2 in Era 3, 6 in Era 4)*
   - `tun`:
     - Era `2+`: `{ fier: 0, tabla: 3 }` *(3 in Era 2, 2 in Era 3, 5 in Era 4)*

2. **Buildings** (`costTabla?: number`, `costFier?: number` optional fields on `BuildingDef` in `src/data/buildings.ts`, plus `World.buildingFierCost(faction, kind)` / `World.buildingTablaCost(faction, kind)`):
   - `mina`, `uzina`, all Era `0–2` buildings, `biserica`, all `monument_0..4`: `0 fier, 0 tabla`.
   - `bloc` (Era 3): `costTabla: 2` *(1 in Era 3, 3 in Era 4)*.
   - `mall` (Era 4): `costTabla: 4` *(6 in Era 4)*.

#### Tech Metal Costs (`World.researchCost`, Era-Fixed + Monument Discount Only)
Consistent with existing `World.researchCost(faction, techId)` behavior in `src/sim/world.ts` (which applies `eraTechCostDiscountPercent` from Monuments, **not** `ERAS[era].costPercent`):
   - `potcoave_foc` (Era 1, `grajd`): `costFier: 6`.
   - `fara_autorizatie` (Era 2, `asediu`): `costFier: 10`.
   - `cincinal` (Era 3, `uzina`): `costFier: 10` *(always `10 fier` before Monument tech discounts, avoiding cross-era tech refund drift)*.

#### Exact Payment, Affordability & Refund Invariants (`src/sim/world.ts`)
- **`World.unitCost(faction, kind)`** returns `{ prune, lemn, credinta, fier, tabla }`.
- **`Building`** stores optional `queueFier?: number[]` and `queueTabla?: number[]` (parallel to `queueCredinta`), populated on `applyTrain`, shifted on completion in `stepBuilding`, and refunded accurately in `applyCancelQueue` even if the faction advanced an era while a unit was queued! Snapshot serialization copies `queueFier` and `queueTabla`.
- **`World.canTrain(faction, building, kind)`** checks `lemn`, `prune`, `credinta`, `fier`, AND `tabla`.
- **`World.canAfford(faction, kind)`** and **`World.applyBuild` / `World.applyBuildLine`** check and deduct `lemn`, `prune`, `fier`, and `tabla`.
- **`World.researchCost(faction, techId)`** returns `{ lemn, prune, credinta, fier, tabla }` (applying `eraTechCostDiscountPercent` to `fier`/`tabla` identically to `lemn`/`prune`); **`World.canResearch`** & **`World.applyResearch`** check and deduct all 5.

---

### 5.5 Satirical Humor, *Cronica* & Speech (`src/data/`, `src/render/GameSession.ts`)

1. **`ERAS[2].announcement` (`src/data/eras.ts`):** Update to `'România Mare: s-o făcut industrie. Gaterul taie lemne, iar Uzina bate tablă!'`.
2. **First `Uzină` Chronicle beat (`src/render/GameSession.ts`):**
   - Emit `'built'` handling for `building.kind === 'uzina'`: once per match per faction (or deduplicated via existing `announcedChronicleKeys` `uzina:${faction}`), post a *Cronica* entry when `faction === this.player || this.world.isBuildingVisibleTo(this.player, building)` (strictly respecting Fog of War!).
   - Text: Title = `${FACTIONS[faction].name}: Prima Uzină!` · Body = `'Fum pe coș, tablă la normă — de-acum nu mai batem turcii cu bâta, ci cu șaibe!'`.
3. **`Centru de Fier Vechi` flavor:** Completing `mina` in Era 4 shows floating speech/toast `'Centru de Fier Vechi deschis! Cineva tot lasă calorifere pe lângă poartă.'`.
4. **`cincinal` tech completion (`GameSession.ts`):** Custom toast on research completion (`researched` event): `'Cincinalul în 4 ani! Uzina duduie cu +35% — ce șuruburi rămân pe banc sunt piese de schimb.'`.
5. **Stegarul Auraș `metal` quirk (`src/sim/world.ts`):** *(Design call)* Keep the existing `hit()` trigger for `berbec`/`tun` combat strikes untouched (preserving the friendly/combat siege reaction and `boot-and-ui.spec.ts`), and add a lightweight proximity check on `stegar` units (sharing `u.quirkTick === 0` cooldown) when an **enemy finished `uzina`** is within `STEGAR_METAL_RADIUS_SUB` (`8` tiles). (*„Ștefan! Ăștia au metal!”*).

---

### 5.6 `SkirmishAi` Updates (`src/ai/skirmish.ts`)

Extend `SkirmishAi` so AI opponents seamlessly extract, smelt, tech, and budget metal without getting stuck:
1. **`manageEconomy` build priority:**
   - Era 1+: build 1 `mina` (`world.canBuild(faction, 'mina') && count('mina') === 0`, after `livada` and `tabara`, ahead of `poligon`/`grajd` once Era 1 arrives or alongside them).
   - **Mountain-preferring site selection:** When `kind === 'mina'`, first search within radius `18` using `nearestTile` for a valid placement where `world.isFootprintNearMountain(x, y, size)` is true (with the usual 1-tile lane check). If none is found, fall back to the standard court-adjacent search (`radius 14`).
   - Era 2+: build 1 `uzina` (`world.canBuild(faction, 'uzina') && count('uzina') === 0 && count('mina') > 0`) alongside `gater`.
2. **Affordability & Training (`trainArmy`, `maybeResearchMilitary`):**
   - Pass full `cost.fier` & `cost.tabla` checks wherever `SkirmishAi` checks `lemn`/`prune`/`credinta` (for buildings, units, and military research).
   - `maybeResearchMilitary`: include `cincinal` on finished `uzina` alongside `instructie`, `tinta_sticla`, `potcoave_foc`, `fara_autorizatie`.
   - Note: `Ostaș` remains metal-free, so if an AI temporarily has `0 fier` / `0 tabla` while waiting on a mine or rebuilding after a raid, it naturally trains `Ostaș` instead of idling with full wood/plums.

---

### 5.7 Campaign `M1–M7` Balance (`src/data/campaign.ts`, `src/sim/campaign.ts`)

Extend `CampaignMissionDef.stock` and `CampaignRivalDef.stock` optional types with `fier?: number; tabla?: number;`, and seed `CampaignRunner` initialization (`setupWorld`) cleanly:

- **M1–M5 (Era 0–1):** Unchanged! Only Era 1 `Berbec` costs `Fier`, and none of M1–M5 require building `Berbec` (player units/objectives remain 100% wood/prune/credinta playable; player can optionally build `Mină de fier` in Era 1 missions M3–M5).
- **M6 (`m6_unire`, Era 2 · Alba Iulia 1918):**
  - Player (`ardeal`): `stock` adds `fier: 20, tabla: 6` + add prebuilt `{ kind: 'mina', dx: -4, dy: 4, done: true }`.
  - Rivals (`moldova`, `tara`, `oltenia`, Era 2): `stock` adds `fier: 12, tabla: 4`.
- **M7 (`m7_prezent`, Era 4 · București 2024):**
  - Player (`tara`): `stock` adds `fier: 25, tabla: 12` + add prebuilt `{ kind: 'mina', dx: -5, dy: 3, done: true }` (*Centru de Fier Vechi*) and `{ kind: 'uzina', dx: 5, dy: -4, done: true }` (`Uzină`).
  - Rivals (`ardeal`, `moldova`, `dobrogea`, Era 4): `stock` adds `fier: 15, tabla: 8` + prebuilt `{ kind: 'mina', dx: -5, dy: 3, done: true }`.
- Ensure prebuilt `mina`/`uzina` footprints avoid terrain obstacles or pass through `nearestPassable` / valid footprint placement (verified by campaign invariant tests in `tests/campaign.test.ts` and `tests/sim.test.ts`!).

---

### 5.8 HUD, Radial Menu, Tooltips & Isometric Sprites (`src/render/`, `src/ui/`)

1. **Progressive `#hud-stock` (`src/render/GameSession.ts`):**
   - `const showFaith = eraIndex >= 1 || stock.credinta > 0;` *(existing)*
   - `const showFier = eraIndex >= 1 || stock.fier > 0;` → `' · ⛏ ' + stock.fier`
   - `const showTabla = eraIndex >= 2 || stock.tabla > 0;` → `' · 🔩 ' + stock.tabla`
   - Keeps Era 0 clean (`🪵` + `🫐`) and scales gracefully up to 6 compact counters by Era 2+ with no overflow on narrow screens (verify `#topbar` CSS wrap/spacing in `src/ui/hud.css` if needed).
2. **Preserve Existing Cost Formats & Append Metal Tokens (`src/render/GameSession.ts`):**
   - **Radial menu items:** Keep existing localized `90L·30P` / `65 lemn` formatting, appending compact `·${fier}F` / `·${tabla}T` when non-zero (e.g., `100L·3T` in Era 3 `Bloc`, `210L·6T` in Era 4 `Mall`), widening `.radial-cost` `max-width` slightly if needed in `src/ui/hud.css` so no truncation occurs.
   - **Unit training & research buttons (`#actions`):** Preserve existing faction food names (`prune`/`pește`/`ceapă`) and `🙏` tokens (`20 prune, 15 🙏`), appending `, ${fier} fier` and/or `, ${tabla} tablă` when non-zero. (Keeps all existing UI conventions and tests intact.)
3. **Placement Preview Hint (`src/render/GameSession.ts` / `IsoRenderer.ts`):**
   - When placing `mina`, if the hovered footprint is near `Terrain.Mountain`, show `'Mină de fier · 65L (+50% lângă munte!)'` in the HUD placement prompt/status so players discover the mountain bonus organically.
4. **Selection Details (`GameSession.ts`):**
   - `mina`: shows `Mină de fier` (or `Centru de Fier Vechi` in Era 4) + active bonus `(Munte +50%)` vs `(Fier vechi din curte)`, or `(Pană de curent!)` when stalled.
   - `uzina`: shows `Uzină · ${stock.tabla}/${MAX_TABLA} tablă (3F + 2L → 1T)` + active batch progress or `(Pană de curent!)` / `(Stoc plin)`.
5. **Isometric Sprites (`src/render/isoSprites.ts`):**
   - **`mina` (Era 1–3):** Timber A-frame mine headframe over dark shaft entrance, small ore pile, and tiny iron rail cart on its `2×2` base; **Era 4 variant (`era >= 4`)**: corrugated fence, stacked scrap iron beams, rusted barrel/radiators for *Centru de Fier Vechi* (using faction era if available on building draw, or distinct visual cue cleanly — note: check how `grajd` Era 4 *Service Auto* handles sprites in `isoSprites.ts` and mirror that exact pattern!).
   - **`uzina` (Era 2+):** Red-brick sawtooth industrial factory hall with tall brick smokestack on its `2×2` base; emit periodic `renderer.addSmokePuff(...)` when `building.done && building.distillLeft > 0` during render/step!

---

## 6. What's Left to the Builder

- Exact pixel-art coordinates and color palette choices inside `src/render/isoSprites.ts` for `mina` (Era 1–3 and Era 4) and `uzina`.
- Minor `#topbar` / `#hud-stock` responsive CSS tweaks in `src/ui/hud.css` so 6 resource chips fit cleanly at standard desktop & mobile viewports without clipping buttons.
- Internal helper extraction (e.g., `formatCostParts`, `isBuildingNearMountain` reuse, campaign prebuilt footprint checks) and test structure.

---

## 7. Verification Plan

1. **Deterministic Sim, AI & Save Tests (`tests/`):**
   - `mina` extraction cadence (`24` ticks normal vs `16` ticks adjacent to mountain), `Pană de curent` pause, monument `gaterCazanSpeedBonusPercent` stacking.
   - `uzina` smelting (`3 fier + 2 lemn → 1 tabla`), `MAX_TABLA = 40` cap stopping wood drain, `cincinal` `+35%` speedup, `Pană de curent` pause, `{ type: 'smelted' }` event.
   - Era-aware costs & exact `cancelQueue` refunds across era advances (`arcas` Era 1 vs Era 2, `berbec` Era 2 vs Era 3, `calaras` Era 3 vs Era 4 including `tara` discount, `tun`, `bloc`, `mall`, `potcoave_foc`, `fara_autorizatie`, `cincinal`).
   - Legacy snapshot migration (`fier: undefined`, `tabla: undefined`, missing `queueFier`/`queueTabla`) + `World.checksum()` sensitivity to `fier`/`tabla`/`queueFier`/`queueTabla`.
   - `SkirmishAi` builds `mina` (prefers mountain tile when reachable) and `uzina`, and remains combat-capable (trains `ostas`) without soft-locking.
   - Campaign M1–M7 invariant check: all prebuilt placements valid (`M6`/`M7` `mina`/`uzina` included) and missions launchable.
2. **Full Local Gate (`npm.cmd run verify`):** `tsc --noEmit`, all Vitest tests, `test:perf:sim` 200-unit & 2-peer perf budgets, and Vite production build.
3. **Browser E2E (`npx.cmd playwright test`):** Progressive `#hud-stock` visibility across eras, building `Mină de fier` & `Uzină` in `Economie`, Era 4 `Centru de Fier Vechi` label & scrapyard render, `cincinal` research button, zero console/page errors.
