# Feature #4a — Expanded Military Roster, Combat Triangle & Era Evolutions

> **Status:** Approved  
> **Scope:** Feature **#4a** on top of PR #11 (`feat/monuments-per-era`, including #1 Categorized Radial HUD, #2 Churches & Faith, #3 Monuments per Era, #3b Bigger Maps / Bridges / Camera Rotation). **#4b (Satirical Campaign)** will build on top of this roster in a separate design spec.

---

## 1. Intent, Goals, Non-Goals & Anti-Goals

### Intent & Why
Unirea currently has only one combat building (`Tabără de oaste`), purely melee infantry combat (`ostas`), and a pop cap (`48`, up to `60` with houses/hans) sized for pre-#3b small maps. Now that players have larger `216×156` and `432×312` maps, bridges, and era monuments, battles need tactical depth—an infantry / archer / cavalry counter triangle plus dedicated siege weapons that punish walls and turtle bases—while preserving satirical Romanian regional personality, curse↔perk balance, and Era 0→4 progression.

### Goals
1. Add 3 new buildings in the `'militar'` radial category (`Poligon`, `Grajd` → `Service Auto` in Era 4, `Atelier de asediu`) alongside `Tabără de oaste` (4 nodes total in `'militar'`).
2. Add 4 new `UnitKind`s (`'arcas'`, `'calaras'`, `'berbec'`, `'tun'`) with clear rock-paper-scissors counters, Era visual/name evolutions (`Arcaș`→`Pușcaș`, `Călăraș`→Era-4 car/ATV, `Berbec`→`Buldozer`, plus `Tun`), and principality-specific flavor, stats, jokes, and balanced curse↔perk quirks.
3. Add 1 technology per new military building (`tinta_sticla`, `potcoave_foc`, `fara_autorizatie`).
4. Raise `MAX_UNIT_CAP` from `48` → `72` (up to `84` with `casa`/`han` + Monument bonuses).
5. Upgrade `SkirmishAi` to build military production buildings and march with combined-arms waves, and escalate refused Ottoman haraci raids (`HARACI_LAST_ERA = 1` independence rule preserved) with `Sipahiu` cavalry in Era 1 / repeat refusals (while keeping `Bombardă` ready on `FACTIONS.otomani.units` for `#4b` Campaign).

### Non-Goals
- **Satirical Campaign (`#4b`):** Scenario scripting, mission goals, and campaign menus wait for the next spec.
- **Physical Mid-Air Projectiles:** Arrows, musket tracers, cannonballs, and smoke puffs remain visual effects triggered by deterministic simulation events; arrows/shells are not independent physical entities that miss when targets move.
- **Separate Obsolete vs. Modern `UnitKind`s:** Advancing eras upgrades unit names and sprites in place rather than cloning duplicate unit kinds per era.
- **Separate Android Touch Shell (`#5`):** Wait until after `#4a` and `#4b`.

### Anti-Goals (Must Avoid)
- Any DOM/Canvas import, `Math.random()`, `Date.now()`, or floating-point drift inside `src/sim/` or `src/ai/` (`AGENTS.md` lockstep invariant).
- Leaving new `Unit` fields unserialized in `World.toSnapshot()` / `fromSnapshot()` or unhashed in `World.checksum()`.
- Regressing existing Era 0 deterministic perf budgets (`npm run test:perf:sim`) or introducing audio 404s / console errors in Playwright E2E.

---

## 2. Approaches Considered & Chosen

### Approach 1 (Chosen) — Data-Driven `src/data/military.ts` + Era Visual Evolution + Deterministic Instant Ranged Hits
- Register the 4 new `UnitKind`s (`'arcas' | 'calaras' | 'berbec' | 'tun'`) across `FACTIONS[f].units` in `src/data/factions.ts`, backed by composable combat counters, era display names, projectile styles, and regional quirk profiles in `src/data/military.ts` (matching `src/data/churches.ts` and `src/data/monuments.ts`).
- Resolve ranged attacks (`arcas`, `tun`) and cannon splash deterministically in `World.stepAttack()` / `World.hit()`, emitting typed `hit` projectile metadata and `militaryQuirk` events rendered by `IsoRenderer` / `GameSession`.
- Evolve unit visuals cleanly across eras by passing `eraTier` into `SpriteRegistry.getUnit(..., era)` and `buildProceduralUnitSprite(..., eraTier)`.
- **Why chosen:** Fits the existing data-driven pattern, keeps radial & training menus crisp (1–2 buttons per building), avoids lockstep snapshot bloat, and plugs directly into `#4b` Campaign and future Civ mode.

### Approach 2 (Rejected) — Separate `UnitKind` per Era + Simulated In-Flight `Projectile` Entities
- Defining separate medieval and modern `UnitKind`s (`arcas` vs `puscas`, `calaras` vs `masina`, `berbec` vs `buldozer`) and ticking simulated projectile objects inside `World` would allow dodgeable cannonballs, **but** would double sprite/AI/training complexity and add projectile array serialization overhead across multiplayer turns without meaningful benefit to an isometric mobile/web RTS.

---

## 3. Military Buildings, Population Cap & Techs

### 3.1 New Buildings (`src/data/buildings.ts`)
Keep `tabara` untouched (`Era 0`, `trains: ['ostas', 'stegar', 'iscoada']`). Append `'poligon'`, `'grajd'`, and `'asediu'` to `BuildingKind`, `BUILDINGS`, and `BUILD_MENU` (after `'tabara'`), all under `category: 'militar'`:

