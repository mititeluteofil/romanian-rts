# ADR 0001: Auto-Extracting Metal Industry (`Gater`/`Cazan` Pattern) vs. Staffed Mines, Manual Toggles & Regional Industrial Quirks

- **Status:** Accepted (`2026-12-17`)
- **Feature:** `#4c` Metal Industry (`Fier`, `Mină de fier` / `Centru de Fier Vechi`, `Tablă`, `Uzină`)
- **Deciders:** User + Planning Model

---

## Context

To keep *Unirea*’s industrial progression grounded (rather than training late-game rifles, cannons, bulldozers, and cars purely out of wood and plums), the game introduces a two-stage industrial supply chain:

1. **`Fier`** (raw iron) extracted at **`Mină de fier`** (rebranded in Era 4 as **`Centru de Fier Vechi`**), available from Era 1.
2. **`Tablă`** (sheet metal / steel) refined at **`Uzină`** from `Fier + lemn`, available from Era 2.

Because *Unirea* is primarily a fast, satirical RTS played among friends and colleagues — running deterministic lockstep simulation across browsers and WebView — adding heavy micromanagement or extra lockstep network commands directly impacts pacing, AI complexity, CPU/state budget, and multiplayer latency.

---

## Decision

We adopt **Approach 1: Clean Core Industry (`Gater` / `Cazan` Pattern)**, prioritizing **performance, deterministic simplicity, and satirical Romanian flavor** over deep factory micromanagement:

- **Zero-micro extraction & refining:** `Mină de fier` auto-extracts `Fier` like `Gater` (anywhere on passable land, with a `+50%` speed bonus adjacent to `Terrain.Mountain`), and `Uzină` auto-refines `3 fier + 2 lemn → 1 tablă` like `Cazan` (capped at `MAX_TABLA = 40` so it never silently drains `lemn` while saving for Era advances; both paused by `Pană de curent`).
- **Zero new `Command` types:** Reuses existing `build`, `buildLine`, `train`, `cancelQueue`, and `research` commands — no new lockstep message schemas, no extra peasant assignment states, and clean integration into `SkirmishAi` and future `#8` (`Târg`) trading.
- **Targeted humor over bloat:** Era 4 *Centru de Fier Vechi* rebranding, *Cronica* first-factory jokes, Stegarul Auraș reacting to nearby finished `Uzină`, and one Era 3 `Uzină` tech (`Cincinalul în 4 ani`).

---

## Deferred Alternative (Approach 2 — Future Android / Client-Server / 4X Expansion)

Approach 2 was deliberately **deferred, not discarded**. If *Unirea* later transitions to an authoritative **client-server architecture**, a slower **Turn-Based 4X (`Unirea Civ`)** campaign mode, or a **deep-economy Android edition** with dedicated backend/compute budgets, the following extensions fit cleanly on top of Approach 1:

1. **Staffed Mines & Factories (Peasant Slots):**
   - Add optional peasant worker capacity (similar to `ORCHARD_CAPACITY` on `Livadă`) to `Mină` and `Uzină`: buildings still trickle slowly unattended, or scale extraction/refining per assigned peasant.
2. **Manual `Uzină` Production Control (`toggleProduction` Command):**
   - Replace or supplement the static `MAX_TABLA = 40` cap with an explicit deterministic `Command` (`{ type: 'toggleProduction', faction, buildingId, enabled }`) synced over WebSocket / server authority so players can ration `lemn` vs `Tablă` on demand.
3. **Regional Principality Industrial Quirks (5 Factions):**
   - **Ardeal** (*Combinatul Hunedoara*): higher-grade `Tablă` output or armored building bonus.
   - **Oltenia** (*Uzina Craiova / Oltcit*): cheaper, faster `Tablă` production with a periodic squeaky-bolt comedic debuff/quirk.
   - **Moldova** (*Șantierul Galați*): bulk batch smelting bursts.
   - **Țara Românească** (*Uzina 23 August*): bonus output burst followed by bureaucratic inspection pauses.
   - **Dobrogea** (*Șantierul Naval Constanța*): coastal proximity synergy between `Mină`/`Uzină` and `Cherhana`.
4. **Optional 3rd Industrial Input (`Cărbune` / Coal):**
   - Introduce coal deposits or charcoal kilns for a longer macro game mode where fuel supply chains gate heavy steel production.

---

## Consequences

### Positive
- **Zero lockstep bloat:** `Command` union and relay traffic stay unchanged.
- **Minimal tick & state footprint:** Reuses existing `Building.sawLeft` / `Building.distillLeft` counters and small integer `Stock` fields, keeping 200-unit perf benchmarks and Android WebView frame times tight.
- **Reversible extension path:** Adding `fier` + `tabla` + `mina` + `uzina` cleanly in `src/data/` and `World` lays the exact data foundation needed if Approach 2 mechanics or `Unirea Civ` yields are added later.

### Negative / Trade-offs Accepted
- Players cannot manually pause an `Uzină` mid-match (mitigated cleanly by the `MAX_TABLA = 40` cap).
- All 5 principalities share identical industrial throughput rates in this iteration (differentiated mainly via unit/vehicle costs, names, and humor such as *Centru de Fier Vechi* and *Bemveu de Bulgaria* vs *Dacia 1300*).
