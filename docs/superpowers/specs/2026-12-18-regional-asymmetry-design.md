# Design Spec: `#4d` Regional Asymmetry, AoE3 Pack Spawning, Voice Quirks & Faction Selector

- **Date:** 2026-12-18
- **Branch:** `feat/regional-asymmetry` (branched from `origin/milestone-1-scaffold` `9bba1c0`)
- **Status:** Approved (2026-12-18)

---

## 1. Intent & Why

Currently, choosing among the 5 Romanian principalities offers flavor text, one signature ability, a unique Church, and modest unit stat tweaks — while every faction trains units 1-at-a-time and gathers at virtually identical villager efficiency.

Inspired by **Age of Empires III**’s bold, balanced asymmetry (e.g., Russia training cheap, lower-HP units in packs of `3+` vs. France training pricier, fast-gathering, tougher *Coureurs*), `#4d` gives each principality a distinct macro economy and combat identity backed by **comedic voice-acted trade-offs** using voice clips already in `public/voices/` — plus an **interactive expandable faction selector** on the main menu so players immediately see each faction’s pack bonuses, quirks, and strategy advice before clicking Start.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Add declarative **pack spawning** (`batchSize` per unit, with era-aware exception for Oltenian Era 4 cars) and **villager gather/carry modifiers** (`gatherRatePercent`, `carryBonus`) in `src/data/factions.ts` & `src/data/military.ts` — directly reusable later by **`#7` Invadatorii** (e.g., Russian infantry packs, Polish heavy Hussars).
- Implement all **5 balanced principality profiles + voice-backed comedic trade-offs**:
  1. **Moldova:** Cheaper, lower-HP pack spawns (`3× Țăran` for `36` Perje, `3× Răzeș`, `2× Arcaș` / `2× Pușcaș`), balanced by **Stubborn Peasants** (*„Și vrei, wăi?”* → *„Și, și vrei, wăi?!”* → unlock *„Hai wăi, atâta mă fuți cu cursorul la cap!”* via `moldova/italia.mp3` fallback).
  2. **Ardeal:** *Coureur*-style elite villagers (`Gospodar`: `22P`, `45 HP`, `+35%` gather rate, `+2` carry bonus), balanced by periodic **Coffee Breaks** (*„Poate mâine după o cafă…”* / *„Mâine ne apucăm…”*).
  3. **Oltenia:** Fast, cheaper **2-unit aggressive packs** (`2× Pandur`, `2× Haiduc călare` in Eras 0–3, `batchSize: 1` for Era 4 cars) + feisty `Oltean` workers, balanced by **Friendly Idle Brawls** (`6+` idle fighters resting `45s` start fighting each other and drop `1` man, or `2` at `12+`).
  4. **Țara Românească:** Slightly lower base `Dorobanț` / `Arcaș` HP & attack + `1/5` depot **Ciubuc** (`+1` resource, `tara/hai-producem.mp3`), balanced by **Intimidation Aura** in combat (*„Bagă sabia-n teacă…”*, slapping nearby enemies with **`-20%` damage for `4s`**).
  5. **Dobrogea:** Cheaper **`2× Marinar`** deckhand pairs alongside `Cherhana` + coastal bonuses, balanced by **Inland Homesickness** (far from water/fords/bridges: `-10%` outgoing attack damage + *„Aici e modul practice, să prinzi regulile”*).
- Replace the immediate-launch faction buttons on the main menu with an **interactive accordion selector**: click any faction to select & drop down its detailed info (`guide`); click the same faction again to collapse the dropdown while keeping it selected; launch via **`#btn-start-solo` (`Începe partida (<Faction>)`)**.
- Prefix in-game training buttons cleanly (`3× Țăran nou`, `2× Pandur nou`), route new `{ type: 'factionQuirk' }` events to speech bubbles + `SoundEngine` voice clips, keep `SkirmishAi` & Campaign `M1–M7` smooth, and maintain full snapshot/checksum parity.

### Non-Goals
- **No fractional population weights (`0.5` / `2.0`):** `1` spawned unit = `1` pop against `unitCap` (`24..72`).
- **No new `Command` types in `World` / `LockstepSink`.**
- **No per-faction mitigation techs** to buy off quirks late-game.

