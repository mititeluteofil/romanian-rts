# Feature #4a — Expanded Military Roster, Combat Triangle & Era Evolutions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the 3 new military buildings (`Poligon`, `Grajd`/`Service Auto`, `Atelier de asediu`), 4 new troop classes (`arcas`, `calaras`, `berbec`, `tun`), combat triangle counters, Era evolutions, regional curse↔perk quirks, `smecher` rebalance, pop cap `72` (`84`), AI combined-arms waves, Era 1 / repeat-refusal `Sipahiu` raids, era-tiered sprites, projectile/smoke VFX, and full Playwright E2E coverage.

**Architecture:** Mirror `src/data/churches.ts` and `src/data/monuments.ts` with a composable `src/data/military.ts` module driving deterministic integer math in `src/sim/world.ts` and combined-arms training in `src/ai/skirmish.ts`, while `src/render/` (`isoSprites.ts`, `spriteRegistry.ts`, `IsoRenderer.ts`, `GameSession.ts`) and `src/audio/sound.ts` render era-tiered sprites, projectile arcs, and comedic speech bubbles cleanly via `SpriteRegistry` and `WorldEvent`.

**Tech Stack:** TypeScript, Vite 8, Canvas 2D Isometric Renderer, WebAudio synth, Vitest, Playwright (Windows PowerShell 5.1 using `npm.cmd` / `npx.cmd`).

**Spec:** `docs/superpowers/specs/2026-12-15-military-roster-combat-triangle-design.md` (Status: `Approved`)

## Global Constraints

- `src/sim/` and `src/ai/` stay 100% headless and deterministic: never import DOM/Canvas/browser globals or call `Math.random()`, `Date.now()`, or `performance.now()`. Route randomness exclusively through `src/sim/rng.ts`.
- All player and AI actions go through `World.issue()`, and every new stateful field on `Unit` (`chargeCooldown`, `quirkTick`) is optional on `UnitSnapshot` (defaulting to `0` for legacy saves) and hashed in `World.checksum()`.
- Preserve `HARACI_LAST_ERA = 1` independence lore (`tests/sim.test.ts` independence & `para` checks stay valid).
- Preserve all existing DOM IDs (`#radial-menu`, `[data-radial-cat="militar"]`, `#btn-rot-left`/`#btn-rot-right`), 3-arg compatibility on `SpriteRegistry.getUnit(faction, kind, state)`, and zero console/page/`/voices/` 4xx errors in Playwright E2E.
- Invoke npm/npx with `npm.cmd` / `npx.cmd`; commit explicit file paths only (`NEVER` stage `public/voices/core/`).

## Review Focus

1. **Legacy v1/pre-#4a `UnitSnapshot` backward compatibility:** Snapshots omitting `chargeCooldown` and `quirkTick` load with `0` defaults and preserve identical `world.checksum()` across save/restore (pinned in **Task 2**).
2. **`tun` 1.2-tile splash without friendly fire or cascade:** Splash deals 50% damage to nearby enemy units and secondary enemy buildings (`berbec` still halves incoming splash via `isRanged = true`) without harming allies or re-triggering splash from secondary buildings (pinned in **Task 2**).
3. **Priest conversion of new military units:** Converting `arcas`, `calaras`, `berbec`, or `tun` transfers ownership cleanly, switches to the new faction's Era display/tech/quirk behavior, and stays deterministic across `LockstepSink` peers (pinned in **Task 2**).
4. **Forged Era 1 `'tun'` train command guard:** Issuing `{ type: 'train', kind: 'tun' }` at an Era 1 `asediu` is rejected cleanly by `World.canTrain()`/`applyTrain()` with zero resource deduction, while HUD still shows the disabled `Ep. 2 (România Mare)` preview button (pinned in **Task 2** & **Task 4**).
5. **Țara Era 4 `avarii` pause & Priest cleanse interaction:** Double-parking uses `bowPause` (`15` ticks), respects `scandalImmune > 0`, is NOT cleared early by a nearby Priest aura, and clears cleanly back to normal movement after `15` ticks (pinned in **Task 2**).

---

### Task 1: Military Data Layer (`src/data/military.ts`), Buildings/Techs (`src/data/buildings.ts`) & `smecher` + Unit Stats (`src/data/factions.ts`)

**Files:**
- Create: `src/data/military.ts`
- Modify: `src/data/buildings.ts`
- Modify: `src/data/factions.ts`
- Test: `tests/sim.test.ts`

