# Feature #4b-2: 7-Mission Satirical Campaign — Design Spec

**Date:** 2026-12-17  
**Status:** Approved  
**Scope:** Feature `#4b-2` of [`docs/plan-new-features-december.md`](../../plan-new-features-december.md)  
**Target files:** `src/data/campaign.ts`, `src/sim/campaign.ts`, `src/sim/world.ts`, `src/save.ts`, `src/ui/campaign.ts`, `src/ui/chronicle.ts`, `src/ui/hud.ts`, `src/ui/hud.css`, `src/render/GameSession.ts`, `src/main.ts`, `index.html`, `tests/campaign.test.ts`, `tests/e2e/game.spec.ts`

---

## 1. Intent, Goals, Non-Goals & Anti-Goals

### Intent
Deliver a replayable, satirical **7-mission single-player Campaign (*Campania României*)** on the authentic Romania map (`144×104` and `216×156`) spanning all 5 eras (`1600 → Prezent`), all 5 playable principalities, Ottoman raids, Fog of War & Church `Vedenie`, Era Monuments, bridges, and the expanded military roster—without duplicating core simulation or rendering logic.

### Goals
1. **7 Distinct Curated Missions (`m1_dobrogea` .. `m7_prezent`):** Guided `1 → 7` progression with **all 7 missions unlocked & replayable immediately** from `#campaign-panel`, plus a `"Continuă campania"` button pointing to the next uncompleted mission.
2. **Pure Data + Deterministic Simulation Architecture (Approach 1A):** Keep mission specs pure data (`src/data/campaign.ts`) and mission execution pure headless TypeScript (`src/sim/campaign.ts`) running deterministically on top of `World`, `SkirmishAi`, `FogOfWar`, and `ChronicleQueue`.
3. **Primary Objectives (`✓`) & Satirical Bonus Stars (`★`):** Every mission has explicit Primary checklist sub-goals, 1 optional satirical Bonus Star (`★`), timed Ottoman/coalition waves, scripted `#chronicle` story beats (`tone: 'campaign'`), and comedic Victory / Defeat punchlines.
4. **Full Persistence:**
   - Meta-progression saved in `localStorage` under `unirea.campaign.v1` (per-mission `completed`, `bonusStar`, `bestDifficulty`, `lastPlayedId`).
   - Mid-mission Save & Resume integrated seamlessly into `SaveGame.campaign?: CampaignSnapshot` under `unirea.save.v1` (preserving 100% backward compatibility with existing skirmish saves).
5. **Cohesive Presentation:** `#btn-campaign-open` & `#campaign-panel` inside `#menu`, live checklist in `#hud-objective`, `'campaign'` tone cards in `#chronicle`, compact `#campaign-result` modal overlay (`Misiunea următoare` / `Reîncearcă` / `Meniu`), and `?mission=<id>` URL launch support.

### Non-Goals
- **Android Touch UI (`#5`):** Explicitly postponed until after `#4b-2`.
- **Online Co-op Multiplayer Campaign:** Campaign is strictly single-player; multiplayer stays in Skirmish lobby/lockstep mode.
- **Bespoke Non-Romania Tile Map Files / Editor:** All 7 missions reuse `generateRomania(seed, mapScale)` with deterministic curated starting setups, prebuilt structures, active faction filtering, and camera framing.
- **New Recorded Voice Audio Files:** Zero new MP3/WAV fetches (avoiding any `/voices/` 4xx errors); campaign beats use `Cronica` banners and existing `SoundEngine` procedural SFX + existing voice hooks where already defined.

### Anti-Goals & Hard Invariants (`AGENTS.md`)
1. `src/data/campaign.ts` and `src/sim/campaign.ts` MUST stay **100% headless and deterministic** — zero DOM imports, zero Canvas/renderer imports, zero `Math.random()`, `Date.now()`, or `performance.now()`.
2. Skirmish, Peaceful mode, 2-player lockstep multiplayer, non-campaign `World.checksum()` values, and pre-existing `unirea.save.v1` skirmish saves MUST remain 100% unchanged and non-regressed.
3. Never modify `public/voices/core/` or deploy to default `romanian-rts` Worker (`npm run deploy:e2e` only).

---

## 2. Approaches Considered & Chosen

### Chosen: Approach 1A — Data-Driven Mission Definitions + Deterministic `CampaignRunner` on `World`
- `src/data/campaign.ts` defines the 7 missions declaratively (geography scale, starting era & resources, active factions, prebuilt buildings/defenses, named hero units, AI opponents, timed waves, `#chronicle` story beats, Primary objective checks, Bonus Star check, and punchlines).
- `src/sim/campaign.ts` provides `CampaignRunner`, a pure deterministic state machine instantiated per campaign match that configures `World` at tick 0 (`setup(world)`), inspects `tickEvents` and `World` state on every simulation tick (`afterStep(world, events)`), spawns scripted waves, evaluates Primary/Bonus conditions, emits `CampaignEvent`s for UI/audio, and serializes cleanly via `CampaignSnapshot`.
- Minimal, opt-in flags (`campaignMode`, `activeFactions`, `allowFaithVictory`) and deterministic scenario helpers on `World` let missions override standard victory rules and spawn only relevant principalities cleanly.

### Rejected Alternatives
- **1B (Embed mission branches directly inside `World.step()`):** Would couple story beats, wave tables, and UI punchlines directly into core engine logic, bloating `src/sim/world.ts` and cluttering lockstep/skirmish code paths.
- **2 (Bespoke static tile maps per mission):** Breaks Romania's recognizable geography, multiplies terrain maintenance, and loses map-generator invariants already tested in `tests/sim.test.ts`.

---

## 3. Architecture & Exact Codebase Contracts

### 3.1 Minimal Additions to `src/sim/world.ts`

1. **`WorldOptions` extensions (all optional, defaulting to existing behavior):**
   ```ts
   export interface WorldOptions {
     readonly seed: number;
     readonly map?: GameMap;
     readonly haraci?: boolean;
     readonly peaceful?: boolean;
     readonly mapScale?: number;
     readonly includeOltenia?: boolean;
     /** Campaign mode: disables automatic Conquest & Faith game-overs (delegated to CampaignRunner). */
     readonly campaignMode?: boolean;
     /** Optional subset of playable factions to spawn in setupRomania(); defaults to 4 or 5 factions. */
     readonly activeFactions?: readonly FactionId[];
     /** Optional per-faction starting place overrides (e.g. M7 Tara -> 'bucuresti' instead of 'targoviste'). */
     readonly startPlaces?: Readonly<Partial<Record<FactionId, keyof typeof PLACES>>>;
     /** Symmetric allied faction pairs initialized at match start (extensible later to MP treaties). */
     readonly allies?: readonly (readonly [FactionId, FactionId])[];
     /** Whether Faith Victory (500 Credință + 60s countdown) is active. Default: true. */
     readonly allowFaithVictory?: boolean;
   }
   ```
   - `setupRomania()`: When `this.activeFactions` is provided, only entries whose `faction` is included in `this.activeFactions` are placed (defaulting to `ardeal -> albaIulia`, `moldova -> iasi`, `tara -> targoviste`, `dobrogea -> constanta`, `oltenia -> craiova`). If `this.startPlaces?.[faction]` is set (e.g., `'bucuresti'` for `tara` in M7), `setupRomania()` spawns that faction's court & starting peasants at `PLACES[place]` instead of the default capital. *(Design call)*
   - `removeDead()`: When `this.campaignMode` is `true`, still process fallen factions (remove buildings/units, emit `'eliminated'`), and skip the `alive.length === 1` auto-Conquest assignment to `this.winner`.
   - `stepFaithVictory()`: Return early if `this.peaceful || !this.allowFaithVictory || this.winner !== null`. When `this.campaignMode` is `true`: track a per-faction `faithCompletedFired: Record<FactionId, boolean>` guard (cleared if faith/church drops and persisted in `WorldSnapshot`), and when `faithCountdown[f]` decrements to `0` for the first time, set `faithCompletedFired[f] = true`, keep `faithCountdown[f] = 0` without restarting the 60s countdown, and emit `{ type: 'faithCompleted', faction: f }` cleanly once *(prevents infinite re-trigger loops if the player hits Faith completion before finishing `Vedenie`/`dosar` in M5; rival Faith completion resolves to immediate Mission Defeat — see §3.3)*. *(Design call)*