### Anti-Goals
- **No AI villager deadlock:** Moldova’s stubborn refusal auto-clears after `35` ticks (`3.5s`) with cooldown immunity so `SkirmishAi` Moldovan economies never freeze if ignored.
- **No cruel emergencies:** Emergency `garrison`, `tick === 0` game start, and freshly-trained `rally` orders (`applyAct(..., fromRally = true)`) NEVER trigger peasant refusal.
- **No peaceful-mode casualties or mid-combat self-destruct:** Oltenia’s brawl never triggers in `peaceful` matches or when enemies are within `8` tiles or troops are moving/engaged.
- **No unit-cap overflow:** Pack training (`canTrain` / `SkirmishAi`) always checks `used + queued + batch <= unitCap`.
- **No regression to existing `#4a`/`#4c` unit quirks:** Keep existing `Unit.quirkTick` strictly for `stegar` `metal`, `moldova` Era 4 `smoke`, and `tara` Era 4 `avarii`; put `#4d` faction-quirk timers/cooldowns on a dedicated `Unit.factionQuirkTick` field so neither interferes with the other.
- **No save regressions:** Pre-`#4d` `WorldSnapshot` saves restore missing `stubbornLeft`, `intimidatedTicks`, `factionQuirkTick`, `olteniaBrawlTick`, and `queueBatch`/`queuePrune`/`queueLemn` cleanly to safe defaults.

---

## 3. Approaches Considered

| Approach | Summary | Trade-offs | Verdict |
| :--- | :--- | :--- | :--- |
| **Approach 1: Declarative Pack Profiles + Lightweight Quirks** | `batchSize` + gather/carry fields in `src/data/`, 3 integer `Unit` fields (`stubbornLeft`, `intimidatedTicks`, `factionQuirkTick`) + `olteniaBrawlTick`, zero new commands, existing `public/voices/` clips + menu accordion. | Uniform `1 unit = 1 pop` limits pack max to `2–3`; no separate tech to remove quirks. | **Selected** — zero network bloat, high comedic payoff, reuses existing clips cleanly. |
| **Approach 2: Deep Quirks & Fractional Pop** | `0.5`/`2.0` pop weights for `5–6` unit swarms, lockstep `nagUnit`/`calmBrawl` commands, per-faction mitigation techs. | Heavy `Command` / UI / AI / Campaign complexity; fights performance-first ADR 0001 stance. | **Rejected / Deferred** — heavier than fun casual matches need. |

---

## 4. Constraints & Architecture Invariants

Per `AGENTS.md`:
1. **`src/data/`, `src/sim/`, `src/ai/` stay 100% headless & deterministic:** No DOM, Canvas, `Math.random()`, `Date.now()`, or `performance.now()`. All rates, RNG rolls (`World.rng`), and counters use deterministic integers.
2. **All player/AI commands flow through `World.issue()`** with zero new `Command` variants.
3. **Full persistence & determinism:** Every new mutable field (`Unit.stubbornLeft`, `Unit.intimidatedTicks`, `Unit.factionQuirkTick`, `Building.queueBatch`, `Building.queuePrune`, `Building.queueLemn`, `World.olteniaBrawlTick`) round-trips through `WorldSnapshot` and feeds `World.checksum()`.

---

## 5. Data, Simulation & UI Design

### 5.1 Declarative Schema (`src/data/factions.ts`, `src/data/military.ts`)

1. **`UnitDef` (`src/data/factions.ts`):**
   - Add `readonly batchSize?: number;` *(default `1` — units trained per queued slot)*.
2. **`FactionGuide` & `FactionDef` (`src/data/factions.ts`):**
   - Add `readonly gatherRatePercent?: number;` *(default `100`)* and `readonly carryBonus?: number;` *(default `0`)*.
   - Add:
     ```ts
     export interface FactionGuide {
       readonly strengths: string;
       readonly tradeoff: string;
       readonly advice: string;
     }
     ```
     Required on `FactionDef` (concise Romanian bullets for the 5 playable principalities; empty strings for `otomani`).
3. **Era-aware batch, single-car override & Moldova Era 2 metal discount (`src/data/military.ts`):**
   - Export `unitBatchSize(faction: FactionId, kind: UnitKind, era: number): number`:
     - If `faction === 'oltenia' && kind === 'calaras' && era >= LAST_ERA` (`4`), return `1` *(Dacia 1300 tunată spawns singly, not in pairs)*.
     - Otherwise return `FACTIONS[faction].units[kind].batchSize ?? 1`.
   - *(Builder-check call)* Export `unitEffectiveDef(faction: FactionId, kind: UnitKind, era: number): UnitDef`:
     - When `faction === 'oltenia' && kind === 'calaras' && era >= LAST_ERA` (`Dacia 1300 tunată`), overrides `FACTIONS.oltenia.units.calaras` back to single-car base stats `{ ...def, batchSize: 1, hp: 80, costPrune: 38, costLemn: 15, trainTicks: 95 }` so `World.unitCost()` (`150%` Era 4 scaling → `57P / 23L / 5T`), `World.trainTime()`, and `World.spawnUnit()` match Oltenia's pre-`#4d` single-car Era 4 balance.
   - In `unitMetalBaseCost`: when `faction === 'moldova' && kind === 'arcas' && era >= 2` (*`2× Pușcaș`* pack), return `{ fier: 6, tabla: 0 }` instead of `{ fier: 4, tabla: 0 }` (bulk iron price vs `2 × 4 = 8`).

