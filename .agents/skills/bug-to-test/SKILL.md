---
name: bug-to-test
description: >-
  Use this skill whenever the user reports a bug, desync, UI issue, crash, or
  performance regression in romanian-rts. Turns the discovered issue into a
  permanent deterministic regression test, fixes it, and updates workflow
  guardrails so the same class of bug cannot recur.
---

# Bug-to-Test Self-Improvement Workflow

Never apply an ad-hoc bug fix without locking in a deterministic regression test first.

> **Superpowers handoff**: If the root cause is not immediately obvious, use `systematic-debugging` first to isolate it, then follow Steps 1–5 below to lock in the permanent deterministic regression test and update repo guardrails.

## Step 1: Classify to the Cheapest Deterministic Layer
Pick the lowest layer that faithfully reproduces the issue:
- **Simulation / Pathfinding / AI / Saves / Lockstep Desync** -> Vitest test in `tests/regressions/<slug>.test.ts` (or a dedicated `describe` block).
- **Worker / Durable Object Relay Protocol** -> Vitest protocol test or 2-tab Playwright lockstep spec in `tests/e2e/regressions/<slug>.spec.ts`.
- **Isometric Render / Camera / HUD / Input / Boot Crash / Runtime Perf** -> Vitest projection tests (`tests/iso.test.ts`) or Playwright spec in `tests/e2e/regressions/<slug>.spec.ts`.

## Step 2: Write a Deterministic Reproducer FIRST (Mandatory RED)
1. Eliminate all flakiness:
   - Pin the RNG seed (e.g., `1600`), map config, exact tick count, and `World.issue()` command sequence.
   - For Playwright specs, pin viewport size, supported URL params (`?perf=1` to expose `window.__unirea`, plus optional `&faction=ardeal&peace=1`), and assert on structured state (never arbitrary `waitForTimeout`).
2. Include a 1-line comment above the test describing the real user-visible symptom.
3. Run the new test **before changing production code** and confirm it **FAILS (RED)** for the exact reported reason.
   - If it passes unexpectedly, tighten the reproduction until it reliably fails.

## Step 3: Fix & Prove GREEN
1. Implement the minimal, root-cause fix in `src/` or `worker/`.
2. Re-run the new regression test and confirm it **PASSES (GREEN)**.
3. Run the full verification gate (`npm run verify`, plus Playwright E2E if UI/network/worker was touched).

## Step 4: Generalize into an Invariant (When Possible)
Ask: *Could this same bug occur for another faction, era, building, unit kind, or map place?*
- If yes, upgrade the test (or add a sibling test) that iterates over **all** entries in `src/data/` so future content additions are automatically covered.

## Step 5: Close the Workflow Gap (Self-Improve)
Ask: *Why didn't `feature-pipeline` or CI catch this before it was found manually?*
Choose the highest-leverage update (keep it small and concrete):
1. **Structural coding trap** -> Add one bullet to `Known Pitfalls & Regression Invariants` in `AGENTS.md`.
2. **Missed design/review check** -> Add one checkbox to `.agents/skills/feature-pipeline/references/checklist.md`.
3. **Missing automated gate** -> Wire the test or check into `package.json` `verify` / `.github/workflows/deploy.yml`.

Report the RED failure, the GREEN fix, the permanent test file path, and the workflow improvement made.