2. **`SimEvent` & `WorldSnapshot` & `World.checksum()`:**
   - Extend `ability` event:
     ```ts
     | {
         readonly type: 'ability';
         readonly faction: FactionId;
         readonly ability: AbilityId;
         readonly unitId: number;
         readonly count: number;
         /** Enemies newly touched by splash/crowd abilities (used by campaign objectives, e.g. palinca). */
         readonly enemiesAffected?: number;
       }
     ```
     In `applyAbility` for `'palinca'`, count how many enemy units receive `enemy.drink = enemyDrink` and emit `enemiesAffected`. (Note: `'plaja'` already reports enemy tourists sent to the beach in `event.count`.)
   - Add `{ readonly type: 'faithCompleted'; readonly faction: FactionId }`.
   - Extend `won` event & `WorldSnapshot.winReason` & `World.winReason`: `'conquest' | 'faith' | 'campaign'`.
   - `World.checksum()`: encode `winReason === 'campaign' ? 3 : winReason === 'faith' ? 2 : winReason === 'conquest' ? 1 : 0` AND include `this.allyMask[faction]` inside the `ALL_FACTION_IDS` loop. Standard skirmish games keep identical legacy snapshot parity (`fromLegacy.checksum() === baseWorld.checksum()`) while any runtime alliance change immediately affects checksums.
   - `WorldSnapshot`: add optional `campaignMode?: boolean`, `activeFactions?: readonly FactionId[]`, `startPlaces?: Readonly<Partial<Record<FactionId, keyof typeof PLACES>>>`, `allyMask?: Record<FactionId, number>`, `allowFaithVictory?: boolean`, and `faithCompletedFired?: Record<FactionId, boolean>` and round-trip them in `toSnapshot()` / `fromSnapshot()`.

3. **Future-Proof Symmetric Diplomacy API on `World` (`allyMask`)** *(also directly reusable later by MP `Târg / Piață` trades & dynamic lockstep alliances — see `docs/plan-new-features-december.md` §8)*:
   - State field: `readonly allyMask: Record<FactionId, number> = perFaction(() => 0)` using `fogFactionBit(faction)` from `src/sim/fog.ts`. Populated in `constructor` from `options.allies` via `setAllied(a, b, true)`.
   - Public deterministic methods:
     - `areAllies(a: FactionId, b: FactionId): boolean` → returns `a === b || (this.allyMask[a] & fogFactionBit(b)) !== 0`.
     - `areHostile(a: FactionId, b: FactionId): boolean` → returns `!this.areAllies(a, b)`.
     - `setAllied(a: FactionId, b: FactionId, allied: boolean): void` → sets or clears symmetric bits on both `a` and `b` (`if (a === b) return`); when `allied === true`, cancels any active `attack` or `convert` unit orders between `a` and `b` (reverting to `{ type: 'idle' }`) so future MP mid-match treaties stop ongoing friendly fire cleanly.
   - **Hostility guards migrated from `!== / ===` to `this.areHostile(...)` in `src/sim/world.ts`:**
     - `describeTarget` (`'attack'` vs friendly), `apply` (`'attack'`, `'convert'`), `pickRivalTarget` (sabotage research target selection for `dosar`/`para`/`pana_curent`), `applyAbility` (`'palinca'` enemy drinking, `'plaja'` enemy tourists, `'taunt'` enemy aggro), `nearestEnemy`, `nearestEnemyUnit`, `stepConvert` (and post-conversion target cleanup using `areAllies` alongside `===`), `stepAttack`, `hasEnemySmecherNearby`, `strike` (`tun` artillery splash on units & buildings), `stepBuilding` (tower/court/church/monument defensive arrow fire), and `stepChurch` (Brâncoveanu acatist Faith skimming).
     - Explicit boundaries (kept owner-only in `#4b-2`): `stepScandal` stays a chaotic neighborhood spectacle, and `gateOwner` stays owner-only (allied gate passage & shared vision remain cleanly scoped to future MP Diplomacy).
   - **`src/ai/skirmish.ts`:**
     - Add optional `readonly firstAttackTick?: number;` to `AiOptions` and `AiSnapshot` (defaulting to difficulty tuning) so Campaign missions (e.g. M4 blitz) can speed up rival AI readiness cleanly.
     - Update intruder check in `command()`, `pickFaithTarget()`, `pickTarget()`, and `useAbility()` enemy scans to use `world.areHostile(this.faction, other)`.
     - `SkirmishAi` waves target only hostile courts/churches (in M4, M6, M7, coalition AIs coordinate against the player instead of eliminating one another).

4. **Deterministic Scenario Helpers on `World` (never using `Math.random()`):**
   - `setFactionEra(faction: FactionId, era: number): void` — clamps `era` to `[0, LAST_ERA]`, updates `this.era[faction]`, marks fog dirty.
   - `setFactionStock(faction: FactionId, stock: Partial<Stock>): void` — merges defined integer resource amounts into `this.stock[faction]`.
   - `placeCampaignBuilding(kind: BuildingKind, faction: FactionId, nearTx: number, nearTy: number, done = true, maxRadius = 24): Building | null`
     - Searches deterministically with `nearestTile(this.map, nearTx, nearTy, predicate, maxRadius)` ignoring player `fogState === 0` (by passing `undefined` as `faction` to `this.canPlace(kind, x, y)` while explicitly enforcing `!isMonumentKind(kind) || this.canBuild(faction, kind)`).
     - Prefers spots with a 1-tile free margin around the footprint (`buildingAt === undefined`) so units don't wall themselves in, falling back to any valid `canPlace(kind, x, y)` spot within `maxRadius`.
     - Places via `this.placeBuilding(kind, faction, tx, ty, done)` and calls `this.ensureFog()`. (Crucial for M1 prebuilt `livada`, M3/M6/M7 AI camps, etc.)
   - `spawnCampaignWave(faction: FactionId, composition: ReadonlyArray<{ readonly kind: UnitKind; readonly count: number }>, originTx: number, originTy: number, targetTx: number, targetTy: number, attackCourtOf?: FactionId): Unit[]`
     - Spawns each unit on passable tiles around `(originTx, originTy)` using `nearestPassable(this.map, originTx, originTy, taken)` avoiding already-occupied tiles.
     - Sets `unit.expires = 0` so campaign attack waves stay on the map until defeated (unlike timed Haraci raids).
     - Issues `orderAttackMove([unit], destX, destY)` toward `attackCourtOf`'s living `curte` (or fallback `(targetTx, targetTy)`) instead of locking a single court ID — this lets `berbec` rams and escorts engage defenders AND breach blocking `zid`/`poarta`/`turn` tiles cleanly along blocked approaches without altering global `World.stepAttack` skirmish/MP behavior.
     - Calls `this.ensureFog()` and returns the spawned `Unit[]` in creation order.
   - `demandHaraci(faction: FactionId, extraAmount = 0): boolean` — if `!FACTIONS[faction].paysHaraci` or `this.haraci[faction].due > 0` or `!this.courtOf(faction)`, returns `false`; otherwise triggers an immediate Porte demand (`amount = HARACI_BASE + HARACI_STEP * asked + extraAmount`, `asked++`, `due = HARACI_DEADLINE + (clopot_alarma ? 150 : 0)`) and pushes `{ type: 'haraci', faction, amount }`.
   - `setCampaignOutcome(winner: FactionId, reason: 'conquest' | 'faith' | 'campaign' = 'campaign'): void` — sets `this.winner = winner`, `this.winReason = reason`, and pushes `{ type: 'won', faction: winner, reason }`.