| Kind | Era 0–3 Name | Era 4 Name (`displayName`) | Unlock Era | Size | `costLemn` | `costPrune` | `buildTicks` | `hp` | `blocks` | `trains` |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `poligon` | Poligon | Poligon | `0` | `2` | `65` | `0` | `110` | `460` | `true` | `['arcas']` |
| `grajd` | Grajd | **Service Auto** | `0` | `2` | `75` | `0` | `120` | `500` | `true` | `['calaras']` |
| `asediu` | Atelier de asediu | Atelier de asediu | `1` | `2` | `95` | `20` | `140` | `540` | `true` | `['berbec', 'tun']` |

**Training Era Gate (`World.trainable()` & HUD):**
- `asediu` lists `trains: ['berbec', 'tun']` in `BUILDINGS`, while `World.trainable(building)` filters out `'tun'` when `this.era[building.faction] < 2` (just as `curte` filters units in Era 4).
- **UI Preview (Design call):** In `GameSession.actionButtons()` for a selected friendly finished `asediu`, show `'tun'` when `era < 2` as a disabled button (`enabled: false`, `detail: 'Ep. 2 (România Mare)'`) so players can discover the upcoming cannon slot before advancing to Era 2, while issuing `train` for `'tun'` before Era 2 remains rejected by `World.canTrain()` / `applyTrain()`.

### 3.2 Population Cap (`src/sim/world.ts`)
- Raise `MAX_UNIT_CAP` from `48` → **`72`**.
- Existing `casa`/`han` bonus ceiling remains `+12` (`maxCap = houses > 0 || hans > 0 ? 84 : 72`), stacking additively with Monument `popCapBonus` (`Barajul Bicaz +10`, `Casa Poporului +12`).
- Existing `tests/sim.test.ts` assertions checking the old `48` ceiling (`unitCap` and `Casa Poporului` tests) update to reflect `72` (building additional `bloc`s to verify the `72` and `84` caps).

### 3.3 Military Technologies (`src/data/buildings.ts`)
Append 3 new entries to `TechId`, `TECHS`, and `TECH_IDS`:

| `TechId` | Name | Building | Era | `costLemn` | `costPrune` | `researchTicks` | Effect |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `tinta_sticla` | Țintă la sticlă | `poligon` | `1` | `35` | `35` | `85` | `+1` tile range (`+SUB`) and `+2` base damage for `arcas`. |
| `potcoave_foc` | Potcoave de foc | `grajd` | `1` | `30` | `45` | `85` | `+15%` move speed (`floor(speed * 115 / 100)`) and increases `calaras` counter multiplier vs `arcas`/`berbec`/`tun`/`preot` from `140%` → **`160%`**. |
| `fara_autorizatie` | Fără autorizație | `asediu` | `2` | `50` | `40` | `100` | `+30%` damage multiplier vs buildings (stacks multiplicatively: `berbec` `350% -> 455%`, `tun` `300% -> 390%`) and `+20%` `maxHp` on `berbec`/`tun` (retroactively scales existing living `berbec`/`tun` `maxHp` and `hp` by `+20%` when researched, matching `zidarie`). |

*(Design call: `potcoave_foc` and `tinta_sticla` also apply to existing living units of that faction dynamically via helper methods / speed recalculation, and `spawnUnit` applies `fara_autorizatie` `+20%` HP to newly trained `berbec`/`tun`.)*

---

## 4. Unit Definitions, Counters & Regional Quirks

### 4.1 `UnitKind` Update (`src/data/factions.ts`)
Extend:
```ts
export type UnitKind =
  | 'taran'
  | 'ostas'
  | 'smecher'
  | 'stegar'
  | 'iscoada'
  | 'preot'
  | 'arcas'
  | 'calaras'
  | 'berbec'
  | 'tun';
```
`isFighter(kind)` remains `kind !== 'taran'`, so all 4 new units march with the army and receive `instructie`? **Specificity rule (Design call):** `instructie` (`Tabără de oaste`, *Instrucție de oaste*: *"Oștenii tăi lovesc cu +2 mai tare"*) applies to melee fighters (`ostas`, `smecher`, `calaras`), **not** ranged/siege (`arcas` has `tinta_sticla`, `berbec`/`tun` have `fara_autorizatie`). Stegar Auraș (`+2`), Pălincă (`×1.5`), Church blessings (`+blessingDamageBonusPercent`), Monument army bonuses (`Coloana Infinitului`), Rivalry (`+20%`), and Șmecher aura (`-20%`) continue to apply to all fighters with `damage > 0`.

### 4.2 Complete Unit Stats Matrix (`FACTIONS[f].units`)
`cooldown` is in simulation ticks (`10 ticks = 1s`). `speedPercent` scales `BASE_SPEED` (`14` sub-units/tick). All combat ranges (`rangeSub`) and splash (`splashSub`) live in `MILITARY_UNIT_STATS[kind]` + faction tweaks in `src/data/military.ts`.

