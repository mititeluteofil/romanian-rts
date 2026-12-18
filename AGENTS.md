# AGENTS.md — Unirea (`romanian-rts`)

Project-specific rules, architecture invariants, and living lessons for AI agents working in this repository.

## Project Stack
- **Client**: TypeScript + Vite 8 + custom Angled 2D Isometric Canvas renderer (`src/render/IsoRenderer.ts`, `GameSession.ts`, `src/input/IsoCameraControls.ts`) + Capacitor Android (`android/`).
- **Worker & Multiplayer Relay**: Cloudflare Worker + SQLite-backed Durable Object `MatchRoom` (`worker/index.ts`), serving both `./dist` static assets and the WebSocket lobby + lockstep relay at `/relay?room=<id>`.
- **Tests**: Vitest (`tests/sim.test.ts`, `tests/iso.test.ts`, `tests/net.test.ts`, plus perf/regressions) for deterministic simulation, isometric projection, networking & perf; Playwright (`tests/e2e/`) for browser & 2-player lockstep E2E.

## Architecture & Determinism Invariants
1. **`src/sim/` must remain 100% headless and deterministic.**
   - Never import DOM APIs, Canvas/renderer modules (`src/render/`), or browser globals inside `src/sim/` or `src/ai/`.
   - Never call `Math.random()`, `Date.now()`, or `performance.now()` inside simulation ticks. Route all randomness through `src/sim/rng.ts`.
2. **All player and AI actions go through `World.issue()`.**
   - Single-player (`LocalSink`), `SkirmishAi`, save/restore (`src/save.ts`), and multiplayer (`LockstepSink`) all depend on identical command execution and `world.checksum()`.
   - Any new stateful field on `World`, units, or buildings must be persisted in `src/save.ts` and reflected in `world.checksum()`.
3. **Keep `src/data/` data-driven and invariant-checked.**
   - New factions, eras, buildings, or map places must satisfy the cross-cutting Vitest invariants in `tests/sim.test.ts` (e.g., passable town tiles, valid footprints, reachable paths).

## Deployment & Environment Safety
- **Live Worker protection**: The default Worker `romanian-rts` (deployed by GitHub Actions on push/merge to `milestone-1-scaffold`) is live for friends.
  - **NEVER** run `wrangler deploy` without `--env e2e`.
  - Always use `npm run deploy:e2e` to deploy to the isolated **`romanian-rts-e2e`** Worker (`https://romanian-rts-e2e.mititelu-teofil.workers.dev`).
  - `.agents/hooks.json` enforces this mechanically (hard-denies non-e2e `wrangler` deploys and requires explicit confirmation on pushes to `milestone-1-scaffold` or `main` as defense-in-depth).
- **Windows shell note**: If PowerShell blocks `npm.ps1` / `npx.ps1`, invoke `npm.cmd` / `npx.cmd` or `node`.

## Verification Commands
- `npm run typecheck` — TypeScript check (`tsc --noEmit`).
- `npm test` — Deterministic Vitest simulation, isometric, networking & regression suite (`tests/**/*.test.ts`).
- `npm run test:perf:sim` — Deterministic simulation, 200-unit clash, 2-peer lockstep & isometric projection perf budgets (`tests/perf/sim.perf.ts`).
- `npm run build` — Typecheck + production Vite bundle (`dist/`).
- `npm run verify` — Full local gate (`typecheck && test && test:perf:sim && build`).
- `npm run deploy:e2e:dry` — Validate Cloudflare Worker bundle & bindings for `env.e2e` without uploading.
- `npm run deploy:e2e` — Deploy current branch to isolated `romanian-rts-e2e` Worker.
- `npm run smoke:e2e` — Live HTTP + 2-peer `MatchRoom` WebSocket lobby/lockstep smoke check against `romanian-rts-e2e`.
- `npm run test:e2e` — Local Playwright browser boot, UI & isometric render E2E against built `dist/`.
- `npm run test:e2e:cf` — Full Playwright E2E + live 2-player multiplayer lockstep over Cloudflare `MatchRoom` against `romanian-rts-e2e`.

## Available Workspace Workflows (`.agents/skills/`)
- **`feature-pipeline`**: End-to-end feature workflow (`Refine -> Implement & Test -> Verify -> E2E -> Retro`).
- **`bug-to-test`**: Self-improving bug-fix workflow (`Classify -> Deterministic RED repro -> Fix & GREEN -> Generalize invariant -> Update rules/checklist`).
- **`cloudflare-e2e`**: Safe isolated deploy to `romanian-rts-e2e` + live HTTP/WebSocket & Playwright verification.

### Integration with Superpowers
`AGENTS.md` invariants and `.agents/hooks.json` always take precedence over plugin skills. Coordinate Superpowers and workspace skills automatically without duplicating steps:
- **Big / ambiguous features**: Let Superpowers drive the outer loop (`brainstorming` -> `writing-plans` -> `using-git-worktrees` -> `subagent-driven-development` / `executing-plans` -> `requesting-code-review` -> `finishing-a-development-branch`), using `.agents/skills/feature-pipeline/references/checklist.md`, `npm run verify`, and `cloudflare-e2e` as the project verification backend.
- **Small / clear features**: Run `feature-pipeline` directly without full multi-doc plan ceremony.
- **Bugs, desyncs & regressions**: Use `systematic-debugging` to isolate the root cause (if non-trivial), then run `bug-to-test` to lock in a deterministic RED->GREEN regression test and persist the lesson in `AGENTS.md` / `checklist.md`.

## Known Pitfalls & Regression Invariants
*(Living section — append concise, high-signal entries here via `bug-to-test` whenever a new class of bug is discovered.)*
- **Wrangler non-inheritable bindings**: `durable_objects` and `assets` in `wrangler.jsonc` do not inherit into named environments. Any new binding added at top-level must also be mirrored under `env.e2e`.
- **GitHub Actions `if:` expressions**: Never reference `secrets.*` directly inside a step `if:`; expose via `env:` first (see `.github/workflows/deploy.yml`).
- **Antigravity `PreToolUse` hooks**: Always emit an explicit `"decision"` (`"ask"`, `"allow"`, `"deny"`, or `"force_ask"`); omitting `"decision"` (empty `{}`) fails closed as deny.
- **Canvas2D huge-path $O(N^2)$ cliff & fog cache invalidation**: Never accumulate thousands of tile subpaths into a single `ctx.beginPath()..ctx.fill()/stroke()` path (Blink/Skia degrades quadratically above a few hundred subpaths). Skip culled 100%-unexplored chunks, merge contiguous row strips or non-mountain chunk perimeters, and flush shroud batches at `<= 64` subpaths; scope `FogOfWar` dirty/version tracking per faction so AI movement does not invalidate the player's cached minimap.
- **RNG rolled during command application (#4d Moldova stubborn peasants)**: `move`/`act`/`build`/`buildLine` orders to Moldovan `taran` roll `World.rng` inside `apply()` (lockstep-safe: identical command order on every peer). Unit tests and Playwright specs that need a Moldovan peasant to obey after tick 0 must pin `unit.factionQuirkTick` high — in the browser the roll depends on wall-clock tick timing and flakes.
