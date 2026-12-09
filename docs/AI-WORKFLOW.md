# Unirea (`romanian-rts`) — Self-Improving AI Workflow Guide

A practical reference for how the AI workflow runs, **where** each step executes, how to open PRs safely without breaking friends' live game, how to use cloud agents (like **Jules** or **Gemini CLI / Antigravity**), and how to keep improving the workflow over time.

---

## 1. Where Each Step Runs

| Step | Command | Where it runs | Touches live friends' game? |
| :--- | :--- | :--- | :--- |
| **1. Refine** | Trigger `feature-pipeline` skill | Locally in your AI session (reads `AGENTS.md` + `.agents/skills/`) | No |
| **2. Implement & Unit Tests** | `npm test` (`tests/**/*.test.ts`) | **Local Node.js (Vitest)** — fast deterministic sim, iso, net & regression tests (~2.5s) | No |
| **3. Sim & Lockstep Perf Gate** | `npm run test:perf:sim` (`tests/perf/sim.perf.ts`) | **Local Node.js (Vitest)** — 4-AI 2,000-tick skirmish, 200-unit clash + A\*, 2-peer 200-turn lockstep, 10k iso projections (~1s) | No |
| **4. Build & Combined Local Gate** | `npm run verify` | **Local Node.js** (`typecheck && test && test:perf:sim && build`, ~6s) | No |
| **5. Local Browser E2E** | `npm run test:e2e` | **Local headless Chromium (Playwright)** against `vite preview` serving `./dist` | No |
| **6. Isolated Edge Deploy** | `npm run deploy:e2e` | **Cloudflare Edge** → separate Worker **`romanian-rts-e2e`** (`https://romanian-rts-e2e.mititelu-teofil.workers.dev`) with its own `MatchRoom` Durable Object | **No** (live `romanian-rts` untouched; blocked mechanically by `.agents/hooks.json`) |
| **7. Live Edge Smoke + 2-Player E2E** | `npm run smoke:e2e` & `npm run test:e2e:cf` | **Local Node / Chromium** driving the **live Cloudflare `romanian-rts-e2e`** edge Worker & WebSocket Durable Object | **No** (`playwright.config.ts` & scripts refuse to target `romanian-rts.*`) |
| **8. GitHub PR Checks** | `.github/workflows/deploy.yml` | **GitHub Actions (`ubuntu-latest`)** on every PR (`typecheck`, `test`, `build`, `wrangler deploy --dry-run`) | **No** (only deploys on push/merge to `milestone-1-scaffold`) |
| **9. Live Production Deploy** | Merge PR into `milestone-1-scaffold` | **GitHub Actions** → live Worker **`romanian-rts`** (`https://romanian-rts.mititelu-teofil.workers.dev`) | **Yes** — friends get the new build! |

---

## 2. Everyday Usage: Features, Bugs & PRs

### Building a new feature (creates a clean PR)
1. Create a feature branch from `milestone-1-scaffold`:
   ```bash
   git checkout -b feat/<short-name>
   ```
2. Ask the agent: *"Use `feature-pipeline` to build `<feature>`."*
   - **Stage 1 (Refine)**: Agent proposes a short spec + determinism/lockstep impact + test plan and waits for your OK.
   - **Stage 2–3 (Implement + Verify)**: Agent writes code + deterministic Vitest/Playwright tests and runs `npm run verify`.
   - **Stage 4 (E2E)**: Agent runs `npm run test:e2e` locally, and for multiplayer/worker/release changes runs `npm run deploy:e2e`, `npm run smoke:e2e`, and `npm run test:e2e:cf`.
   - **Stage 5 (Retro)**: Agent summarizes coverage, perf metrics, and any new rule/checklist item to keep.
3. Push your feature branch and open a PR into `milestone-1-scaffold`:
   - `git push -u origin feat/<short-name>` (allowed without friction; only pushing directly to `main` or `milestone-1-scaffold` triggers `force_ask`).
   - GitHub Actions runs `typecheck`, `test`, `build`, and `wrangler deploy --dry-run` on the PR.
   - When you merge the PR into `milestone-1-scaffold`, GitHub Actions automatically deploys to live **`romanian-rts`** for your friends.

### Turning a bug you (or friends) found into a permanent test
Instead of asking for an ad-hoc fix, say:
> *"Use `bug-to-test` for `<describe symptom>`."*

The skill enforces:
1. **Classify** to the cheapest deterministic layer (`tests/regressions/<slug>.test.ts` for sim/net/iso, or `tests/e2e/regressions/<slug>.spec.ts` for UI/render/relay).
2. **Mandatory RED**: Write a seeded, deterministic failing test *first* and prove it fails for the reported bug.
3. **Fix & GREEN**: Fix root cause and prove `npm run verify` (and E2E if applicable) passes.
4. **Generalize**: Upgrade to a table-driven invariant across `src/data/` when applicable.
5. **Close the gap**: Append one concise rule to `AGENTS.md` or one checkbox to `.agents/skills/feature-pipeline/references/checklist.md`.