**Interfaces:**
- Produces in `src/data/factions.ts`:
  - `UnitKind = 'taran' | 'ostas' | 'smecher' | 'stegar' | 'iscoada' | 'preot' | 'arcas' | 'calaras' | 'berbec' | 'tun'`
  - Updated `SMECHER` & regional `smecher` stats (`hp: 95, damage: 16, cooldown: 8, costPrune: 80, trainTicks: 120`, `tara` `costPrune: 45, trainTicks: 90`, `oltenia` `costPrune: 55, trainTicks: 100`) and full `arcas`, `calaras`, `berbec`, `tun` entries across all 6 `FACTIONS`.
- Produces in `src/data/buildings.ts`:
  - `BuildingKind` extended with `'poligon' | 'grajd' | 'asediu'` (`category: 'militar'`), `BUILDINGS` & `BUILD_MENU` entries (`poligon`, `grajd`, `asediu` placed after `tabara`).
  - `TechId` extended with `'tinta_sticla' | 'potcoave_foc' | 'fara_autorizatie'` in `TECHS` & `TECH_IDS`.
- Produces in `src/data/military.ts`:
  - `ProjectileStyle = 'arrow' | 'bullet' | 'cannonball'`
  - `MilitaryQuirkTag = 'misfire' | 'avarii' | 'smoke' | 'charge' | 'metal'`
  - `unitEraTier(kind: UnitKind, era: number): 0 | 1 | 2`
  - `unitDisplayName(faction: FactionId, kind: UnitKind, era: number): string`
  - `militaryBuildingName(kind: BuildingKind, era: number): string | undefined` (`grajd` at `era >= 4` → `'Service Auto'`)
  - `projectileStyleFor(kind: UnitKind, era: number): ProjectileStyle | null`
  - `militaryUnitSpeech(faction: FactionId, kind: UnitKind, era: number, event: 'select' | 'move' | 'attack'): string | undefined` & `MILITARY_QUIRK_LINES: Readonly<Record<MilitaryQuirkTag, readonly string[]>>`
  - `MILITARY_CLASS_PROFILE` helpers/constants (`counterMultiplier`, `buildingMultiplier`, `rangedArmorPercent`, `baseRangeSub`, `splashSub`) matching Spec §4.2–4.4.

- [ ] **Step 1: Write failing data tests in `tests/sim.test.ts`**

Add a `describe('expanded military data definitions (#4a)', ...)` block asserting:
- `BUILDINGS.poligon`, `BUILDINGS.grajd`, `BUILDINGS.asediu` exist under `'militar'` with exact Spec §3.1 costs/eras/`trains`.
- `buildingsInCategory('militar', 'moldova', 0, true)` returns `tabara`, `poligon`, `grajd` unlocked and `asediu` locked (`unlockEra: 1`).
- `TECHS.tinta_sticla`, `TECHS.potcoave_foc`, `TECHS.fara_autorizatie` match Spec §3.3 costs and `building` owners.
- All 6 `ALL_FACTION_IDS` define valid positive stats for `'arcas' | 'calaras' | 'berbec' | 'tun'`, and `SMECHER` reflects `hp: 95, damage: 16, cooldown: 8, costPrune: 80, trainTicks: 120` (`tara: 45`, `oltenia: 55`), and the existing `Mall` Era 4 `smecher` cost assertion (`tests/sim.test.ts:737,743`) updates from `180` → `120`.
- `unitDisplayName` returns Era evolutions (`Pușcaș` at Era 2, `Bemveu de Bulgaria` / `Golf 4 TDI` / `SUV de Cluj` / `Dacia 1300 tunată` / `ATV de plajă` at Era 4, `Buldozer` at Era 3), and `militaryBuildingName('grajd', 4) === 'Service Auto'`.

- [ ] **Step 2: Run Vitest to verify RED**

Run: `npx.cmd vitest run tests/sim.test.ts -t "expanded military data definitions"`  
Expected: FAIL because `poligon`/`grajd`/`asediu`, `arcas`/`calaras`/`berbec`/`tun`, and `src/data/military.ts` do not exist yet.

- [ ] **Step 3: Implement `src/data/factions.ts`, `src/data/buildings.ts`, and `src/data/military.ts`**

