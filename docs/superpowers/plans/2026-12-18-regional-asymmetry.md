# `#4d` Regional Asymmetry (Packs, Gather Profiles, Voice Quirks & Faction Accordion) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the 5 principalities AoE3-style macro identities — declarative pack training (`batchSize`), villager gather/carry profiles, 5 rebalanced unit rosters — each balanced by a deterministic, voice-acted comedic quirk (Moldova stubborn peasants, Ardeal coffee breaks, Oltenia idle brawls, Țara ciubuc + intimidation, Dobrogea inland homesickness), plus an expandable faction selector on the main menu.

**Architecture:** Data stays declarative in `src/data/factions.ts` / `src/data/military.ts` (`batchSize`, `gatherRatePercent`, `carryBonus`, `guide`, `unitBatchSize()`, `unitEffectiveDef()`, quirk constants). `World` (`src/sim/world.ts`) gains exact per-slot queue bookkeeping (`queueBatch` / `queuePrune` / `queueLemn` next to the existing `queueCredinta` / `queueFier` / `queueTabla`), three integer `Unit` fields (`stubbornLeft`, `intimidatedTicks`, `factionQuirkTick`) and one `World` field (`olteniaBrawlTick`), all snapshotted and hashed. Quirks are integer timers plus `World.rng` rolls inside `step()`; zero new `Command` types. `SimEvent` gains `{ type: 'factionQuirk' }`, rendered by `GameSession` as bubbles/toasts and routed to existing `public/voices/` clips by `clipForLine`.

**Tech Stack:** TypeScript, Vite 8, Vitest, Canvas2D isometric renderer, Playwright.

**Spec:** [2026-12-18-regional-asymmetry-design.md](../specs/2026-12-18-regional-asymmetry-design.md)

## Global Constraints
- `src/data/`, `src/sim/`, `src/ai/` stay 100% headless and deterministic: no DOM/Canvas imports, no `Math.random()` / `Date.now()` / `performance.now()`, integer math only (`Math.floor`). All randomness via `this.rng` inside `World`.
- Zero new `Command` variants; every player/AI action still flows through `World.issue()`.
- Every new mutable field round-trips through `toSnapshot()` / `fromSnapshot()` (legacy saves default to `0` / `undefined`) and feeds `World.checksum()`.
- Windows: use `npm.cmd` / `npx.cmd` (PowerShell may block `npm.ps1`).
- **NEVER** stage `public/voices/core/` or `graft/` (untracked, must stay untracked). Always `git add` explicit paths — never `git add -A` / `git add .`.
- **NEVER** run `wrangler deploy` (no deploy is needed for this plan).
- Each task ends with exactly one commit, conventional message, trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Each task must leave `npm.cmd run typecheck` and `npm.cmd test` (full suite, not just the new file) green before committing.
- Never weaken an existing assertion to make it pass. Allowed edits to existing tests: (a) update a number that this plan's new constants legitimately change, with a `// #4d:` comment showing the arithmetic; (b) pin a quirk off for a test that is *not about that quirk* (e.g. `unit.factionQuirkTick = 1_000_000` on a Moldovan peasant), with a `// #4d:` comment. Anything else → stop and report BLOCKED with the failing output.
- Line numbers below are approximate as of commit `05162f0`; search for the quoted code if they drift.