---

### 3.2 Data Schema (`src/data/campaign.ts`)

```ts
export type CampaignMissionId =
  | 'm1_dobrogea'
  | 'm2_moldova'
  | 'm3_ardeal'
  | 'm4_oltenia'
  | 'm5_tara'
  | 'm6_unirea'
  | 'm7_prezent';

export type CampaignOriginAnchor =
  | { readonly kind: 'courtOffset'; readonly faction: FactionId; readonly dx: number; readonly dy: number }
  | { readonly kind: 'place'; readonly place: keyof typeof PLACES; readonly dx?: number; readonly dy?: number };

export interface PrebuiltBuildingDef {
  readonly kind: BuildingKind;
  /** Offset from the owning faction's court (tx, ty). */
  readonly dx: number;
  readonly dy: number;
  readonly done?: boolean;
}

export interface StartUnitDef {
  readonly kind: UnitKind;
  readonly count: number;
  readonly role?: 'auras';
  readonly hpOverride?: number;
  readonly dx?: number;
  readonly dy?: number;
}

export interface CampaignRivalDef {
  readonly faction: FactionId;
  readonly era: number;
  readonly attacks: boolean;
  /** If true on 'usor', rival still stays defensive only; on 'normal'/'greu', attacks per schedule. */
  readonly attacksOnlyAboveEasy?: boolean;
  /** Optional override for SkirmishAi.firstAttackTick in this mission. */
  readonly firstAttackTick?: number;
  readonly stock?: Partial<Stock>;
  readonly prebuilt?: readonly PrebuiltBuildingDef[];
  readonly startUnits?: readonly StartUnitDef[];
}

export interface CampaignWaveDef {
  readonly id: string;
  /** Nominal tick on 'normal' difficulty. */
  readonly atTick: number;
  readonly faction: FactionId;
  readonly origin: CampaignOriginAnchor;
  /** Preferred target coordinate fallback if target court is destroyed; usually attacks player's court. */
  readonly attackPlayerCourt?: boolean;
  readonly units: readonly { readonly kind: UnitKind; readonly count: number }[];
  readonly alertTitle: string;
  readonly alertJoke: string;
}

export type BeatTrigger =
  | { readonly type: 'tick'; readonly tick: number }
  | { readonly type: 'waveSpawned'; readonly waveId: string }
  | { readonly type: 'objectiveDone'; readonly objectiveId: string };

export interface CampaignBeatDef {
  readonly id: string;
  readonly trigger: BeatTrigger;
  readonly speakerFaction: FactionId;
  readonly title: string;
  readonly joke: string;
}

export type ObjectivePredicate =
  | { readonly type: 'buildCount'; readonly kinds: readonly BuildingKind[]; readonly count: number }
  | { readonly type: 'unitCount'; readonly kind: UnitKind | 'fighter'; readonly count: number }
  | { readonly type: 'advanceEra'; readonly minEra: number }
  | { readonly type: 'repelWaves'; readonly waveIds: readonly string[] }
  | { readonly type: 'surviveTicks'; readonly ticks: number; readonly requireWaves?: readonly string[] }
  | { readonly type: 'destroyCourts'; readonly factions: readonly FactionId[] }
  | { readonly type: 'castVedenie' }
  | { readonly type: 'researchTech'; readonly techId: TechId }
  | { readonly type: 'faithOrConquest'; readonly rivalFactions: readonly FactionId[] }
  | { readonly type: 'unitAlive'; readonly role: 'auras' }
  | { readonly type: 'abilityEnemies'; readonly ability: 'plaja' | 'palinca'; readonly minTotal: number }
  | { readonly type: 'winUnderTicks'; readonly maxTicks: number }
  | { readonly type: 'noHaraciPaid' }
  | { readonly type: 'simultaneousUnits'; readonly requirements: readonly { readonly kind: UnitKind; readonly count: number }[] };

export interface CampaignObjectiveDef {
  readonly id: string;
  readonly label: string;
  readonly check: ObjectivePredicate;
}

export interface CampaignMissionDef {
  readonly id: CampaignMissionId;
  readonly number: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly title: string;
  readonly subtitle: string;
  readonly player: FactionId;
  readonly era: number;
  readonly eraLabel: string;
  readonly mapScale: 1 | 1.5;
  readonly seed: number;
  readonly activeFactions: readonly FactionId[];
  readonly startPlaces?: Readonly<Partial<Record<FactionId, keyof typeof PLACES>>>;
  /** Symmetric allied faction pairs (e.g. M4, M6, M7 coalitions). */
  readonly allies?: readonly (readonly [FactionId, FactionId])[];
  readonly haraci: boolean;
  readonly allowFaithVictory: boolean;
  readonly earlyHaraciTick?: number;
  readonly stock: Partial<Stock>;
  readonly prebuilt: readonly PrebuiltBuildingDef[];
  readonly startUnits: readonly StartUnitDef[];
  readonly extraPeasants?: number;
  readonly researched?: readonly TechId[];
  readonly rivals: readonly CampaignRivalDef[];
  readonly waves: readonly CampaignWaveDef[];
  readonly beats: readonly CampaignBeatDef[];
  readonly briefing: string;
  readonly primaryObjectives: readonly CampaignObjectiveDef[];
  readonly bonusObjective: CampaignObjectiveDef;
  readonly winPunchline: string;
  readonly losePunchline: string;
  readonly faithLosePunchline?: string;
}
```

#### Difficulty Scaling Rule (`CampaignDifficultyScaling`)
Selected `#menu-difficulty` (`usor` | `normal` | `greu`) scales both rival `SkirmishAi` difficulty and scripted `CampaignWaveDef` pressure deterministically:
- **`usor`:** wave spawn times `+15%` later (`Math.round(atTick * 1.15)`), non-hero/non-siege unit stack counts reduced by `1` (minimum `1`), rivals with `attacksOnlyAboveEasy` stay defensive (`attacks: false`).
- **`normal`:** baseline (`1.0×` timing and exact unit counts).
- **`greu`:** wave spawn times `10%` earlier (`Math.round(atTick * 0.9)`), primary infantry/cavalry stack counts increased by `+1` per stack (`count + 1`).

---

### 3.3 Deterministic Scenario Runner (`src/sim/campaign.ts`)

1. **`CampaignState` & `CampaignSnapshot`:**
   ```ts
   export interface CampaignSnapshot {
     readonly version: 1;
     readonly missionId: CampaignMissionId;
     readonly difficulty: Difficulty;
     readonly outcome: 'playing' | 'won' | 'lost';
     readonly spawnedWaves: readonly string[];
     readonly waveUnitIds: Readonly<Record<string, readonly number[]>>;
     readonly firedBeats: readonly string[];
     readonly announcedObjectives: readonly string[];
     readonly trackedUnitIds: Readonly<Partial<Record<'auras', number>>>;
     readonly bonusLatched: boolean;
     readonly beachSentTotal: number;
     readonly palincaEnemiesCaught: number;
     readonly haraciPaidCount: number;
     readonly vedenieCastCount: number;
     readonly faithCompleted: boolean;
     readonly earlyHaraciTriggered: boolean;
   }
   ```
   - Why explicit counters in `CampaignSnapshot`? Because restoring a mid-mission save MUST remember past `plaja` tourists, cumulative `palinca` enemy drunks, `vedenie` casts, `haraciPaidCount`, which wave IDs belong to still-living raiders (`waveUnitIds`), and whether an achievement like M7's `4 Bemveu & 2 Șmecheri` already latched!
   - `CampaignRunner` exports `campaignChecksum(): number` (`fnv1a` over outcome, tick counters, wave/beat lengths, tracked IDs, `bonusLatched`), included when formatting/verifying deterministic campaign state in tests.

