# Feature Pipeline Living Checklist

Update this checklist whenever a bug slips past verification (via the `bug-to-test` skill). Keep items crisp and actionable.

## Refinement Checks
- [ ] **Determinism**: Does the change introduce any state in `World`, units, or buildings? If yes, update `src/save.ts` serialization and `world.checksum()`.
- [ ] **Multiplayer lockstep**: Are player actions routed exclusively through `World.issue()` and serializable as JSON `Command` objects?
- [ ] **Data coverage**: If adding a faction, era, building, or unit kind, check all switch statements, AI build logic (`src/ai/skirmish.ts`), HUD buttons (`src/ui/hud.ts`), and isometric sprites (`src/render/isoSprites.ts`, `src/render/spriteRegistry.ts`).
- [ ] **Save backwards-compatibility**: Can existing saves still load (or cleanly reset) without throwing?

## Verification Checks
- [ ] `npm run typecheck` passes cleanly.
- [ ] `npm test` (including all `tests/regressions/`) passes cleanly.
- [ ] `npm run test:perf:sim` stays within tick/lockstep performance budgets.
- [ ] `npm run build` succeeds without broken asset references.
- [ ] If UI/render/network/worker changed: Playwright E2E passes with zero uncaught page or console errors.
- [ ] If rendering/canvas loops changed: verify live Chromium frame time (including zoomed-out viewport) stays within budget via Playwright (`tests/e2e/regressions/fog-perf.spec.ts`) — headless mock-canvas unit tests do not catch Blink/Skia rasterization cliffs.
- [ ] If Worker bindings changed in `wrangler.jsonc`: mirrored in `env.e2e` and validated with `npm run deploy:e2e:dry`.