---

## 3. Running with Cloud Agents (Jules, Gemini CLI, GitHub Actions)

### What works with your Gemini subscription today
| Agent / Tool | Where it runs | Reads `AGENTS.md`? | Reads `.agents/skills/` & `hooks.json`? | Can run `verify` + local `test:e2e`? | Can deploy `romanian-rts-e2e`? |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Antigravity (local)** | Your PC | Yes | Yes (full hooks + skills + Cloudflare MCP) | Yes | Yes (via local Wrangler OAuth) |
| **Gemini CLI (local)** | Your PC | Yes | Skills/rules yes | Yes | Yes (via local Wrangler OAuth) |
| **Jules (async GitHub agent)** | Google Cloud VM | **Yes** (native `AGENTS.md` support) | Not auto-triggered, but you can tell Jules in the prompt to follow `.agents/skills/feature-pipeline/SKILL.md` | Yes (needs setup script in Jules settings) | Not by default (no Wrangler login in VM) |

### Extra GitHub / Jules config if you want Jules to orchestrate PRs end-to-end
You **do not** need any extra GitHub config to create PRs locally today. If you want **Jules** to autonomously pick up issues/tasks and run the full pipeline:

1. **Jules Environment Setup Script** (in Jules repository settings on `jules.google.com`):
   ```bash
   npm ci && npx playwright install chromium --with-deps
   ```
   This lets Jules run `npm run verify` and `npm run test:e2e` inside its sandbox VM before opening a PR.
2. **Don't put a broad Cloudflare API token inside the Jules VM.**
   - Why? Jules doesn't run Antigravity's `.agents/hooks.json`, so an unrestricted Cloudflare token inside the VM wouldn't have the local `guard-deploy.mjs` block.
   - **Recommended pattern instead**: Let Jules run `npm run verify` + local `npm run test:e2e` and open the PR, and let **GitHub Actions** run the live Cloudflare E2E check on PRs using a dedicated, least-privilege workflow (`.github/workflows/e2e-pr.yml`) that **only** runs `npm run deploy:e2e`, `npm run smoke:e2e`, and `npm run test:e2e:cf`!
3. **Optional quick CI upgrade** (`.github/workflows/deploy.yml`):
   - Add `npm run test:perf:sim` right after `npm test` (takes `< 1s`, zero browser deps) so every PR — whether from you, Antigravity, or Jules — automatically enforces simulation & lockstep perf budgets.
   - Optionally add `npx playwright install chromium --with-deps && npm run test:e2e` on PRs.

---

## 4. Current Workflow State & How to Keep Improving It

### What is built & active now
- **Isolated Cloudflare E2E Worker** (`romanian-rts-e2e`) with its own `MatchRoom` Durable Object (`wrangler.jsonc` `env.e2e`).
- **Mechanical Deploy Safety Guard** (`.agents/hooks.json` + `.agents/hooks/guard-deploy.mjs`): hard-denies non-`--env e2e` Wrangler deploys and forces explicit confirmation on pushes to `main` / `milestone-1-scaffold`.
- **Repo Memory & Skills**: `AGENTS.md`, `feature-pipeline` (+ living `checklist.md`), `bug-to-test`, and `cloudflare-e2e` (+ executable `smoke-check.mjs` & `run-e2e-cf.mjs`).
- **Deterministic Test & Perf Pyramid**:
  - `npm test`: 88+ Vitest unit/sim/iso/net tests + auto-discovered `tests/regressions/*.test.ts`.
  - `npm run test:perf:sim`: 4 deterministic CPU/pathfinding/lockstep/isometric benchmarks with regression budgets.
  - `npm run test:e2e`: Local headless Chromium boot, UI, HUD, save/delete & isometric stress E2E.
  - `npm run test:e2e:cf`: Full Playwright E2E + live **2-player multiplayer lockstep** over Cloudflare `MatchRoom`.

### Best next improvements (in order of ROI)
1. **Add `npm run test:perf:sim` + local `npm run test:e2e` to GitHub Actions** so PRs from Jules or collaborators automatically enforce the same gates.
2. **Dogfood `bug-to-test` on your next 2 real bugs** — this immediately exercises the self-improving loop and starts populating `tests/regressions/` and `AGENTS.md` with battle-tested invariants.
3. **Add a PR-triggered `e2e-pr.yml` GitHub Action** (deploying `--env e2e` + running `smoke:e2e` and `test:e2e:cf`) once you start using Jules heavily so PRs get live edge multiplayer verification automatically.
4. **Periodic "Fix Commit Audit"**: Every few milestones, ask the agent to scan recent `fix:` commits in `git log`, find any without regression tests, and backfill them via `bug-to-test`.
5. **Orchestrated multi-agent workflow (`run_workflow`)**: Once your skills feel effortless, you can wrap `feature-pipeline` in a Python `run_workflow` script for hands-off parallel review + test generation + E2E verification.
