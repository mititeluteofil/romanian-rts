---
name: feature-pipeline
description: >-
  Use this skill when the user wants to refine, implement, test, verify, and run
  E2E checks for a new feature, mechanic, UI change, or refactor in romanian-rts.
---

# Feature Delivery Pipeline (`Refine -> Implement & Test -> Verify -> E2E -> Retro`)

Follow these 5 stages in order. Do not skip verification gates.

> **Superpowers handoff**: For large or ambiguous features where Superpowers (`brainstorming` / `writing-plans`) already produced an approved spec/plan, do not repeat Stage 1 — check [references/checklist.md](./references/checklist.md) against the plan and proceed directly to Stages 2–5. Pair Stage 3–4 with `verification-before-completion` and Stage 5 with `requesting-code-review` when opening a PR.

## Stage 1: Refine (Pause for Alignment)
1. Inspect the relevant files in `src/`, `worker/`, and `tests/`.
2. Check [references/checklist.md](./references/checklist.md) and `AGENTS.md` for known pitfalls touching the affected area.
3. Present a concise spec before editing code:
   - **Goal & UX**: Exact user-visible behavior.
   - **Affected layers**: `sim` / `data` / `ai` / `net` / `save` / `render` / `ui` / `worker`.
   - **Determinism & Multiplayer impact**: Does this affect `World.issue()`, `world.checksum()`, `save.ts`, or `LockstepSink`?
   - **Edge cases**: Boundary conditions, pause/speed interactions, mobile/touch if UI.
   - **Deterministic test plan**: Specific Vitest tests (unit/invariant/perf) and Playwright E2E checks to add.
4. Wait for the user to approve or adjust the spec before moving to Stage 2 (unless the user explicitly asked for an unattended run).

## Stage 2: Implement & Write Tests
1. Implement the feature cleanly while preserving `src/sim/` headless purity.
2. Add deterministic Vitest coverage in `tests/` (pinned seed, fixed ticks, explicit assertions; table-driven over `src/data/` entries where applicable).
3. If the change touches `src/render/`, `src/ui/`, `src/input/`, `src/main.ts`, `src/net/`, or `worker/`, add or update a Playwright E2E test in `tests/e2e/`.

## Stage 3: Build & Verify (Local Gate)
1. Run the full local verification gate:
   - `npm run verify` (`typecheck && test && test:perf:sim && build`).
2. Every typecheck, unit test, regression test, sim/lockstep perf budget, and production build must pass with zero errors.

## Stage 4: E2E & Performance Verification
1. Run Playwright E2E tests locally against the built bundle / local Worker.
2. If the change touches `worker/`, `src/net/`, assets/bundling, or is ready for live staging verification, invoke the `cloudflare-e2e` skill to deploy to the isolated **`romanian-rts-e2e`** Worker (`npm run deploy:e2e`) and run E2E against `https://romanian-rts-e2e.mititelu-teofil.workers.dev`.
3. Never deploy to the live `romanian-rts` Worker.

## Stage 5: Self-Improvement Retrospective
1. Report concisely:
   - What changed (with clickable file links).
   - Tests added and verification results (including sim/lockstep perf timings and E2E status).
   - Isolated E2E URL if deployed.
2. Ask yourself: *Did any step feel brittle, slow, or nearly miss a bug?*
   - If yes, propose a concrete, minimal update to `AGENTS.md`, [references/checklist.md](./references/checklist.md), or the test suite so future runs improve automatically.