#### A. Shared Class Baseline & Combat Profiles (`src/data/military.ts`)
| `UnitKind` | Class Role | Attack Range (`SUB = 64`) | Splash Radius | Ranged Incoming Armor | vs Buildings Multiplier | Counter Target Multiplier |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `arcas` | Ranged DPS | `5.0 * SUB` (`Oltenia: 4.5 * SUB`; `+1 * SUB` w/ `tinta_sticla`; Moldova `+1 * SUB` near forest) | `0` | `0%` | `100%` | **`135%`** vs `'ostas'` or `'taran'` |
| `calaras` | Fast Raider | Melee (`ATTACK_RANGE = 1.5 * SUB`) | `0` | `0%` | `100%` | **`140%`** (`160%` w/ `potcoave_foc`) vs `'arcas'`, `'berbec'`, `'tun'`, `'preot'` |
| `berbec` | Armored Siege | Melee (`ATTACK_RANGE = 1.5 * SUB`) | `0` | **`50%`** (`floor(dmg / 2)` vs `arcas`, tower/garrison/monument arrows, & `tun` hits) | **`350%`** (`455%` w/ `fara_autorizatie`) | Prefer buildings first (`preferUnits = false`) |
| `tun` | Long-Range Artillery | `7.5 * SUB` (`Dobrogea: 8.0 * SUB`) | **`1.2 * SUB`** (`50%` splash to nearby enemy units & buildings) | `0%` | **`300%`** (`390%` w/ `fara_autorizatie`) | Prefer buildings first (`preferUnits = false`) |

Also: **`ostas` vs `'calaras'`** gains a **`135%`** spear/axe counter multiplier in `World.hit()`!

