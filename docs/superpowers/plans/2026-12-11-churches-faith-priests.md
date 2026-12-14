# Churches, Faith & Priests Implementation Plan (`#2`)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement unique principality Churches (`biserica` in the radial `Cultură` category), `Credință` (Faith) as a 4th deterministic resource, the `Preot` (Priest) unit with healing/cleansing/*Wololo* conversion and audio drop-in hooks, shared & faction-exclusive Faith techs, the curse-then-buff Church blessing, and the Multi-Church Faith Victory countdown with full AI, save, checksum, sprite, and E2E support.

**Architecture:** Approach 1 — one `'biserica'` `BuildingKind` backed by a pure data-driven `CHURCHES[faction]` profile table in `src/data/churches.ts` (mirroring how `ostas` specializes per principality), paired with `only?: FactionId` and `costCredinta?: number` on `TechDef`, mutable `Unit.faction` with full `world.checksum()` / `WorldSnapshot` serialization, `SkirmishAi` Church/Priest & countdown-interruption logic, procedural isometric sprites + minimap beacons, and `SoundEngine` Priest audio routing under `public/voices/priest/`.

**Tech Stack:** TypeScript, Vite 8, Deterministic Integer Sim (`src/sim/world.ts`), Angled 2D Isometric Canvas (`IsoRenderer.ts` / `isoSprites.ts`), Web Audio (`SoundEngine`), Vitest, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-11-churches-faith-priests-design.md](../specs/2026-12-11-churches-faith-priests-design.md)  
**Design Checkpoint:** git commit `d1255cd` on branch `feat/churches-faith-priests` (DESIGN APPROVED)

---

## Global Constraints

- `src/sim/` and `src/ai/` stay 100% headless and deterministic: zero DOM/renderer imports, zero `Math.random()` / `Date.now()` / `performance.now()` (all randomness via `src/sim/rng.ts`).
- All player and AI actions (build `biserica`, train `preot`, `convert`, `blessing`, Faith `research`) go through `World.issue(Command)`.
- Every new stateful field on `World`, `Stock`, `Unit`, or `Building` MUST be persisted in `WorldSnapshot` (backward compatible with v1 saves via safe defaults) and reflected in `world.checksum()`.
- Existing single-player, quiet-AI peaceful, multiplayer lockstep, and perf budget tests (`tests/sim.test.ts`, `tests/net.test.ts`, `tests/perf/sim.perf.ts`) must keep passing cleanly.
- Missing MP3 files under `public/voices/priest/` must fail silently to procedural liturgical fallback audio with zero console errors.
- Windows shell rule: Use `npm.cmd` / `npx.cmd` and PowerShell `;` + `$LASTEXITCODE` checks (never `&&` / `||`). Never stage untracked `public/voices/core/`.
- Every task ends with an explicit **Verification Gate** that must pass before moving to the next task.

## Review Focus

1. **Peaceful mode (`Fără război`) safety** — `WorldOptions.peaceful = true` must disable the automatic Faith Victory win/defeat countdown so quiet AIs never defeat the player or break peace to raid Churches, while human players get a non-ending milestone toast at `500 Credință` (pinned in Task 2, Task 3, Task 5).
2. **Priest (`Preot`) never commits melee suicide** — `isFighter('preot') === true` for army selection, yet `damage === 0`; `stepUnit`, `attackMove`, mixed-selection `handleTap`, and `SkirmishAi` must keep Priests healing/converting at range `5` instead of walking into melee (pinned in Task 3 & Task 5).
3. **Conversion (`Spovedanie` / *Wololo*) determinism & checksum integrity** — flipping `unit.faction` must update `world.checksum()`, survive `WorldSnapshot` save/restore identically, cancel without consuming cooldown if target dies/flees beyond `7` tiles, take `2×` longer on enemy Priests, and ignore `unitCap` overflow on the receiving faction (pinned in Task 3).
4. **Backward compatibility with v1 saves** — `World.fromSnapshot()` must restore snapshots missing `credinta`, `peaceful`, `blessingCooldown`, `faithCountdown`, or new unit fields without `NaN` or runtime throws (pinned in Task 2 & Task 3).
5. **Anti-spam & balanced `brancoveanu` skimming** — extra Churches use diminishing integer weights (`100 / 70 / 50 / 30`), destroying a Church deducts `-150 Credință` and cancels countdown if `< 500` or `0` Churches remain, and `brancoveanu` skims ONLY enemy/raider units every `60` ticks (capped at `+3`/pulse) (pinned in Task 2).

