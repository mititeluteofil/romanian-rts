# Deterministic Regression Tests

Every bug reported during manual play, E2E runs, or by friends on `milestone-1-scaffold` gets a permanent, seeded Vitest regression test here (via the `bug-to-test` skill).

- Name files `<short-slug>.test.ts` — `npm test` discovers `tests/**/*.test.ts` automatically.
- Pin seeds, tick counts, and scripted `World.issue()` commands so failures are 100% deterministic.
- Always prove the test fails (RED) before applying the fix (GREEN).