#### B. Per-Faction `UnitDef` Stats (`src/data/factions.ts`)
*(Balanced around each principality's flavor — regional perks pair with concrete downsides or quirks.)*

1. **`arcas`** *(Cost baseline: `25P / 15L`, `trainTicks: 85`)*
   - **Ardeal** (*Vânător de munte*): `hp: 46` (`+21%`), `damage: 9` (`+2`), `cooldown: 14` (slower), `costPrune: 25`, `costLemn: 15`, `trainTicks: 95`, `speedPercent: 80` *(inherits faction walk speed unless specified)*
   - **Moldova** (*Arcaș de codru*): `hp: 34` (`-10%`), `damage: 7`, `cooldown: 11`, `costPrune: 22`, `costLemn: 15`, `trainTicks: 80`, `speedPercent: 115`
   - **Țara Românească** (*Arcaș de curte*): `hp: 38`, `damage: 7`, `cooldown: 10` (fast fire, 1/8 misfire quirk), `costPrune: 25`, `costLemn: 15`, `trainTicks: 85`
   - **Oltenia** (*Prăștier*): `hp: 36`, `damage: 7`, `cooldown: 9` (rapid, `-0.5` range = `4.5`), `costPrune: 22`, `costLemn: 12`, `trainTicks: 75`, `speedPercent: 115`
   - **Dobrogea** (*Arbaletier*): `hp: 38`, `damage: 6` (`+20%` near coast/water = `7`, inland `6`!), `cooldown: 11`, `costPrune: 22`, `costLemn: 15`, `trainTicks: 80`
   - **Poarta / Otomani** (*Arcaș ienicer*, unused unless scripted): `hp: 40`, `damage: 7`, `cooldown: 11`, `costPrune: 0`, `costLemn: 0`, `trainTicks: 1`

2. **`calaras`** *(Fast mounted raider, baseline `speedPercent: 150`, Cost `40P / 15L`, `trainTicks: 105`)*
   - **Ardeal** (*Husar*): `hp: 108` (`+20%`), `damage: 11`, `cooldown: 12`, `costPrune: 45`, `costLemn: 15`, `trainTicks: 115`, `speedPercent: 135`
   - **Moldova** (*Călăraș*): `hp: 85`, `damage: 10`, `cooldown: 9`, `costPrune: 38`, `costLemn: 15`, `trainTicks: 95`, `speedPercent: 155`
   - **Țara Românească** (*Călăraș* → *Bemveu de Bulgaria* in Era 4): `hp: 85`, `damage: 10`, `cooldown: 10`, `costPrune: 40`, `costLemn: 15`, `trainTicks: 100`, `speedPercent: 150` *(Era 4 quirk gives `-25%` cost & `+15%` speed dynamically, plus avarii/traffic)*
   - **Oltenia** (*Haiduc călare*): `hp: 80` (`-10%`), `damage: 10` (`+40%` on `chargeCooldown === 0` first strike!), `cooldown: 9`, `costPrune: 38`, `costLemn: 15`, `trainTicks: 95`, `speedPercent: 160`
   - **Dobrogea** (*Călăreț de stepă*): `hp: 88`, `damage: 10`, `cooldown: 10`, `costPrune: 38`, `costLemn: 15`, `trainTicks: 100`, `speedPercent: 150` *(ignores Ford slowdown!)*
   - **Poarta / Otomani** (*Sipahiu*): `hp: 95`, `damage: 11`, `cooldown: 10`, `costPrune: 0`, `costLemn: 0`, `trainTicks: 1`, `speedPercent: 145`

3. **`berbec`** *(Era 1 Armored Ram → Era 3–4 Bulldozer, slow `speedPercent: 68`, Cost `35P / 60L`, `trainTicks: 130`)*
   - **Ardeal** (*Berbec de fier*): `hp: 215` (`+20%`), `damage: 16`, `cooldown: 18`, `costPrune: 35`, `costLemn: 65`, `trainTicks: 145`, `speedPercent: 60`
   - **Moldova / Țara / Dobrogea / Otomani** (*Berbec*): `hp: 180`, `damage: 15`, `cooldown: 16`, `costPrune: 35`, `costLemn: 60`, `trainTicks: 130`, `speedPercent: 68`
   - **Oltenia** (*Berbec iute*): `hp: 165`, `damage: 16`, `cooldown: 14`, `costPrune: 35`, `costLemn: 55`, `trainTicks: 120`, `speedPercent: 75`

4. **`tun`** *(Era 2 Artillery, slow `speedPercent: 62`, Cost `45P / 80L`, `trainTicks: 150`)*
   - **Ardeal** (*Tun de cetate*): `hp: 115` (`+20%`), `damage: 18`, `cooldown: 24`, `costPrune: 45`, `costLemn: 85`, `trainTicks: 165`, `speedPercent: 58`
   - **Moldova / Țara** (*Tun*): `hp: 95`, `damage: 18`, `cooldown: 22`, `costPrune: 45`, `costLemn: 80`, `trainTicks: 150`, `speedPercent: 62`
   - **Oltenia** (*Tun cu fitil scurt*): `hp: 90`, `damage: 18`, `cooldown: 18` (`-18%` cooldown), `costPrune: 45`, `costLemn: 75`, `trainTicks: 140`, `speedPercent: 66`
   - **Dobrogea** (*Tun de coastă*): `hp: 95`, `damage: 18`, `cooldown: 22`, `costPrune: 45`, `costLemn: 80`, `trainTicks: 150`, `speedPercent: 62` *(`+0.5` range = `8.0 * SUB`)*
   - **Poarta / Otomani** (*Bombardă*): `hp: 110`, `damage: 18`, `cooldown: 24`, `costPrune: 0`, `costLemn: 0`, `trainTicks: 1`, `speedPercent: 60`

### 4.3 Era Evolution Profiles (`src/data/military.ts`)
Pure lookup `unitDisplayName(faction, kind, era)`, `buildingDisplayName(faction, kind, era)` (or extend existing `buildingName` + military name helper), and `unitEraTier(kind, era): 0 | 1 | 2`:

| `UnitKind` | `era < 2` (`tier 0`) | `era === 2 || 3` (`tier 1`) | `era === 4` (`tier 2`) |
| :--- | :--- | :--- | :--- |
| `arcas` | Regional Archer (*Arcaș de codru*, *Vânător de munte*, *Arcaș de curte*, *Prăștier*, *Arbaletier*, *Arcaș ienicer*) — fires **`arrow`** | Regional Rifleman (*Pușcaș*, *Carabinier*, *Pușcaș de gardă*, *Pușcaș de Craiova*, *Matelot cu flintă*, *Pușcaș*) — fires **`bullet`** | Modern Rifleman (same Era 2+ display names + dark tactical/modern helmet tier) — fires **`bullet`** |
| `calaras` | Mounted Rider (*Călăraș*, *Husar*, *Călăraș*, *Haiduc călare*, *Călăreț de stepă*, *Sipahiu*) | Same Cavalry (`tier 0`) or Late Lancer (`tier 1`, visually plated lance/jacket from Era 2) | **Regional Era-4 Vehicle** (`tier 2`): Moldova **Golf 4 TDI**, Ardeal **SUV de Cluj**, Țara **Bemveu de Bulgaria**, Oltenia **Dacia 1300 tunată**, Dobrogea **ATV de plajă** *(Otomani stays *Sipahiu*)* |
| `berbec` | Timber Battering Ram (`Berbec` / *Berbec de fier* / *Berbec iute*, `tier 0`) | Same Ram (`era < 3` → `tier 0`) | `era >= 3` → **Buldozer** (`tier 2`) |
| `tun` | *(locked before Era 2)* | Field / Fortress / Coast Cannon (`Tun` / *Tun de cetate* / *Tun de coastă* / *Tun cu fitil scurt* / *Bombardă*, `tier 1`) | Modern Howitzer silhouette (`tier 2`, same regional names) |

**Era 4 Car Cost & Speed Rule (Țara Românească `Bemveu de Bulgaria`):**
When `faction === 'tara'` and `world.era[faction] >= LAST_ERA` (Era 4):
- `World.unitCost('tara', 'calaras')` reduces base cost by `25%` (`floor(40 * 75 / 100) = 30P`, `floor(15 * 75 / 100) = 11L`) BEFORE Era 4's `150%` multiplier (`45P / 16L` instead of `60P / 22L`).
- Newly spawned `tara` Era-4 `calaras` (and speed computation) get `+15%` speed (`floor(speed * 115 / 100)`), and suffer Bucharest `traffic` crawl near their own court just like other `tara` units (`TRAFFIC_RADIUS`).

### 4.4 Deterministic Regional Quirks (`src/data/military.ts` + `src/sim/world.ts`)
Every quirk is 100% deterministic and integer-based:

1. **Moldova Forest Archer (`Arcaș de codru`):** In `attackRangeFor(unit)`, if `unit.faction === 'moldova' && unit.kind === 'arcas'` and any tile within Chebyshev distance `<= 1` (the unit's own tile or 8 neighbors) has `Terrain.Forest && map.wood[idx] > 0`, add `+1 * SUB` range (`6.0 * SUB` base, `7.0 * SUB` with `tinta_sticla`).
2. **Moldova Era 4 `Golf 4 TDI` Exhaust (`smoke`):** Every `140` ticks (`quirkTick` increments only while `unit.kind === 'calaras' && faction === 'moldova' && era[faction] >= LAST_ERA && unit.path.length > 0`), emit `{ type: 'militaryQuirk', faction: 'moldova', unitId: unit.id, tag: 'smoke' }` (displays puff VFX + humorous bubble `"Se vede fumul din Suceava!"`).
3. **Țara Românească `arcas` Cheap Ammo Misfire (`misfire`):** Inside `hit()` when `attacker.faction === 'tara' && attacker.kind === 'arcas'`, roll `if (this.rng.int(8) === 0)`: set `attacker.cooldown = attacker.attackCooldown`, apply **0 damage**, emit `militaryQuirk` (`tag: 'misfire'`, bubble `"S-a blocat prafu’ de pușcă, șefu’!"` or `"Iar mi-a dat țeapă cu săgețile!"`) and `smoke` puff instead of damage. *(Deterministic via `this.rng`.)*
4. **Țara Românească Era 4 `Bemveu de Bulgaria` Double-Parking (`avarii`):** For `tara` `calaras` in `era >= LAST_ERA`, increment `unit.quirkTick` while moving or attacking (`!paused`). At `>= 180` ticks (and if `unit.scandalImmune === 0`), reset `unit.quirkTick = 0`, set `unit.bowPause = 15` (`1.5s`, NOT cleansed by Priest passive aura — same field used cleanly for Church pauses!), and emit `{ type: 'militaryQuirk', faction: 'tara', unitId: unit.id, tag: 'avarii' }` (`"Stau doar 2 minute pe avarii, boss!"`).
5. **Oltenia Cavalry Charge (`charge`):** `calaras` for `oltenia` spawns with `unit.chargeCooldown = 0`. Whenever `unit.chargeCooldown > 0` while `unit.order.type !== 'attack'`, decrement `unit.chargeCooldown--` each tick (if `order.type === 'attack'`, also decrement while approaching out of melee reach, or keep simple: decrement unconditionally every tick `if (unit.chargeCooldown > 0) unit.chargeCooldown--`). In `hit()` when `attacker.faction === 'oltenia' && attacker.kind === 'calaras' && attacker.chargeCooldown === 0`: multiply damage by `140%` (`floor(damage * 140 / 100)`), reset `attacker.chargeCooldown = 80`, and emit `{ type: 'militaryQuirk', faction: 'oltenia', unitId: unit.id, tag: 'charge' }` (`"Iureș oltenesc, vere!"`).
6. **Dobrogea Coastal Bonus & Ford Cavalry:**
   - When `attacker.faction === 'dobrogea' && attacker.kind === 'arcas'`, check Chebyshev `<= 2` tiles around `attacker` for `Terrain.Water`, `Terrain.Ford`, or `map.bridge[idx] === 1`; if found, deal `120%` damage (`floor(damage * 120 / 100)`). (Inland keeps base `damage: 6`.)
   - In `walk()`, when `unit.faction === 'dobrogea' && unit.kind === 'calaras'`, treat `Terrain.Ford` movement cost as `1` (full grass speed instead of wading at `FORD_COST` `2`).
7. **Stegar Auraș „Ștefan! Ăștia au metal!” (`metal`):** Whenever `berbec` or `tun` hits a target (`hit()`), scan for any living `stegar` unit within `8 * SUB` (`r2 = (8 * SUB) * (8 * SUB)`) whose `stegar.quirkTick === 0`; for the first matching enemy or friendly `stegar` (or iterate all `stegar`s within range), set `stegar.quirkTick = 180` (`18s` cooldown; decremented every tick in `stepUnit()`) and emit `{ type: 'militaryQuirk', faction: stegar.faction, unitId: stegar.id, tag: 'metal' }` → speech bubble `"Ștefan! Ăștia au metal!"`. *(Stegar Auraș `quirkTick` stops incrementing on anything else, clean and self-contained.)*

### 4.5 Rebalancing `smecher` (*Băiat de băiat*) in `src/data/factions.ts`
To keep Era 4 Mall elites stronger and cost-competitive alongside Era 0–4 cavalry (`calaras`, `85–108 HP`) and ranged/siege units (factoring in Era 4's `150%` inflation), rebalance `SMECHER` and regional Mall overrides:

| Stat | Previous | Updated (#4a) | Era 4 Effective (150% cost) |
| :--- | :--- | :--- | :--- |
| `hp` | `60` | **`95`** | `95 HP` (durable brawler) |
| `damage` | `12` | **`16`** | `16` (`18` w/ `instructie`) |
| `cooldown` | `9` | **`8`** | `8 ticks` (fast punches) |
| `costPrune` (base `SMECHER`) | `120` | **`80`** | **`120`** (was `180`) |
| `costPrune` (`tara`) | `60` | **`45`** | **`68`** (was `90`) |
| `costPrune` (`oltenia`) | `75` | **`55`** | **`83`** (was `113`) |
| `trainTicks` | `150` (`tara: 90`, `oltenia: 100`) | **`120`** (`tara: 90`, `oltenia: 100`) | Preserves *Pasajul Basarab* `90 -> 67` test |

- `smecher` retains his `-20%` enemy intimidation aura (`INTIMIDATION_RADIUS = 3 * SUB`), periodic `scandal` stun, and `instructie` (`+2` melee damage). Update existing `tests/sim.test.ts` assertions checking Era 4 base `smecher` cost (`180 -> 120`).

---

## 5. Simulation Architecture, AI & Ottoman Raids

### 5.1 Serialization & Checksum (`src/sim/world.ts`)
- Add 2 numeric fields to `Unit`:
  - `chargeCooldown: number` (initialized `0` on `spawnUnit`)
  - `quirkTick: number` (initialized `0` on `spawnUnit`)
- Make both optional on `UnitSnapshot` (`readonly chargeCooldown?: number; readonly quirkTick?: number;`) defaulting to `0` in `fromSnapshot()` so pre-#4a saves load seamlessly.
- Include `u.chargeCooldown` and `u.quirkTick` in `world.checksum()`.

### 5.2 Ranged Targeting, Splash & Combat Flow (`src/sim/world.ts`)
- **`attackRangeFor(unit)`:**
  - `arcas`: `5 * SUB` (`oltenia`: `4.5 * SUB`), `+ SUB` if `hasTech(faction, 'tinta_sticla')`, `+ SUB` if Moldova near forest.
  - `tun`: `7.5 * SUB` (`dobrogea`: `8 * SUB`).
  - All other units: `ATTACK_RANGE` (`1.5 * SUB`).
- **`aggroRadiusFor(unit)`:** `Math.max(AGGRO_RADIUS, this.attackRangeFor(unit))` so `arcas` and `tun` acquire targets across their full weapon range instead of waiting until `5` tiles away.
- **Siege target preference (`berbec`, `tun`):** In `nearestEnemy(unit, radius, ...)` (when called for idle auto-aggro, `attackMove`, or retargeting inside `stepAttack`), pass **`preferUnits = unit.kind !== 'berbec' && unit.kind !== 'tun'`** so infantry/cavalry/archers focus enemy soldiers first while rams/bulldozers/cannons prioritize walls, gates, towers, churches, monuments, and courts first. *(Direct player right-click `attack` orders still target whatever unit or building the player clicked.)*
- **Range check in `stepAttack()`:** Replace hardcoded `ATTACK_RANGE` check with `const range = this.attackRangeFor(unit);` and use edge-to-edge distance via `this.reachSq(unit, current) <= range * range`.
  - *(Design call on `reachSq`: `reachSq` already computes squared distance to the closest point inside a building footprint (`clamp(unit.x, bLeft, bRight)`), so `range = 7.5 * SUB` accurately lets `tun` outrange `TOWER_RANGE = 6 * SUB` even against multi-tile buildings without taking Watchtower return fire!)*
- **Facing & Movement:** Keep existing `unit.path.length = 0`, `facing`, and `cooldown` checks when within `range * range`. Note: `arcas` and `tun` stand ground and fire while `reachSq <= range * range`; they do not step into melee unless ordered onto a tile.
- **Incoming Ranged Damage (`applyUnitDamage(target, baseDamage, isRanged = false)`):**
  - Ranged `hit()` calls (`unit.kind === 'arcas' || unit.kind === 'tun'`) and building defense hits (`stepBuildings()` tower/garrison/monument firing) pass `isRanged = true`.
  - Inside `applyUnitDamage`, if `isRanged && target.kind === 'berbec'`, halve incoming damage (`Math.max(1, damage >> 1)`).
- **Cannon Splash (`tun`):**
  - After applying primary damage in `hit()`, if `attacker.kind === 'tun'`, find all OTHER living enemies (`e.faction !== attacker.faction`) around impact `(impactX, impactY)` within `1.2 * SUB` (`r2 = Math.floor(1.2 * SUB) ** 2`):
    - Enemy units: call `this.applyUnitDamage(eu, Math.max(1, damage >> 1), true)` (note: uses base unit vs target damage *without* building `300%` multiplier!).
    - Enemy buildings (other than the primary target building, using edge distance `<= 1.2 * SUB`): apply `50%` of the post-building-multiplier splash damage via `this.applyBuildingDamage(eb, Math.max(1, Math.floor(buildingDmg / 2)), attacker, true)` (no extra cannonball streak from secondary splash).
  - Never damages friendly units or buildings (no friendly fire).
- **Typed `hit` & `militaryQuirk` Events (`WorldEvent`):**
  - Extend `hit`:
    ```ts
    | {
        readonly type: 'hit';
        readonly x: number;
        readonly y: number;
        readonly fromX?: number;
        readonly fromY?: number;
        readonly projectile?: 'arrow' | 'bullet' | 'cannonball';
      }
    ```
    Building arrow fire keeps `{ type: 'hit', x, y }` (or supplies `fromX/fromY/projectile: 'arrow'` cleanly), while `arcas` emits `projectile: this.era[attacker.faction] >= 2 ? 'bullet' : 'arrow'` with `fromX: attacker.x, fromY: attacker.y`, and `tun` emits `projectile: 'cannonball'` with `fromX: attacker.x, fromY: attacker.y`.
  - Add `militaryQuirk`:
    ```ts
    | {
        readonly type: 'militaryQuirk';
        readonly faction: FactionId;
        readonly unitId: number;
        readonly tag: 'misfire' | 'avarii' | 'smoke' | 'charge' | 'metal';
      }
    ```

### 5.3 Skirmish AI Combined Arms & Era 2+ Raids (`src/ai/skirmish.ts`, `src/sim/world.ts`)
- **AI Building Priorities (`growEconomy`):**
  1. First orchard (`livada`), `cherhana` (Dobrogea), first `tabara`, `cazan` (Ardeal).
  2. Build **`poligon`** (`count('poligon') === 0`) and **`grajd`** (`count('grajd') === 0`) once economy & `tabara` are up (respecting wood/era reserves so Era 0 advance timing stays healthy).
  3. Build **`asediu`** (`count('asediu') === 0`) when `era >= 1 && world.canBuild(faction, 'asediu')` and surplus above `ERA_RESERVE` allows.
  4. Opportunistic military research inside `growEconomy` or a small helper when corresponding building is idle (`tinta_sticla`, `potcoave_foc`, `fara_autorizatie`) with surplus resources (`+60` buffer).
- **AI Army Composition (`raiseArmy`):**
  - Compute target mix across `fighters`: aim roughly for **35% `ostas` + 35% `arcas` + 25% `calaras` + up to 2 siege (`1 berbec` Era 1+, `1 tun` Era 2+)** alongside existing `smecher` & `preot` logic, queuing from whichever finished military building has room (`queue.length < 2`) and needs its unit type most.
  - Ensure `scale = 1` 4-AI 2000-tick benchmark remains fast and deterministic (`total < 300ms` well within budget).
- **Ottoman Haraci Raids (`World.spawnRaid` / `raid()`):**
  - Keep `HARACI_LAST_ERA = 1` untouched (after Era 2 independence, factions still receive no haraci demands or raids, preserving existing tests and `'para'` lore).
  - First refusal in Era 0 (`this.era[faction] === 0 && refusedBefore === 0`) spawns pure `'ostas'` (*Ieniceri*) identically to today, preserving baseline Era 0 raid determinism and existing tests.
  - When `this.era[faction] >= 1` **or** `refusedBefore >= 1` (`count >= 5`), deterministically mix `'calaras'` (*Sipahiu*) every 3rd unit (`n % 3 === 2`) alongside `'ostas'` (*Ieniceri*).
  - Keep `'tun'` (*Bombardă*) defined in `FACTIONS.otomani.units` and ready for scripted scenarios in **#4b (Campaign)** (without spawning automatically in Era 0–1 haraci raids).

---

## 6. Rendering, Radial HUD, Audio & Localization

### 6.1 Radial Build Menu (`src/data/buildings.ts`, `src/ui/radialMenu.ts`, `src/render/GameSession.ts`)
- `'militar'` step-2 wheel automatically picks up all 4 buildings from `BUILD_MENU`: `tabara`, `poligon`, `grajd`, `asediu`.
- `GameSession.radialMenuState()` uses `buildingDisplayName(player, entry.kind, world.era[player])` so `'grajd'` dynamically shows **`Service Auto`** in Era 4 (and `asediu` shows `Ep.1` locked badge in Era 0 with helpful description).
- Distinct procedural building thumbnails & ground sprites (`src/render/isoSprites.ts`):
  - `poligon`: timber archery range with straw bullseye targets (Era 0–1) → brick shooting gallery with rifle rack (Era 2–3) → modern sport range with neon sign (Era 4).
  - `grajd`: thatched timber stable with corral fence & hay (Era 0–1) → masonry cavalry stable (Era 2–3) → Era 4 **`Service Auto`** garage with lifted ramp, oil drum & sign.
  - `asediu`: timber carpenter workshop with wheeled siege frame & timber beams (Era 1–2) → iron foundry & crane workshop (Era 3–4).

### 6.2 Procedural Era Unit Sprites (`src/render/spriteRegistry.ts`, `src/render/isoSprites.ts`)
- Extend `SpriteRegistry.getUnit(faction, kind, state, era = 0)` and `buildProceduralUnitSprite(faction, kind, frame, eraTier = 0)`:
  - Preserve 3-arg compatibility (`era = 0`, `eraTier = 0` default).
  - Update `unitCache` key to `` `${kind}-${faction.id}-${eraTier}-${frame}` `` and check optional manifest override keys `unit/${kind}/tier${eraTier}/${faction.id}/${state}` before falling back to `unit/${kind}/${faction.id}/${state}`.
  - Pass `world.era[u.faction]` from `IsoRenderer.render()`.
  - Procedural silhouettes (`idle`, `walk`, `work` attack frames):
    - `arcas`: `tier 0` curved wooden bow/crossbow + quiver (`Oltenia` sling pose/strap); `tier 1–2` shouldered rifle/carbine with muzzle flash on `work` frame.
    - `calaras`: `tier 0–1` wider sprite (`~42×44` or tailored anchor) showing horse + rider in faction coat/hat + lance/sabre; `tier 2` (Era 4 playable factions) stylized pixel car/ATV painted in faction coat/accent colors (classic hatch *Golf 4*, boxy *SUV*, aggressive coupé *Bemveu*, boxy *Dacia 1300*, chunky *ATV* on Dobrogea!).
    - `berbec`: `tier 0` wheeled timber roof + swinging log ram with iron cap; `tier 2` (Era 3–4) yellow/faction-striped **Buldozer** with front steel blade and cab.
    - `tun`: `tier 1` spoked artillery carriage + bronze/iron barrel + gunner; `tier 2` steel modern howitzer carriage.

### 6.3 Projectile & Smoke VFX (`src/render/IsoRenderer.ts`, `src/render/GameSession.ts`)
- Extend `IsoRenderer` `ArrowStreak` with `style: 'arrow' | 'bullet' | 'cannonball'`:
  - `'arrow'`: fast warm wooden arc + feather tail (`ARROW_MS = 260`).
  - `'bullet'`: crisp bright high-speed musket tracer line (`BULLET_MS = 140`) + small flash.
  - `'cannonball'`: heavy high parabolic arc (`CANNON_MS = 380`), dark iron ball + orange impact blast ring (`22px` expanding alpha ring on arrival).
- Add lightweight exhaust/misfire smoke puffs (`addSmokePuff(tx, ty, now)` rendered for `550ms`, capped at `32` puffs) triggered on `militaryQuirk` `'smoke'` (*Golf 4 TDI*) and `'misfire'`.
- Route `hit` events in `GameSession.handleEvent()`:
  - When `event.fromX !== undefined && event.fromY !== undefined`, call `renderer.addArrow(event.fromX / SUB, event.fromY / SUB, event.x / SUB, event.y / SUB, time, event.projectile ?? 'arrow')` directly (zero nearest-tower guesswork), and play subtle `'arrow'` / `'gun'` / `'cannon'` WebAudio synth cues in `src/audio/sound.ts` when `nearView`.
  - Keep existing building tower/garrison/monument arrow lookup when `fromX === undefined`.
  - Route `militaryQuirk` events to speech bubbles (`hud.say`) & `addSmokePuff`.

### 6.4 Unit & Building Naming in HUD (`src/render/GameSession.ts`)
- Use `unitDisplayName(unit.faction, unit.kind, this.world.era[unit.faction])` in `selectionText()` (both single selection and multi-selection summary), training buttons (`FACTIONS[player]` era-aware label), conversion toast, and unit speech triggers (`speak` routes `arcas`/`calaras`/`berbec`/`tun` to faction combat/move/attack lines + unit-class custom lines in `src/data/military.ts` such as `"Dă-i blană, vere!"`, `"Stau pe avarii!"`, `"Se încarcă tunul!"`).

---

## 7. Verification Plan

1. **Deterministic Simulation Tests (`tests/sim.test.ts`):**
   - Combat triangle multipliers (`ostas` vs `calaras`, `arcas` vs `ostas`/`taran`, `calaras` vs `arcas`/`berbec`/`tun`/`preot`, `berbec` 3.5× building damage & 50% ranged armor, `tun` 3× building damage & 1.2-tile non-friendly-fire splash).
   - `MAX_UNIT_CAP = 72` (`84` with `casa`/`han`, plus Monument pop bonuses) and updated `smecher` Era 4 cost/stats (`180 -> 120`, `95 HP`, `16` dmg).
   - `asediu` `'tun'` Era 2 unlock gate & `tinta_sticla`, `potcoave_foc`, `fara_autorizatie` tech effects (including retroactive siege HP scaling).
   - Regional quirks: Moldova forest range, Țara Era 4 `-25%` cost + `avarii` pause + `1/8` misfire, Oltenia `chargeCooldown`, Dobrogea coastal archer bonus & Ford cavalry speed, Stegar Auraș `'metal'` reaction.
   - Ottoman haraci raids: `HARACI_LAST_ERA = 1` independence rule preserved, Era 0 first-refusal spawns pure `'ostas'`, and Era 1 / repeat-refusal raids mix in `'calaras'` (*Sipahiu*).
   - `UnitSnapshot` round-trip (`chargeCooldown`, `quirkTick`, legacy default `0`) and `world.checksum()` parity, plus `SkirmishAi` building `poligon`/`grajd`/`asediu` in skirmish.
2. **Lockstep Determinism (`tests/net.test.ts`) & Performance (`tests/perf/sim.perf.ts`):**
   - Verify 2-peer `LockstepSink` determinism across ranged/cavalry/siege combat and Era 4 quirks, and ensure all 5 perf benchmarks pass within budget.
3. **Renderer & Sprite Tests (`tests/iso.test.ts`):**
   - `buildingLookForEra` / procedural sprites for `poligon`, `grajd` (incl. `Service Auto`), and `asediu`; `SpriteRegistry.getUnit` era tier separation (`arcas` bow vs rifle, `calaras` horse vs Era-4 car, `berbec` ram vs Buldozer, `tun` Era 2 vs Era 4).
4. **Playwright E2E (`tests/e2e/boot-and-ui.spec.ts`):**
   - Verify `'militar'` radial category displays `tabara`, `poligon`, `grajd`, and Era-locked `asediu`; place & finish `poligon`/`grajd`/`asediu`, train `arcas`/`calaras`/`berbec`/`tun`, advance to Era 4 to verify `Service Auto` + regional car rename & zero console/page/voice 404 errors.

---

## 8. Left to the Builder
- Exact canvas pixel coordinates/colors within the procedural silhouettes (`isoSprites.ts`) provided each troop class, Era 2+ rifleman, Era 3+ Buldozer, and Era 4 faction vehicle is visually distinct and cleanly anchored at ground center.
- Exact synthesized WebAudio waveform envelopes for musket (`gun`), cannon boom (`cannon`), and horn/misfire accents inside `src/audio/sound.ts`.
- Minor AI wave-ratio tuning weights if needed to maintain healthy Era progression and keep `tests/perf/sim.perf.ts` comfortably within budgets.