2. **`CampaignRunner` Lifecycle:**
   - **`setup(world: World): void`** (runs once at tick `0` on fresh mission start):
     1. Apply player starting `era`, `researched`, and `stock`, plus any `extraPeasants` spawned beside player `curte` via `nearestPassable`.
     2. Place player `prebuilt` buildings deterministically via `world.placeCampaignBuilding(p.kind, player, court.tx + p.dx, court.ty + p.dy, p.done ?? true)`.
     3. Spawn player `startUnits` via `nearestPassable` near player `curte`; apply `hpOverride` if set and record `trackedUnitIds[u.role]` when `role` is specified (e.g. `'auras'`).
     4. For each rival in `mission.rivals`: set rival `era` and `stock`, place rival `prebuilt` buildings around rival `curte`, spawn rival `startUnits`.
   - **`afterStep(world: World, events: readonly SimEvent[]): CampaignEvent[]`** (runs deterministically after every `world.step()`):
     1. Process incoming `events`:
        - `'vedenie'` by `player` → `vedenieCastCount++`.
        - `'haraciPaid'` by `player` → `haraciPaidCount++`.
        - `'faithCompleted'`:
          - if `event.faction === player` → `faithCompleted = true` (satisfies M5's Faith branch once `Vedenie` + `dosar` are also complete).
          - if `event.faction !== player` → **immediate Mission Defeat** (`outcome = 'lost'`, calls `world.setCampaignOutcome(event.faction, 'faith')` and emits `{ type: 'missionEnded', won: false, punchline: mission.faithLosePunchline ?? mission.losePunchline }`) *(Design call — mirrors standard Skirmish Faith Defeat)*.
        - `'ability'` by `player`:
          - if `event.ability === 'plaja'` → `beachSentTotal += event.count`.
          - if `event.ability === 'palinca'` → `palincaEnemiesCaught += event.enemiesAffected ?? 0`.
        - `'eliminated'` for `player` → transition `outcome = 'lost'`, emit `{ type: 'missionEnded', won: false, ... }`, stop processing.
     2. If `mission.earlyHaraciTick !== undefined` and `!earlyHaraciTriggered` and `world.tick >= mission.earlyHaraciTick`:
        - Call `world.demandHaraci(mission.player)` and mark `earlyHaraciTriggered = true`.
     3. Check scheduled `waves`:
        - For each wave with scaled `spawnTick <= world.tick` not in `spawnedWaves`:
          - Resolve `origin` coordinates on `world.map` (clamped inside map bounds).
          - Find nearest passable spawn tile to `origin` (verifying `nearestPassable` inside the passable region — `findPath` automatically walks raiders right up to any blocking player `zid`/`poarta` or river crossing!).
          - Call `world.spawnCampaignWave(...)`, record spawned unit IDs in `waveUnitIds[wave.id]`, add `wave.id` to `spawnedWaves`, and emit `{ type: 'wave', waveId: wave.id, faction: wave.faction, title: wave.alertTitle, joke: wave.alertJoke }`.
        - **Wall-breach rally:** Every `30` ticks while the player's `curte` stands, any living unit listed in `waveUnitIds` whose `order.type === 'idle'` (e.g., after smashing a single `zid`/`poarta` tile) receives a deterministic `world.issue({ type: 'attackMove', faction: u.faction, unitIds: [u.id], tx: court.tx, ty: court.ty })` grouped per faction, ensuring M3 siege waves pour smoothly through breaches.
     4. Update objective states (`evalObjectives(world)`):
        - Check each primary objective; newly completed objectives (not yet in `announcedObjectives`) push `{ type: 'objectiveDone', objectiveId, label }` and add to `announcedObjectives`.
        - Check `bonusObjective`:
          - For latched bonuses (`abilityEnemies`, `unitCount`, `simultaneousUnits`, `castVedenie`, `researchTech`, or Monument `monument_2`), once satisfied, set `bonusLatched = true` and emit `{ type: 'bonusDone', label }` once.
          - Dynamic end-state bonuses (`unitAlive` for Auraș, `winUnderTicks`, `noHaraciPaid`) are evaluated at the moment of Victory (`bonusAchieved = isBonusCurrentlyMet(world)`).
     5. Fire matching `beats`:
        - Tick triggers (`world.tick >= trigger.tick`), wave triggers (`spawnedWaves.includes(trigger.waveId)`), objective triggers (`announcedObjectives.includes(trigger.objectiveId)`) — each at most once (`firedBeats`). Emit `{ type: 'beat', beatId, faction, title, joke }`.
     6. Resolve Victory:
        - Check if `outcome === 'playing'`:
          - If `!world.courtOf(mission.player)` → `outcome = 'lost'`, emit `missionEnded (won: false)`.
          - Else if **all `primaryObjectives` are currently satisfied**:
            - `const finalBonus = evaluateBonusAtWin(world);` (`bonusLatched || check(mission.bonusObjective.check)`).
            - `outcome = 'won'`.
            - `const winReason = mission.allowFaithVictory && faithCompleted ? 'faith' : 'campaign';`
            - Call `world.setCampaignOutcome(mission.player, winReason)`.
            - Emit `{ type: 'missionEnded', missionId: mission.id, won: true, bonusAchieved: finalBonus, punchline: mission.winPunchline }`.
   - **Follow-up `SimEvent` safety (in `GameSession.ts`):** After calling `this.campaign.afterStep(this.world, tickEvents)`, `GameSession` drains any newly emitted `SimEvent`s (`const extraEvents = this.world.drainEvents()`) and handles them immediately (so `{ type: 'won' }` and early `'haraci'` reach the HUD/sound engine on that exact tick!).
   - **`getStatus(world: World): CampaignHudStatus`:** Returns formatted Primary checklist items (`label`, `done`, `progressText` e.g. `1/2`, `2/4 min`, `1/3 valuri`), Bonus row (`label`, `done`, `failed` e.g. if Auraș died or Haraci was paid!), and active sub-status (next wave ETA / Vedenie countdown).

---

## 4. Complete 7-Mission Roster (`src/data/campaign.ts`)

Every mission uses Romania's authentic `PLACES` (`src/data/romania.ts`) and tested `World` seeds (`1600 + mission.number`). **Ottoman `Haraci` is disabled (`haraci: false`) in M1–M4 and M6–M7** (M1–M3 have hand-crafted escalating Ottoman assault waves; M4 is a fast-paced blitz; M6/M7 are past `HARACI_LAST_ERA = 1`) and **enabled (`haraci: true`) only in M5** where it directly drives the *„Zero șpagă la Stambul”* bonus star. Multi-rival missions (**M4, M6, M7**) use **true symmetric Coalition Alliances** (`allies` via `World.allyMask`), so allied enemies coordinate against the player without attacking or stealing kills from one another.

| # | ID & Title | Principality & Theater | Era | Prebuilt & Starter Force | Rivals, Alliances & Haraci | Primary Objectives (`✓`) | Bonus Star (`★`) |
|---|---|---|---|---|---|---|---|
| **1** | `m1_dobrogea` **Hai la mare** | **Dobrogea** (Constanța) `144×104` (`scale: 1`) | Ep. 0 *(Tutorial)* | **Buildings:** `Curte`, `Livadă`<br>**Units:** 4 Țărani<br>**Stock:** `180 lemn, 100 prune` | **Haraci:** `false`<br>**Otomani** only *(2 waves: `t=900` 3 `ostas`+1 `arcas`, `t=1800` 4 `ostas`+2 `arcas` from Danube ford/south Dobrogea)* | • Construiește **Cherhana** (`1`)<br>• Construiește **Poligon** (`1`)<br>• Construiește **Pod** (`1`)<br>• Pregătește **6 luptători** activi<br>• Respinge **2 valuri otomane** | **Bilet la șezlong:** Folosește *„Hai la mare”* (`plaja`) și trimite cel puțin **1 dușman** la plajă |
| **2** | `m2_moldova` **Fără metal, wăi!** | **Moldova** (Iași) `144×104` (`scale: 1`) | Ep. 0 → Ep. 1 | **Buildings:** `Curte`, `Livadă`, `Tabără`<br>**Units:** 4 Țărani, 2 Răzeși (`ostas`), **Stegarul Auraș** (`stegar`, `85 HP`)<br>**Stock:** `160 lemn, 110 prune` | **Haraci:** `false`<br>**Otomani** *(3 escalating waves: `t=750` janissaries, `t=1600` janissaries + `Sipahiu` (`calaras`), `t=2500` janissaries + `Sipahiu` + `Bombardă` (`tun`))* | • Treci în **Epoca Cetăților (Ep. 1)**<br>• Ridică **Bojdeuca lui Creangă** (`monument_1`)<br>• Respinge **toate 3 valurile** Poartei | **Auraș nemuritor:** Termină misiunea cu **Stegarul Auraș în viață** |
| **3** | `m3_ardeal` **Încet, dar trainic** | **Ardeal** (Alba Iulia) `144×104` (`scale: 1`) | Ep. 1 *(Fortress Defense)* | **Buildings:** `Curte`, `Livadă`, `Cazan`, `Tabără`<br>**Units:** 5 Țărani, 3 Plăieși (`ostas`)<br>**Stock:** `240 lemn, 130 prune, 3 pălinci` | **Haraci:** `false`<br>**Otomani** *(3 siege waves: `t=800` 4 `ostas`+2 `arcas`, `t=1550` 4 `ostas`+2 `calaras`+1 `berbec`, `t=2250` 5 `ostas`+2 `arcas`+2 `berbec`)* | • Ridică **2 Turnuri de veghe**<br>• Sfințește **Biserica fortificată** (`biserica`)<br>• Înalță **6 dale de Zid / Poartă**<br>• Rezistă **4 minute** (`2400` tics) și respinge cele 3 valuri | **Cinsteală ardelenească:** Prinde **4+ dușmani** la pahar cu *„Stai să bem o pălincă”* (`enemiesAffected`) |
| **4** | `m4_oltenia` **Cu toată lumea!** | **Oltenia** (Craiova) `216×156` (`scale: 1.5`) | Ep. 1 *(Fog & Cavalry Blitz)* | **Buildings:** `Curte`, `Livadă`, `Tabără`, `Poligon`, `Grajd`<br>**Units:** 5 Țărani, 1 Iscoadă, 2 Panduri (`ostas`), 2 Haiduci călare (`calaras`)<br>**Stock:** `180 lemn, 150 prune` | **Haraci:** `false` · **Allies:** `[['tara', 'dobrogea']]`<br>**Țara** (`firstAttackTick: 1800`, defensive on Easy) + **Dobrogea** (`firstAttackTick: 1500`) + 1 vanguard wave `m4_dobrogea_raid` (`t=900`: `2 calaras + 2 arcas`) | • Cercetează prin ceața de război și **dărâmă Curțile** din **Țara Românească** și **Dobrogea** | **Iureș fulger:** Câștigă sub **6 minute** (`<= 3600` ticks) — *„Nu stăm patru ore pe câmp!”* |
| **5** | `m5_tara` **Lasă că se rezolvă** | **Țara Românească** (Târgoviște) `216×156` (`scale: 1.5`) | Ep. 1 → Ep. 2 *(Faith / Espionage / Bureaucracy)* | **Buildings:** `Curte`, `Livadă`, `Biserică`, `Tabără`<br>**Units:** 5 Țărani, 1 Preot, 2 Dorobanți (`ostas`)<br>**Stock:** `190 lemn, 160 prune, 90 Credință 🙏` | **Haraci:** `true` (`earlyHaraciTick: 450`)<br>**Moldova** (`firstAttackTick: 2400`, Ep. 1, `attacks: true`, with `Livadă`, `Tabără`, `Biserică`) | • Aruncă **Vedenie** din Biserică<br>• Treci în Ep. 2 și cercetează **Dosar cu șină** (`dosar`)<br>• Câștigă prin **Credință (500 🙏 + 60s)** **SAU** dărâmă Curtea Moldovei | **Zero șpagă la Stambul:** Câștigă **fără să plătești niciun Haraci** |
| **6** | `m6_unirea` **Marea Unire (1918)** | **Ardeal** (Alba Iulia) `216×156` (`scale: 1.5`) | Ep. 2 *(Great War & Artillery)* | **Buildings:** `Curte`, `Livadă`, `Tabără`, `Poligon`, `Grajd`, `Atelier de asediu`, `Biserică`<br>**Units:** 6 Țărani, 3 Carabinieri (`arcas`), 2 Husari (`calaras`), 1 Tun (`tun`)<br>**Stock:** `240 lemn, 200 prune, 40 🙏` | **Haraci:** `false` · **Allies:** `moldova–tara–oltenia` (`firstAttackTick: 2200`)<br>+ 2 vanguard waves (`t=950` `m6_tara_vanguard`: `2 arcas + 2 ostas`; `t=1850` `m6_moldova_oltenia`: `2 calaras + 2 arcas + 1 tun`) | • Învige întreaga coaliție și dărâmă **Curțile** din Moldova, Țara Românească și Oltenia | **Clopote la Alba Iulia:** Ridică **Catedrala Încoronării** (`monument_2`) înainte de victorie |
| **7** | `m7_prezent` **Fonduri & Scandal (2024)** | **Țara Românească** (București · `startPlaces: { tara: 'bucuresti' }`) `216×156` (`scale: 1.5`) | Ep. 4 *(Modern Satire Finale)* | **Buildings:** `Curte`, `Livadă`, `Service Auto` (`grajd`), `Asediu`, `Bloc`<br>**Units:** 6 Țărani, 2 Bemveu de Bulgaria (`calaras`), 1 Buldozer (`berbec`)<br>**Stock:** `280 lemn, 240 prune, 2 pălinci` | **Haraci:** `false` · **Allies:** `ardeal–moldova–dobrogea` (`firstAttackTick: 2200`)<br>+ 1 vanguard convoy (`t=1050` `m7_coalition_convoy`: `2 calaras + 1 berbec + 1 smecher`) | • Deschide **Mall-ul** (`mall`)<br>• Inaugurează **Pasajul Basarab** (`monument_4`)<br>• Dărâmă toate **3 Curțile** rivale | **Brigada de București:** Ai simultan în viață **4× Bemveu de Bulgaria** și **2× Băieți de băieți** *(se blochează permanent odată atins)* |

### 4.2 Satirical Lore, Historical Figures & Myths Script (`briefing`, `beats`, `winPunchline`, `losePunchline`)

Every mission delivers **3–4 timed/triggered `#chronicle` beats** (`tone: 'campaign'`) plus thematic wave warnings and punchlines packed with Romanian history, personalities, literature, and folklore:

1. **M1 · „Hai la mare” (Dobrogea — Ovidiu, Mircea cel Bătrân, Păcală & Sirenele Pontului Euxin):**
   - *Briefing:* Poetul **Ovidiu** tot scrie poezii triste la Tomis, **Mircea cel Bătrân** păzește vadurile Dunării de ieniceri, iar **Păcală** a jurat că nu pune mâna pe sabie până nu mănâncă un chefal proaspăt.
   - *Chronicle Beats:*
     - Intro: **Ovidiu pe șezlong:** *„De două mii de ani aștept scrisoare de la Roma; până vine poșta, ridică Cherhanaua și un Poligon!”*
     - Objective (`pod` gata): **Inginerie dunăreană:** *„Spunea Mircea cel Bătrân la Rovine: pod să fie, că restul e bălăceală strategică!”*
     - Wave 1 & 2 alerts: **Solul Poartei la vad:** *„Pașa a auzit că aveți șezlonguri fără autorizație — trimite ienicerii după taxă de stațiune!”* / *„Sirenele din Eforie cântă fals, așa că vin și arcașii otomani să facă liniște!”*
   - *Win / Lose:* *„Tomisul e salvat! Ovidiu și-a luat abonament la beach-bar, iar ienicerii au rămas datori cu șezlongul.”* / *„Ne-au luat și umbrelele, și cherhanaua. Până și Păcală a fugit cu barca la Bulgari!”*

2. **M2 · „Fără metal, wăi!” (Moldova — Ștefan cel Mare, Muma lui Ștefan, Ion Creangă, Harap-Alb & Stegarul Auraș):**
   - *Briefing:* La Suceava și Iași bat tobele Poartei. **Ștefan cel Mare** a spus să nu deschideți porțile oricui (*„Așa zicea și Mama!”*), **Daniil Sihastrul** vă roagă să intrați măcar în Epoca Cetăților, iar **Ion Creangă** cere să-i terminați **Bojdeuca** înainte să fugă băieții la cireșe.
   - *Chronicle Beats:*
     - Intro: **Sfatul de la Vaslui:** *„Ștefan a zis scurt: cine n-are sabie, pune mâna pe ciomag; cine are steag, să nu-l scape pe Auraș!”*
     - Wave 1 (`t=750`): **Straja Prutului:** *„Vin ienicerii! Muma lui Ștefan cel Mare încuie ușa: «Du-te la oaste, nu veni acasă după cireșe!»”*
     - Wave 2 (`t=1600`): **Spânul cu Sipahii:** *„Auzi tropot prin codru, wăi! Nici Harap-Alb n-o avut atâta cavalerie pe cap!”*
     - Wave 3 (`t=2500`, la apariția `Bombardei`): **Stegarul Auraș:** *„Ștefan! Ăștia au METAL! Au adus tunul și nici măcar n-avem cască de protecție!”*
   - *Win / Lose:* *„Așa, wăi! Bojdeuca e plină de cireșe, Balaurul s-a ascuns în codru, iar Pașa scrie recenzii proaste despre Moldova.”* / *„S-a dus Cetatea, s-au dus și cireșele. Nică o să ne spună la toate poveștile că n-am știut să ținem scutul!”*

3. **M3 · „Încet, dar trainic” (Ardeal — Iancu de Hunedoara, Matei Corvin, Meșterul Manole, Badea Cârțan & Dracula):**
   - *Briefing:* Turcii bat în Munții Apuseni, dar în Ardeal nimeni nu se grăbește fără fundație adâncă. **Meșterul Manole** a promis că nu zidește pe nimeni în turn (că tot durează cu +30%), **Matei Corvin** a scăpat inelul în cazanul cu pălincă, iar turiștii întreabă unde stă **Dracula**.
   - *Chronicle Beats:*
     - Intro: **Sfat Domol la Alba:** *„No, ascultă la Badea Cârțan: cine se grăbește ajunge obosit la bătălie. Pune două turnuri și-o biserică!”*
     - Objective (`zid` gata / Turn): **Meșterul Manole:** *„Zidul stă drept ca lumânarea! N-am zidit pe Ana, am pus numai bolțari sfințiți.”*
     - Wave 2 / Siege: **Corbul lui Corvin:** *„Vin berbecii! Pregătiți pălinca — legenda lui Dracula e pentru broșuri, pălinca de prune îi adoarme pe loc!”*
   - *Win / Lose:* *„No, vezi? Ielele au dansat pe metereze, otomanii au adormit lângă cazan, iar Ardealul a rămas tot drept!”* / *„Or dărâmat zidul înainte să se răcească pălinca. Nici Badea Cârțan n-o văzut așa rușine până la Roma!”*

4. **M4 · „Cu toată lumea!” (Oltenia — Tudor Vladimirescu, Mihai Viteazul, Iancu Jianu, Făt-Frumos & Nea Mărin):**
   - *Briefing:* **Tudor Vladimirescu** ridică Pandurii, **Iancu Jianu** pregătește caii, iar **Mihai Viteazul** a zis să nu așteptați până mâine dacă puteți uni trei provincii azi. Țara Românească și Dobrogea s-au vorbit între ele să vă țină piept — *Oltenii cu toată lumea!*
   - *Chronicle Beats:*
     - Intro: **Jurământ la Padeș:** *„Vere, calul lui Făt-Frumos mănâncă jăratic, al nostru mănâncă praz! Caută-i prin ceață și dă năvală!”*
     - `t=600` (Iscoada / Fog): **Nea Mărin:** *„Păi ce facem, mă, ne uităm la ceață? Trimite iscoada peste Olt, că Sfarmă-Piatră așteaptă ordin!”*
     - `waveSpawned` (`m4_dobrogea_raid` at `t=900`): **Mihai Viteazul la șa:** *„Când intră călărașii din Oltenia, și Dobrogea își strânge prosoapele de pe plajă!”*
   - *Win / Lose:* *„Oltenia a rezolvat tot înainte de cina mare! Nici Mihai Viteazul n-o făcut treaba așa din scurt!”* / *„Ne-au prins între două curți și-am rămas fără cai. Să vezi ce ne zice Nea Mărin acasă!”*

5. **M5 · „Lasă că se rezolvă” (Țara Românească — Brâncoveanu, Vlad Țepeș, I.L. Caragiale, Baba Dochia & Zamolxis):**
   - *Briefing:* Poarta vrea haraci, Moldova bate din pinteni la Focșani, și toată curtea e plină de **Cațavenci** și **Cetățeni turmentați**. **Vlad Țepeș** ar da țepe, dar **Trahanache** propune metoda modernă: *Vedenie* de la Zamolxis și un *Dosar cu șină* trimis la Iași!
   - *Chronicle Beats:*
     - Intro: **Salonul lui Caragiale:** *„Curat constituțional! Scoate Preotul la rugăciune și întreabă-l pe Cetățeanul turmentat cu cine votăm azi!”*
     - `t=450` (Haraci prompt): **Solul de la Stambul:** *„Sultanul cere haraci! Țepeș șoptește din umbră: «Trimite-le un dosar cu șină, să le pierdem urma!»”*
     - Objective (`dosar` / `vedenie`): **Vedenia Babei Dochia:** *„S-o ridicat ceața ca cojoacele Babei Dochia! Acu’ vedem și unde ascund moldovenii prunele!”*
   - *Win / Lose:* *„Domnește pacea și birocrația! Cațavencu ține discursuri în gol, iar Sultanul încă mai caută ștampila pe dosar.”* / *„Au trecut și cu armata, și cu acatistele peste noi — vorba lui Trahanache: ai puțintică răbdare, da’ nu chiar așa!”* (`faithLosePunchline`: *„Te-a bătut Moldova la acatiste! Clopotele de la Putna au sunat mai tare decât tot salonul lui Caragiale.”*)

6. **M6 · „Marea Unire (1918)” (Ardeal — Regele Ferdinand, Regina Maria, Ecaterina Teodoroiu, Eremia Grigorescu, Avram Iancu & Greuceanu):**
   - *Briefing:* Anul **1918**: **Iuliu Maniu** și **Vasile Goldiș** strâng oastea la Alba Iulia, **Regina Maria** împarte curaj spitalelor, iar în față stau trei armate neînțelese. **Generalul Grigorescu** a dat ordinul: *„Pe aici nu se trece!”*, iar **Greuceanu** a lustruit tunurile.
   - *Chronicle Beats:*
     - Intro: **Proclamația de la Alba Iulia:** *„Crăișorul Munților Avram Iancu privește din Apuseni: astăzi adunăm toate provinciile sub un singur steag!”*
     - `waveSpawned` (`m6_tara_vanguard` at `t=950`): **Ecaterina Teodoroiu:** *„Înainte, băieți, sunteți cu mine! Tunurile noastre bat până dincolo de Carpați!”*
     - Monument Bonus (`monument_2`): **Regele Ferdinand & Regina Maria:** *„Bate clopotul la Catedrala Încoronării! Nici balaurul cu șapte capete nu ne mai desparte!”*
   - *Win / Lose:* *„1 Decembrie pe toată harta! De la Oradea la Constanța se cântă Hora Unirii — și nimeni nu mai cere pașaport la Turnu Roșu!”* / *„S-au pus toate trei coalițiile pe noi ca la Mărăști fără muniție. Greuceanu mai are de ascuțit tunurile!”*

7. **M7 · „Fonduri & Scandal (2024)” (Țara Românească / București — Dacii liberi, Decebal & Traian în trafic, Burebista, Meșterul Manole UE & Păcală Antreprenor):**
   - *Briefing:* **2024**, capitala e blocată la **Pasajul Basarab**: **Decebal și Traian** stau bară la bară în **Bemveu de Bulgaria**, **Dacii liberi** sapă tuneluri energetice sub Bucegi fără autorizație, iar **Burebista** a interzis pălinca pe motiv de etilotest. Ridică **Mall-ul**, inaugurează pasajul și închide coaliția provincială!
   - *Chronicle Beats:*
     - Intro: **Dacii Liberi pe Centură:** *„Tunelurile din Bucegi au Wi-Fi, dar traficul din București bate orice blestem! Ridică Mall-ul și Pasajul Basarab!”*
     - `t=700`: **Burebista & Etilotestul:** *„Atenție la filtre! Burebista a confiscat butoaiele, așa că baza rămân Bemveu-urile de Bulgaria și Băieții de băieți!”*
     - `waveSpawned` (`m7_coalition_convoy` at `t=1050`): **Păcală & Tândală în Trafic:** *„Vin provincialele cu buldozerele pe banda de autobuz! Strigați Băieții de băieți!”*
     - Objective (`monument_4` gata): **Meșterul Manole pe Fonduri UE:** *„Pasajul Basarab e gata (cu excepția benzii trei)! Decebal claxonează victorios spre Victoriei!”*
   - *Win / Lose:* *„Bucureștiul a rămas singur pe podium: avem Mall, avem Pasaj, Păcală e CEO la PNRR, iar strigoii s-au angajat la Uber!”* / *„Ne-au blocat pe avarii între Mall și Centură! Nici tunelurile dacice n-au mai scos primăria din faliment.”*

> **Dobrogea M1 shore & bridge note (verified against `src/data/romania.ts` + `src/sim/map.ts`):** `PLACES.constanta` (`[28.5, 44.18]`) maps to tile `(120, 87)` on `144×104`. The Black Sea shoreline (`COAST` + `SEA_WEST_LON = 28.55`) lies immediately `2–3` tiles east (`x ≈ 122`), giving `cherhana` immediate valid placement, while the Danube + ford (`[28.03, 44.34]`) lies `~7` tiles west (`x ≈ 113, y ≈ 84`), giving `pod` immediate valid `Water`/`Ford` shore-adjacent tiles within Dobrogea's opening fog radius!

> **Design calls on edge cases:**
> - **M3 (`palinca` enemies caught):** Evaluated cumulatively across casts (`palincaEnemiesCaught >= 4`) rather than demanding all 4 in one cast, so partial catches feel fair while rewarding clumped enemy waves *(Design call)*.
> - **M4 (`tara` vs `oltenia`):** `tara` has `attacksOnlyAboveEasy: true` so Easy players aren't crushed simultaneously from two fronts while Normal/Hard plays true 1v2 Oltenia chaos *(Design call)*.
> - **M5 (`Curte` Ep. 1→2 `dosar`):** Wait — check `TECHS.dosar` in `src/data/buildings.ts:542`: `dosar` requires `era >= 2` (`building: 'curte'`). Advancing `curte` to Era 2 takes wood+plums and unlocks `dosar` directly on the `Curte`. Meanwhile `haraci` only fires up to `HARACI_LAST_ERA = 1`! Because `earlyHaraciTick: 450` triggers at 45s (while Târgoviște is still in Era 1), the player genuinely confronts the Haraci tribute choice (pay or fight raiders) before advancing to Era 2 *(Design call)*.
> - **M7 (`Pasajul Basarab` & conquest order):** Because `campaignMode: true` disables auto-conquest Victory, if a player defeats all 3 rival courts *before* finishing `Mall` or `Pasajul Basarab`, the match stays alive peacefully until both buildings finish! *(Zero soft-lock!)*

---

## 5. Persistence & Progress Store (`src/save.ts`)

### 5.1 Meta-Progression (`unirea.campaign.v1`)
```ts
export const CAMPAIGN_PROGRESS_KEY = 'unirea.campaign.v1';

export interface MissionProgressEntry {
  readonly completed: boolean;
  readonly bonusStar: boolean;
  readonly bestDifficulty?: Difficulty;
}

export interface CampaignProgress {
  readonly version: 1;
  readonly lastPlayedId?: CampaignMissionId;
  readonly missions: Readonly<Partial<Record<CampaignMissionId, MissionProgressEntry>>>;
}
```
- `loadCampaignProgress(): CampaignProgress` — SSR/Storage-safe, validates `version === 1` and mission IDs.
- `recordMissionResult(missionId, difficulty, won, bonusStar): CampaignProgress`:
  - Always updates `lastPlayedId = missionId`.
  - On `won === true`: latches `completed = true`, `bonusStar = prev.bonusStar || bonusStar` (**never downgrades an already-earned `★` star**), and keeps the highest difficulty achieved (`greu > normal > usor`).
- `nextRecommendedMissionId(progress: CampaignProgress): CampaignMissionId`: returns the first mission `1 → 7` where `!entry?.completed`, or `'m1_dobrogea'` (or next after `lastPlayedId`) when all 7 are `✓`.

### 5.2 Mid-Mission Save/Resume (`unirea.save.v1`)
- Extend `SaveGame` in `src/save.ts`:
  ```ts
  readonly campaign?: CampaignSnapshot;
  ```
- In `loadGame()`: if `parsed.campaign` is present, validate `parsed.campaign.version === 1` and `CAMPAIGN_MISSIONS` contains `parsed.campaign.missionId`; otherwise ignore invalid `save` safely. Old skirmish saves lacking `campaign` continue loading untouched.
- `formatSaveSummary(save)`: if `save.campaign` is present, prefix with `Campanie M${m.number} · ${m.title} · ...`.
- In `src/main.ts` Continue button handler: pass `missionId: saved.campaign?.missionId` cleanly alongside `save: saved`, and allow `GameSession` to restore `CampaignRunner.fromSnapshot(save.campaign)`.

---

## 6. UI, Presentation & Session Wiring

### 6.1 Main Menu Campaign Drawer (`index.html`, `src/ui/campaign.ts`, `src/main.ts`, `src/ui/hud.css`)
- Inside `#menu-box`, place `#btn-campaign-open` (*„Campanie (7 misiuni)”*, showing live badge `X/7 ✓ · Y/7 ★`) right alongside `#btn-mp-open`.
- Add `#campaign-panel.hidden` using the exact same panel-toggle convention as `#mp-panel` (`#menu-box.campaign-mode` hides `#menu-factions`, `#menu-continue`, `#menu-intro`, `#menu-mode`, `#menu-map-size`, `#btn-mp-open`, `#btn-campaign-open`, while **keeping `#menu-nickname` and `#menu-difficulty` visible** so difficulty controls work directly!).
- Inside `#campaign-panel`:
  - Header bar: `"Campania României"`, live `X/7 ✓ · Y/7 ★` summary, and primary button `#btn-campaign-continue` (*„Continuă campania (M…)”*).
  - 7-card mission selector grid/list (`button.campaign-card[data-mission="..."]`):
    - Mission number pill (`M1`..`M7`), title, principality color stripe + name, Era badge, `✓` pill (dimmed until won), `★` star pill (gold when earned).
    - Clicking a card highlights it and updates the **Briefing Preview**:
      - Title + principality + era
      - Satirical story briefing
      - Listed Primary `✓` objectives & Bonus `★` objective
      - `#btn-campaign-start` (*„Începe misiunea”*) & `#btn-campaign-back` (*„Înapoi”*).

### 6.2 In-Game Checklist (`#hud-objective`) & Chronicle (`#chronicle`)
- **`src/ui/chronicle.ts`:** Add `'campaign'` to `ChronicleTone`, styled in `hud.css` with parchment-gold accent (`#f2c230`) so scripted story beats and incoming wave alerts look authoritative and never overwrite active Monument/Church banners.
- **`src/ui/hud.ts`:** Add `setObjectiveLines(lines: readonly { readonly text: string; readonly done?: boolean; readonly kind?: 'primary' | 'bonus' | 'meta' }[])`:
  - Updates `#hud-objective` via lightweight dirty-key comparison (`objectiveKey`) — zero redundant DOM churn per frame!
  - In Skirmish/Multiplayer, `setObjective(text)` clears structured mode and sets plain text just as before.
- **`GameSession.ts`:**
  - `objectiveLines()` in Campaign mode returns concise status lines (including active `Vedenie` / `Haraci` / `Credință` countdown when relevant + each Primary `☑ / ☐` row + Bonus `★ / ☆` row + next wave ETA).
  - Keyboard/debug polish: keep `?mission=m1_dobrogea&difficulty=normal` URL launch param in `src/main.ts`.
  - Disable `peaceful` & `mapLarge` checkboxes automatically in Campaign runs (each mission owns its canonical mapScale and rules).

### 6.3 Compact Mission Result Card Overlay (`index.html`, `src/ui/campaign.ts`, `src/ui/hud.ts`)
- Add `#campaign-result.hidden` modal overlay inside `index.html` (glass-strong dialog matching `#net-banner`):
  - Shows status header: `Victorie! ✓` or `Înfrângere!`
  - Mission number & title
  - Objective recap pills: `Obiectiv principal: ✓ / ✗` and `Stea bonus: ★ / ☆` + bonus description
  - Comedic mission `winPunchline` or `losePunchline`
  - Action buttons:
    - `#btn-result-next` (*„Misiunea următoare”*, shown only on Victory for M1–M6)
    - `#btn-result-retry` (*„Reîncearcă”*, relaunches the same mission with current difficulty)
    - `#btn-result-menu` (*„Meniu”*, tears down session & returns to `#menu` with refreshed `#campaign-panel` badges).

---

## 7. Verification Plan

### Unit & Integration Tests (`tests/campaign.test.ts`)
1. **Mission Catalog Invariants:** Every mission `1..7` has unique ID, valid `player`/`activeFactions`/`rivals` (`FactionId`), valid `BuildingKind`/`UnitKind`/`TechId`, non-empty Romanian `title`/`briefing`/`winPunchline`/`losePunchline`, unique wave IDs & beat IDs.
2. **All-7 Boot & Determinism Matrix:** Loop over all 7 `CAMPAIGN_MISSIONS`:
   - Instantiate `World` + `CampaignRunner.setup(world)`, place all prebuilt buildings and starter units cleanly inside passable Romania tiles, verify Auraș (`role: 'auras'`) spawned in M2, verify initial `World.checksum()` + `campaignChecksum()` are identical across two fresh runs.
   - Verify every scripted wave in each mission spawns units on tiles with a valid path to target court (no water-stranded raiders!).
3. **Engine Hook Isolation & Diplomacy (`World` + `SkirmishAi`):**
   - `campaignMode: true` prevents auto-Conquest when only 1 court stands (tested in M1 & M7).
   - `allowFaithVictory: false` prevents Faith countdown outside M5; `allowFaithVictory: true` + `campaignMode: true` emits `faithCompleted` at countdown 0 without premature `World.winner` and does not restart infinitely on the next tick.
   - `areAllies` / `areHostile` / `setAllied` symmetry, `WorldSnapshot.allyMask` round-trip, `World.checksum()` change on alliance change, and legacy snapshot checksum parity (`allyMask` omitted -> all `0`).
   - Allied coalition factions never attack, tower-shoot, `tun`-splash, convert, skim Faith (`brancoveanu`), sabotage (`dosar`/`para`/`pana_curent`), or affect each other with `palinca`/`plaja`/`taunt`; `setAllied(a, b, true)` cancels active attack/convert orders between `a` and `b`.
   - `SkirmishAi` coalition targeting in M4, M6, M7 only targets hostile courts/churches (the player).
4. **All 7 Objective & Bonus Evaluators:**
   - M1: build `cherhana`, `poligon`, `pod`, 6 fighters, defeat waves -> won; `plaja` catch >= 1 -> `★`.
   - M2: Ep. 1 + `monument_1` + 3 waves + Auraș alive -> `✓★`; Auraș killed before win -> `✓☆`.
   - M3: 2 `turn` + `biserica` + 6 `zid`/`poarta` + `2400` ticks & 3 waves -> won; `palinca` catching 4 enemies via `enemiesAffected` -> `★`.
   - M4: destroy `tara` + `dobrogea` courts under `3600` ticks -> `✓★`; over `3600` ticks -> `✓☆`.
   - M5: `vedenie` + `dosar` + `faithCompleted` OR Moldova destroyed -> won; paying early Haraci forfeits `★`, refusing preserves `★`.
   - M6: coalition eliminated -> won; `monument_2` -> `★`.
   - M7: `mall` + `monument_4` + 3 rival courts -> won (even if courts fall *before* `mall`/`monument_4`!); 4 `calaras` & 2 `smecher` alive latches `★`.
5. **Save/Restore & Progress Persistence:**
   - Mid-mission `SaveGame.campaign` round-trip (`World.fromSnapshot` + `CampaignRunner.fromSnapshot`) advances 100 more ticks with identical `world.checksum()` and `campaignChecksum()`.
   - Legacy skirmish `SaveGame` without `campaign` still passes `loadGame()`.
   - `recordMissionResult()` merges `✓`/`★`/`bestDifficulty` without downgrading existing `★` or `greu`.

### Full Gate & Playwright E2E (`tests/e2e/game.spec.ts`)
- Run `npm.cmd run verify` (`typecheck && test && test:perf:sim && build`).
- Add Playwright E2E coverage verifying:
  - `#btn-campaign-open` opens `#campaign-panel`, all 7 mission cards (`M1`..`M7`) appear with unlocked playable state, selecting a mission updates the briefing, and launching M1 starts gameplay cleanly.
  - `?mission=m1_dobrogea` boots directly into Dobrogea with multi-line `#hud-objective` checklist (`☐`), opening `'campaign'` `#chronicle` card visible, Pause/Save works, and fast-ending loss triggers `#campaign-result` overlay cleanly with zero console errors, zero page errors, and zero `/voices/` 4xx responses.