---

### 5.2 Exact 5-Principality Balanced Stats & Comedic Quirks

#### 1. Moldova (`moldova` — *AoE3 Russia Pack Economy + Stubborn Peasants*)
- **Unit tuning (`src/data/factions.ts`):**
  - `taran`: `batchSize: 3`, `hp: 20`, `costPrune: 36` *(80% of 45 — even cheaper than AoE3 Russia’s 90%)*, `trainTicks: 110`.
  - `ostas` (*Răzeș*): `batchSize: 3`, `hp: 40`, `damage: 7`, `costPrune: 36`, `costLemn: 12`, `trainTicks: 100`.
  - `arcas` (*Arcaș de codru* / *Pușcaș*): `batchSize: 2`, `hp: 28`, `damage: 7`, `costPrune: 36`, `costLemn: 24`, `trainTicks: 105` *(plus `6` base `fier` in Era 2+ per §5.1)*.
- **Comedic Trade-off — Stubborn Peasants (`stubborn1` / `stubborn2` / `stubbornUnlock`):**
  - Add `stubbornLeft: number` (`0..2`, default `0`) and `factionQuirkTick: number` (default `0`, decremented by `1` each tick in `stepUnit` when `> 0`) on `Unit` (both persisted in `UnitSnapshot` as optional `?? 0` and hashed in `checksum()`). *(Dedicated `factionQuirkTick` leaves `Unit.quirkTick` untouched for `stegar` `metal`, `moldova` `smoke`, and `tara` `avarii`.)*
  - Applies ONLY to living `moldova` units with `kind === 'taran'` on **direct player/AI orders**: `move`, `act` *(when NOT `fromRally`)*, `build` *(builder assignment only — the building blueprint placement itself succeeds normally)*, and `buildLine` *(builder assignment only)*. **Exempt:** `garrison` orders, `tick === 0`, and auto-assigned `rally` (`applyAct(..., true)`).
  - Deterministic refusal resolution helper `World.checkMoldovaStubborn(unit)`:
    - If `unit.stubbornLeft === 2`: set `unit.stubbornLeft = 1`, `unit.factionQuirkTick = 35` (`3.5s`), emit `{ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'stubborn2' }` (*„Și, și vrei, wăi?!”* → `moldova/si-vrei-2.mp3` / `si-vrei-3.mp3`), return `false` (refuse order).
    - If `unit.stubbornLeft === 1`: set `unit.stubbornLeft = 0`, `unit.factionQuirkTick = 200` (`20s` immunity cooldown after nagging!), emit `{ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'stubbornUnlock' }` (*„Hai wăi, atâta mă fuți cu cursorul la cap!”* → fallback `moldova/italia.mp3`), return `true` (**execute the order immediately**).
    - If `unit.stubbornLeft === 0 && unit.factionQuirkTick === 0 && this.tick > 0 && this.rng.int(4) === 0`: set `unit.stubbornLeft = 2`, `unit.factionQuirkTick = 35`, emit `{ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'stubborn1' }` (*„Și vrei, wăi?”* → `moldova/si-vrei-1.mp3`), return `false` (refuse order).
    - Otherwise return `true`.
  - **Anti-AI-freeze timer (`stepUnit`):** Right after decrementing `if (u.factionQuirkTick > 0) u.factionQuirkTick--;`, when `u.faction === 'moldova' && u.kind === 'taran' && u.stubbornLeft > 0 && u.factionQuirkTick === 0`, automatically reset `u.stubbornLeft = 0` and set `u.factionQuirkTick = 120` (`12s` immunity), so an AI or neglected villager automatically calms down after `3.5s`, while an impatient player clicking twice right away triggers all 3 funny voice stages (`si-vrei-1` → `si-vrei-2/3` → unlock!).