- Update `src/data/factions.ts` with the 4 new `UnitKind`s, exact Spec §4.2 stats across all 6 factions, and Spec §4.5 `smecher` rebalance. Also ensure every `Exhaustive switch (kind)` in `src/render/isoSprites.ts` or `src/audio/sound.ts` only fails typecheck if non-exhaustive—check `tsc --noEmit` and add minimal clean cases/guards in `isoSprites.ts`/`sound.ts` only if needed for TypeScript (`isoSprites.ts` switch on `BuildingKind`), OR make `buildProceduralBuildingSprite` return a clean fallback/stub until Task 3 paints them so Gate 1 `tsc --noEmit` stays green cleanly without touching Task 3 visuals! *(Note: document any temporary Task 1 typecheck stub explicitly so Task 3 replaces it.)*
- Update `src/data/buildings.ts` with `poligon`, `grajd`, `asediu`, `BUILD_MENU` entries, and `tinta_sticla`, `potcoave_foc`, `fara_autorizatie`.
- Create `src/data/military.ts` with pure, zero-DOM lookup tables & helpers matching Spec §4.2–4.4 and comedic regional speech lines matching `FACTIONS` voice tone.

- [ ] **Step 4: Run Gate 1 (`typecheck` + `test`)**

Run: `npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }`  
Expected: `tsc --noEmit` clean and all Vitest tests pass.

- [ ] **Step 5: Commit Task 1**

```powershell
git add src/data/factions.ts src/data/buildings.ts src/data/military.ts tests/sim.test.ts
git commit -m "feat(data): add poligon, grajd, asediu, 4 military units, era names and smecher rebalance"
```
*(Include `src/render/isoSprites.ts` if a temporary stub branch was needed for exhaustive `BuildingKind` typecheck.)*

---

### Task 2: Combat Triangle, Ranged/Splash Siege, Regional Quirks, Pop Cap `72`, Haraci Raids & AI (`src/sim/world.ts`, `src/ai/skirmish.ts`)

**Files:**
- Modify: `src/sim/world.ts`
- Modify: `src/ai/skirmish.ts`
- Test: `tests/sim.test.ts`, `tests/net.test.ts`

**Interfaces:**
- Consumes: `src/data/buildings.ts` (`poligon`, `grajd`, `asediu`, `tinta_sticla`, `potcoave_foc`, `fara_autorizatie`), `src/data/factions.ts`, `src/data/military.ts`.
- Produces on `World` (`src/sim/world.ts`):
  - `MAX_UNIT_CAP = 72` (max `84` with `casa`/`han` + Monument pop bonuses).
  - `Unit.chargeCooldown: number` & `Unit.quirkTick: number` (optional with `0` default on `UnitSnapshot`, included in `checksum()`).
  - `WorldEvent` extended `'hit'` (`fromX?: number; fromY?: number; projectile?: ProjectileStyle`) and new `'militaryQuirk'` (`faction`, `unitId`, `tag: MilitaryQuirkTag`).
  - `attackRangeFor(unit: Unit): number` and `effectiveSpeedFor(faction: FactionId, kind: UnitKind): number` (respecting `tara` Era 4 `calaras` `+15%` and `potcoave_foc` `+15%`).

- [ ] **Step 1: Write failing simulation, Review Focus & lockstep tests in `tests/sim.test.ts` & `tests/net.test.ts`**

Add tests covering:
1. **Combat triangle & siege math:** `ostas` +35% vs `calaras`, `arcas` +35% vs `ostas`/`taran` at `5 * SUB` range, `calaras` +40% (`+60%` w/ `potcoave_foc`) vs `arcas`/`berbec`/`tun`/`preot`, `berbec` 3.5× (`4.55×` w/ `fara_autorizatie`) vs buildings + 50% ranged armor vs `arcas`/watchtower/`tun`, and `tun` `7.5 * SUB` range outranging Watchtower (`6 * SUB`) + `1.2 * SUB` splash (50% damage to adjacent enemy units & secondary enemy buildings, **zero friendly fire**, no splash recursion).
2. **Era gate & techs:** `World.trainable(asediu)` excludes `'tun'` until Era 2; forged `train` `'tun'` at Era 1 `asediu` is ignored with zero resource spent; `tinta_sticla` gives `+1` range & `+2` dmg; `fara_autorizatie` boosts existing `berbec`/`tun` `maxHp` & `hp` by `+20%`.
3. **Regional quirks:** Moldova `arcas` `+1` range near `Terrain.Forest`, Moldova Era 4 `calaras` `'smoke'` emission every 140 moving ticks; Țara `arcas` `1/8` deterministic `'misfire'` 0-dmg; Țara Era 4 `calaras` `-25%` base cost, `+15%` speed, court `traffic`, and `avarii` `bowPause = 15` (ignored when `scandalImmune > 0`, **not** cleansed by Priest aura); Oltenia `calaras` `chargeCooldown = 80` first-hit `+40%`; Dobrogea `arcas` `120%` near water/bridge & `calaras` ignores Ford slowdown (`cost = 1`) & `tun` `8.0 * SUB` range; Stegar Auraș `'metal'` reaction within `8 * SUB` with 180-tick cooldown.
4. **Pop cap, Ottoman raids, snapshots & conversion:** Update `unitCap` (`72` w/ 8 blocs, `84` w/ `casa`/`han` + Casa Poporului); verify Era 0 first refusal raid spawns pure `'ostas'`, Era 1 / repeat refusal (`refusedBefore >= 1`) mixes `'calaras'` (*Sipahiu*) while Era 2 independence stays intact; legacy `UnitSnapshot` omitting `chargeCooldown`/`quirkTick` loads with `0` defaults and identical `checksum()`; Priest converting `calaras` switches ownership cleanly and passes 2-peer `LockstepSink` determinism in `tests/net.test.ts`.
5. **Skirmish AI:** Verify `SkirmishAi` builds `poligon` / `grajd` and trains mixed troop types cleanly within deterministic skirmish & perf budgets.