## Review Focus
1. **Pack queue bookkeeping & exact refunds:** cancelling a slot refunds exactly the `prune`/`lemn`/`credinta`/`fier`/`tabla` paid at enqueue (cross-era, cross-price), and a slot always spawns the `batch` it paid for (Oltenia Haiduci queued in Era 3 still spawn 2 after Era 4). Legacy (pre-#4d) slots without `queueBatch` spawn 1 and refund today's price. *(Tasks 1–2)*
2. **Unit-cap gating with packs:** `canTrain` requires `unitCount + queuedUnits + batch <= unitCap`; `queuedUnits` counts packs fully. *(Task 2)*
3. **Stubborn-peasant determinism & exemptions:** `World.rng` is rolled only inside command application, in `ownUnits()` id order, never at `tick === 0`, never for `garrison` (command or `act` resolving to garrison) or rally (`fromRally`). Lockstep-safe: commands are applied identically on every peer (same precedent as `applyBribe` / `rezolva` rolls). Auto-clear after 35 ticks keeps `SkirmishAi` economies moving. *(Task 2)*
4. **AI pack arithmetic:** `SkirmishAi` counts queued packs by `queuedUnitsAt()`, never overshoots the army cap with a pack, and still trains combined arms. *(Task 2)*
5. **Snapshot/checksum parity:** legacy snapshots restore all new fields; `checksum()` reacts to every new field. *(Task 1)*
6. **`hit()` modifier ordering:** intimidation (`-20%`) and inland (`-10%`) are applied after the smecher modifier and before counter/building multipliers; Țara/Dobrogea cooldowns use `factionQuirkTick`, never `quirkTick`. *(Task 5)*
7. **Brawl safety:** never in `peaceful`, never with a hostile unit/building within 8 tiles, never without an Oltenian court, no double `died` events. *(Task 4)*
8. **Browser E2E flakiness:** Moldovan peasant obedience is RNG-based and browser tick timing is wall-clock dependent, so every Moldova E2E that needs a peasant to obey must pin immunity. *(Task 7)*

---

## Resolved Spec Ambiguities (read before Task 1)

These were verified against the code and a throw-away prototype of the full feature run against the existing suite:

1. **Ardeal test numbers:** the spec claims existing tests assert Ardeal `taran` cost `22` / carry `7`. False — today they assert `15` prune (`tests/sim.test.ts` ~357, ~2450), Era-4 price `23` (~765) and monument carry `5 + 2 = 7` (~3257). Task 2 updates them to `22`, `33`, and `5 + 2 + 2 = 9`.
2. **Ardeal coffee phase name:** spec says `order.phase === 'building'`; the `build` order phases are `'going' | 'working'`. Use `'working'` for both gather and build.
3. **Brawl `died` event:** `removeDead()` (world.ts ~3581) already emits `{ type: 'died' }` for every `hp <= 0` unit. The brawl only sets `hp = 0` and runs **before** `removeDead()` in `step()`; it must not push its own `died` event.
4. **`shiftQueuePaid` returns `void`** today (world.ts ~4565). It is changed to return the shifted value. `pushQueuePaid` pads missing legacy slots with `0`, which is wrong for batches/prices: it gains a `fill` parameter (batch pads with `1`; prune/lemn pad with the current price of the queued kind).
5. **Fallback batch for legacy slots is `1`,** not `this.unitBatchSize(...)` as the spec writes: every post-#4d enqueue records its batch, so a missing/misaligned `queueBatch` only happens for pre-#4d saves, whose slots were single units paid at single-unit prices.
6. **`applyAct(..., fromRally)` does not exist** yet; Task 2 adds `fromRally = false` (it is introduced in Task 2, not Task 1, because `noUnusedParameters` rejects an unused parameter).
7. **Era 3 is half price** (`ERAS[3].costPercent = 50`, `trainTimePercent = 200`). "Refunds exactly `64P / 24L`" holds for Eras 0–2 only; an Era-3 Haiduc pack costs `32P / 12L`. Tests compare against the amounts actually paid.
8. **`tabla: 3` in `unitEffectiveDef`:** `tabla` is not a `UnitDef` field. The Era-4 Dacia tabla stays in `unitMetalBaseCost` (`3` base → `5` after the 150 % Era-4 price), unchanged.
9. **Garrison exemption** also covers an `act` command whose `describeTarget()` is `'garrison'` (right-click on an own shelter is the same emergency order).
10. **Voice routing:** existing test `tests/sim.test.ts` ~1135 requires routine `'Și vrei, wăi?'` chatter to keep rotating among the 3 clips. Stage-specific clips are therefore routed only for the new `VoiceEventKind` `'quirk'`.
11. **Priest conversion** (world.ts ~3216) must also reset `stubbornLeft`, `factionQuirkTick`, `intimidatedTicks` (prototype: otherwise a converted `tun` keeps a stale intimidation and `tests/sim.test.ts` ~4752 drops 70 → 54).
12. **AI needs two fixes beyond the spec's batch counting** (prototype-proven, otherwise `SkirmishAi builds poligon, grajd, ... combined-arms armies` fails for Moldova): (a) skip a training candidate whose pack would overshoot the wave cap; (b) the first `calaras` is exempt from the wood reserve regardless of tick (drop `&& world.tick < 1350`).
13. **Task grouping is forced by the AI integration tests:** prototype runs showed that packs without the new prices, or new prices without packs, or the stubborn mechanic without the new Moldova economy, each break 2–5 existing Moldova AI tests (`AI faith awareness`, `combined-arms`, `four AIs ... tribute`, `metal-free ostas`, `quiet AI neighbour`). Profiles + packs + Ardeal gather + Moldova stubborn + AI counting therefore land together in Task 2. With that grouping every later stage was green apart from the explicit test updates listed per task.
14. `checkMoldovaStubborn` is **private** (it consumes `World.rng`; UI code must never call it).
15. `queuedUnits(faction)` becomes public and a new public `queuedUnitsAt(building, kind?)` is added for AI/UI.

---

### Task 1: Schema, Data Helpers & Inert Engine Plumbing

All new fields, events, snapshot/checksum parity and exact queue bookkeeping — with **no gameplay change yet** (every `batchSize` is still `1`, no profile numbers change). The only behaviour change: cancelling a queued slot now refunds the `prune`/`lemn` actually paid instead of today's price.

**Files:**
- Modify: `src/data/factions.ts` (`UnitDef`, `FactionDef`, new `FactionGuide`, `FactionQuirkTag`, `FACTION_QUIRK_LINES`, `guide` on all 6 factions)
- Modify: `src/data/military.ts` (`unitEffectiveDef`, `unitBatchSize`, `OLTENIA_ERA4_CAR`, quirk constants block)
- Modify: `src/sim/world.ts` (types, snapshot, checksum, queue helpers, `canTrain`, `train`, `applyCancelQueue`, `stepBuilding`, `spawnUnit`, `stepUnit` timers, conversion reset, `unitCost`/`trainTime`/`spawnUnit` via `unitEffectiveDef`)
- Create: `tests/asymmetry.test.ts`

**Interfaces:**
- Produces in `src/data/factions.ts`:
  - `UnitDef.batchSize?: number` (units per queued slot, default 1)
  - `FactionDef.gatherRatePercent?: number` (default 100), `FactionDef.carryBonus?: number` (default 0), `FactionDef.guide: FactionGuide` (required)
  - `export interface FactionGuide { readonly strengths: string; readonly tradeoff: string; readonly advice: string }`
  - `export type FactionQuirkTag = 'stubborn1' | 'stubborn2' | 'stubbornUnlock' | 'coffee' | 'brawl' | 'ciubuc' | 'intimidate' | 'inland';`
  - `export const FACTION_QUIRK_LINES: Readonly<Record<FactionQuirkTag, readonly string[]>>`
- Produces in `src/data/military.ts`:
  - `export const OLTENIA_ERA4_CAR = { hp: 80, costPrune: 38, costLemn: 15, trainTicks: 95 } as const;`
  - `unitEffectiveDef(faction: FactionId, kind: UnitKind, era: number): UnitDef`
  - `unitBatchSize(faction: FactionId, kind: UnitKind, era: number): number`
- Produces in `src/sim/world.ts`:
  - `Unit.stubbornLeft: number; Unit.intimidatedTicks: number; Unit.factionQuirkTick: number`
  - `Building.queueBatch?: number[]; Building.queuePrune?: number[]; Building.queueLemn?: number[]`
  - `World.olteniaBrawlTick: number` (public, mutable), `WorldSnapshot.olteniaBrawlTick?: number`
  - `SimEvent` variant `{ readonly type: 'factionQuirk'; readonly faction: FactionId; readonly unitId: number; readonly tag: FactionQuirkTag; readonly count?: number }`
  - `World.unitBatchSize(faction: FactionId, kind: UnitKind): number`
  - `World.queuedUnits(faction: FactionId): number` (now public) and `World.queuedUnitsAt(building: Building, kind?: UnitKind): number`

- [ ] **Step 1: Write failing tests in `tests/asymmetry.test.ts`**

Create the file with local helpers (copy the style of `tests/metal.test.ts` lines 1–57):

```ts
import { describe, expect, it } from 'vitest';
import { FACTION_QUIRK_LINES, FACTIONS, PLAYABLE_FACTION_IDS, type FactionQuirkTag } from '../src/data/factions';
import { OLTENIA_ERA4_CAR, unitBatchSize, unitEffectiveDef } from '../src/data/military';
import { GameMap, Terrain } from '../src/sim/map';
import { World, type SimEvent } from '../src/sim/world';

/** '.' grass, '~' water, '=' ford, 'f' forest (20 wood), '#' mountain. */
function mapFromRows(rows: string[]): GameMap {
  const map = new GameMap(rows[0]!.length, rows.length);
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const i = map.index(x, y);
      map.tiles[i] =
        ch === '#' ? Terrain.Mountain : ch === '~' ? Terrain.Water : ch === '=' ? Terrain.Ford : ch === 'f' ? Terrain.Forest : Terrain.Grass;
      if (ch === 'f') map.wood[i] = 20;
    });
  });
  return map;
}
function grass(w = 42, h = 24): string[] { return Array.from({ length: h }, () => '.'.repeat(w)); }
function arena(rows = grass(), opts: { peaceful?: boolean } = {}): World {
  return new World({ seed: 1600, map: mapFromRows(rows), haraci: false, peaceful: opts.peaceful ?? false });
}
function run(world: World, ticks: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) { world.step(); events.push(...world.drainEvents()); }
  return events;
}
const quirks = (events: SimEvent[], tag: FactionQuirkTag) =>
  events.filter((e): e is Extract<SimEvent, { type: 'factionQuirk' }> => e.type === 'factionQuirk' && e.tag === tag);
```

Tests (`describe('#4d Task 1: schema, helpers & queue plumbing')`):
1. **Guides & quirk lines:** every id in `PLAYABLE_FACTION_IDS` has non-empty `guide.strengths/tradeoff/advice`; `FACTIONS.otomani.guide` is all `''`; every `FactionQuirkTag` key of `FACTION_QUIRK_LINES` has ≥ 1 non-empty line.
2. **`unitEffectiveDef` / `unitBatchSize`:** `unitEffectiveDef('oltenia','calaras',4)` matches `{ ...OLTENIA_ERA4_CAR, batchSize: 1 }` (hp 80, costPrune 38, costLemn 15, trainTicks 95); `unitEffectiveDef('oltenia','calaras',3)` is `FACTIONS.oltenia.units.calaras` (`toBe`); `unitBatchSize('ardeal', k, era)` is `1` for every kind/era and `unitBatchSize('oltenia','calaras',4) === 1` (both stay true after Task 2 adds packs — do not assert "1 everywhere").
3. **Exact cross-era prune/lemn refund (RED today):** `arena()`, `world.placeBuilding('curte','ardeal',2,2,true)`, `const camp = world.placeBuilding('tabara','ardeal',8,2,true)`, `world.era.ardeal = 2`, stock `{ prune: 100, lemn: 100 }`; train `ostas` (Plăieș 25P/10L) → `step()` → stock 75/90; `world.era.ardeal = 3` (half price would be 13/5) → `cancelQueue` → `step()` → stock exactly 100/100, `camp.queue`, `camp.queuePrune`, `camp.queueLemn`, `camp.queueBatch` all `[]`.
4. **FIFO shift keeps refunds aligned:** queue two ostas in Era 2, switch to Era 3, queue a third (13/5); run until the first finishes (`camp.queue.length === 2`), assert `camp.queuePrune` is `[25, 13]`, `camp.queueBatch` is `[1, 1]`; cancel twice → stock is exactly the start value minus the one trained Plăieș (25P/10L).
5. **Legacy snapshot restore:** queue one ostas, `JSON.parse(JSON.stringify(world.toSnapshot()))`, then delete `queueBatch`/`queuePrune`/`queueLemn` from that building and `stubbornLeft`/`intimidatedTicks`/`factionQuirkTick` from every unit and `olteniaBrawlTick` from the root; `World.fromSnapshot(legacy)` gives `0` for every unit field and `olteniaBrawlTick`, `undefined` arrays; `restored.queuedUnits('ardeal') === 1`; cancelling refunds today's `unitCost` (legacy behaviour); letting it finish spawns exactly 1 unit.
6. **Live snapshot round-trip & checksum sensitivity:** snapshot→restore preserves arrays and fields and `restored.checksum() === world.checksum()`; then on the live world, each of these mutations changes `checksum()` (restore the value after each): `unit.stubbornLeft = 1`, `unit.intimidatedTicks = 7`, `unit.factionQuirkTick = 9`, `world.olteniaBrawlTick = 50`, `camp.queueBatch![0] = 2`, `camp.queuePrune![0] = 1`, `camp.queueLemn![0] = 1`.
7. **Cap formula unchanged for batch 1:** Ardeal court; spawn units until `unitCount('ardeal') === 23` → `canTrain(court,'taran')` true; one more → false.

- [ ] **Step 2: Run to confirm failure**

Run: `npx.cmd vitest run tests/asymmetry.test.ts`
Expected: FAIL (missing exports `FACTION_QUIRK_LINES`, `OLTENIA_ERA4_CAR`, `unitEffectiveDef`; refunds use current price; missing fields).

- [ ] **Step 3: Data schema in `src/data/factions.ts` and `src/data/military.ts`**

- `UnitDef` (~line 49): add `/** Units trained per queued slot (AoE3-style packs). Default 1. */ readonly batchSize?: number;`
- `FactionDef` (~line 89): add `readonly gatherRatePercent?: number;` (villager work rate, default 100), `readonly carryBonus?: number;` (extra load per trip, default 0), `readonly guide: FactionGuide;` (main-menu accordion copy). Add the `FactionGuide` interface and the `FactionQuirkTag` type above `FactionDef`.
- Add `guide` to every faction object (place it right after `motto`). Use this copy (the numbers describe the Task 2 balance):
  - `ardeal`: strengths `'Gospodari de elită: 22 prune, 45 viață, muncesc cu 35% mai repede și cară 7 (9 cu toporul).'`; tradeoff `'Pauza de cafea: din când în când un gospodar lasă unealta 2,5s — „Poate mâine după o cafă…”.'`; advice `'Fă mai puțini țărani, dar ține-i la treabă: un gospodar trage cât doi.'`
  - `moldova`: strengths `'Pachete ieftine: 3× Țăran pe 36 perje, 3× Răzeș, 2× Arcaș / Pușcaș dintr-o singură comandă.'`; tradeoff `'Țărani încăpățânați: uneori refuză ordinul — „Și vrei, wăi?”. Mai insistă de două ori și pornesc.'`; advice `'Umple harta cu oameni, dar ridică repede case: pachetele umplu populația de trei ori mai repede.'`
  - `tara`: strengths `'Ciubuc la depozit: 1 din 5 transporturi aduce +1 în plus. „Bagă sabia-n teacă!” — prima lovitură sperie dușmanii din jur: −20% putere timp de 4s.'`; tradeoff `'Dorobanți și arcași de curte ceva mai firavi (54 și 34 viață, lovesc mai încet).'`; advice `'Intră tu primul în luptă: o lovitură de dorobanț moaie tot pâlcul dușman.'`
  - `oltenia`: strengths `'Pâlcuri iuți: 2× Pandur, 2× Haiduc călare (în Prezent Dacia vine singură), olteni harnici la 15 praz.'`; tradeoff `'Bătaie între ai tăi: 6+ ostași care stau degeaba 45s se iau la harță și pică unul (doi, de la 12 în sus).'`; advice `'Nu-i ține la poartă: trimite-i la atac sau pune-i la treabă — oltenii nu stau patru ore pe câmp.'`
  - `dobrogea`: strengths `'Marinari în perechi: 2× Marinar pe 20 pește, plus Cherhana și bonusurile de pe coastă.'`; tradeoff `'Dor de mare: departe de apă, vaduri și poduri (peste 6 pătrățele) lovesc cu −10%.'`; advice `'Luptă pe lângă Dunăre și mare; pe uscat adu și arbaletieri.'`
  - `otomani`: `{ strengths: '', tradeoff: '', advice: '' }`
- After `PRIEST_SPECIAL_LINES`, export:

```ts
/** What a unit says when its #4d regional quirk fires (rendered as a bubble + matched voice clip). */
export const FACTION_QUIRK_LINES: Readonly<Record<FactionQuirkTag, readonly string[]>> = {
  stubborn1: ['Și vrei, wăi?'],
  stubborn2: ['Și, și vrei, wăi?!'],
  stubbornUnlock: ['Hai wăi, atâta mă fuți cu cursorul la cap!'],
  coffee: ['Poate mâine după o cafă…', 'Mâine ne apucăm…'],
  brawl: ['Cu toată lumea ne batem, vere!', 'Nu stăm patru ore pe câmp!'],
  ciubuc: ['Hai să producem ceva pentru societate!'],
  intimidate: ['Bagă sabia-n teacă, că te tai singur!', 'Puterea intimidării!'],
  inland: ['Aici e modul practice, să prinzi regulile…', 'Să prinzi regulile, că marea-i departe!'],
};
```

- `src/data/military.ts`: change the import to `import { FACTIONS, type FactionId, type UnitDef, type UnitKind } from './factions';` and add `import { LAST_ERA } from './eras';` (`eras.ts` has no imports → no cycle). Add:

```ts
/** Oltenia's Era 4 Dacia 1300 tunată: a single car with the pre-#4d stats, not a 2× Haiduc pack. */
export const OLTENIA_ERA4_CAR = { hp: 80, costPrune: 38, costLemn: 15, trainTicks: 95 } as const;

/** The unit definition that actually applies in `era` (only Oltenia's Era 4 car differs from the data). */
export function unitEffectiveDef(faction: FactionId, kind: UnitKind, era: number): UnitDef {
  const def = FACTIONS[faction].units[kind];
  if (faction === 'oltenia' && kind === 'calaras' && era >= LAST_ERA) return { ...def, ...OLTENIA_ERA4_CAR, batchSize: 1 };
  return def;
}

/** Units spawned per queued slot of `kind` for `faction` in `era`. */
export function unitBatchSize(faction: FactionId, kind: UnitKind, era: number): number {
  return unitEffectiveDef(faction, kind, era).batchSize ?? 1;
}
```

- [ ] **Step 4: World types, snapshot & checksum (`src/sim/world.ts`)**

- Imports: add `type FactionQuirkTag` to the `../data/factions` import and `unitBatchSize, unitEffectiveDef` to the `../data/military` import (world.ts does not need `FACTION_QUIRK_LINES`). The new `World.unitBatchSize` method calls the module-level `unitBatchSize` import; no name clash.
- `Unit` (~264–317): add after `quirkTick`:
  `stubbornLeft: number;` (Moldova refusals still to come, 0..2), `intimidatedTicks: number;` (ticks of −20 % outgoing damage), `factionQuirkTick: number;` (#4d faction-quirk timer/cooldown; separate from `quirkTick`).
- `UnitSnapshot` (~319): add the 3 names to the `Omit<…>` list and `readonly stubbornLeft?: number; readonly intimidatedTicks?: number; readonly factionQuirkTick?: number;`.
- `Building` (~360): after `queueTabla` add `queueBatch?: number[]` (units per slot), `queuePrune?: number[]`, `queueLemn?: number[]` (food/wood paid per slot), aligned with `queue`.
- `BuildingSnapshot` (~401): add the 3 names to `Omit` and `readonly …?: readonly number[]`.
- `SimEvent` (~483, next to `militaryQuirk`): add the `factionQuirk` variant from Interfaces.
- `WorldSnapshot` (~540): `readonly olteniaBrawlTick?: number;`
- `World` fields (~643, after `tick = 0;`): `/** Oltenia idle-brawl accumulator (ticks), see stepOlteniaBrawl. */ olteniaBrawlTick = 0;`
- `toSnapshot()` (~679): add `olteniaBrawlTick: this.olteniaBrawlTick,`; in the building map copy `queueBatch`, `queuePrune`, `queueLemn` exactly like `queueCredinta` (units are spread with `...u`, so unit fields are copied automatically).
- `fromSnapshot()` (~757): `world.olteniaBrawlTick = snap.olteniaBrawlTick ?? 0;`; unit defaults `stubbornLeft: u.stubbornLeft ?? 0, intimidatedTicks: u.intimidatedTicks ?? 0, factionQuirkTick: u.factionQuirkTick ?? 0,`; building copies like `queueCredinta`.
- `checksum()` (~4455): after `values.push(this.fog.exploredChecksum());` push `this.olteniaBrawlTick`; in the unit tuple after `u.quirkTick` push `u.stubbornLeft, u.intimidatedTicks, u.factionQuirkTick`; after the `queueTabla` loop:

```ts
for (const arr of [b.queueBatch, b.queuePrune, b.queueLemn]) {
  values.push(arr?.length ?? 0);
  if (arr) for (const v of arr) values.push(v);
}
```

- `spawnUnit()` (~1565): initialise `stubbornLeft: 0, intimidatedTicks: 0, factionQuirkTick: 0`; replace `const def = FACTIONS[faction].units[kind];` with `const def = unitEffectiveDef(faction, kind, this.era[faction]);`.
- `unitCost()` (~1261) and `trainTime()` (~1298): read the def via `unitEffectiveDef(faction, kind, this.era[faction])`.
- `stepUnit()` (~2805), right after `if (unit.cooldown > 0) unit.cooldown--;`:

```ts
// #4d faction-quirk timers keep ticking while drinking, stunned or bowing.
if (unit.factionQuirkTick > 0) unit.factionQuirkTick--;
if (unit.intimidatedTicks > 0) unit.intimidatedTicks--;
```

- Priest conversion (~3216, after `target.quirkTick = 0;`): `target.stubbornLeft = 0; target.factionQuirkTick = 0; target.intimidatedTicks = 0;`

- [ ] **Step 5: Exact pack queue plumbing (`src/sim/world.ts`)**

Replace the module helpers at the bottom (~4558–4571):

```ts
function pushQueuePaid(
  arr: number[] | undefined,
  queueLen: number,
  amount: number,
  fill: number | ((index: number) => number) = 0,
): number[] {
  const target = arr ?? [];
  // Pre-#4d saves may lack an array for slots queued earlier: pad them first.
  while (target.length < queueLen) target.push(typeof fill === 'number' ? fill : fill(target.length));
  target.push(amount);
  return target;
}

function shiftQueuePaid(arr: number[] | undefined, queueLen: number): number | undefined {
  return arr && arr.length === queueLen ? arr.shift() : undefined;
}
```

Add public queries next to `canTrain` (replace private `queuedUnits`, ~1442):

```ts
/** Units waiting in `building`'s queue, packs counted fully; optionally only of `kind`. */
queuedUnitsAt(building: Building, kind?: UnitKind): number {
  const batches =
    building.queueBatch && building.queueBatch.length === building.queue.length ? building.queueBatch : undefined;
  let n = 0;
  for (let i = 0; i < building.queue.length; i++) {
    if (kind === undefined || building.queue[i] === kind) n += batches?.[i] ?? 1;
  }
  return n;
}

queuedUnits(faction: FactionId): number {
  let n = 0;
  for (const b of this.buildings) if (b.faction === faction) n += this.queuedUnitsAt(b);
  return n;
}

/** Units one queued slot of `kind` will spawn for `faction` right now. */
unitBatchSize(faction: FactionId, kind: UnitKind): number {
  return unitBatchSize(faction, kind, this.era[faction]);
}
```

`canTrain` (~1438): replace `this.unitCount(faction) + this.queuedUnits(faction) < this.unitCap(faction)` with `this.unitCount(faction) + this.queuedUnits(faction) + this.unitBatchSize(faction, wanted) <= this.unitCap(faction)`.

`apply` → `case 'train'` (~1911–1916): after the existing three `pushQueuePaid` lines and before `building.queue.push(kind)`:

```ts
// #4d: record the exact pack and food/wood paid; pre-#4d slots were single units at today's price.
const faction = command.faction;
building.queueBatch = pushQueuePaid(building.queueBatch, queueLen, this.unitBatchSize(faction, kind), 1);
building.queuePrune = pushQueuePaid(building.queuePrune, queueLen, cost.prune, (i) => this.unitCost(faction, building.queue[i]!).prune);
building.queueLemn = pushQueuePaid(building.queueLemn, queueLen, cost.lemn, (i) => this.unitCost(faction, building.queue[i]!).lemn);
```

`applyCancelQueue` (~2162): pop `paidPrune`/`paidLemn` with `popQueuePaid` and `popQueuePaid(building.queueBatch, queueLen)` alongside the existing three, then refund `paidPrune ?? cost.prune` and `paidLemn ?? cost.lemn`.

`stepBuilding` training block (~3989–4025) becomes:

```ts
if (building.trainLeft <= 0) {
  const queueLen = building.queue.length;
  shiftQueuePaid(building.queueCredinta, queueLen);
  shiftQueuePaid(building.queueFier, queueLen);
  shiftQueuePaid(building.queueTabla, queueLen);
  shiftQueuePaid(building.queuePrune, queueLen);
  shiftQueuePaid(building.queueLemn, queueLen);
  // The pack paid for at enqueue time (legacy pre-#4d slots: single units).
  const batch = shiftQueuePaid(building.queueBatch, queueLen) ?? 1;
  const kind = building.queue.shift()!;
  // Step out onto free tiles, not onto somebody's head.
  const taken = new Set<number>();
  for (const u of this.units) taken.add(this.tileOf(u));
  const peasantIds: number[] = [];
  const fighters: Unit[] = [];
  for (let n = 0; n < batch; n++) {
    const spot = nearestPassable(this.map, building.tx + (def.size >> 1), building.ty + def.size, taken, factionCode(building.faction));
    if (spot === -1) break; // no room: as before #4d, whatever cannot step out is lost
    taken.add(spot);
    const sx = spot % this.map.width;
    const unit = this.spawnUnit(building.faction, sx, (spot - sx) / this.map.width, kind);
    this.events.push({ type: 'trained', unitId: unit.id });
    if (unit.kind === 'taran') peasantIds.push(unit.id);
    else fighters.push(unit);
  }
  if (building.rally) {
    const { tx, ty } = building.rally;
    if (peasantIds.length > 0) this.applyAct({ type: 'act', faction: building.faction, unitIds: peasantIds, tx, ty });
    if (fighters.length > 0) this.orderAttackMove(fighters, tx, ty);
  }
  const next = building.queue[0];
  building.trainLeft = next ? this.trainTime(building.faction, next) : 0;
}
```

- [ ] **Step 6: Run tests**

Run: `npx.cmd vitest run tests/asymmetry.test.ts` → PASS. Then `npm.cmd run typecheck` and `npm.cmd test` → all green (this task is behaviour-neutral apart from exact refunds).

- [ ] **Step 7: Commit**

```powershell
git add src/data/factions.ts src/data/military.ts src/sim/world.ts tests/asymmetry.test.ts
git commit -m "feat(sim,data): add #4d pack queue plumbing, quirk fields, exact refunds and snapshot parity" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Pack Economies, 5 Regional Profiles, Ardeal Gospodari, Moldova Stubborn Peasants & AI Pack Arithmetic

This is the largest task on purpose (see Resolved Ambiguity 13): these pieces only keep the existing AI suite green together.

**Files:**
- Modify: `src/data/factions.ts` (5 unit profiles, Ardeal `gatherRatePercent`/`carryBonus`)
- Modify: `src/data/military.ts` (`unitMetalBaseCost` Moldova rifle pack, Moldova stubborn constants)
- Modify: `src/sim/world.ts` (`stepGather` rate/carry, `checkMoldovaStubborn`, `obedient`, `apply` `move`, `applyAct(…, fromRally)`, `applyBuild`, `applyBuildLine`, rally call, anti-freeze in `stepUnit`)
- Modify: `src/ai/skirmish.ts` (`growEconomy`, `raiseArmy`)
- Modify: `tests/asymmetry.test.ts`, `tests/sim.test.ts`, `tests/metal.test.ts`, `tests/radial.test.ts`

**Interfaces:**
- Consumes: Task 1 queue plumbing, `World.queuedUnitsAt`, `World.unitBatchSize`, `unitEffectiveDef`.
- Produces in `src/data/military.ts`: `MOLDOVA_RIFLE_PACK_FIER = 6`, `MOLDOVA_STUBBORN_ONE_IN = 4`, `MOLDOVA_STUBBORN_REFUSE_TICKS = 35`, `MOLDOVA_STUBBORN_UNLOCK_IMMUNITY = 200`, `MOLDOVA_STUBBORN_AUTOCLEAR_IMMUNITY = 120`.
- Produces in `src/sim/world.ts`: `private checkMoldovaStubborn(unit: Unit): boolean`, `private obedient(units: Unit[]): Unit[]`, `private applyAct(command, fromRally = false)`.

- [ ] **Step 1: Write failing tests (append `describe('#4d Task 2 …')` to `tests/asymmetry.test.ts`)**

Packs & profiles (use `arena()` + the relevant `curte`/`tabara`/`poligon`/`grajd`/`mall`; give stock 500/500 unless stated):
1. **Profiles:** `FACTIONS.moldova.units.taran` `{ hp: 20, costPrune: 36, trainTicks: 110, batchSize: 3 }`; Moldova `ostas` `{ hp: 40, damage: 7, costPrune: 36, costLemn: 12, trainTicks: 100, batchSize: 3 }`; Moldova `arcas` `{ hp: 28, damage: 7, costPrune: 36, costLemn: 24, trainTicks: 105, batchSize: 2 }`; Ardeal `taran` `{ name: 'Gospodar', hp: 45, damage: 3, costPrune: 22, trainTicks: 100 }` and `FACTIONS.ardeal.gatherRatePercent === 135`, `carryBonus === 2`; Oltenia `taran` `{ hp: 25, damage: 4, costPrune: 15, trainTicks: 70 }`, `ostas` `{ hp: 48, damage: 8, costPrune: 30, costLemn: 8, trainTicks: 95, batchSize: 2 }`, `calaras` `{ hp: 72, damage: 10, costPrune: 64, costLemn: 24, trainTicks: 115, speedPercent: 160, batchSize: 2 }`; Țara `ostas` `{ hp: 54, damage: 7 }`, `arcas` `{ hp: 34, damage: 6 }`; Dobrogea `ostas` `{ hp: 36, damage: 6, costPrune: 20, costLemn: 6, trainTicks: 85, batchSize: 2 }`.
2. **Moldova peasant pack:** court trains `taran` → `unitCost` `{ prune: 36, lemn: 0, … }`; after `trainTime === 110` ticks exactly 3 new `taran` appear **in the same tick**, 3 `trained` events, on 3 distinct tiles; each `hp 20`.
3. **Other packs:** Moldova `ostas` → +3; Moldova Era 2 `arcas` → `unitCost` `{ prune: 36, lemn: 24, fier: 6 }` (Era 3 `{18, 12, 3}`, Era 4 `{54, 36, 9}`) → +2 `arcas` (`unitDisplayName` → `Pușcaș`); Dobrogea `ostas` → +2; Oltenia `ostas` → +2; Oltenia Era 1 `calaras` → +2 with `hp 72`.
4. **Oltenia Era 4 car:** `world.era.oltenia = 4` → `unitBatchSize('oltenia','calaras') === 1`, `unitCost` `{ prune: 57, lemn: 23, fier: 0, tabla: 5 }`, `trainTime === 95`, spawns exactly 1 unit with `hp 80`.
5. **Cross-era pack (Review Focus 1):** Oltenia Era 3 `calaras` costs `32P/12L`; enqueue (stock 100/100 → 68/88), `world.era.oltenia = 4`; (a) cancel → stock back to exactly 100/100 (not 57/23); (b) in a second world, let it finish (`trainLeft` was 230) → exactly 2 `calaras` spawn, each `hp 80`.
6. **Cap gating (Review Focus 2):** Moldova court, base cap 24: with 21 units `canTrain(court,'taran')` true, with 22 false; with 18 units and one pack already queued (`queuedUnits('moldova') === 3`) true, with 19 false. Ardeal (batch 1) still allowed at 23.
7. **Legacy Moldova slot:** queue a Moldova `taran`, snapshot, delete `queueBatch` from the building, restore → finishes as exactly **1** peasant.
8. **Ardeal gather/carry:** wood map (`'....ff'` style). Count ticks spent in `order.phase === 'working'` until `carryAmount > 0`: Ardeal Gospodar `31` (rate `floor(10*135/100)=13`, `ceil(400/13)`) and carries `7`; a Dobrogea peasant `40` ticks and `5`; Ardeal with `world.researched.ardeal.push('topor')` carries `9`.

Stubborn peasants (Review Focus 3; use a Moldova court at (34,2) and peasants spawned near it; issue `move` commands to open grass):
9. **Stage 1 roll:** with `world.step()` once first (so `tick > 0`), loop up to 40 times: issue `move` to one fresh peasant (`factionQuirkTick 0`), `step()`, collect events; stop at the first `stubborn1`. Assert it occurred, that tick's order stayed `idle` with empty `path`, `stubbornLeft === 2`, `factionQuirkTick === 34` (35 set, decremented in the same step).
10. **Full nag sequence:** continuing from 9, issue `move` → `stubborn2` event, still idle, `stubbornLeft 1`; issue `move` again → `stubbornUnlock` event, `order.type === 'move'`, `path.length > 0`, `stubbornLeft 0`, `factionQuirkTick` `199`; for the next 150 ticks every `move` is obeyed and emits no `stubborn*` event and does not advance the RNG (`world.toSnapshot().rngState` unchanged across those commands).
11. **Auto-clear:** set `p.stubbornLeft = 2; p.factionQuirkTick = 35` manually, `run(world, 34)` → still `stubbornLeft 2` with `factionQuirkTick 1`; one more `step()` → `stubbornLeft 0`, `factionQuirkTick 120`.
12. **Exemptions:** (a) commands applied in the very first `step()` (`tick === 0`) never refuse and `rngState` is unchanged; (b) with `stubbornLeft = 2` forced, a `garrison` command into the court and an `act` on a done Moldovan `turn` (`describeTarget` returns `'garrison'` only for `turn`/`biserica`/monuments — an `act` on the court is a plain `'move'`) both succeed (`order.type === 'garrison'`) and leave `stubbornLeft === 2`; (c) rally: set `rally` on a forest tile, train a pack at `tick > 0` → all 3 newborns get `gather` orders, zero `factionQuirk` events, `rngState` unchanged by the spawn tick; (d) `build`: forced `stubbornLeft = 2` → the `casa` blueprint is placed and paid, the builder refuses (`stubborn2`), next `act` on the site → `stubbornUnlock` and he builds.
13. **Non-Moldovans never refuse:** 40 `move`s to an Ardeal peasant → zero `factionQuirk` events, `rngState` unchanged.

AI (Review Focus 4):
14. **No 3× peasant over-training:** `new World({ seed: 1600, haraci: false })` (real map), one `new SkirmishAi('moldova')`, `world.stock.moldova.prune = 500`; for 400 ticks step + `think` every `AI_THINK_EVERY`; track `max(unitCount('moldova','taran') + queuedUnitsAt(court,'taran'))` → `<= 6` (normal `wantedPeasants`), and final peasant count `=== 6`.
15. **No army overshoot:** Moldova with done `tabara`, `poligon`, `grajd`, 6 peasants, stock 900/900, `new SkirmishAi('moldova', { attacks: false })`, 600 ticks → non-priest fighters `<= 6` (`FIRST_WAVE 4 + HOME_GUARD 2`), and at least one `calaras` trained.

- [ ] **Step 2: Run to confirm failure**

Run: `npx.cmd vitest run tests/asymmetry.test.ts` → FAIL (old stats, batch 1, no stubborn logic, AI counts slots).

- [ ] **Step 3: Profiles (`src/data/factions.ts`, `src/data/military.ts`)**

Apply exactly the numbers of test 1 (other fields unchanged): Ardeal `taran` (~220) incl. `name: 'Gospodar'` and `gatherRatePercent: 135, carryBonus: 2` on `FACTIONS.ardeal`; Moldova `taran` (~340), `ostas` (~342), `arcas` (~347); Țara `ostas` (~451), `arcas` (~457); Dobrogea `ostas` (~539); Oltenia `taran` (~614), `ostas` (~615), `calaras` (~630). In `unitMetalBaseCost` (`military.ts` ~217):

```ts
case 'arcas':
  if (era < 2) return { fier: 0, tabla: 0 };
  // Moldova's 2× Pușcaș pack buys its iron in bulk: 6, not 2 × 4.
  return { fier: faction === 'moldova' ? MOLDOVA_RIFLE_PACK_FIER : 4, tabla: 0 };
```

- [ ] **Step 4: Ardeal gather/carry (`stepGather`, ~3767–3777)**

After the monument `gatherBonus` line: `const factionRate = FACTIONS[unit.faction].gatherRatePercent ?? 100; if (factionRate !== 100) rate = Math.floor((rate * factionRate) / 100);`. Add `+ (FACTIONS[unit.faction].carryBonus ?? 0)` to `carry`.

- [ ] **Step 5: Moldova stubborn peasants (`src/sim/world.ts`)**

Add near `applyAct`:

```ts
/**
 * #4d Moldova „Și vrei, wăi?”: a direct order to a Moldovan peasant may be refused twice before he gives in.
 * Rolls `this.rng` only while applying commands (like bribe/rezolva), in ownUnits() id order, so lockstep peers agree.
 * Returns whether the peasant obeys this order.
 */
private checkMoldovaStubborn(unit: Unit): boolean {
  if (unit.faction !== 'moldova' || unit.kind !== 'taran' || unit.hp <= 0) return true;
  if (unit.stubbornLeft === 2) {
    unit.stubbornLeft = 1;
    unit.factionQuirkTick = MOLDOVA_STUBBORN_REFUSE_TICKS;
    this.events.push({ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'stubborn2' });
    return false;
  }
  if (unit.stubbornLeft === 1) {
    unit.stubbornLeft = 0;
    unit.factionQuirkTick = MOLDOVA_STUBBORN_UNLOCK_IMMUNITY;
    this.events.push({ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'stubbornUnlock' });
    return true;
  }
  if (unit.factionQuirkTick === 0 && this.tick > 0 && this.rng.int(MOLDOVA_STUBBORN_ONE_IN) === 0) {
    unit.stubbornLeft = 2;
    unit.factionQuirkTick = MOLDOVA_STUBBORN_REFUSE_TICKS;
    this.events.push({ type: 'factionQuirk', faction: 'moldova', unitId: unit.id, tag: 'stubborn1' });
    return false;
  }
  return true;
}

private obedient(units: Unit[]): Unit[] {
  return units.filter((u) => this.checkMoldovaStubborn(u));
}
```

Wire it in (only these call sites):
- `apply` `case 'move'` (~1874): `this.orderMove(this.obedient(this.ownUnits(command.faction, command.unitIds)), command.tx, command.ty);`
- `applyAct` (~1977): signature `private applyAct(command: Extract<Command, { type: 'act' }>, fromRally = false): void`; compute `kind` first, then `const all = this.ownUnits(...); const units = fromRally || kind === 'garrison' ? all : this.obedient(all);`.
- `applyBuild` (~2104) and `applyBuildLine` (~2132): iterate `this.obedient(this.ownUnits(...))` (blueprints are still placed and paid).
- Rally in `stepBuilding` (Task 1 code): pass `true` as the second `applyAct` argument.
- Do **not** touch `garrison`, `attack`, `attackMove`, `convert`.
- `stepUnit`, directly after the Task 1 timer lines:

```ts
if (unit.stubbornLeft > 0 && unit.factionQuirkTick === 0) {
  // Nobody nagged him again within 3.5s: he calms down by himself (keeps SkirmishAi economies moving).
  unit.stubbornLeft = 0;
  unit.factionQuirkTick = MOLDOVA_STUBBORN_AUTOCLEAR_IMMUNITY;
}
```

- [ ] **Step 6: AI pack arithmetic (`src/ai/skirmish.ts`)**

- `growEconomy` (~163): `const coming = world.queuedUnitsAt(nursery, 'taran');`
- `raiseArmy`: smecher (~495) `world.queuedUnitsAt(mall, 'smecher')`; preot (~508) `world.queuedUnitsAt(church, 'preot')`; `totalQueued` (~521) `(camp ? world.queuedUnitsAt(camp) : 0) + (range ? … ) + (stable ? … ) + (siege ? … )`; `countWithQueue` (~531) `buildings.reduce((sum, b) => sum + world.queuedUnitsAt(b, kind), 0)`.
- `canAffordWithReserve` (~544): `kind === 'ostas' || (kind === 'calaras' && nC === 0)` (first cavalry exempt from the wood reserve at any tick — packs push `grajd` past tick 1350).
- Candidate loop (~585), after `if (!c.b || c.b.queue.length >= 2 || c.b.researching) continue;`:

```ts
// A pack must not push the army past the wave cap (Moldova 3× Răzeș would otherwise crowd out cavalry).
if (fighters.length + totalQueued > 0 && fighters.length + totalQueued + world.unitBatchSize(faction, c.kind) > cap) continue;
```

- [ ] **Step 7: Update existing tests (exact list from the prototype run)**

- `tests/sim.test.ts` ~357 `trains a peasant for plums`: `15` → `8` (`// #4d: 30 − 22 Gospodar`).
- ~738 `Epoca de Aur: half price, twice the queue`: Moldova peasant pack → `unitCost` `{ prune: 18, … }`, `trainTime === 220`, `world.stock.moldova.prune = 18`, after `run(world, 100)` count `0`, then `run(world, 125)` count `3` (the pack). `buildingCost('moldova','livada')` stays `15`.
- ~765/772 `today the court trains nobody`: `23` → `33`, `500 - 23 - 120` → `500 - 33 - 120` (`ceil(22 × 1.5)`).
- ~2450 `priest first-unit Faith waiver`: Ardeal taran `{ prune: 22, … }`.
- ~3216–3226 (Moldova A8 speed): before each `move` to `mPeasantBase` / `mPeasantFast` set `.factionQuirkTick = 1_000_000` (`// #4d: pin stubborn immunity; this test measures A8 speed`).
- ~3257 (Catedrala carry): `7` → `9` (`// #4d: 5 base + 2 Gospodar + 2 Catedrala`).
- ~4060–4117 `defines all 4 new military units`: update the `toMatchObject` spot-checks for Moldova `arcas`, Țara `arcas`, Oltenia `calaras` to the test-1 values.
- `tests/metal.test.ts` ~294/310–313: Moldova `arcas` metal → `unitMetalBaseCost('moldova','arcas',2)` `{ fier: 6 }`; `checkUnitMetal('moldova', 2|3|4, 'arcas', 6|3|9, 0)`; add the same generic checks for `'tara'` (`4`, `2`, `6`) so the base rifle cost keeps coverage.
- `tests/radial.test.ts` ~764: `expect(arcasBtn?.detail).toBe('36 perje, 24 lemn, 6 fier');`
- Rule for anything else: a test that issues `move`/`act`/`build`/`buildLine` to a Moldovan peasant after tick 0 and is not about stubbornness → pin `factionQuirkTick = 1_000_000` on that peasant.

- [ ] **Step 8: Run the full suite**

Run: `npx.cmd vitest run tests/asymmetry.test.ts`, then `npm.cmd run typecheck`, then `npm.cmd test`.
Expected: all green. The prototype was green with exactly the code above. If one of the AI integration tests (`AI faith awareness` ~2700, `SkirmishAi builds poligon, grajd … combined-arms` ~4756, `four AIs settle in` ~1032, `metal.test.ts` ~720/~755, `builds an economy … for either faction`, `quiet AI neighbour`) still fails, first diff your code against the snippets (common culprits: missing `taken.add(spot)`, rally not passing `fromRally = true`, stubborn rolled for non-peasants or at tick 0, `queuedUnitsAt` alignment). To inspect, write a throw-away `tests/diag-ai.test.ts` that prints `world.tick`, the AI faction's stock, unit counts by kind and `buildings.map(b => b.kind + (b.done ? '' : '*'))` every 100 ticks (use `process.stderr.write`, vitest silences `console.log` here), compare with `git stash` baseline, then **delete the file**. Do not loosen the AI tests; if still red, report BLOCKED with the diag output.

- [ ] **Step 9: Commit**

```powershell
git add src/data/factions.ts src/data/military.ts src/sim/world.ts src/ai/skirmish.ts tests/asymmetry.test.ts tests/sim.test.ts tests/metal.test.ts tests/radial.test.ts
git commit -m "feat(sim,ai,data): add regional pack economies, Ardeal Gospodari and Moldova stubborn peasants" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Ardeal Coffee Breaks & Țara Ciubuc

**Files:**
- Modify: `src/data/military.ts` (constants), `src/sim/world.ts` (`spawnUnit`, `stepUnit`, `stepGather`), `tests/asymmetry.test.ts`

**Interfaces:**
- Produces: `ARDEAL_COFFEE_FIRST_BASE = 200`, `ARDEAL_COFFEE_FIRST_SPREAD = 300`, `ARDEAL_COFFEE_EVERY = 500`, `ARDEAL_COFFEE_PAUSE = 25`, `TARA_CIUBUC_ONE_IN = 5`; events `coffee`, `ciubuc`.

- [ ] **Step 1: Write failing tests**

1. **Stagger:** spawning Ardeal peasants (fresh and via ungarrison `back`) sets `factionQuirkTick === 200 + ((id * 37) % 300)`; other factions/kinds `0`.
2. **Coffee fires only while working:** Ardeal peasant on wood (`order.phase === 'working'`), set `factionQuirkTick = 1`, `step()` → one `coffee` event (`unitId` = him), `bowPause === 25`, `factionQuirkTick === 500`, and `order.work` does not decrease for the next 25 ticks. Same on a build site (`order.type === 'build'`, phase `'working'`). An idle Ardeal peasant with `factionQuirkTick 0` gets no coffee and stays at `0`.
3. **Throughput still wins:** one Ardeal and one Dobrogea peasant chop identical forests next to their own courts for 2000 ticks → Ardeal `lemn` gained > Dobrogea gained × 1.15 (7 vs 5 per trip and 31 vs 40 work ticks, minus Ardeal's 80 % walking speed and coffee; keep the forests adjacent to the courts).
4. **Ciubuc:** a Țara peasant chops next to the Țara court for 3000 ticks; track deliveries `d` (transitions of `carryAmount` from `> 0` to `0` while `order.type === 'gather'`) and `ciubuc` events `c` → `lemn gained === 5 * d + c`, `c >= 1`, `c < d`, every event has `faction 'tara'` and `unitId` = the peasant. A Dobrogea control peasant emits zero `ciubuc`.

- [ ] **Step 2: Run to confirm failure** — `npx.cmd vitest run tests/asymmetry.test.ts` → FAIL.

- [ ] **Step 3: Implement**

- `spawnUnit`: compute `const id = back?.id ?? this.nextId++;` before the object literal (keeps the `nextId`/RNG order identical) and set `factionQuirkTick: faction === 'ardeal' && kind === 'taran' ? ARDEAL_COFFEE_FIRST_BASE + ((id * 37) % ARDEAL_COFFEE_FIRST_SPREAD) : 0`.
- `stepUnit`, right after the `bowPause` early-return block (~2836) and before the Era-4 `calaras` quirk block:

```ts
if (
  unit.faction === 'ardeal' &&
  unit.kind === 'taran' &&
  unit.factionQuirkTick === 0 &&
  (unit.order.type === 'gather' || unit.order.type === 'build') &&
  unit.order.phase === 'working'
) {
  // „Poate mâine după o cafă…” — a 2.5s breather every 50s of work.
  unit.bowPause = ARDEAL_COFFEE_PAUSE;
  unit.factionQuirkTick = ARDEAL_COFFEE_EVERY;
  this.events.push({ type: 'factionQuirk', faction: 'ardeal', unitId: unit.id, tag: 'coffee' });
  return;
}
```

- `stepGather` delivery (~3802), before adding the load:

```ts
if (unit.carryAmount > 0 && unit.faction === 'tara' && this.rng.int(TARA_CIUBUC_ONE_IN) === 0) {
  this.stock.tara[unit.carryKind] += 1; // „Hai să producem ceva pentru societate!”
  this.events.push({ type: 'factionQuirk', faction: 'tara', unitId: unit.id, tag: 'ciubuc' });
}
```

Determinism note: the ciubuc roll adds `World.rng` draws on every Țara delivery, which shifts later RNG-driven outcomes (scandal gaps, misfires) in long matches. The prototype suite stayed green; if a pinned-seed test drifts, update only values that are RNG-derived and note `// #4d: ciubuc RNG draws` — never weaken a behaviour check.

- [ ] **Step 4: Run** — `npx.cmd vitest run tests/asymmetry.test.ts`, `npm.cmd run typecheck`, `npm.cmd test` → green.

- [ ] **Step 5: Commit**

```powershell
git add src/data/military.ts src/sim/world.ts tests/asymmetry.test.ts
git commit -m "feat(sim): add Ardeal coffee breaks and Țara ciubuc deliveries" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Oltenia Friendly Idle Brawl

**Files:**
- Modify: `src/data/military.ts` (constants), `src/sim/world.ts` (`step`, `stepOlteniaBrawl`, `olteniaEnemyNear`), `tests/asymmetry.test.ts`

**Interfaces:**
- Produces: `OLTENIA_BRAWL_CHECK_EVERY = 50`, `OLTENIA_BRAWL_MIN_IDLE = 6`, `OLTENIA_BRAWL_DOUBLE_AT = 12`, `OLTENIA_BRAWL_TICKS = 450`, `OLTENIA_BRAWL_ENEMY_RADIUS_SUB = 8 * TILE_SUB`, `OLTENIA_BRAWL_BRUISE = 15`; event `brawl` with `count`.

- [ ] **Step 1: Write failing tests** (`arena()`, Oltenian court at (2,2), N Oltenian `ostas` spawned on a row around x 20–31, y 12)

1. **6 idle → 1 drop at exactly 45s:** `run(world, 400)` → 6 alive, `olteniaBrawlTick === 400` (checks at ticks 0, 50 … 350); next `step()` → 5 alive, exactly one `died` event for the lowest-id fighter (all at 48 hp), next-lowest id at `48 − 15 = 33` hp, one `brawl` event with `count 1` and `unitId` = highest id, `olteniaBrawlTick === 0`.
2. **12 idle → 2 drops**, `count 2`.
3. **Peaceful:** same setup with `arena(grass(), { peaceful: true })`, 2000 ticks → no deaths, `olteniaBrawlTick === 0`.
4. **Enemy within 8 tiles:** a Moldovan `ostas` with `bowPause = 100_000` 7 tiles from the nearest Oltenian (outside the 5-tile aggro) → 1000 ticks, no deaths, `olteniaBrawlTick === 0`. Same with only a Moldovan `casa` 7 tiles away.
5. **Movement resets:** `run(world, 301)` (`olteniaBrawlTick 350`), `move` 3 fighters 15 tiles away, `run(world, 50)` → `olteniaBrawlTick === 0`.
6. **No court → no brawl:** same 6 fighters without the Oltenian court → nothing.
7. **Snapshot mid-count:** snapshot at tick 300, restore, step both 200 ticks → identical checksums and the same deaths.

- [ ] **Step 2: Run to confirm failure.**

- [ ] **Step 3: Implement (`src/sim/world.ts`)**

In `step()` (~1813), between the `stepBuilding` loop and `this.removeDead();`:

```ts
if (!this.peaceful && this.tick % OLTENIA_BRAWL_CHECK_EVERY === 0) this.stepOlteniaBrawl();
```

```ts
/** #4d: Oltenians idling together too long start a "friendly" brawl (removeDead emits the deaths). */
private stepOlteniaBrawl(): void {
  const idle = this.courtOf('oltenia')
    ? this.units.filter(
        (u) =>
          u.faction === 'oltenia' && u.hp > 0 && isFighter(u.kind) && u.order.type === 'idle' &&
          u.stun === 0 && u.drink === 0 && u.bowPause === 0 && u.expires === 0,
      )
    : [];
  if (idle.length < OLTENIA_BRAWL_MIN_IDLE || this.olteniaEnemyNear(idle)) {
    this.olteniaBrawlTick = 0;
    return;
  }
  this.olteniaBrawlTick += OLTENIA_BRAWL_CHECK_EVERY;
  if (this.olteniaBrawlTick < OLTENIA_BRAWL_TICKS) return;
  this.olteniaBrawlTick = 0;
  idle.sort((a, b) => a.hp - b.hp || a.id - b.id);
  const toDrop = idle.length >= OLTENIA_BRAWL_DOUBLE_AT ? 2 : 1;
  for (let i = 0; i < toDrop; i++) idle[i]!.hp = 0;
  const buddy = idle[toDrop]!;
  buddy.hp = Math.max(1, buddy.hp - OLTENIA_BRAWL_BRUISE);
  const winner = idle[idle.length - 1]!;
  this.events.push({ type: 'factionQuirk', faction: 'oltenia', unitId: winner.id, tag: 'brawl', count: toDrop });
}

private olteniaEnemyNear(units: readonly Unit[]): boolean {
  const r2 = OLTENIA_BRAWL_ENEMY_RADIUS_SUB * OLTENIA_BRAWL_ENEMY_RADIUS_SUB;
  for (const o of this.units) {
    if (o.hp <= 0 || !this.areHostile('oltenia', o.faction)) continue;
    for (const u of units) if (distSq(u.x, u.y, o.x, o.y) <= r2) return true;
  }
  for (const b of this.buildings) {
    if (b.hp <= 0 || !this.areHostile('oltenia', b.faction)) continue;
    for (const u of units) if (this.reachSq(u, { building: b }) <= r2) return true;
  }
  return false;
}
```

- [ ] **Step 4: Run** — targeted, typecheck, full suite → green (prototype: no existing test affected).

- [ ] **Step 5: Commit**

```powershell
git add src/data/military.ts src/sim/world.ts tests/asymmetry.test.ts
git commit -m "feat(sim): add Oltenia friendly idle brawl" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Țara Intimidation Aura & Dobrogea Inland Homesickness

**Files:**
- Modify: `src/data/military.ts` (constants), `src/sim/world.ts` (`hit`), `tests/asymmetry.test.ts`, `tests/sim.test.ts`

**Interfaces:**
- Produces: `INTIMIDATED_DAMAGE_PERCENT = 80`, `TARA_INTIMIDATE_RADIUS_SUB = Math.floor(3.5 * TILE_SUB)` (896), `TARA_INTIMIDATE_TICKS = 40`, `TARA_INTIMIDATE_COOLDOWN = 120`, `DOBROGEA_INLAND_RADIUS_TILES = 6`, `DOBROGEA_INLAND_DAMAGE_PERCENT = 90`, `DOBROGEA_INLAND_COOLDOWN = 180`; events `intimidate`, `inland`.

- [ ] **Step 1: Write failing tests**

Measure one hit by issuing `attack` with attacker and target 1 tile apart and stepping until the target's `hp` changes (≤ 20 steps). Freeze targets/bystanders with `bowPause = 100_000` (they still take damage); give a long-lived target `hp = maxHp = 1000`.
1. **Intimidation trigger:** Țara `ostas` T at (10,5) hits Moldovan `ostas` M1 at (11,5): damage exactly `7` (T is not intimidated; Țara's rival is Ardeal), one `intimidate` event (`unitId` T); M1 and Moldovan M2 at (13,5) have `intimidatedTicks` in `[35, 40]`; Moldovan M3 at (15,5) `0`; a Dobrogean unit at (10,6) after `world.setAllied('tara','dobrogea', true)` `0`; `T.factionQuirkTick` in `[110, 120]`; `T.quirkTick === 0`. Keep hitting 100 ticks → still 1 event; after `factionQuirkTick` reaches 0, the next hit emits a 2nd event.
2. **−20 % while intimidated:** Moldovan `ostas` (7 dmg) vs a Dobrogean `ostas` (non-rival): `intimidatedTicks = 40` → `5`; control `7`.
3. **Inland:** map with water columns at x 0–1. Dobrogean `ostas` D1 at (4,5) → Moldovan target loses `6`, no `inland` event; D2 at (30,5) → `5` (`floor(6*90/100)`) plus one `inland` event, `D2.factionQuirkTick` in `[170, 180]`; a third Dobrogean inland but with `world.map.bridge[idx] = 1` set on a tile ≤ 6 tiles away → `6`.
4. **Stacking order:** an intimidated inland Dobrogean `ostas` deals `floor(floor(6*80/100)*90/100) = floor(4*0.9) = 3`.

- [ ] **Step 2: Run to confirm failure.**

- [ ] **Step 3: Implement in `hit()`** (~3416), right after `if (this.hasEnemySmecherNearby(attacker)) damage = …;`:

```ts
// #4d: an intimidated attacker hits 20% softer.
if (attacker.intimidatedTicks > 0) damage = Math.max(1, Math.floor((damage * INTIMIDATED_DAMAGE_PERCENT) / 100));
// #4d Dobrogea: far from water, fords and bridges the sailors fight homesick.
if (
  attacker.faction === 'dobrogea' &&
  isFighter(attacker.kind) &&
  !this.unitNearTerrain(attacker, DOBROGEA_INLAND_RADIUS_TILES, (idx, t) => t === Terrain.Water || t === Terrain.Ford || this.map.bridge[idx] === 1)
) {
  damage = Math.max(1, Math.floor((damage * DOBROGEA_INLAND_DAMAGE_PERCENT) / 100));
  if (attacker.factionQuirkTick === 0) {
    attacker.factionQuirkTick = DOBROGEA_INLAND_COOLDOWN;
    this.events.push({ type: 'factionQuirk', faction: 'dobrogea', unitId: attacker.id, tag: 'inland' });
  }
}
// #4d Țara „Bagă sabia-n teacă!”: the first blow in 12s cows every enemy within 3.5 tiles for 4s.
if (attacker.faction === 'tara' && isFighter(attacker.kind) && attacker.factionQuirkTick === 0) {
  attacker.factionQuirkTick = TARA_INTIMIDATE_COOLDOWN;
  const r2 = TARA_INTIMIDATE_RADIUS_SUB * TARA_INTIMIDATE_RADIUS_SUB;
  for (const eu of this.units) {
    if (eu.hp <= 0 || !this.areHostile('tara', eu.faction)) continue;
    if (distSq(attacker.x, attacker.y, eu.x, eu.y) <= r2) eu.intimidatedTicks = Math.max(eu.intimidatedTicks, TARA_INTIMIDATE_TICKS);
  }
  this.events.push({ type: 'factionQuirk', faction: 'tara', unitId: attacker.id, tag: 'intimidate' });
}
```

(The Țara `arcas` misfire early-return above stays first, so a misfire never intimidates.)

- [ ] **Step 4: Update existing tests (prototype-verified)**

- `tests/sim.test.ts` ~4276 (`applies combat triangle counters…`, inland Dobrogean `calaras` vs `arcas`): `14` → `12` (`// #4d: inland floor(10*90/100)=9, then 9*140% = 12`).
- ~4593 (`triggers all regional military quirks…`, "inland base 6"): `6` → `5` (`// #4d: inland −10%`). The coastal arbaletier expectation is unchanged.
- ~4752 (converted `tun` → 70) must already pass thanks to the Task 1 conversion reset; if not, recheck that reset.

- [ ] **Step 5: Run** — targeted, `npm.cmd run typecheck`, `npm.cmd test` → green.

- [ ] **Step 6: Commit**

```powershell
git add src/data/military.ts src/sim/world.ts tests/asymmetry.test.ts tests/sim.test.ts
git commit -m "feat(sim): add Țara intimidation aura and Dobrogea inland homesickness" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: In-Game Pack Labels, Quirk Bubbles/Toasts & Voice Routing

**Files:**
- Modify: `src/render/GameSession.ts` (`actionButtons` ~2589–2603, `handleEvent` ~1155 next to `militaryQuirk`)
- Modify: `src/audio/sound.ts` (`VoiceEventKind` ~36, `clipForLine` ~233, `shouldPlayVoice` ~307)
- Modify: `docs/voice-recording-checklist.md` (§3: missing `moldova/cursorul-la-cap.mp3`)
- Modify: `tests/asymmetry.test.ts` (clip routing), `tests/radial.test.ts` (labels/bubbles via the existing `installDomStub`)

**Interfaces:**
- Consumes: `World.unitBatchSize`, `FACTION_QUIRK_LINES`, `SimEvent` `factionQuirk`.
- Produces: `VoiceEventKind` gains `'quirk'`.

- [ ] **Step 1: Write failing tests**

1. `tests/asymmetry.test.ts` (headless `clipForLine`, `kind: 'quirk'`):
   - moldova `'Și vrei, wăi?'` → `'moldova/si-vrei-1.mp3'`; `'Și, și vrei, wăi?!'` → `si-vrei-2` with `roll = () => 0`, `si-vrei-3` when `avoidClip = 'moldova/si-vrei-2.mp3'`; `'Hai wăi, atâta mă fuți cu cursorul la cap!'` → `'moldova/italia.mp3'`.
   - ardeal `'Poate mâine după o cafă…'` → `ardeal/maine-cafa.mp3`, `'Mâine ne apucăm…'` → `ardeal/maine-ne-apucam.mp3`; oltenia brawl lines → `oltenia/toata-lumea.mp3` / `oltenia/patru-ore.mp3`; tara `'Hai să producem…'` → `tara/hai-producem.mp3`; tara `'Bagă sabia-n teacă, că te tai singur!'` → one of `tara/baga-sabia.mp3`, `tara/sabia-teaca-nsfw.mp3`, `tara/natia-matii.mp3`; tara `'Puterea intimidării!'` → `common/puterea-intimidarii.mp3`; dobrogea lines → `dobrogea/modul-practice.mp3` / `dobrogea/prinzi-regulile.mp3`.
   - every line of every tag in `FACTION_QUIRK_LINES`, voiced by its faction, resolves to a clip path that exists under `public/voices/` (`fs.existsSync`).
   - `shouldPlayVoice({ faction: 'moldova', unitKind: 'taran', kind: 'quirk', text: 'x' }, () => 0.99) === true`.
   - Regression: routine `kind: 'select'` `'Și vrei, wăi?'` still rotates (existing `tests/sim.test.ts` ~1135 stays green).
2. `tests/radial.test.ts`, new `describe('#4d pack labels & faction quirk bubbles')` reusing `installDomStub` + `new GameSession(container, { player: 'moldova', peaceful: true, difficulty: 'normal', mapScale: 0.5 })` like the metal-industry test (~681):
   - select the court → `train:taran` label `'3× Țăran nou'`; a Moldovan `tabara` → `'3× Răzeș nou'`; Era 2 `poligon` → `'2× Pușcaș nou'`; `data-action`/`id` stays `train:<kind>`.
   - a second session as `'ardeal'` → `'Gospodar nou'` (no prefix); as `'oltenia'` Era 4 `grajd` → `'Dacia 1300 tunată nou'`.
   - `vi.spyOn(internal.hud, 'say')`; `internal.handleEvent({ type: 'factionQuirk', faction: 'moldova', unitId: peasant.id, tag: 'stubborn2' }, 0)` → `say` called with `` `u${peasant.id}` `` and `'Și, și vrei, wăi?!'`.
   - session as `'oltenia'`: `vi.spyOn(internal.hud, 'toast')`; `brawl` event with `count: 2` for an Oltenian unit → toast `'Iar s-au luat oltenii la bătaie între ei că stau degeaba! (-2 oameni)'` (`count 1` → `(-1 om)`).

- [ ] **Step 2: Run to confirm failure** — `npx.cmd vitest run tests/asymmetry.test.ts tests/radial.test.ts`.

- [ ] **Step 3: Implement**

- `sound.ts`: add `| 'quirk'` to `VoiceEventKind`; first line of `shouldPlayVoice`: `if (context.kind === 'quirk') return true;`; in `clipForLine` right after `const lower = …`:

```ts
// #4d stage-specific quirk clips (routine chatter keeps its random rotation below).
if (ctx.kind === 'quirk') {
  if (ctx.faction === 'moldova') {
    // TODO(voice): swap for moldova/cursorul-la-cap.mp3 once recorded (docs/voice-recording-checklist.md).
    if (lower.includes('atâta mă fuți') || lower.includes('cursorul la cap')) return 'moldova/italia.mp3';
    if (lower.includes('și, și vrei')) return pickDistinct(['moldova/si-vrei-2.mp3', 'moldova/si-vrei-3.mp3'], avoidClip, roll);
    if (lower.includes('și vrei')) return 'moldova/si-vrei-1.mp3';
  } else if (ctx.faction === 'dobrogea') {
    if (lower.includes('modul practice')) return 'dobrogea/modul-practice.mp3';
    if (lower.includes('prinzi regulile')) return 'dobrogea/prinzi-regulile.mp3';
  }
}
```

(Ardeal/Țara/Oltenia lines are already matched by the existing faction blocks.)
- `GameSession.actionButtons` train loop: `const batch = world.unitBatchSize(player, kind);` and `label: `${batch > 1 ? `${batch}× ` : ''}${unitDisplayName(player, kind, playerEra)} nou``.
- `GameSession.handleEvent` — import `FACTION_QUIRK_LINES` from `../data/factions`, add:

```ts
case 'factionQuirk': {
  if (event.tag === 'brawl' && event.faction === this.player) {
    const n = event.count ?? 1;
    this.hud.toast(`Iar s-au luat oltenii la bătaie între ei că stau degeaba! (-${n} ${n === 1 ? 'om' : 'oameni'})`, time, 5000);
  }
  const u = this.world.getUnit(event.unitId);
  if (!u || !this.world.isUnitVisibleTo(this.player, u)) break;
  if (event.faction !== this.player && !this.nearView(u.x / SUB, u.y / SUB)) break;
  const text = pick(FACTION_QUIRK_LINES[event.tag]);
  this.hud.say(`u${u.id}`, text, time);
  this.sfx.voice({ faction: event.faction, unitKind: u.kind, kind: 'quirk', text });
  break;
}
```

- `docs/voice-recording-checklist.md` §3: add a short `moldova/cursorul-la-cap.mp3` row — *„Hai wăi, atâta mă fuți cu cursorul la cap!”* — triggered by the 3rd nag (`stubbornUnlock`), currently falls back to `moldova/italia.mp3`.

- [ ] **Step 4: Run** — targeted, typecheck, full suite → green.

- [ ] **Step 5: Commit**

```powershell
git add src/render/GameSession.ts src/audio/sound.ts docs/voice-recording-checklist.md tests/asymmetry.test.ts tests/radial.test.ts
git commit -m "feat(render,audio): label pack training and voice #4d faction quirks" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Main-Menu Faction Accordion & Playwright E2E

**Files:**
- Modify: `index.html` (~150, add `#btn-start-solo` right after `<div id="menu-factions"></div>`)
- Modify: `src/main.ts` (`showMenu` faction list ~206–238; module state)
- Modify: `src/ui/hud.css` (`#menu-factions` block ~1177–1224; campaign-mode ~1539 and mp-mode ~1664 hide lists)
- Modify: `tests/e2e/boot-and-ui.spec.ts`

**Interfaces:**
- Consumes: `FACTIONS[id].guide`, `FACTIONS[id].motto`, `FACTIONS[id].ability`, `CHURCHES[id].name` (`src/data/churches.ts`).
- Produces DOM: inside `#menu-factions` exactly 5 `div.faction-card`, each with one `button.faction-head` (`type="button"`, `data-faction`, `aria-expanded`, `aria-pressed`, `aria-controls="faction-details-<id>"`) and one `div.faction-details#faction-details-<id>` (no buttons inside); `button#btn-start-solo.primary` below the list.

- [ ] **Step 1: Write/adjust failing E2E tests**

1. Existing `boots menu, launches Ardeal solo match…` (~58) and `boots 432x312 large map…` (~1311): after clicking the faction head, add `await page.locator('#btn-start-solo').click();` before expecting `#menu` hidden. Keep `#menu-factions button` count `5`.
2. **Moldova obedience pinning** (Review Focus 8): add a helper

```ts
/** #4d: Moldovan peasants may refuse orders (RNG timed by wall clock in the browser); pin them obedient for tests about something else. */
async function pinMoldovaObedience(page: Page): Promise<void> {
  await page.evaluate(() => {
    const api = (window as unknown as { __unirea: { world: { units: Array<{ faction: string; kind: string; factionQuirkTick: number }> } } }).__unirea;
    for (const u of api.world.units) if (u.faction === 'moldova' && u.kind === 'taran') u.factionQuirkTick = 1_000_000_000;
  });
}
```

   Call it before peasants are ordered in: the Era-0 monument test (~884, before the radial build), the bridge test (~1160, before the line build), and the Fog/Cronica test (~2346, set `factionQuirkTick` on `b1`/`b2` right after `spawnUnit`). Run every `?faction=moldova` test with `--repeat-each=3` and pin any other that orders peasants.
3. New test `faction accordion selects, expands, collapses and starts Moldova with pack labels and stubborn bubbles` (collect `pageerror`, `console.error`, `/voices/` HTTP ≥ 400 like ~1291):
   - `goto('/?perf=1')`: 5 `#menu-factions button`; Ardeal head `aria-pressed="true"`, all heads `aria-expanded="false"`, all `.faction-details` hidden, `#btn-start-solo` text `Începe partida (Ardeal)`.
   - click Moldova head → Moldova `aria-pressed/expanded="true"`, `#faction-details-moldova` visible and contains `3× Țăran`, Ardeal `aria-pressed="false"`, start text `(Moldova)`.
   - click Moldova again → `aria-expanded="false"`, details hidden, still `aria-pressed="true"`, start text `(Moldova)`.
   - click Ardeal → Ardeal selected + expanded, Moldova collapsed and unselected; click Moldova (select again), click `#btn-start-solo` → menu hidden, `getState().player === 'moldova'`.
   - select the Moldovan court via `__unirea.session.selectedBuilding = court.id` → `#actions button[data-action="train:taran"]` contains `3× Țăran nou`.
   - in `page.evaluate`: take a Moldovan `taran`, `renderer.controls.centerOnTile(tx, ty, 1.1)`, set `stubbornLeft = 2`, `factionQuirkTick = 35`, `world.issue({ type: 'move', … })` → `#bubbles` contains `Și, și vrei, wăi?!`; immediately issue another `move` → `#bubbles` contains `cursorul la cap`.
   - `errors` stays `[]`.
4. `campaign-mode` regression: the existing campaign drawer test (~2439) must still pass; additionally assert `#btn-start-solo` is hidden while the campaign panel is open.

- [ ] **Step 2: Run to confirm failure** — `npm.cmd run build` then `npx.cmd playwright test tests/e2e/boot-and-ui.spec.ts -g "accordion|launches Ardeal|432x312"` → FAIL.

- [ ] **Step 3: Implement**

- `index.html`: `<button type="button" id="btn-start-solo" class="primary">Începe partida (Ardeal)</button>` immediately after `#menu-factions`.
- `src/main.ts`: import `CHURCHES` from `./data/churches`; module state `let selectedFaction: FactionId = 'ardeal'; let expandedFaction: FactionId | null = null;`. In `showMenu`, reset `expandedFaction = null`, rebuild the 5 cards (head: `<strong>` name, `span.faction-pill` "ALES" shown only when selected, `span.faction-chevron` `▾`/`▴`; details: `em` motto, then four `p` rows with `<b>` labels **Pachete & Economie:** `guide.strengths`, **Atenție — Balans & Glumă:** `guide.tradeoff`, **Putere & Biserică:** `` `${ability.name} — ${ability.description} · Biserică: ${CHURCHES[id].name}` ``, **Sfat:** `guide.advice`). One `syncAccordion()` updates `aria-*`, the `.selected` class, pill/chevron, `.hidden` on details and the start label `` `Începe partida (${FACTIONS[selectedFaction].name})` ``. Head click: `if (expandedFaction === id) expandedFaction = null; else { selectedFaction = id; expandedFaction = id; } syncAccordion();`. Wire `#btn-start-solo` with `startBtn.onclick = () => launch({ player: selectedFaction, nickname: saveNickname(nickInput?.value), peaceful: peace?.checked ?? false, difficulty: selectedDifficulty, mapScale: mapLarge?.checked ? 3 : 1.5, includeOltenia: true });` (assignment, not `addEventListener`, because `showMenu` runs again on every return to the menu).
- `src/ui/hud.css`: keep the existing `#menu-factions button` look for `.faction-head` (flex row: name grows, pill + chevron right); `.faction-card.selected .faction-head { border-color: var(--gold); }`; `.faction-pill` small gold capsule; `.faction-details` panel under the head (no top border, 12px text, `line-height 1.45`), `.faction-details.hidden { display: none; }`; `#btn-start-solo` full width, `margin-top: 12px`, gold primary look; append `#menu-box.campaign-mode #btn-start-solo` and `#menu-box.mp-mode #btn-start-solo` to the two existing hide lists. Check the 360×640 layout (wraps, no horizontal scroll).

- [ ] **Step 4: Run** — `npm.cmd run build`, `npx.cmd playwright test tests/e2e/boot-and-ui.spec.ts` → green; `npm.cmd run typecheck`, `npm.cmd test` → green.

- [ ] **Step 5: Commit**

```powershell
git add index.html src/main.ts src/ui/hud.css tests/e2e/boot-and-ui.spec.ts
git commit -m "feat(ui): add interactive faction accordion selector with start button" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Determinism, Campaign Compatibility & Full Verification Gate

**Files:**
- Modify: `tests/asymmetry.test.ts`
- Modify: `AGENTS.md` (Known Pitfalls: one entry)

- [ ] **Step 1: Add integration tests to `tests/asymmetry.test.ts`**

1. **5-faction AI match determinism:** `new World({ seed: 1600, includeOltenia: true })` with `PLAYABLE_FACTION_IDS.map((f) => new SkirmishAi(f))`, 2400 ticks (think every `AI_THINK_EVERY`), checksum every 100 ticks; run twice → identical arrays. Collect `factionQuirk` tags: `stubborn1`, `coffee`, `ciubuc` each occur at least once. Every 100 ticks assert invariants: no Moldovan peasant with `stubbornLeft > 0 && factionQuirkTick === 0`; all `intimidatedTicks <= 40`; all `factionQuirkTick <= 500`.
2. **Mid-match save parity:** snapshot world + AIs at tick 1200 via `JSON.parse(JSON.stringify(…))`, restore (`World.fromSnapshot`, `SkirmishAi.fromSnapshot`), step both 600 ticks → identical checksums every 50 ticks.
3. **Campaign M1–M7 smoke:** for each `CAMPAIGN_MISSIONS` entry, `createCampaignMatch(m.id, 'normal')` and step 600 ticks with the `stepCampaign` pattern from `tests/campaign.test.ts` (~505); no exception and the player's court stands. Run `m2_moldova` and `m4_oltenia` twice → identical `world.checksum()` and `campaign.campaignChecksum()`.

- [ ] **Step 2: Run** — `npx.cmd vitest run tests/asymmetry.test.ts`. Expected PASS. A failure here is a real bug (desync or invariant break): fix the code, not the test.

- [ ] **Step 3: Record the lesson in `AGENTS.md`** (append to *Known Pitfalls & Regression Invariants*):

```md
- **RNG rolled during command application (#4d Moldova stubborn peasants)**: `move`/`act`/`build`/`buildLine` orders to Moldovan `taran` roll `World.rng` inside `apply()` (lockstep-safe: identical command order on every peer). Unit tests and Playwright specs that need a Moldovan peasant to obey after tick 0 must pin `unit.factionQuirkTick` high — in the browser the roll depends on wall-clock tick timing and flakes.
```

- [ ] **Step 4: Full local gate**

Run:
1. `npm.cmd run verify` (typecheck, all Vitest suites, `test:perf:sim`, `vite build`)
2. `npx.cmd playwright test`
3. `npx.cmd playwright test tests/e2e/boot-and-ui.spec.ts --repeat-each=3 -g "Moldova|moldova|monument|bridge|Fog|accordion"` (flake check for RNG-timed Moldova flows)

Expected: all green (only the remote-only Cloudflare lockstep test skipped). If `test:perf:sim` regresses, profile `hit()` inland checks and `stepOlteniaBrawl` first; do not raise budgets.

- [ ] **Step 5: Commit**

```powershell
git add tests/asymmetry.test.ts AGENTS.md
git commit -m "test: verify #4d determinism, save parity and campaign compatibility" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Self-Review Check Summary
- **Spec coverage:** §5.1 schema/helpers/Moldova metal → Tasks 1–2; §5.2 Moldova → Task 2, Ardeal → Tasks 2–3, Oltenia → Tasks 2 & 4, Țara → Tasks 2, 3, 5, Dobrogea → Tasks 2 & 5; §5.3 queueing/refunds/cap/events/snapshot → Tasks 1–2; §5.4 menu → Task 7, labels/bubbles/audio → Task 6; §5.5 AI/campaign → Tasks 2 & 8; §7 verification → every task + Task 8.
- **Review Focus coverage:** 1 → Task 1 tests 3–5, Task 2 tests 5 & 7; 2 → Task 2 test 6; 3 → Task 2 tests 9–13; 4 → Task 2 tests 14–15; 5 → Task 1 tests 5–6; 6 → Task 5 tests 1–4; 7 → Task 4 tests 1–7; 8 → Task 7 step 1.2 + Task 8 step 4.3.
- **Consistency:** names used across tasks — `unitEffectiveDef`, `unitBatchSize`, `OLTENIA_ERA4_CAR`, `World.unitBatchSize`, `queuedUnits`, `queuedUnitsAt`, `checkMoldovaStubborn`, `obedient`, `applyAct(…, fromRally)`, `stepOlteniaBrawl`, `olteniaEnemyNear`, `FACTION_QUIRK_LINES`, `FactionQuirkTag`, `VoiceEventKind 'quirk'`, `#btn-start-solo`, `.faction-head`, `.faction-details`.