---

## File Structure

| File | Responsibility |
| :--- | :--- |
| `src/data/churches.ts` *(new)* | `ChurchQuirkId`, `ChurchProfile`, `CHURCHES` per-faction table, `churchNameForEra()`, and Faith/Victory constants (`FAITH_VICTORY_GOAL`, `FAITH_VICTORY_TICKS`, `FAITH_CHURCH_LOSS`, `CHURCH_FAITH_WEIGHTS`, `BLESSING_COST`, `BLESSING_COOLDOWN_TICKS`, `BLESSING_PAUSE_TICKS`). |
| `src/data/buildings.ts` | Add `'biserica'` (`category: 'cultura'`, `era: 1`, `costLemn: 75`, `costPrune: 25`, `trains: ['preot']`), optional `costPrune?` on `BuildingDef`, optional `costCredinta?` / `only?` on `TechDef`, 3 shared Church techs + 5 faction-exclusive Faith techs. |
| `src/data/factions.ts` | Add `'preot'` to `UnitKind`, optional `costCredinta?` on `UnitDef`, `PREOT` stats across factions, `PRIEST_LINES`, and `PRIEST_SPECIAL_LINES`. |
| `src/sim/world.ts` | `peaceful` option, `Stock.credinta`, `faithFrac`, diminishing Church Faith + praying Priests, all 5 Church quirks, `blessing` command, 8 Faith techs, `faithCountdown` & `winReason`, mutable `Unit.faction`, Priest passive heal/cleanse + `convert` (*Wololo*), snapshot + `checksum()`. |
| `src/ai/skirmish.ts` | Era 1+ `biserica` build, `preot` training (1–2), safe Priest escort/convert orders, and rallying armies at any rival's Church when `faithCountdown > 0` (only when `attacks: true`). |
| `public/voices/priest/manifest.json` *(new)* | `{ "clips": [] }` manifest so missing MP3 clips produce zero 404 console errors until audio files are added. |
| `src/render/isoSprites.ts` | 5 procedural principality `biserica` silhouettes (+ Era 4 *Catedrala Neamului* look for `'tara'`) and procedural `preot` unit sprite; automatic radial thumbnail support. |
| `src/render/IsoRenderer.ts` | Golden chanting halo & dashed beam for chanting Priests, subtle blessed aura rings, pulsing golden Church ring during Faith countdown. |
| `src/ui/minimap.ts` | Pulsing golden beacon rings over Churches of any faction with `faithCountdown > 0`. |
| `src/audio/sound.ts` | `SfxKind` & `VoiceEventKind` extensions, `PRIEST_CLIPS` (`public/voices/priest/*.mp3`) manifest-gated with silent fallback to procedural liturgical chords/chimes. |
| `src/render/GameSession.ts` | Pass `peaceful` to `World`, display `🙏` Faith in `#hud-stock`, faction Church name (including *99% gata* in Era 4) + dual wood/food cost in radial, mixed-selection `attack`/`convert` split in `handleTap`, Church command buttons (`Preot`, `Slujbă de protecție`, Faith techs), Faith countdown objective & toasts. |
| `tests/sim.test.ts`, `tests/iso.test.ts`, `tests/net.test.ts`, `tests/e2e/boot-and-ui.spec.ts` | Full deterministic unit, lockstep, sprite-key, and browser E2E verification. |

---

### Task 1: Church Profiles, Faith Techs & Priest Data Layer

**Files:**
- Create: `src/data/churches.ts`
- Modify: `src/data/buildings.ts`, `src/data/factions.ts`
- Test: `tests/sim.test.ts`