- [ ] **Step 2: Run targeted tests to verify RED**

Run: `npx.cmd vitest run tests/sim.test.ts -t "combat triangle|military tech|regional military quirks|unitCap|haraci"`  
Expected: FAIL on missing simulation mechanics.

- [ ] **Step 3: Implement combat, quirks, cap, raids, serialization & AI in `src/sim/world.ts` and `src/ai/skirmish.ts`**

- Implement Spec §3.2, §4.2–4.5, and §5.1–5.3 cleanly in `src/sim/world.ts`:
  - `Unit.chargeCooldown` & `Unit.quirkTick` (`0` default in `fromSnapshot`, hashed in `checksum`).
  - `unitCost` (Țara Era 4 `-25%` base cost on `calaras`), `effectiveSpeedFor` (`potcoave_foc` `+15%`, Țara Era 4 `calaras` `+15%`), `trainable` (`tun` gated to `era >= 2`), `applyResearch` (`potcoave_foc` updates existing `calaras.speed`; `fara_autorizatie` scales existing `berbec`/`tun` `maxHp`/`hp` `+20%`), `walk()` (Dobrogea `calaras` treats `Terrain.Ford` cost as `1`).
  - `attackRangeFor`, `aggroRadiusFor`, `nearestEnemy` `preferUnits` flag for siege, `stepAttack`, `hit()` (counters, misfire, Oltenia charge, Dobrogea coastal bonus, typed `'hit'` event, `stegar` `'metal'` reaction, `tun` 1.2-tile non-friendly-fire splash), and `applyUnitDamage(..., isRanged)` (`berbec` 50% ranged armor).
  - `raid()` (`era >= 1 || refusedBefore >= 1` → every 3rd unit `'calaras'`).
- Update `src/ai/skirmish.ts` (`growEconomy` builds `poligon`, `grajd`, Era 1+ `asediu`, researches military techs opportunistically; `raiseArmy` mixes `ostas`, `arcas`, `calaras`, and Era 1+/2+ `berbec`/`tun` waves).

- [ ] **Step 4: Run Gate 2 (`typecheck` + `test` + `test:perf:sim`)**

Run: `npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }; if ($LASTEXITCODE -eq 0) { npm.cmd run test:perf:sim }`  
Expected: `tsc --noEmit` clean, all Vitest tests pass, and all 5 perf benchmarks pass within budget (4-AI 2000-tick skirmish comfortably under budget).

- [ ] **Step 5: Commit Task 2**

```powershell
git add src/sim/world.ts src/ai/skirmish.ts tests/sim.test.ts tests/net.test.ts
git commit -m "feat(sim,ai): add combat triangle, ranged/splash siege, quirks, cap 72 and mixed armies"
```

---

### Task 3: Era-Tiered Unit & Building Sprites, Projectile/Smoke VFX & Synth Audio (`src/render/isoSprites.ts`, `src/render/spriteRegistry.ts`, `src/render/IsoRenderer.ts`, `src/audio/sound.ts`)

**Files:**
- Modify: `src/render/isoSprites.ts`
- Modify: `src/render/spriteRegistry.ts`
- Modify: `src/render/IsoRenderer.ts`
- Modify: `src/audio/sound.ts`
- Test: `tests/iso.test.ts`

