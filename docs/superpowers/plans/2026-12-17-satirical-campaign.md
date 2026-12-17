# Satirical Campaign (#4b-2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Feature `#4b-2` — a replayable 7-mission single-player satirical Campaign (*Campania României*) across all 5 eras and all 5 playable principalities on Romania's map, backed by future-proof symmetric faction alliances, persistent progress (`unirea.campaign.v1`), mid-mission save/resume (`SaveGame.campaign`), live HUD checklist, `#chronicle` historical satire beats, and Mission Result overlay.

**Architecture:** Pure declarative mission data (`src/data/campaign.ts`) drives a deterministic `CampaignRunner` (`src/sim/campaign.ts`) on top of `World`, `SkirmishAi`, `FogOfWar`, and `ChronicleQueue`. `World` gains opt-in symmetric diplomacy (`allyMask`), campaign outcome delegation (`campaignMode`, `allowFaithVictory`), starting faction/place filtering (`activeFactions`, `startPlaces`), and deterministic scenario helpers without changing existing skirmish/multiplayer logic or checksums. Menu drawer (`#campaign-panel`) and Mission Result overlay (`#campaign-result`) live cleanly in `src/ui/campaign.ts`, wired through `GameSession` and `src/main.ts`.

**Tech Stack:** TypeScript, Vite 8, Canvas2D Isometric Renderer (`IsoRenderer` / `GameSession`), Vitest (`tests/campaign.test.ts`, `tests/chronicle.test.ts`), Playwright (`tests/e2e/boot-and-ui.spec.ts`), PowerShell 5.1 (`npm.cmd`, `npx.cmd`).

**Spec:** [`docs/superpowers/specs/2026-12-17-satirical-campaign-design.md`](../specs/2026-12-17-satirical-campaign-design.md)

---

## Global Constraints

1. `src/data/` and `src/sim/` MUST remain 100% headless & deterministic — zero DOM imports, zero Canvas/renderer imports, zero `Math.random()`, `Date.now()`, or `performance.now()`.
2. All unit/AI/campaign re-march orders MUST route through `World.issue()`; all stateful campaign fields MUST persist in `WorldSnapshot` / `CampaignSnapshot` / `SaveGame` and reflect in `World.checksum()` / `CampaignRunner.campaignChecksum()`.
3. Existing Skirmish, Peaceful mode, 2-player Lockstep multiplayer, `tests/sim.test.ts` & `tests/net.test.ts` invariants, and legacy `unirea.save.v1` saves MUST stay 100% non-regressed.
4. Zero new runtime voice file fetches (`/voices/` 4xx = 0); reuse `SoundEngine` SFX and existing voice hooks safely.
5. Windows PowerShell 5.1 rules: use `npm.cmd` / `npx.cmd`; never run `wrangler deploy` without `--env e2e`; stage explicit file paths with `git add` (NEVER `git add -A`, NEVER touch `public/voices/core/` or `.superpowers/`).

## Review Focus

1. **M3 walled-off court vs. siege waves (Task 1 & Task 2):** `spawnCampaignWave` MUST issue `orderAttackMove` toward target court coordinates + Task 2 MUST run a 30-tick idle wave re-march toward player's `curte` so `berbec` rams and escorts breach blocking `zid`/`poarta` tiles and pour through without mutating global `World.stepAttack`.
2. **M5 Faith completion loop & rival Faith defeat (Task 1 & Task 2):** `World.stepFaithVictory()` MUST guard against infinitely restarting the 60s countdown once a faction completes Faith in `campaignMode` (`faithCompletedFired`), and `CampaignRunner` MUST resolve rival Faith completion as immediate Mission Defeat (`faithLosePunchline`).
3. **Coalition allied non-aggression & dynamic `setAllied` (Task 1):** Allied coalition factions MUST never attack, tower-shoot, artillery-splash, convert, skim Brâncoveanu Faith, sabotage (`dosar`/`para`/`pana_curent`), or catch each other with `palinca`/`plaja`/`taunt`; `setAllied(a, b, true)` mid-battle MUST cancel active attack/convert orders between `a` and `b`.
4. **Mid-mission campaign Save/Resume & legacy skirmish parity (Task 2 & Task 3):** `SaveGame.campaign` round-trip MUST preserve wave tracking, latched bonuses, and cumulative counters with exact `world.checksum()` + `campaignChecksum()` match 100 ticks later; pre-campaign skirmish saves lacking `campaign` MUST load and summarize normally.
5. **Progress monotonicity & corrupted storage recovery (Task 3):** Replaying a `✓★` mission on `usor` or without winning/bonus MUST never downgrade existing `completed`, `bonusStar`, or `bestDifficulty`; corrupt/invalid `unirea.campaign.v1` JSON MUST safely fall back to empty progress without throwing.

