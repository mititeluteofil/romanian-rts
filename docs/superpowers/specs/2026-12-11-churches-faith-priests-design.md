# Design: Churches, Faith & Priests (`#2`)

**Date:** 2026-12-11  
**Branch:** `feat/churches-faith-priests` (branched from `plan/new-features-december` so PR #9 stays cleanly scoped to #1)  
**Status:** Ready for user approval (builder check completed)  
**Project Order:** 2 of 5 (1. Categorized Radial HUD ✅ PR #9 → **2. Churches, Faith & Priests** → 3. Monuments per Era → 4. Military & Campaign → 5. Separate Android UI)

---

## 1. Intent & Why

*Unirea* currently has two ways to win a match: conquer every rival Court, or — in Peaceful mode — reach 2024 and open a Mall. Meanwhile, the newly added **`Cultură`** category in the floating peasant radial menu (`src/data/buildings.ts`) is empty and waiting.

This project adds **Churches, `Credință` (Faith) as a 4th resource, the `Preot` (Priest) unit, per-principality Church upgrades/blessings, and a balanced Multi-Church Faith Victory path**:
1. Gives every principality a **unique, culturally rooted Church** with *Unirea*'s signature **curse ↔ buff** comedic balance, era-aware humor, and distinct Faith playstyle.
2. Makes **committing to Faith over raw army spam genuinely viable and winnable** via Priest healing/cleansing, *Wololo* conversion, defensive curse-then-buff blessings, and a dramatic map-wide Faith Victory countdown that rivals can counter by smashing Churches.
3. Plugs cleanly into the existing audio hook (`src/audio/sound.ts`) so custom recorded Priest audio clips drop right into `public/voices/priest/`.
4. Aligns data structures (`src/data/churches.ts`, `Credință` resource, `civBonus` metadata) with the future **Unirea Civ** turn-based side-track.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Add `'biserica'` to `BuildingKind` (`category: 'cultura'`, `era: 1` — unlocks in *Epoca fanariotă*, 1750, `size: 2`, base cost `75 lemn` + `25 food`, base `buildTicks: 140`, base `hp: 520`, `trains: ['preot']`), lighting up the 4th radial category **`Cultură`** automatically.
- Add `src/data/churches.ts` defining `CHURCHES: Record<FactionId, ChurchProfile>` with unique names, era-4 rebrand (*Catedrala Neamului* for Țara Românească), visual style keys, stat modifiers, Ardeal's `garrisonCap: 6`, curse ↔ buff quirks, per-principality jokes, and future `civBonus` metadata.
- Add **`credinta` (🙏 Credință)** to `Stock`, generated passively by finished Churches (with diminishing returns `100% / 70% / 50% / 30%` for 1st / 2nd / 3rd / 4th+ Churches) and praying idle Priests near a friendly Church; displayed in the top-center HUD resource pill once the player reaches Era 1 or has `credinta > 0`.
- Add **`'preot'`** (`Preot`) to `UnitKind`, trained at `biserica`, with:
  - Passive **Tămâiere / Sfeștanie**: auto-heals nearby wounded friendly units and cleanses `scandal` / `drunk` stuns.
  - Targeted **Spovedanie (*Wololo*)**: chants at an enemy unit (`range: 5` tiles, `35` ticks / `3.5s` chant, `120` ticks / `12s` cooldown, 2× slower against enemy Priests) to flip its ownership (`unit.faction`) to the Priest's principality.
  - Custom Priest voice routing (`public/voices/priest/`) with graceful fallback to procedural chant/chime audio until recorded MP3s are added.
- Add **3 shared Church techs** (`clopot_alarma`, `acatist_recolta`, `cutia_pos`) + **5 faction-exclusive Faith techs** (one per playable principality via `only?: FactionId` on `TechDef`, paid in `credinta`) + **1 active Church Blessing** (`slujba_protectie` — curse-then-buff: 2s head-bowing pause → 25s armor/regen/scandal-immunity).
- Add **Multi-Church Faith Victory (Option 2)**: reaching **`500 Credință`** with at least 1 finished Church starts a **`60s` (`600 ticks`)** map-wide countdown (`Victorie prin Credință`) with pulsing golden markers on the minimap across that faction's Churches and AI aggro response. Destroying one of their Churches deducts **`-150 Credință`**, cancelling the countdown if Faith falls below `500` or 0 finished Churches remain. *(Document **Option 1 — Great Ritual Countdown** as a noted backup alternative.)*
- Preserve **100% simulation determinism**: all randomness via `src/sim/rng.ts`, all actions through `World.issue()`, full backward-compatible persistence in `WorldSnapshot` / `src/save.ts`, full inclusion in `world.checksum()`, and full lockstep multiplayer compatibility.

### Non-Goals
- **Monuments per Era (25 landmarks)** — Project #3 (uses the same `'cultura'` radial category and countdown pattern later).
- **New military buildings (`Grajd`, `Poligon`, `Atelier de asediu`) & Campaign** — Project #4.
- **Separate Android touch HUD** — Project #5.
- **Bundling final recorded Priest MP3 files** — the user will supply recordings later; this project builds the exact `public/voices/priest/` loader + manifest + procedural fallback so dropping in MP3s requires zero code changes.

### Anti-Goals
- Faith spam exploit: building 10 cheap Churches in Era 1 and winning uncontested in 30 seconds without rivals having a clear warning or way to stop it.
- Infinite Priest ping-pong conversions or converting enemy buildings/Courts.
- Breaking existing saved games (`SaveGame` `version: 1`) or causing lockstep desyncs when units convert factions.
- Breaking existing single-player / AI balance tests in `tests/sim.test.ts` or exceeding `tests/perf/sim.perf.ts` CPU budgets.

---

## 3. Constraints

- **Headless & deterministic simulation**: Zero DOM/renderer imports, zero `Math.random()`/`Date.now()`/`performance.now()` inside `src/sim/` or `src/ai/`.
- **Single command path**: All new player & AI actions (build `biserica`, train `preot`, convert unit, cast Church blessing, research Faith tech) route through `World.issue(Command)`.
- **Checksum & save completeness**: `Unit.faction` (now mutable via conversion), `Stock.credinta`, active Faith blessing timers/cooldowns, Priest chant/convert timers, Church quirk buffs/immunities, and `faithVictory` countdowns MUST be serialized in `WorldSnapshot` (with safe defaults when loading older v1 saves) and hashed in `world.checksum()`.
- **Offline-first procedural art & audio**: Procedural isometric sprites for all 5 principality Churches (+ Era 4 *Catedrala Neamului* visual tier) and `Preot` unit live in `src/render/isoSprites.ts`; radial thumbnails work automatically via `getBuildingThumbnailUrl()`.

---

## 4. Approaches Considered

### Approach 1 — Single `'biserica'` `BuildingKind` + Data-Driven `CHURCHES[faction]` Profile Table *(Selected)*
- Add one `BuildingKind` (`'biserica'`, `category: 'cultura'`, `era: 1`) paired with `src/data/churches.ts` defining each principality's unique name, era-4 rebrand, visual style, stat multipliers, optional `garrisonCap`, Faith rate multiplier, curse ↔ buff quirk, regional jokes, and future `civBonus`.
- Extend `TechDef` with optional `only?: FactionId` and `costCredinta?: number` so each principality also gets its own signature faction-exclusive Faith tech alongside shared Church techs.
- **Tradeoffs:** Matches the proven `ostas` pattern (`Plăieș` / `Răzeș` / `Dorobanț` / `Pandur` / `Marinar`), keeps `World`, `SkirmishAi`, `BUILD_MENU`, and `TECHS` clean without 5× duplicated switches, while supporting 100% unique per-principality jokes, sprites, era evolutions, and Faith paths.

### Approach 2 — Five Separate `BuildingKind`s with `only: FactionId` *(Rejected)*
- Register five distinct building kinds (`manastire_pictata`, `biserica_fortificata`, etc.) in `BUILDINGS` and `BUILD_MENU`.
- **Tradeoffs:** Only advantageous if one single principality needed to build two completely different Church building types simultaneously; otherwise forces 5× special-casing across `TECHS`, `world.ts`, `skirmish.ts`, and `isoSprites.ts`.

**Why Approach 1 won:** Delivers full per-principality flavor, jokes, era upgrades, and distinct Faith paths with minimal engine branching.

---

## 5. Detailed Design

### 5.1 Unique Principality Churches (`src/data/churches.ts`)

Base `'biserica'` in `src/data/buildings.ts`:
- `kind: 'biserica'`, `category: 'cultura'`, `era: 1`, `size: 2`, `costLemn: 75`, `costPrune: 25` *(note: extends `BuildingDef` with optional `costPrune?: number`, default `0`, scaled by `CHURCHES[faction].costPercent` and Era `costPercent`)*, `buildTicks: 140`, `hp: 520`, `blocks: true`, `trains: ['preot']`.

Each principality overrides flavor, stats, visuals, and its **curse ↔ buff** quirk via `CHURCHES[faction]`:

| Faction | Name (Era 1–3 / Era 4) | Modifiers | Curse ↔ Buff Quirk (`quirk`) | Signature Joke |
| :--- | :--- | :--- | :--- | :--- |
| **Moldova** | *Mănăstire pictată* | Faith `+25%` | **`voronet`**: Finishing a Church or casting a blessing pauses nearby friendly peasants `20` ticks (`2s` — *„Albastru de Voroneț, wăi!”*), then grants them `200` ticks (`20s`) of `+20%` gather/build speed (`workBoost`). | *„Ștefan a făcut 44, noi facem măcar una!”* |
| **Ardeal** | *Biserică fortificată* | Build time `+30%`, HP `+35%`, `garrisonCap: 6` | **`biertan`** (*Camera împăcării*): Nearby friendly units suffering `scandal` or `drink` stun pause `20` ticks (`2s` — *„La Camera împăcării!”*), then exit healed `+15 HP` and immune to `scandal`/`drink` stuns for `300` ticks (`30s`). | *„Încet o ridicăm, da’ n-o dărâmă nimeni.”* |
| **Țara Românească** | *Biserică Brâncovenească* → Era 4: *Catedrala Neamului* | Cost `+20%`, HP `+15%` | **`brancoveanu`**: Every `60` ticks (`6s`), skims **only enemy / Ottoman raider units** within `6` tiles (capped at `+3` per pulse — *„Ai dat acatist, boss?”*): steals `1 Credință` from the enemy faction's `stock.credinta` when they have `> 0` (or generates `+1` if they have `0`). In Era 4 (`Prezent`), UI label & progress ornament humorously read *„Catedrala Neamului (99% gata)”* even when fully active! | *„Încă un pic la turle și e gata, șefu’.”* |
| **Oltenia** | *Mănăstire de piatră* | Priest convert speed `+25%` (`28` ticks instead of `35`), blessing damage `+15%` | **`horezu`** (*Slujbă pe repede-nainte*): Active Church blessing (`slujba_protectie`) boosts fighter damage `+15%` on top of armor/regen, *but* expires `20%` faster (`200` ticks instead of `250`). | *„Gata vere, amin — pe ei!”* |
| **Dobrogea** | *Mănăstire la malul mării* | HP `-20%`, heal aura `+50%` | **`dervent`** (*Turism de pelerinaj*): Generates `+1 Pește` alongside every `+2 Credință` tick; casting a blessing pauses nearby friendly peasants `20` ticks (`2s` — *„Ce apă bună, Doamne-ajută!”*), then grants `200` ticks (`20s`) of `+20%` move speed. | *„Vin pelerinii și la mare!”* |

*(Ottoman raiders `'otomani'` do not build Churches; their `CHURCHES.otomani` entry carries neutral fallback defaults.)*

### 5.2 Faith Economy (`Credință` 🙏)
- Add `credinta: number` to `Stock` (starts at `0`).
- **Passive Church generation**: Each finished Church ticks on a `20`-tick (`2s`) cycle. To allow multi-Church builds without Era-1 spam exploits, each faction's finished Churches are ranked `0, 1, 2, 3+` and contribute diminishing weights: **`100%` / `70%` / `50%` / `30%`** (base `+1` Credință per cycle × weight × faction `faithPercent`, accumulated deterministically in integer hundredths `faithFrac` per faction so there are zero floats!).
  - Example pacing: 1 standard Church ≈ `+30 Credință/min`; 2 Churches ≈ `+51/min`; 3 Churches ≈ `+66/min` (Moldova `+25%` → `~82/min`).
- **Praying Priests**: Every idle friendly `Preot` within `4` tiles of a finished friendly Church adds `+35` hundredths (`+0.35`) per `20`-tick cycle (`~+10.5 Credință/min` per praying Priest).
- **HUD display**: Top-center `#hud-stock` shows `🙏 <credinta>` once `world.era[player] >= 1 || stock.credinta > 0` (keeping Era 0 clean until Faith unlocks).

### 5.3 The `Preot` (Priest) Unit
- Added to `UnitKind`: `'taran' | 'ostas' | 'smecher' | 'stegar' | 'iscoada' | 'preot'`.
- `isFighter('preot')` returns `true` (same as `stegar` and `iscoada`, so army selection & filters include Priests alongside troops).
- **Stats**: `name: 'Preot'`, `hp: 35`, `damage: 0`, `cooldown: 10`, `costPrune: 20`, `costLemn: 0`, `costCredinta: 15` *(special zero-deadlock rule: `world.unitCost(faction, 'preot')` waives `costCredinta` to `0` if the faction currently owns `0` living/queued Priests, so you can train your first Priest immediately when a Church finishes!)*, `trainTicks: 100`, `speedPercent: 95`.
- **Passive 1 — `Tămâiere / Sfeștanie` (Heal & Cleanse)**:
  - Every `10` ticks (`1s`), if not stunned/drinking/chanting, searches friendly units within `4` tiles (`4 * SUB`):
    - Heals the most injured friendly unit by `+4 HP` (Dobrogea Church aura `+50%` when near Church).
    - Cleanses `scandal` or `drink` stun on up to 1 nearby stunned ally (`stun = 0`, `drink = 0`), emitting a `'cleanse'` event & speech bubble (*„Sfeștanie la oaste!”*).
- **Targeted & Auto `Spovedanie` (*Wololo* Conversion) & Combat Rules**:
  - New `Command`: `{ type: 'convert'; faction: FactionId; unitIds: UnitIds; targetId: number }`.
  - **No melee suicide**: Because `Preot` has `damage: 0`, Priests **never** walk into melee range on `idle`, `attackMove`, or `attack` orders.
  - **Mixed-selection `handleTap` routing**:
    - Tapping an **enemy unit** with a mixed selection splits orders cleanly: combat units receive `attack`, while selected `Preot` units receive `convert`.
    - Tapping an **enemy building** with a mixed selection sends combat units to `attack` while `Preot` units move to escort/heal distance (`~4` tiles behind/near the target) without entering melee.
  - **On `idle` / `attackMove`**: Priests prioritize passive `Tămâiere / Sfeștanie` (heal/cleanse nearby allies) and, when `convertCooldown === 0`, **auto-convert** the nearest valid enemy unit within range `5` tiles (`5 * SUB`) instead of walking into melee.
  - Valid conversion targets: any living enemy unit (fighters, peasants, `smecher`, `stegar`, `iscoada`, Ottoman `ienicer`, or enemy `preot` — never buildings).
  - Behavior: On explicit `convert`, Priest walks into range (`5 * SUB`), stops moving (vulnerable while chanting!), and channels for **`35` ticks (`3.5s`)** (`28` ticks for Oltenia; `2×` longer — `70`/`56` ticks — when targeting an enemy `Preot`).
  - While chanting, emits a `'chant'` visual state (`unit.chantLeft > 0`, `unit.chantTargetId`) so `IsoRenderer` draws a pulsing golden halo & beam between Priest and target and plays Priest chant audio!
  - On completion:
    - If target died or moved beyond `7` tiles, chant cancels without consuming cooldown.
    - Otherwise, target flips `target.faction = priest.faction`, resets its `order` to `idle`, clears hostile target references, gets a brief `10`-tick comedic pause (*„Stai, cu cine țin eu?!”*), and emits `{ type: 'converted', unitId, fromFaction, toFaction, priestId }` (triggers Priest voice + fanfare SFX).
    - Conversion ignores `unitCap` overflow on the receiving faction (like AoE2, so hard-won conversions are never lost) and sets `priest.convertCooldown = 120` ticks (`12s`; `80` ticks with Oltenia's `slujba_iute`).
    - If the converted unit was in any player's selection or `SkirmishAi` state, selection/AI automatically filters by `u.faction === player`.
- **Priest Voice Routing (`src/audio/sound.ts`)**:
  - Extend `VoiceEventKind` with `'heal' | 'convert' | 'chant' | 'blessing' | 'faithCountdown'`.
  - Add `PRIEST_LINES` in `src/data/factions.ts` (Romanian comedic Priest lines for `select`, `move`, `heal`, `chant`, `convert`, `die`, `scandal`).
  - Route `ctx.unitKind === 'preot'` in `clipForLine()` to a dedicated `PRIEST_CLIPS` table under `public/voices/priest/` (`select.mp3`, `chant.mp3`, `convert.mp3`, `heal.mp3`, `blessing.mp3`, `die.mp3` — easy to expand to arrays). Missing MP3s fail silently to the cache (`'failed'`) and fall back immediately to a warm procedural liturgical chord/chirp (`play('chant')` / `play('convert')` / `play('blessing')`) with zero console errors!

### 5.4 Church Techs & Curse-then-Buff Active Blessing

Extend `TechDef` in `src/data/buildings.ts` with `readonly costCredinta?: number` and `readonly only?: FactionId`:

**Shared Church Techs (`building: 'biserica'`):**
1. **`clopot_alarma`** (*Clopot de alarmă*, Era 1, `40 Credință`): Ottoman *haraci* grace window `+15s` and garrisoned units in Courts, Towers, and Ardeal Fortified Churches fire `+30%` faster.
2. **`acatist_recolta`** (*Acatist pentru recoltă*, Era 1, `50 Credință`): Peasants gather `+20%` faster, with a funny deterministic curse: roughly once every ~60s of work per peasant (`rng`), the peasant pauses `15` ticks (`1.5s`) to cross himself (*„Doamne-ajută la prune!”*).
3. **`cutia_pos`** (*Cutia milei cu POS*, Era 4 *Prezent*, `80 Credință`): Finished Churches trickle `+2 Lemn` and `+2 Food` every `60` ticks whenever at least 2 friendly units are within `6` tiles.

**Per-Principality Signature Faith Techs (`building: 'biserica'`, `only: FactionId`, Era 1–2, `45–60 Credință`):**
1. **`voronet_albastru`** (Moldova, Era 1, `45 Credință`): Churches generate an extra `+20%` Faith and the *Albastru de Voroneț* gather burst lasts `30s` instead of `20s`.
2. **`camera_impacarii`** (Ardeal, Era 1, `45 Credință`): *Camera împăcării* also heals garrisoned peasants and grants nearby fighters `-15%` incoming damage reduction (`-15% daune primite`) around the Fortified Church.
3. **`acatist_prioritar`** (Țara Românească, Era 1, `50 Credință`): Enemy skimming radius expands `6 → 8` tiles and every successful `Dă șpagă` grants **`+15 Credință`** (keeping the single-currency bribe flow clean).
4. **`slujba_iute`** (Oltenia, Era 1, `50 Credință`): Priest conversion cooldown drops `12s → 8s` and converted enemies immediately receive a `10s` *Iureș* speed/damage surge.
5. **`pelerinaj_mare`** (Dobrogea, Era 1, `45 Credință`): *Turism de pelerinaj* doubles passive Pește output (`+2` per pulse) and Priests heal `+2 HP` extra per pulse.

**Active Church Blessing — `Slujbă de protecție` (`Command: { type: 'blessing'; faction: FactionId; buildingId: number }`):**
- Button appears in the bottom-right command card when a finished friendly `biserica` is selected.
- Cost: **`40 Credință`**, cooldown **`450` ticks (`45s`)** per faction.
- **Curse-then-Buff**:
  - **Phase 1 (`20` ticks / `2s` Curse)**: Friendly units within `8` tiles of that Church pause to bow their heads (*„Doamne miluiește…”*).
  - **Phase 2 (`250` ticks / `25s` Buff; `200` ticks for Oltenia + `+15%` damage)**: Affected friendly troops gain **`-30%` incoming damage**, steady regen (`+1 HP` per `10` ticks), and **`scandal`/`drink` immunity** — plus triggers the principality's Church blessing quirk (Moldova *Voroneț* work burst, Dobrogea beach speed burst).

### 5.5 Multi-Church Faith Victory (Option 2)

- **Trigger (`FAITH_VICTORY_GOAL = 500`, `FAITH_VICTORY_TICKS = 600` = `60s`):**
  - Enabled in standard matches (`peaceful: false`).
  - **Peaceful mode (`Fără război`) rule**: Pass `peaceful?: boolean` into `WorldOptions` (serialized in `WorldSnapshot` with default `false` for backward compatibility). When `peaceful === true`, the automatic Faith Victory win/defeat countdown is **disabled** (`world.winner` stays `null` and quiet AIs with `attacks: false` never break peace to attack Churches). Instead, when the human player reaches `500 Credință` in Peaceful mode, `GameSession` fires a celebratory non-ending milestone toast (*„500 Credință! Ai ridicat un adevărat pelerinaj!”*), matching how Peaceful mode celebrates the Mall.
  - In standard matches, when a playable faction has `stock[faction].credinta >= 500` **and** at least `1` finished `biserica`, its `faithCountdown[faction]` begins counting down from `600` ticks (`60s`).
  - Broadcasts map-wide toast, church-bell fanfare SFX, and shows a **live golden countdown badge** in `#hud-objective` + **pulsing golden beacons** on the minimap over every finished `biserica` of that faction.
- **Counterplay (Church Destruction Penalty `FAITH_CHURCH_LOSS = 150`):**
  - Whenever a finished `biserica` is destroyed, its owner immediately loses `Math.min(stock.credinta, 150)` `Credință` (*„Ne-au dărâmat mănăstirea! (-150 Credință)”*).
  - If `stock[faction].credinta < 500` OR the faction has `0` finished Churches remaining, `faithCountdown[faction]` resets to `0` and broadcasts a map-wide cancellation toast (*„Slujba a fost întreruptă!”*).
  - Note: Spending `Credință` voluntarily below `500` during the countdown also pauses/cancels it, creating a real strategic tension between spending Faith on blessings/Priests to defend vs. holding `>= 500` to finish the timer!
- **Victory**: When `faithCountdown[faction]` reaches `0` (and `world.winner === null`), `world.winner = faction`, `world.winReason = 'faith'`, emitting `{ type: 'win', faction, reason: 'faith' }` with a Faith Victory toast (*„Victorie prin Credință! S-a făcut minune în toată țara!”*).
- **AI Awareness (`src/ai/skirmish.ts`)**:
  - AI builds a `biserica` in Era 1+ when economy allows, trains 1–2 `Preot` units to heal/convert, and — critically — if **any rival starts a Faith Victory countdown**, AI prioritizes rallying its army directly toward that rival's nearest `biserica` so the countdown creates genuine last-stand drama!
- **Noted Backup Idea (Option 1 — Great Ritual Countdown):** If playtesting ever shows Option 2's passive threshold feels too abrupt, switching to Option 1 only requires replacing the automatic `>= 500` trigger with an explicit `startMiracle` button (`300 Credință` in Era 2+, `90s` hold on one Church) while reusing the exact same countdown, minimap beacons, AI rally, and `winReason: 'faith'` plumbing.

### 5.6 Visuals & Isometric Sprites (`src/render/isoSprites.ts`, `IsoRenderer.ts`, `minimap.ts`)
- Add 5 distinct procedural isometric `biserica` variants in `isoSprites.ts` (plus Era 4 golden-domed *Catedrala Neamului* tier for `'tara'`):
  - Moldova: Voroneț vivid blue painted fresco exterior + steep Moldovan shingle roof & tower.
  - Ardeal: Thick whitewashed stone defensive curtain wall + central Saxon clock/bell spire.
  - Țara Românească: Cream Brâncovenesc stone arches & terracotta domes → Era 4 towering gold-domed *Catedrala Neamului* with tiny crane/scaffolding accent (*99% gata*!).
  - Oltenia: Warm ochre Horezu stone cloister & arched porch.
  - Dobrogea: Sunlit limestone coastal basilica with turquoise trim.
- Add procedural `preot` unit sprite in `isoSprites.ts`: dark cassock/robe (`anteriu`), white beard, gold staff/censer (`cădelniță`), subtle bobbing walk animation.
- In `IsoRenderer.ts`: render golden chanting halo & dashed beam from chanting Priest to target unit; render subtle golden aura ring under blessed troops; render pulsing golden ring on Churches during Faith Victory countdown.
- In `minimap.ts`: render pulsing golden beacon rings over Churches belonging to any faction with an active `faithCountdown > 0`.

---

## 6. Left to the Builder

- Exact RGB hex shading for each of the 5 procedural Church silhouettes and Priest robe/staff pixels in `isoSprites.ts`.
- Exact integer tuning of `SkirmishAi` Church/Priest build timing across `usor`/`normal`/`greu` difficulties (keeping existing 4-AI skirmish determinism and perf budgets passing).
- Exact procedural Web Audio chord frequencies for `'chant'`, `'convert'`, `'blessing'`, and `'faithCountdown'` SFX fallbacks in `src/audio/sound.ts`.
- Exact Vitest unit/regression tests (`tests/sim.test.ts`, `tests/iso.test.ts`, `tests/net.test.ts`) and Playwright E2E scenario verifying Era 1 Church build in `Cultură` radial tab, `Credință` resource pill, Priest training/conversion, and Faith Victory countdown UI.