**Interfaces:**
- Consumes: `unitEraTier` (`src/data/military.ts`), `ProjectileStyle` (`arrow | bullet | cannonball`).
- Produces:
  - `SpriteRegistry.getUnit(faction: FactionDef, kind: UnitKind, state: UnitAnimState, era = 0): SpriteAsset`
  - `buildProceduralUnitSprite(faction: FactionDef, kind: UnitKind, frame: 0 | 1 | 2, eraTier = 0): SpriteAsset`
  - `buildingLookForEra`: supports `'poligon'` (`0|1|2`), `'grajd'` (`0|1|2`, where `2` = Era 4 *Service Auto*), `'asediu'` (`0|1`), and full procedural buildings in `buildProceduralBuildingSprite`.
  - `IsoRenderer.addArrow(fromTx, fromTy, toTx, toTy, now, style: ProjectileStyle = 'arrow')` & `IsoRenderer.addSmokePuff(tx, ty, now)`.
  - `SoundEngine`: `'gun'`, `'cannon'`, `'misfire'`, `'metal'` synth `SfxKind` accents (graceful no-op when headless).

- [ ] **Step 1: Write failing renderer & sprite tests in `tests/iso.test.ts`**

Add tests asserting:
- `thumbnailCacheKey('poligon' | 'grajd' | 'asediu', faction, era)` separates Era tiers (`grajd` Era 0 vs Era 2 vs Era 4 *Service Auto*; `asediu` Era 1 vs Era 3).
- `SpriteRegistry.getUnit` returns cached, non-empty distinct sprites for `arcas` (Era 0 bow vs Era 2 rifle), `calaras` (Era 0 horse vs Era 4 car — including all 5 playable faction vehicle silhouettes), `berbec` (Era 1 ram vs Era 3 Buldozer), and `tun` (Era 2 cannon vs Era 4 howitzer), while keeping 3-arg `getUnit(faction, kind, state)` compatible with `era = 0`.

- [ ] **Step 2: Run targeted renderer tests to verify RED**

Run: `npx.cmd vitest run tests/iso.test.ts -t "military sprites"`  
Expected: FAIL on missing building sprites and `era` / `eraTier` unit differentiation.

- [ ] **Step 3: Implement sprites, VFX & audio cues**

- `src/render/isoSprites.ts`: implement procedural `poligon`, `grajd`/`Service Auto`, and `asediu` building sprites across eras (`buildingLookForEra`), plus `buildProceduralUnitSprite(faction, kind, frame, eraTier = 0)` for `arcas`, `calaras` (horse + 5 regional Era 4 vehicles), `berbec` (timber ram + Buldozer), and `tun` (cannon + howitzer).
- `src/render/spriteRegistry.ts`: add `era = 0` param + `eraTier = unitEraTier(kind, era)` cache keying and optional manifest override lookup (`unit/${kind}/tier${eraTier}/...` falling back to `unit/${kind}/...`).
- `src/render/IsoRenderer.ts`: pass `world.era[u.faction]` to `getUnit`, style `'arrow'` / `'bullet'` / `'cannonball'` (with expanding orange impact blast ring), and `addSmokePuff` puffs capped at 32.
- `src/audio/sound.ts`: synthesize lightweight `'gun'`, `'cannon'`, `'misfire'`, `'metal'` `SfxKind` tones cleanly inside `playEffect`.

- [ ] **Step 4: Run Gate 3 (`typecheck` + `test` + `build`)**

Run: `npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }; if ($LASTEXITCODE -eq 0) { npm.cmd run build }`  
Expected: `tsc --noEmit`, all Vitest tests, and `vite build` pass.

- [ ] **Step 5: Commit Task 3**

```powershell
git add src/render/isoSprites.ts src/render/spriteRegistry.ts src/render/IsoRenderer.ts src/audio/sound.ts tests/iso.test.ts
git commit -m "feat(render,audio): add era-tiered military sprites, projectile VFX and synth cues"
```

---

### Task 4: HUD Naming, Locked `Ep. 2` Preview, `GameSession` Events & Playwright E2E (`src/render/GameSession.ts`, `tests/e2e/boot-and-ui.spec.ts`)

**Files:**
- Modify: `src/render/GameSession.ts`
- Test: `tests/e2e/boot-and-ui.spec.ts`