---

## File Structure Map

| File | Responsibility | Task |
|---|---|---|
| `src/sim/world.ts` | Symmetric `allyMask` diplomacy API (`areAllies`, `areHostile`, `setAllied`), `WorldOptions` (`campaignMode`, `activeFactions`, `startPlaces`, `allies`, `allowFaithVictory`), `faithCompletedFired` guard, `enemiesAffected` & `faithCompleted` events, deterministic campaign helpers | Task 1 |
| `src/ai/skirmish.ts` | Optional `firstAttackTick` override (`AiOptions`/`AiSnapshot`), `world.areHostile()` checks across `command`, `pickFaithTarget`, `pickTarget`, `useAbility` | Task 1 |
| `src/data/campaign.ts` | Pure data catalog of all 7 satirical missions (`M1`–`M7`), types, difficulty scaling helper, and rich Romanian historical/myth satire script (§4.2) | Task 2 |
| `src/sim/campaign.ts` | Pure headless `CampaignRunner`, objective/bonus predicates, 30-tick idle wave wall-breach rally, `CampaignSnapshot`, `campaignChecksum()`, `createCampaignMatch` | Task 2 |
| `src/save.ts` | Optional `SaveGame.campaign`, campaign save formatting & validation, plus `unirea.campaign.v1` meta-progression store (`loadCampaignProgress`, `recordMissionResult`, `nextRecommendedMissionId`) | Task 3 |
| `src/ui/chronicle.ts` | Add `'campaign'` to `ChronicleTone` | Task 3 |
| `src/ui/hud.ts` | Add `HudObjectiveLine` & dirty-checked `Hud.setObjectiveLines()` checklist renderer | Task 3 |
| `src/ui/campaign.ts` | `#campaign-panel` mission selector/briefing controller & `#campaign-result` overlay modal controller | Task 3 |
| `index.html` & `src/ui/hud.css` | `#btn-campaign-open`, `#campaign-panel`, `#campaign-result`, `.hud-obj-row` checklist styles, `#chronicle[data-tone="campaign"]` styling | Task 3 |
| `src/render/GameSession.ts` | Campaign boot/restore, per-tick `campaign.afterStep` + follow-up `drainEvents()`, live checklist updates, save/result emission | Task 4 |
| `src/main.ts` | Wire `initCampaign`, campaign launch handler, `?mission=` URL param, mid-mission Continue support | Task 4 |
| `tests/campaign.test.ts` | Headless determinism, diplomacy, all-7 missions, objectives/bonuses, save/progress tests | Tasks 1–3 |
| `tests/chronicle.test.ts` | `'campaign'` Chronicle tone + `Hud.setObjectiveLines()` unit test | Task 3 |
| `tests/e2e/boot-and-ui.spec.ts` | Playwright E2E for `#campaign-panel`, `?mission=m1_dobrogea`, `#hud-objective` checklist, `'campaign'` `#chronicle` beat, `#campaign-result` modal | Task 4 |

---

### Task 1: Symmetric Diplomacy (`World.allyMask` + `SkirmishAi`) & Campaign Engine Hooks

**Files:**
- Modify: `src/sim/world.ts`
- Modify: `src/ai/skirmish.ts`
- Create: `tests/campaign.test.ts`