- [ ] **Step 1: Write failing data tests in `tests/sim.test.ts`**
- [ ] **Step 2: Run Vitest to verify RED** (`npx.cmd vitest run tests/sim.test.ts -t "churches and faith data|building categories"`)
- [ ] **Step 3: Implement `src/data/churches.ts`, `src/data/buildings.ts`, and `src/data/factions.ts`**
- [ ] **Step 4: Verification Gate 1** (`npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }`)
- [ ] **Step 5: Commit** (`feat(data): add unique principality churches, faith techs and priest definitions`)

### Task 2: Faith Economy, Unique Church Quirks, Blessings, Faith Techs & Faith Victory (`World`)

**Files:**
- Modify: `src/sim/world.ts`
- Test: `tests/sim.test.ts`

- [ ] **Step 1: Write failing simulation tests in `tests/sim.test.ts`**
- [ ] **Step 2: Run Vitest to verify RED** (`npx.cmd vitest run tests/sim.test.ts -t "churches, faith economy"`)
- [ ] **Step 3: Implement Faith economy, quirks, techs, blessings, and Faith Victory in `src/sim/world.ts`**
- [ ] **Step 4: Verification Gate 2** (`npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }`)
- [ ] **Step 5: Commit** (`feat(sim): add faith economy, unique church quirks, blessings, techs and faith victory`)

### Task 3: `Preot` Unit Mechanics (Heal, Cleanse, *Wololo* Conversion) & AI Awareness

**Files:**
- Modify: `src/sim/world.ts`, `src/ai/skirmish.ts`
- Test: `tests/sim.test.ts`, `tests/net.test.ts`

- [ ] **Step 1: Write failing Priest & AI tests in `tests/sim.test.ts` and `tests/net.test.ts`**
- [ ] **Step 2: Run Vitest to verify RED** (`npx.cmd vitest run tests/sim.test.ts -t "priest|wololo|faith awareness"; npx.cmd vitest run tests/net.test.ts`)
- [ ] **Step 3: Implement Priest mechanics in `src/sim/world.ts` and AI awareness in `src/ai/skirmish.ts`**
- [ ] **Step 4: Verification Gate 3** (`npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test; if ($LASTEXITCODE -eq 0) { npm.cmd run test:perf:sim } }`)
- [ ] **Step 5: Commit** (`feat(sim): add priest heal/cleanse/conversion mechanics and AI faith awareness`)

### Task 4: Procedural Church & Priest Sprites, VFX, Minimap Beacons & Priest Audio Hook

**Files:**
- Create: `public/voices/priest/manifest.json`
- Modify: `src/render/isoSprites.ts`, `src/render/IsoRenderer.ts`, `src/ui/minimap.ts`, `src/audio/sound.ts`
- Test: `tests/iso.test.ts`

- [ ] **Step 1: Write failing tests in `tests/iso.test.ts`**
- [ ] **Step 2: Run Vitest to verify RED** (`npx.cmd vitest run tests/iso.test.ts`)
- [ ] **Step 3: Implement sprites, renderer effects, minimap beacons, and manifest-gated Priest audio routing**
- [ ] **Step 4: Verification Gate 4** (`npm.cmd run typecheck; if ($LASTEXITCODE -eq 0) { npm.cmd test }`)
- [ ] **Step 5: Commit** (`feat(render,audio): add unique church/priest sprites, chant/blessing VFX, beacons and priest audio hooks`)

### Task 5: Session, HUD & Radial Integration + Playwright E2E Verification

**Files:**
- Modify: `src/render/GameSession.ts`, `src/ui/hud.css` (minor polish if needed), `tests/e2e/boot-and-ui.spec.ts`

- [ ] **Step 1: Wire Churches, Faith HUD, Priest mixed-selection routing, and Faith Victory feedback in `src/render/GameSession.ts`**
- [ ] **Step 2: Expand Playwright E2E in `tests/e2e/boot-and-ui.spec.ts`**
- [ ] **Step 3: Verification Gate 5 (Final Release Gate)** (`npm.cmd run verify; if ($LASTEXITCODE -eq 0) { npm.cmd run test:e2e }`)
- [ ] **Step 4: Commit** (`feat(hud,e2e): integrate churches, faith resource, priest orders and E2E verification`)