**Interfaces:**
- Consumes: `unitDisplayName`, `militaryBuildingName`, `militaryUnitSpeech`, `MILITARY_QUIRK_LINES` (`src/data/military.ts`), `IsoRenderer.addArrow(..., style)` / `addSmokePuff`, `WorldEvent` (`hit`, `militaryQuirk`), `SoundEngine`.

- [ ] **Step 1: Wire `GameSession.ts`**

- Update `buildingName()` (`militaryBuildingName(b.kind, this.world.era[b.faction]) ?? BUILDINGS[b.kind].name`) and `placingName()` so `'grajd'` shows **`Service Auto`** in Era 4.
- Update `actionButtons()` on selected buildings: use `unitDisplayName(player, kind, world.era[player])`; when `building.kind === 'asediu' && world.era[player] < 2`, append a disabled preview button for `'tun'` (`label: 'Tun'`, `detail: 'Ep. 2 (România Mare)'`, `enabled: false`).
- Update `selectionText()` (single & multi-unit summary) and conversion toast to use `unitDisplayName(...)`.
- Update `speak()` so `arcas`/`calaras`/`berbec`/`tun` use `militaryUnitSpeech` lines when available alongside faction voice lines.
- Update `handleEvent()`:
  - `'hit'`: if `event.fromX !== undefined && event.fromY !== undefined`, emit `this.renderer.addArrow(event.fromX / SUB, event.fromY / SUB, event.x / SUB, event.y / SUB, time, event.projectile ?? 'arrow')` and play `'gun'`/`'cannon'`/`'hit'` SFX when near view; otherwise retain watchtower/garrison/monument arrow lookup.
  - `'militaryQuirk'`: display speech bubble via `this.hud.say('u' + event.unitId, pick(MILITARY_QUIRK_LINES[event.tag]), time)`, add smoke puff on `'smoke'`/`'misfire'`, and play `'misfire'` / `'metal'` SFX when near view.

- [ ] **Step 2: Add Playwright E2E test in `tests/e2e/boot-and-ui.spec.ts`**

Add an E2E test verifying:
- Opening peasant `'militar'` radial category displays all 4 buildings (`tabara`, `poligon`, `grajd`, `asediu` locked at Era 0 `Ep.1`), with nodes inside viewport bounds.
- Placing & finishing `poligon`, `grajd`, and Era 1 `asediu`, verifying Era 1 `asediu` shows `Berbec` enabled and `Tun` disabled (`Ep. 2`).
- Advancing to Era 4 renames `Grajd` → `Service Auto` and updates trained cavalry name to the faction's Era 4 vehicle (`Bemveu de Bulgaria` / `Golf 4 TDI` etc.), with zero `pageerror`, `console.error`, or `/voices/` 4xx HTTP errors.

- [ ] **Step 3: Run Final Gate 4 (`npm run verify` + `npm run test:e2e`)**

Run: `npm.cmd run verify; if ($LASTEXITCODE -eq 0) { npm.cmd run test:e2e }`  
Expected: `tsc --noEmit` clean, all Vitest & perf benchmarks pass, Vite build succeeds, and all active Chromium E2E tests in `tests/e2e/boot-and-ui.spec.ts` pass (`multiplayer-lockstep.spec.ts` skipped locally without `E2E_ENABLE_RELAY=1`).

- [ ] **Step 4: Commit Task 4**

```powershell
git add src/render/GameSession.ts tests/e2e/boot-and-ui.spec.ts
git commit -m "feat(hud,e2e): wire era military names, projectile/quirk VFX and Playwright E2E"
```

---

## Self-Review Check (Completed Inline)
- **Spec coverage:** Every item in Spec §1–§7 (`buildings`, `techs`, `factions`, `military`, `smecher` rebalance, combat triangle, splash, `MAX_UNIT_CAP = 72`, 7 quirks, `UnitSnapshot` + `checksum`, `HARACI_LAST_ERA = 1` + Era 1 `Sipahiu`, `SkirmishAi`, sprites, VFX, audio, HUD, Vitest/Perf/Lockstep/E2E) maps cleanly to Tasks 1–4.
- **Type & signature consistency:** Verified `unitEraTier`, `unitDisplayName`, `militaryBuildingName`, `Unit.chargeCooldown`/`quirkTick`, `SpriteRegistry.getUnit(..., era = 0)`, and `IsoRenderer.addArrow(..., style)` across producer and consumer tasks.
- **Review Focus:** All 5 edge cases have explicit deterministic test steps in Tasks 2 & 4.