**Interfaces:**
- Consumes: `fogFactionBit` from `src/sim/fog.ts`, `PLACES` from `src/data/romania.ts`.
- Produces:
  - In `src/sim/world.ts`:
    - `WorldOptions`: `{ campaignMode?: boolean; activeFactions?: readonly FactionId[]; startPlaces?: Readonly<Partial<Record<FactionId, keyof typeof PLACES>>>; allies?: readonly (readonly [FactionId, FactionId])[]; allowFaithVictory?: boolean }`
    - `WorldSnapshot`: `{ campaignMode?: boolean; activeFactions?: readonly FactionId[]; startPlaces?: Readonly<Partial<Record<FactionId, keyof typeof PLACES>>>; allyMask?: Record<FactionId, number>; allowFaithVictory?: boolean; faithCompletedFired?: Record<FactionId, boolean>; winReason?: 'conquest' | 'faith' | 'campaign' | null }`
    - `SimEvent`: `ability` adds `readonly enemiesAffected?: number`, new `{ readonly type: 'faithCompleted'; readonly faction: FactionId }`, `won.reason` allows `'campaign'`.
    - `World`: `readonly allyMask: Record<FactionId, number>`, `areAllies(a: FactionId, b: FactionId): boolean`, `areHostile(a: FactionId, b: FactionId): boolean`, `setAllied(a: FactionId, b: FactionId, allied: boolean): void`, `setFactionEra(faction: FactionId, era: number): void`, `setFactionStock(faction: FactionId, stock: Partial<Stock>): void`, `placeCampaignBuilding(kind: BuildingKind, faction: FactionId, nearTx: number, nearTy: number, done?: boolean, maxRadius?: number): Building | null`, `spawnCampaignWave(faction: FactionId, composition: ReadonlyArray<{ readonly kind: UnitKind; readonly count: number }>, originTx: number, originTy: number, targetTx: number, targetTy: number, attackCourtOf?: FactionId): Unit[]`, `demandHaraci(faction: FactionId, extraAmount?: number): boolean`, `setCampaignOutcome(winner: FactionId, reason?: 'conquest' | 'faith' | 'campaign'): void`.
  - In `src/ai/skirmish.ts`:
    - `AiOptions.firstAttackTick?: number`, `AiSnapshot.firstAttackTick?: number`.

- [ ] **Step 1: Write failing tests in `tests/campaign.test.ts`**