- **Addendum (2026-12-18, post-#18) — Drunk Wanderers (`drunk` / `drunkRefuse` / `drunkSober`):** *„Ei se îmbată și umblă random pe hartă!”*
  - **Trigger:** every `300` ticks (`30s`, `tick > 0`), if Moldova has `>= 6` living `taran` and `< 2` of them are drunk, roll `rng.int(2) === 0`. On success pick one eligible peasant (living, not garrisoned, not already drunk, `drink === 0`, `stun === 0`, `stubbornLeft === 0`) by `rng.int(candidates.length)` over candidates sorted by `id`. Applies to player and AI Moldova, in skirmish, campaign and peaceful matches. ≈ 1 drunk peasant per minute.
  - **Wander:** set `unit.drunkTicks = 300` (`30s`), `unit.drunkNags = 0`. Pick a deterministic destination `12–20` tiles away (Chebyshev) via `rng`, clamped to the map and snapped to a passable tile, and `orderAttackMove([unit], tx, ty)`: he reveals fog on the way and picks fights with any enemy unit or building he meets. On arrival he stays put until sober. Emit `{ type: 'factionQuirk', faction: 'moldova', unitId, tag: 'drunk' }` → bubble + `common/umbla-random.mp3`; player toast `Un țăran s-a îmbătat și umblă random pe hartă!`.
  - **Orders while drunk (`drunkTicks > 0`):** every order (including `garrison`) counts as a nag and is checked before the stubborn roll (no stubborn roll while drunk). Nags 1–2: refuse, emit `drunkRefuse` (→ `common/suntem-razna.mp3`). Nag 3: `drunkTicks = 0`, `drunkNags = 0`, emit `drunkSober`, **execute the order**. A priest cleanse also sobers him.
  - **Sobering up:** when `drunkTicks` reaches `0` he stops (`idle`) wherever he is; the player has to walk him home.
  - **State:** `Unit.drunkTicks`, `Unit.drunkNags` (`?? 0` in `UnitSnapshot`, hashed in `checksum()`); new tags added to `FactionQuirkTag`. Moldova's menu `guide.tradeoff` mentions the drunks.

#### 2. Ardeal (`ardeal` — *AoE3 France Coureur Economy + Coffee Break*)
- **Economy & Unit tuning (`src/data/factions.ts`, `src/sim/world.ts`):**
  - `FACTIONS.ardeal`: `gatherRatePercent: 135`, `carryBonus: 2` (`5 + 2 = 7` base load, `9` with `topor`).
  - `taran` (*Gospodar*): `name: 'Gospodar'`, `batchSize: 1`, `hp: 45`, `damage: 3`, `costPrune: 22`, `trainTicks: 100`.
  - Apply `FACTIONS[unit.faction].gatherRatePercent ?? 100` in `World.stepGather` (`WORK_RATE`) and `FACTIONS[unit.faction].carryBonus ?? 0` in `World.stepGather` (`carry`), rounded with `Math.floor`. *(Note: `tests/sim.test.ts` lines asserting Ardeal `taran` cost `22` / gather carry `7` / start stock calculations will be updated cleanly alongside the new constants.)*
- **Comedic Trade-off — Coffee Break (`coffee`):**
  - On Ardeal `taran` spawn (`spawnUnit`), stagger initial `u.factionQuirkTick = 200 + ((u.id * 37) % 300)` (`20s..50s`, monotonic & deterministic).
  - In `stepUnit` when `u.faction === 'ardeal' && u.kind === 'taran'`, if `u.factionQuirkTick === 0` while actively working (`(u.order.type === 'gather' && u.order.phase === 'working') || (u.order.type === 'build' && u.order.phase === 'building')`) and `u.bowPause === 0`:
    - Set `u.bowPause = 25` (`2.5s` breather), reset `u.factionQuirkTick = 500` (`50s`), emit `{ type: 'factionQuirk', faction: 'ardeal', unitId: u.id, tag: 'coffee' }` (*„Poate mâine după o cafă…”* / *„Mâine ne apucăm…”* → `ardeal/maine-cafa.mp3` / `ardeal/maine-ne-apucam.mp3`).
    - Net throughput (`135%` gather rate + `7` carry vs ~`5%` pause) still outperforms baseline peasants significantly, rewarding expensive `22P` *Gospodari*.

#### 3. Oltenia (`oltenia` — *Aggressive Cheap Packs + Friendly Idle Brawl*)
- **Unit tuning (`src/data/factions.ts`, `src/data/military.ts`):**
  - `taran` (*Oltean*): `batchSize: 1`, `hp: 25`, `damage: 4`, `costPrune: 15`, `trainTicks: 70`.
  - `ostas` (*Pandur*): `batchSize: 2`, `hp: 48`, `damage: 8`, `costPrune: 30`, `costLemn: 8`, `trainTicks: 95`.
  - `calaras` (*Haiduc călare* in Era 0–3): `batchSize: 2`, `hp: 72`, `damage: 10`, `costPrune: 64`, `costLemn: 24`, `trainTicks: 115`, `speedPercent: 160`. In Era 4 (*Dacia 1300 tunată*), `unitEffectiveDef` overrides `calaras` back to single-car base `{ batchSize: 1, hp: 80, costPrune: 38, costLemn: 15, tabla: 3, trainTicks: 95 }` → scaled by `150%` Era 4 `price()` to **`57P / 23L / 5T`** (newly spawned Era 4 cars use `80` HP; already living Era 0–3 Haiduci keep `72` HP).
- **Comedic Trade-off — Friendly Idle Brawl (`brawl`):**
  - Add `olteniaBrawlTick: number` on `World` (default `0`, persisted in `WorldSnapshot` as `?? 0`, included in `checksum()`).
  - Run `this.stepOlteniaBrawl()` inside `World.step()` every `50` ticks (`if (!this.peaceful && this.tick % 50 === 0)`):
    - Collect living `oltenia` fighters (`isFighter(u.kind) && u.hp > 0`) with `u.order.type === 'idle' && u.stun === 0 && u.drink === 0 && u.bowPause === 0 && u.expires === 0`.
    - Check whether any hostile living unit or building (`areHostile('oltenia', other.faction)`) is within `8 * SUB` of any candidate. If count `< 6` OR an enemy is within `8 * SUB` OR `this.courtOf('oltenia') === undefined`: reset `this.olteniaBrawlTick = 0` and return.
    - Otherwise increment `this.olteniaBrawlTick += 50`.
    - When `this.olteniaBrawlTick >= 450` (`45s` resting together idle):
      - Reset `this.olteniaBrawlTick = 0`.
      - Sort candidates deterministically (`a.hp - b.hp || a.id - b.id`).
      - Drop `toDrop = candidates.length >= 12 ? 2 : 1` unit(s) from the front (`victim.hp = 0`, emit `{ type: 'died', ... }`), bruise the next candidate in line (`buddy.hp = Math.max(1, buddy.hp - 15)`), pick the highest-HP survivor (`winner = candidates[candidates.length - 1]`), and emit `{ type: 'factionQuirk', faction: 'oltenia', unitId: winner.id, tag: 'brawl', count: toDrop }` (*„Cu toată lumea ne batem, vere!”* / *„Nu stăm patru ore pe câmp!”* → `oltenia/toata-lumea.mp3` / `oltenia/patru-ore.mp3`).
      - In `GameSession`: when `faction === this.player`, show toast: `'Iar s-au luat oltenii la bătaie între ei că stau degeaba! (-1 om)'` (or `-2 oameni`).

#### 4. Țara Românească (`tara` — *Intimidation Debuff + Ciubuc Delivery*)
- **Unit tuning (`src/data/factions.ts`):**
  - `ostas` (*Dorobanț*): `hp: 54`, `damage: 7` *(adjusted down from `60`/`8`)*.
  - `arcas` (*Arcaș de curte*): `hp: 34`, `damage: 6` *(adjusted down from `38`/`7`)*.
- **Resource Bonus — Ciubuc Delivery (`ciubuc`):**
  - In `World.stepGather` upon depot delivery (`unit.carryAmount > 0`): when `unit.faction === 'tara' && this.rng.int(5) === 0`, award `+1` extra of `unit.carryKind` (`this.stock.tara[unit.carryKind] += 1`) and emit `{ type: 'factionQuirk', faction: 'tara', unitId: unit.id, tag: 'ciubuc' }` (*„Hai să producem ceva pentru societate!”* → `tara/hai-producem.mp3`).
- **Combat Trade-off / Signature Mechanic — „Bagă sabia-n teacă!” Intimidation (`intimidate`):**
  - Add `intimidatedTicks: number` (`0..40`, default `0`) on `Unit` (persisted in `UnitSnapshot` as `?? 0`, hashed in `World.checksum()`), decremented by `1` per tick in `stepUnit`.
  - In `World.hit()` when `attacker.faction === 'tara' && isFighter(attacker.kind) && attacker.factionQuirkTick === 0`:
    - Set `attacker.factionQuirkTick = 120` (`12s` cooldown).
    - Set `eu.intimidatedTicks = Math.max(eu.intimidatedTicks, 40)` (`4s`) on all living hostile units (`this.areHostile('tara', eu.faction)`) within `3.5 * SUB` (`Math.floor(3.5 * SUB) = 896`) of `attacker`.
    - Emit `{ type: 'factionQuirk', faction: 'tara', unitId: attacker.id, tag: 'intimidate' }` (*„Bagă sabia-n teacă, că te tai singur!”* → `tara/baga-sabia.mp3` / `tara/sabia-teaca-nsfw.mp3` / `common/puterea-intimidarii.mp3`).
  - In `World.hit()` for ANY attacker: if `attacker.intimidatedTicks > 0`, reduce `damage = Math.max(1, Math.floor((damage * 80) / 100))` (**`-20%` damage while intimidated**).

#### 5. Dobrogea (`dobrogea` — *Deckhand Pairs + Inland Homesickness*)
- **Unit tuning (`src/data/factions.ts`):**
  - `ostas` (*Marinar*): `batchSize: 2`, `hp: 36`, `damage: 6`, `costPrune: 20`, `costLemn: 6`, `trainTicks: 85`.
- **Comedic Trade-off — Inland Homesickness (`inland`):**
  - In `World.hit()` when `attacker.faction === 'dobrogea' && isFighter(attacker.kind)`:
    - Check `!this.unitNearTerrain(attacker, 6, (idx, t) => t === Terrain.Water || t === Terrain.Ford || this.map.bridge[idx] === 1)`.
    - When inland (`> 6` tiles from water/fords/bridges): reduce `damage = Math.max(1, Math.floor((damage * 90) / 100))` (**`-10%` damage**), and if `attacker.factionQuirkTick === 0`, set `attacker.factionQuirkTick = 180` (`18s`) and emit `{ type: 'factionQuirk', faction: 'dobrogea', unitId: attacker.id, tag: 'inland' }` (*„Aici e modul practice, să prinzi regulile…”* → `dobrogea/modul-practice.mp3` / `dobrogea/prinzi-regulile.mp3`).

---

### 5.3 Pack Queueing, Exact Refunds, Cap Enforcement & Snapshot Parity (`src/sim/world.ts`)

1. **`World.unitBatchSize(faction, kind)`:** calls `unitBatchSize(faction, kind, this.era[faction])`.
2. **Exact pack queue tracking on `Building` & `BuildingSnapshot`:**
   - Add optional `queueBatch?: number[]`, `queuePrune?: number[]`, `queueLemn?: number[]` alongside `queueCredinta`, `queueFier`, `queueTabla`.
   - `queuedUnits(faction)` sums `(b.queueBatch?.[i] ?? 1)` for each queued item across `faction`'s buildings.
   - `canTrain(faction, building, kind)` requires `this.unitCount(faction) + this.queuedUnits(faction) + this.unitBatchSize(faction, wanted) <= this.unitCap(faction)`.
   - Note: Because Era 4 `tara` cannot train `taran` at `curte`, and Oltenia `calaras` changes `batchSize` from `2` → `1` in Era 4, pushing exact `{ batch, prune, lemn, credinta, fier, tabla }` at enqueue time guarantees:
     - Advancing from Era 3 → Era 4 mid-queue STILL spawns the `2` Haiduci you paid for, and cancelling refunds the exact `64P / 24L` (never `38P / 15L` or Era 4 price!).
   - `stepBuilding`: shifts `batch = shiftQueuePaid(building.queueBatch, queueLen) ?? this.unitBatchSize(building.faction, kind)` (alongside shifting `queuePrune`/`queueLemn`/`queueCredinta`/`queueFier`/`queueTabla`), then loops `n = 0..batch - 1`: finds a free `nearestPassable` tile updating `taken`, spawns each unit cleanly, emits `{ type: 'trained', unitId: unit.id }`, and forwards `building.rally` (`applyAct(..., true)` with `fromRally = true` for `taran`, `orderAttackMove` for fighters).
3. **`SimEvent` & `FactionQuirkTag`:**
   - Export `export type FactionQuirkTag = 'stubborn1' | 'stubborn2' | 'stubbornUnlock' | 'coffee' | 'brawl' | 'ciubuc' | 'intimidate' | 'inland';` (headlessly in `src/sim/world.ts` or `src/data/factions.ts`).
   - Add `{ readonly type: 'factionQuirk'; readonly faction: FactionId; readonly unitId: number; readonly tag: FactionQuirkTag; readonly count?: number }` to `SimEvent`.
4. **Snapshot & Checksum:**
   - `WorldSnapshot` adds optional `olteniaBrawlTick?: number` (`?? 0`).
   - `UnitSnapshot` adds optional `stubbornLeft?: number; intimidatedTicks?: number; factionQuirkTick?: number;` (`?? 0`).
   - `BuildingSnapshot` adds optional `queueBatch?: number[]; queuePrune?: number[]; queueLemn?: number[];`.
   - `World.checksum()` hashes `olteniaBrawlTick`, every unit's `stubbornLeft`, `intimidatedTicks`, & `factionQuirkTick`, and every building's `queueBatch`, `queuePrune`, `queueLemn`.

---

### 5.4 Main Menu Interactive Accordion Selector, In-Game UI & Audio (`index.html`, `src/main.ts`, `src/ui/hud.css`, `src/render/GameSession.ts`, `src/audio/sound.ts`)

1. **Main Menu Faction Accordion (`index.html`, `src/main.ts`, `src/ui/hud.css`):**
   - Replace the 5 instant-launch buttons inside `#menu-factions` with 5 accordion items (`div.faction-card`), each containing:
     - **`button.faction-head`** (`type="button"`, `data-faction="<id>"`, `aria-expanded="false"`, `aria-pressed="<true|false>"`) showing faction name, `ALES` pill when selected, and chevron `▾` / `▴`. *(Keeps exact `5` `<button>` elements inside `#menu-factions` for clean Playwright selector structure.)*
     - **`div.faction-details`** (`.hidden` unless expanded) showing:
       - Motto (`faction.motto`)
       - **Pachete & Economie:** `faction.guide.strengths`
       - **Atenție — Balans & Glumă:** `faction.guide.tradeoff`
       - **Putere & Biserică:** `${faction.ability.name} — ${faction.ability.description} · Biserică: ${CHURCHES[id].name}`
       - **Sfat:** `faction.guide.advice`
   - Directly below `#menu-factions` inside `#menu-box`: add `<button type="button" id="btn-start-solo" class="primary">Începe partida (Ardeal)</button>` (hidden automatically in `.campaign-mode` and `.mp-mode` via CSS rules matching `#menu-factions`).
   - **Exact Toggle Interaction:**
     - Default on menu load: `selectedFaction = 'ardeal'`, `expandedFaction = null` (all collapsed so `#menu-box` stays clean and scannable, with `'Ardeal'` marked active & `#btn-start-solo` reading `'Începe partida (Ardeal)'`).
     - Click a faction button (`id`):
       - If `expandedFaction === id`: set `expandedFaction = null` (collapses dropdown; **`selectedFaction` stays `id`!**).
       - Else: set `selectedFaction = id` and `expandedFaction = id` (selects `id` and drops down `id`'s info panel, collapsing any previously opened faction).
     - Click `#btn-start-solo`: launches solo skirmish with `player: selectedFaction`, `nickname`, `peaceful`, `difficulty`, `mapScale`, `includeOltenia: true`.
2. **In-Game Training Labels (`src/render/GameSession.ts`):**
   - In `actionButtons()`, compute `const batch = world.unitBatchSize(player, kind);` and label `${batch > 1 ? `${batch}× ` : ''}${unitDisplayName(player, kind, playerEra)} nou` (or check `!` on e.g. `3× Țăran nou`, `3× Răzeș nou`, `2× Pandur nou`, `2× Marinar nou`). *(Keep `data-action="train:<kind>"` untouched so E2E/HUD selectors remain 100% stable!)*
3. **Speech Bubbles, Toast & Audio Routing (`src/render/GameSession.ts`, `src/audio/sound.ts`):**
   - Map `stubborn1` / `stubborn2` / `stubbornUnlock` / `coffee` / `brawl` / `ciubuc` / `intimidate` / `inland` in `GameSession.handleEvent` (`case 'factionQuirk':`):
     - Show floating bubble (`hud.say`) with exact satirical text when visible/player-owned, plus toast for player on `brawl` (`Iar s-au luat oltenii la bătaie între ei că stau degeaba! (-${event.count} ...)`).
     - Extend `clipForLine` (`src/audio/sound.ts`) so the exact phrases match our `.mp3` clips cleanly:
       - `atâta mă fuți` / `cursorul la cap` → `'moldova/italia.mp3'` *(until custom `moldova/cursorul-la-cap.mp3` is recorded — documented in `docs/voice-recording-checklist.md`!)*
       - `și, și vrei` → `'moldova/si-vrei-2.mp3'` / `'moldova/si-vrei-3.mp3'`
       - `și vrei, wăi?` → `'moldova/si-vrei-1.mp3'`
       - `cafă` / `ne apucăm` → already matched in `ardeal` block (`ardeal/maine-cafa.mp3` / `ardeal/maine-ne-apucam.mp3`)
       - `bagă sabia` / `puterea intimidării` → already matched (`tara/baga-sabia.mp3`, `tara/sabia-teaca-nsfw.mp3`, `common/puterea-intimidarii.mp3`)
       - `patru ore` / `toată lumea` → already matched (`oltenia/patru-ore.mp3`, `oltenia/toata-lumea.mp3`)
       - `modul practice` / `prinzi regulile` → `if (lower.includes('modul practice')) return 'dobrogea/modul-practice.mp3';` & `if (lower.includes('prinzi regulile')) return 'dobrogea/prinzi-regulile.mp3';` in `ctx.faction === 'dobrogea'`.
       - `producem` (`ciubuc`) → already matched (`tara/hai-producem.mp3`).

---

### 5.5 `SkirmishAi` & Campaign Compatibility (`src/ai/skirmish.ts`, `tests/`)

- **`SkirmishAi` updates (`src/ai/skirmish.ts`):**
  - When counting incoming queued units (`coming` for `taran` in `growEconomy`, `coming` per unit kind / `totalQueued` in `raiseArmy`), sum `(b.queueBatch?.[i] ?? 1)` instead of counting queue length as `1` each! Otherwise Moldova AI queues 3 batches thinking it's 3 peasants and produces 9!
  - In `growEconomy`: wait on `taran` until `peasants.length + incomingPeasants < this.tuning.wantedPeasants`, and guard `canTrain` cleanly.
  - Ensure AI `manageEconomy` / `raiseArmy` works smoothly with Moldova (`3×` packs + `3.5s` stubborn auto-clear), Ardeal (`22P` *Gospodar* + `+35%` gather), Oltenia (`2×` packs), Țara (`intimidate` + `ciubuc`), and Dobrogea (`2× Marinar`).
- **Existing tests alignment (`tests/sim.test.ts`, `tests/net.test.ts`, `tests/e2e/boot-and-ui.spec.ts`):**
  - Update `boot-and-ui.spec.ts` solo launch flows where clicking `#menu-factions button` previously auto-launched instead of selecting + clicking `#btn-start-solo`.
  - Update `tests/sim.test.ts` assertions that specifically checked old Ardeal `15P` / `5` carry / Moldova `8P` `1`-pack defaults to match the new balanced stats without weakening behavior checks.

---

## 6. What's Left to the Builder

- Exact accordion CSS animations/spacing inside `#menu-factions` and responsive layout on `360×640` mobile screens.
- Factoring shared queue helpers cleanly and organizing new `#4d` unit & E2E tests.

---

## 7. Verification Plan

1. **Deterministic Unit & Sim Tests (`tests/asymmetry.test.ts` + `tests/sim.test.ts`, `tests/net.test.ts`, `tests/campaign.test.ts`):**
   - Pack spawning (`3×` Moldova `Țăran`/`Răzeș`, `2×` Moldova `Pușcaș`, `2×` Oltenia `Pandur`/`Haiduc` reverting to `1` in Era 4, `2×` Dobrogea `Marinar`), `unitCap` pack gating, exact cross-era & price-change cancel refunds (`queueBatch`/`queuePrune`/`queueLemn`).
   - Moldova stubborn villager 3-step sequence (`stubborn1` refuse → `stubborn2` refuse → `stubbornUnlock` executes + 20s immunity), emergency `garrison` & `fromRally` immunity, `3.5s` AI auto-clear.
   - Ardeal `Gospodar` `+35%` gather rate & `+2` carry bonus + periodic `coffee` break (`bowPause = 25`).
   - Oltenia idle brawl (`>= 6` idle fighters away from enemies for `450` ticks drops `1`, `>= 12` drops `2`; skipped in `peaceful` mode, skipped when enemies `< 8` tiles, resets when fighters move).
   - Țara Românească `intimidate` (`-20%` damage for `4s` on enemies within `3.5` tiles) + `1/5` `ciubuc` `+1` delivery bonus.
   - Dobrogea inland `-10%` damage penalty + `inland` quirk vs no penalty within `6` tiles of water/bridges.
   - `clipForLine` audio routing for all new strings + legacy `WorldSnapshot` restore & `World.checksum()` sensitivity for `stubbornLeft`, `intimidatedTicks`, `olteniaBrawlTick`, and `queueBatch`/`queuePrune`/`queueLemn`.
   - `SkirmishAi` queued-batch counting (no 3x peasant over-training) and Campaign `M1–M7` compatibility.
2. **Full Local Gate (`npm.cmd run verify`):** `tsc --noEmit`, all Vitest suites, `test:perf:sim`, `vite build`.
3. **Browser E2E (`npx.cmd playwright test`):**
   - Interactive `#menu-factions` accordion (click Moldova -> expands guide & enables `#btn-start-solo` for Moldova; click Moldova again -> collapses guide while keeping Moldova selected; click Ardeal -> selects & expands Ardeal; start match via `#btn-start-solo`).
   - In-game `3×` / `2×` training button labels, Moldova stubborn villager double-click unlock bubble & zero console/page/`/voices/` 4xx errors.