Create `tests/campaign.test.ts` testing:
1. `World` symmetric diplomacy: `allies: [['tara', 'moldova']]` makes `areAllies('tara', 'moldova')` and `areAllies('moldova', 'tara')` true and `areHostile` false; allied towers/units/`tun` splash/`preot` conversions/Brâncoveanu acatiste/`dosar`/`para`/`palinca`/`plaja`/`taunt` never hit or target each other; `setAllied(a, b, true)` cancels active `attack` and `convert` orders between `a` and `b`; `WorldSnapshot.allyMask` round-trips and updates `World.checksum()`; `SkirmishAi` coalition AIs only target hostile courts (`oltenia`) in `command`/`pickTarget`.
2. `WorldOptions` campaign hooks: `activeFactions: ['dobrogea']` spawns only Dobrogea; `startPlaces: { tara: 'bucuresti' }` spawns `tara` near `PLACES.bucuresti` instead of `targoviste`; `campaignMode: true` skips auto-Conquest when only 1 court exists; `allowFaithVictory: false` blocks Faith countdowns; `allowFaithVictory: true` + `campaignMode: true` emits `'faithCompleted'` once without restarting an infinite countdown loop.
3. `applyAbility` `'palinca'` populates `enemiesAffected` with count of enemies given `drink`, `spawnCampaignWave` issues `attackMove` so `berbec` rams attack blocking `zid` walls, `placeCampaignBuilding` places finished buildings around `curte` ignoring initial fog, and legacy snapshot parity (`World.fromSnapshot(base.toSnapshot()).checksum() === base.checksum()`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx.cmd vitest run tests/campaign.test.ts`
Expected: FAIL with missing `areAllies` / `allies` / `campaignMode` / `firstAttackTick` compile/runtime errors.

- [ ] **Step 3: Implement diplomacy API and campaign hooks in `src/sim/world.ts` and `src/ai/skirmish.ts`**

1. In `src/sim/world.ts`:
   - Add `campaignMode`, `activeFactions`, `startPlaces`, `allies`, `allowFaithVictory` on `WorldOptions` and `WorldSnapshot` (+ `allyMask`, `faithCompletedFired`).
   - Initialize `allyMask` in constructor using `options.allies` via `this.setAllied(a, b, true)`. Store `this.activeFactions`, `this.startPlaces`, `this.campaignMode`, `this.allowFaithVictory`, `this.faithCompletedFired`.
   - Implement `areAllies`, `areHostile`, and `setAllied` (including cancelling mutual `attack`/`convert` orders when becoming allied).
   - Migrate hostility checks across `describeTarget`, `apply` (`attack`/`convert`), `pickRivalTarget`, `applyAbility` (`palinca`, `plaja`, `taunt`), `nearestEnemy`, `nearestEnemyUnit`, `stepConvert` (target checks & post-conversion `areAllies` cleanup), `stepAttack` (lines 2904/2910), `hasEnemySmecherNearby`, `strike` (`tun` splash), `stepBuilding` (tower/garrison/monument arrow targets), and `stepChurch` (`brancoveanu` acatiste). Keep `stepScandal` & `gateOwner` owner/local-only per spec.
   - Update `applyAbility` `'palinca'` event to emit `enemiesAffected`.
   - Update `setupRomania()` to filter by `this.activeFactions` (if provided, matching any faction in `PLAYABLE_FACTION_IDS`) and check `this.startPlaces?.[faction] ?? defaultPlace`.
   - Guard `removeDead()` auto-Conquest with `!this.campaignMode`; update `stepFaithVictory()` with `!this.allowFaithVictory`, `faithCompletedFired` guard (resetting a faction's flag only if its faith/church drops below threshold), and `'faithCompleted'` emission when `campaignMode === true`.
   - Update `World.checksum()` (`winReasonCode` supports `campaign = 3`; add `this.allyMask[faction]` in per-faction loop).
   - Add deterministic helpers: `setFactionEra`, `setFactionStock`, `placeCampaignBuilding` (passes `undefined` as `faction` to `this.canPlace` to ignore initial fog while checking `canBuild` for monuments and preferring 1-tile clearance), `spawnCampaignWave` (spawns with `expires = 0`, issues `orderAttackMove` to target court or fallback `(targetTx, targetTy)`), `demandHaraci`, `setCampaignOutcome`.
2. In `src/ai/skirmish.ts`:
   - Add `readonly firstAttackTick?: number` to `AiOptions` and `AiSnapshot`, round-tripping in `toSnapshot()`/`fromSnapshot()`, and gate wave timer on `this.firstAttackTick ?? this.tuning.firstAttackTick`.
   - Replace `!== faction` checks in `command()`, `pickFaithTarget()`, `pickTarget()`, and `useAbility()` with `world.areHostile(faction, ...)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx.cmd vitest run tests/campaign.test.ts` and `npm.cmd test`
Expected: PASS (zero failures across new and existing Vitest suites).

- [ ] **Step 5: Commit**

```powershell
git add src/sim/world.ts src/ai/skirmish.ts tests/campaign.test.ts
git commit -m "feat(sim,ai): add symmetric World diplomacy API and campaign engine hooks"
```

---

### Task 2: 7-Mission Satirical Catalog (`src/data/campaign.ts`) & Deterministic `CampaignRunner` (`src/sim/campaign.ts`)

**Files:**
- Create: `src/data/campaign.ts`
- Create: `src/sim/campaign.ts`
- Modify: `tests/campaign.test.ts`

**Interfaces:**
- Consumes: Task 1 `World`, `SkirmishAi`, `BuildingKind`, `TechId`, `FactionId`, `UnitKind`, `PLACES`, `Difficulty`.
- Produces:
  - In `src/data/campaign.ts`: `CampaignMissionId`, `CampaignMissionDef`, `CampaignRivalDef`, `CampaignWaveDef`, `CampaignBeatDef`, `ObjectivePredicate`, `CampaignObjectiveDef`, `CAMPAIGN_MISSIONS`, `getCampaignMission(id: CampaignMissionId): CampaignMissionDef`, `nextCampaignMission(id: CampaignMissionId): CampaignMissionDef | null`, `scaleWaveForDifficulty(wave: CampaignWaveDef, difficulty: Difficulty): { spawnTick: number; units: readonly { kind: UnitKind; count: number }[] }`.
  - In `src/sim/campaign.ts`: `CampaignSnapshot`, `CampaignEvent`, `CampaignObjectiveStatus`, `CampaignHudStatus`, `CampaignRunner` (`setup(world)`, `afterStep(world, events)`, `getStatus(world)`, `toSnapshot()`, `static fromSnapshot(snap)`, `campaignChecksum()`), `createCampaignMatch(missionId: CampaignMissionId, difficulty?: Difficulty): { mission: CampaignMissionDef; world: World; ais: SkirmishAi[]; campaign: CampaignRunner }`.

- [ ] **Step 1: Append failing tests for all 7 missions, objectives, wave rally & snapshot parity in `tests/campaign.test.ts`**

Add tests covering:
1. **Mission Catalog Invariants:** All 7 missions (`m1_dobrogea`..`m7_prezent`) have unique IDs, valid factions/buildings/units/techs/places, non-empty Romanian strings (`title`, `briefing`, `winPunchline`, `losePunchline`), unique wave/beat IDs, and authentic §4.2 historical/myth references present in copy (`Ovidiu`, `Mircea`, `Păcală`, `Ștefan`, `Creangă`, `Corvin`, `Manole`, `Tudor`, `Mihai`, `Caragiale`, `Țepeș`, `Ferdinand`, `Teodoroiu`, `Decebal`, `Burebista`).
2. **All-7 Boot & Determinism Matrix:** Loop over all 7 `CAMPAIGN_MISSIONS`: `createCampaignMatch(m.id, 'normal')` boots cleanly on Romania (`144×104` M1–M3, `216×156` M4–M7), M7 spawns `tara` near `PLACES.bucuresti`, M2 spawns `role: 'auras'` (`stegar`, `85 HP`), M4/M6/M7 set symmetric coalitions via `world.areAllies`, two identical runs produce identical `world.checksum()` and `campaign.campaignChecksum()`.
3. **M1–M7 Objectives, Bonus Stars & Edge Cases:**
   - M1: build `cherhana`+`poligon`+`pod`+6 fighters + repel waves -> won; `plaja` catch >= 1 -> `bonusAchieved`.
   - M2: Ep. 1 + `monument_1` + 3 waves + Auraș alive -> `bonusAchieved === true`; Auraș killed before win -> `bonusAchieved === false`.
   - M3: 2 `turn` + `biserica` + 6 `zid`/`poarta` + `2400` ticks + 3 waves -> won; M3 siege wave reaches & breaches a closed wall around Alba Iulia via `attackMove` + 30-tick idle wave rally; cumulative `palinca` catching `>= 4` enemies -> `bonusAchieved`.
   - M4: destroy `tara` + `dobrogea` under `3600` ticks -> `✓★`; at tick `3700` -> `✓☆`.
   - M5: `earlyHaraciTick: 450` demands Haraci in Era 1; `vedenie` + `dosar` + `faithCompleted` wins by `'faith'`; `vedenie` + `dosar` + destroying Moldova wins by `'campaign'`; paying Haraci forfeits `★`, refusing keeps `★`; Moldova completing Faith first ends in immediate Defeat (`missionEnded` `won: false`, `faithLosePunchline`).
   - M6: defeat 3 coalition courts -> won; completing `monument_2` latches `★`.
   - M7: destroying all 3 coalition courts *before* building `mall` + `monument_4` does NOT end the game early; finishing both wins; fielding 4 `calaras` + 2 `smecher` simultaneously latches `bonusLatched = true` even if one later dies.
4. **Mid-mission `CampaignRunner.toSnapshot()` / `fromSnapshot()` round-trip parity:** Step 100 ticks from a mid-mission save vs uninterrupted run and assert identical `world.checksum()` and `campaign.campaignChecksum()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx.cmd vitest run tests/campaign.test.ts`
Expected: FAIL with missing `../src/data/campaign` and `../src/sim/campaign`.

- [ ] **Step 3: Implement `src/data/campaign.ts` and `src/sim/campaign.ts`**

1. Create `src/data/campaign.ts` containing all interfaces, `CAMPAIGN_MISSIONS` (`m1_dobrogea` .. `m7_prezent`) with exact coordinates/eras/stocks/rivals/waves/allies/objectives/bonuses and the full Romanian historical & mythological satire copy from §4.2, plus `getCampaignMission`, `nextCampaignMission`, and `scaleWaveForDifficulty`.
2. Create `src/sim/campaign.ts` implementing `CampaignRunner`:
   - `setup(world)`: configures player era, researched techs, stock, `extraPeasants`, `prebuilt` buildings (via `world.placeCampaignBuilding`), `startUnits` (capturing `trackedUnitIds.auras` and `hpOverride`), and rival setups.
   - `afterStep(world, events)`: handles `vedenie`, `haraciPaid`, `faithCompleted` (player -> `faithCompleted = true`, rival -> immediate Mission Defeat), `ability` (`plaja`/`palinca`), `eliminated` (`player` -> `outcome = 'lost'`), `earlyHaraciTick` (`world.demandHaraci`), scheduled `waves` resolved safely via `nearestPassable`, **30-tick idle wave re-march** (`world.issue({ type: 'attackMove', ... })` toward living player `curte`), primary/bonus evaluation (including `bonusLatched` for M1/M3/M5-`vedenie`/`dosar`/M6-`monument_2`/M7 simultaneous brigade, end-state check for Auraș survival/speedrun/no-Haraci), beat triggers (`tick`, `waveSpawned`, `objectiveDone`), and victory resolution calling `world.setCampaignOutcome`.
   - `getStatus(world)` returning formatted primary/bonus checklist rows + active wave/timer hints, `toSnapshot()`, `fromSnapshot()`, `campaignChecksum()`, and `createCampaignMatch(missionId, difficulty)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx.cmd vitest run tests/campaign.test.ts`
Expected: PASS (all catalog, determinism, diplomacy, all-7 missions, wave breach, and snapshot round-trip tests green).

- [ ] **Step 5: Commit**

```powershell
git add src/data/campaign.ts src/sim/campaign.ts tests/campaign.test.ts
git commit -m "feat(campaign): add 7 satirical missions and deterministic CampaignRunner"
```

---

### Task 3: Campaign Progress & Save Persistence, HUD Checklist, `'campaign'` Chronicle Tone & Campaign UI

**Files:**
- Modify: `src/save.ts`
- Modify: `src/ui/chronicle.ts`
- Modify: `src/ui/hud.ts`
- Create: `src/ui/campaign.ts`
- Modify: `src/ui/hud.css`
- Modify: `index.html`
- Modify: `tests/campaign.test.ts`
- Modify: `tests/chronicle.test.ts`

**Interfaces:**
- Consumes: Task 2 `CAMPAIGN_MISSIONS`, `getCampaignMission`, `nextCampaignMission`, `CampaignMissionId`, `CampaignSnapshot`, `Difficulty`, `DIFFICULTY_LABELS`.
- Produces:
  - In `src/save.ts`: `CAMPAIGN_PROGRESS_KEY = 'unirea.campaign.v1'`, `MissionProgressEntry`, `CampaignProgress`, `loadCampaignProgress()`, `recordMissionResult(missionId, difficulty, won, bonusStar)`, `nextRecommendedMissionId(progress)`, `SaveGame.campaign?: CampaignSnapshot`, campaign validation in `loadGame()`, campaign prefix in `formatSaveSummary(save)`.
  - In `src/ui/chronicle.ts`: `ChronicleTone` union adds `'campaign'`.
  - In `src/ui/hud.ts`: `HudObjectiveLine`, `Hud.setObjectiveLines(lines: readonly HudObjectiveLine[])` (falls back/clears cleanly when `setObjective(text)` is called).
  - In `src/ui/campaign.ts`: `CampaignUiDeps`, `initCampaign(deps)` returning `{ open(): void; close(): void; refresh(): void; showResult(result: CampaignResultView): void; hideResult(): void }`.

- [ ] **Step 1: Write failing tests in `tests/campaign.test.ts` and `tests/chronicle.test.ts`**

1. In `tests/campaign.test.ts`: test `loadCampaignProgress` empty & corrupt JSON recovery (`'not-json'`, wrong version -> defaults safely); `recordMissionResult` saves `✓`/`★`/`bestDifficulty`, preserves higher difficulty (`greu > normal > usor`), never downgrades existing `bonusStar: true` on subsequent runs without bonus or on loss; `nextRecommendedMissionId` picks first incomplete mission (`m1 -> m2 -> ... -> m1`); `saveGame`/`loadGame` round-trips optional `SaveGame.campaign`, rejects invalid `campaign` snapshot payloads safely, preserves loading legacy skirmish `SaveGame` without `campaign`, and `formatSaveSummary` prints `Campanie M2 · Fără metal, wăi!`.
2. In `tests/chronicle.test.ts`: test `ChronicleQueue` accepting `tone: 'campaign'` and `Hud.setObjectiveLines()` rendering structured checklist rows (primary done `☑`, pending `☐`, bonus `★` / `☆`) with dirty-key no-op caching and restoring plain text cleanly via `setObjective(...)`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx.cmd vitest run tests/campaign.test.ts tests/chronicle.test.ts`
Expected: FAIL with missing `loadCampaignProgress`, `recordMissionResult`, `'campaign'` tone, `setObjectiveLines`.

- [ ] **Step 3: Implement persistence, Chronicle tone, HUD checklist & Campaign Menu/Result DOM UI**

1. **`src/save.ts`:** Add `CAMPAIGN_PROGRESS_KEY`, `MissionProgressEntry`, `CampaignProgress`, `loadCampaignProgress`, `recordMissionResult`, `nextRecommendedMissionId`, optional `campaign?: CampaignSnapshot` on `SaveGame`, validate `parsed.campaign` in `loadGame()`, and update `formatSaveSummary`.
2. **`src/ui/chronicle.ts`:** Add `'campaign'` to `ChronicleTone` union.
3. **`src/ui/hud.ts`:** Export `HudObjectiveLine = { readonly text: string; readonly done?: boolean; readonly kind?: 'primary' | 'bonus' | 'meta' }`; add `setObjectiveLines(lines)` using `objectiveKey` dirty-checking to render `.hud-obj-row` items inside `#hud-objective`; update `setObjective(text)` to reset `objectiveKey = ''` before setting plain text.
4. **`index.html` & `src/ui/hud.css`:**
   - Add `#btn-campaign-open` inside `#menu-box` (right above `#btn-mp-open`) and `#campaign-panel.hidden` containing `#campaign-panel-head`, `#btn-campaign-continue`, `#campaign-list` (7 mission cards), `#campaign-briefing` (story + goals + `#btn-campaign-start` + `#btn-campaign-back`). Add `#menu-box.campaign-mode` visibility rules keeping `#menu-nick-row` & `#menu-difficulty` visible while hiding `#menu-factions`, `#menu-continue`, `#menu-intro`, `#menu-mode`, `#menu-map-size`, `#btn-mp-open`, `#btn-campaign-open`.
   - Add `#campaign-result.hidden` overlay dialog (`#campaign-result-status`, `#campaign-result-title`, `#campaign-result-badges`, `#campaign-result-punchline`, `#btn-result-next`, `#btn-result-retry`, `#btn-result-menu`).
   - Add `#chronicle[data-tone="campaign"]` and `.hud-obj-row` styles in `src/ui/hud.css`.
5. **`src/ui/campaign.ts`:** Implement `initCampaign(deps)` rendering 7 unlocked cards (`✓`/`★` badges, principality stripe, Era badge), `"Continuă campania"`, live briefing preview, synced difficulty launch, and Mission Result overlay actions.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx.cmd vitest run tests/campaign.test.ts tests/chronicle.test.ts` and `npm.cmd run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/save.ts src/ui/chronicle.ts src/ui/hud.ts src/ui/campaign.ts src/ui/hud.css index.html tests/campaign.test.ts tests/chronicle.test.ts
git commit -m "feat(ui,save): add campaign menu, HUD checklist, result overlay, and progress persistence"
```

---

### Task 4: `GameSession` & `src/main.ts` Campaign Wiring, `?mission=` URL Launch & Playwright E2E

**Files:**
- Modify: `src/render/GameSession.ts`
- Modify: `src/main.ts`
- Modify: `tests/e2e/boot-and-ui.spec.ts`

**Interfaces:**
- Consumes: Task 1–3 APIs (`createCampaignMatch`, `CampaignRunner`, `recordMissionResult`, `initCampaign`, `Hud.setObjectiveLines`, `SaveGame.campaign`, `nextCampaignMission`).
- Produces: Complete playable Campaign mode via Menu, Continue Save, `?mission=<id>`, and Mission Result modal.

- [ ] **Step 1: Add Playwright E2E test skeleton in `tests/e2e/boot-and-ui.spec.ts`**

Add two E2E tests (keeping zero console/page/`/voices/` 4xx errors):
1. `Campaign drawer lists all 7 unlocked missions and launches M1 from menu`: Click `#btn-campaign-open`, assert `.campaign-card` count is `7`, click M2 to check briefing (`Bojdeuca lui Creangă`), click M1 (`Hai la mare`), click `#btn-campaign-start`, assert HUD visible with `#hud-objective` checklist (`☐`) and opening `#chronicle[data-tone="campaign"]` banner (`Ovidiu`).
2. `?mission=m1_dobrogea boots directly, supports mid-mission save/continue & shows Mission Result Card on completion`: Boot `/?mission=m1_dobrogea`, verify Dobrogea HUD & `#hud-objective`, save game (`#btn-save`) and confirm `unirea.save.v1` holds `campaign.missionId === 'm1_dobrogea'`, trigger deterministic loss in `page.evaluate` (destroying Dobrogea `curte`), assert `#campaign-result` becomes visible with punchline + `#btn-result-retry` & `#btn-result-menu`, click `#btn-result-menu` to verify return to `#menu`.

- [ ] **Step 2: Run E2E test to verify it fails before wiring**

Run: `npm.cmd run build; if ($LASTEXITCODE -eq 0) { npx.cmd playwright test tests/e2e/boot-and-ui.spec.ts -g "Campaign" }`
Expected: FAIL because `#btn-campaign-open` / `?mission=` wiring is not implemented in `GameSession` / `main.ts` yet.

- [ ] **Step 3: Wire `GameSession.ts` and `src/main.ts`**

1. **`src/render/GameSession.ts`:**
   - Extend `GameOptions` with `readonly missionId?: CampaignMissionId;` and `readonly onCampaignResult?: (res: { missionId: CampaignMissionId; won: boolean; bonusAchieved: boolean; punchline: string }) => void;`.
   - Store `private campaign: CampaignRunner | null = null;` and `private campaignEndedEmitted = false;`.
   - In `start()`:
     - If `save?.campaign`: restore `this.world`, `this.ais`, `this.campaign = CampaignRunner.fromSnapshot(save.campaign)`.
     - Else if `this.missionId`: call `createCampaignMatch(this.missionId, this.difficulty)` to populate `this.world`, `this.ais`, `this.campaign`, and run `CampaignRunner` initial tick-0 beat/intro if needed (so opening story beat fires on tick 1).
     - Expose `campaign` status safely on `__unirea` test handle if helpful alongside existing `world`/`session`.
   - In `loop()` inside `while (this.accumulator >= TICK_MS)`:
     - Step `this.world.step()`, run AI thinks, drain `tickEvents = this.world.drainEvents()` **per tick** and pass them to `this.handleEvent(e, now)`.
     - If `this.campaign`: call `const campEvents = this.campaign.afterStep(this.world, tickEvents)` **before** the `AUTOSAVE_TICKS` check (so finished missions never re-autosave on the winning tick), immediately drain any follow-up `SimEvent`s from `this.world.drainEvents()` (`won` / `haraci`), and handle `campEvents` (`beat`/`wave` -> `announceChronicle(..., 'campaign', ...)`, `objectiveDone`/`bonusDone` -> `hud.toast` + `sfx.play('order')`, `missionEnded` -> `clearSave()`, `recordMissionResult`, `sfx.play(won ? 'win' : 'lose')`, and notify `this.onCampaignResult`).
   - In `refreshHud(now)` / objective helper: when `this.campaign`, render `this.hud.setObjectiveLines(...)` using `this.campaign.getStatus(this.world)`; when Skirmish/MP, keep `this.hud.setObjective(this.objectiveText(now))`.
   - In `persistSave()`: include `campaign: this.campaign?.toSnapshot()` in the saved `SaveGame` object.
   - In `actionButtons()`: disable/hide Skirmish `'restart'` confusion or keep `Reîncearcă` cleanly handled alongside `#campaign-result`.
2. **`src/main.ts`:**
   - Extend `launch(...)` options with `missionId?: CampaignMissionId`.
   - Wire `const campaignUi = initCampaign(...)` with launch callbacks (`missionId`, `difficulty`, `nickname`), `returnToMenu`, and `onCampaignResult` -> `campaignUi.showResult(...)`.
   - Hook `#btn-campaign-open` click handler (`campaignUi.open()`).
   - Update Continue button handler (`saved.campaign?.missionId`) to pass `missionId: saved.campaign?.missionId` and `player: saved.player` so mid-mission Continue restores Campaign cleanly.
   - Parse `?mission=` URL query param (`CAMPAIGN_MISSIONS.find(m => m.id === params.get('mission'))`) before `?faction=` check and launch directly into that mission with `&difficulty=`!

- [ ] **Step 4: Run Full Local Verification Gate & Playwright E2E**

Run:
1. `npm.cmd run verify` (`typecheck && test && test:perf:sim && build`)
2. `npx.cmd playwright test`
Expected: ALL typecheck, Vitest unit/perf suites, production build, and Playwright E2E specs pass with zero console/page/`/voices/` 4xx errors.

- [ ] **Step 5: Commit**

```powershell
git add src/render/GameSession.ts src/main.ts tests/e2e/boot-and-ui.spec.ts
git commit -m "feat(campaign): wire GameSession, URL mission launch, and Playwright E2E"
```

---

## Self-Review Notes
- **Spec coverage:** Diplomacy (`allyMask`, `areAllies`, `areHostile`, `setAllied`) in Task 1; all 7 missions (`m1_dobrogea`..`m7_prezent`), historical/myth §4.2 lore beats, M4/M6/M7 coalitions, `firstAttackTick`, and M3 wall-breach rally in Task 2; `unirea.campaign.v1`, `SaveGame.campaign`, `'campaign'` Chronicle tone, `#hud-objective` checklist, `#campaign-panel`, and `#campaign-result` in Task 3; `GameSession` / `main.ts` / `?mission=` / E2E in Task 4. Zero uncovered sections.
- **Type consistency:** Exact names match across all Tasks (`CampaignMissionId`, `CampaignSnapshot`, `CampaignRunner`, `createCampaignMatch`, `HudObjectiveLine`, `hud.setObjectiveLines`, `initCampaign`, `loadCampaignProgress`, `recordMissionResult`, `nextRecommendedMissionId`, `World.areHostile`, `World.setAllied`).
- **Proportion:** Concise task boundaries and signatures without bloating into full source code transcripts.
