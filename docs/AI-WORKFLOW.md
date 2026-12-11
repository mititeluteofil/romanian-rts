# Unirea (`romanian-rts`) — Self-Improving AI Workflow Guide

A practical reference for how the AI workflow runs, **where** each step executes, how to open PRs safely without breaking friends' live game, how to use cloud/remote agents (like **Google Antigravity Remote Agents** or **Gemini CLI**), and how to keep improving the workflow over time.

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
| **8. GitHub PR Checks** | `.github/workflows/deploy.yml` | **GitHub Actions (`ubuntu-latest`)** on every PR (`typecheck`, `test`, `test:perf:sim`, `build`, `wrangler deploy --dry-run`) | **No** (only deploys on push/merge to `milestone-1-scaffold`) |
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
   - GitHub Actions runs `typecheck`, `test`, `test:perf:sim`, `build`, and both production + `env.e2e` `wrangler deploy --dry-run` checks on the PR.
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

## 3. Running Remotely / From Your Phone (Antigravity & GitHub Actions)

### Using your Gemini subscription from your phone
- **Google Antigravity (Remote Control / Remote Agents)**: Google consolidated its standalone async coding agent (**Jules**, read-only since Nov 11, 2026 and shutting down Dec 31, 2026) into **Google Antigravity**. With **Remote Control / Remote Agents** enabled in Antigravity, you can open `antigravity.google.com` on your phone (or install it as a PWA / companion app), prompt agents on `romanian-rts`, kick off `feature-pipeline` / `bug-to-test`, and review commits & PRs on the go — all backed by your Google AI Pro/Ultra subscription and reading `AGENTS.md` + `.agents/skills/`.
- **Terminal SSH fallback**: You can also run the `agy` CLI on your home PC or a cloud VM (e.g. GitHub Codespaces) and connect from a mobile SSH app (Termius / Blink / Termux).

### Where should automated E2E tests run in the cloud? (GitHub Actions vs. Cloudflare Containers)
- **GitHub Actions (Recommended — Free)**: Public repos get unlimited free `ubuntu-latest` minutes (private repos get 2,000 free min/month). Easily runs `npm run verify` (`~6s`), local `npm run test:e2e` (Chromium), and — if you add a PR workflow — `npm run deploy:e2e` + `npm run test:e2e:cf`.
- **Cloudflare Containers (Requires Workers Paid Plan)**: Cloudflare Containers are **not available on the Workers Free plan** — they require the **Workers Paid plan ($5/month base)** plus usage beyond included allowances (25 GiB-hours RAM, 375 vCPU-min/mo). Running headless Chromium + Vitest inside GitHub Actions keeps your Cloudflare account 100% on the Free tier while still testing against the live `romanian-rts-e2e` Cloudflare Worker + `MatchRoom` Durable Object.

### Optional GitHub CI upgrades
You **do not** need extra GitHub config to create PRs today (`deploy.yml` already runs `typecheck`, `test`, `test:perf:sim`, `build`, and `wrangler deploy --dry-run` on every PR). If you later start merging UI PRs directly from mobile without running Playwright locally:
1. **Add local Playwright E2E to `.github/workflows/deploy.yml`** (`npx playwright install chromium --with-deps && npm run test:e2e`).
2. **Add a PR-only live E2E workflow (`.github/workflows/e2e-pr.yml`)** with a `concurrency:` lock that runs `npm run deploy:e2e`, `npm run smoke:e2e`, and `npm run test:e2e:cf` against `romanian-rts-e2e` using GitHub Secrets — never give an unguarded remote VM an unrestricted production Cloudflare token.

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
1. **Add local `npm run test:e2e` to GitHub Actions** so PRs from remote agents or collaborators automatically enforce headless Chromium boot/UI checks alongside `npm run verify`.
2. **Dogfood `bug-to-test` on your next 2 real bugs** — this immediately exercises the self-improving loop and starts populating `tests/regressions/` and `AGENTS.md` with battle-tested invariants.
3. **Add a PR-triggered `e2e-pr.yml` GitHub Action** (deploying `--env e2e` + running `smoke:e2e` and `test:e2e:cf`) once you run remote agent PRs regularly so PRs get live edge multiplayer verification automatically.
4. **Periodic "Fix Commit Audit"**: Every few milestones, ask the agent to scan recent `fix:` commits in `git log`, find any without regression tests, and backfill them via `bug-to-test`.
5. **Orchestrated multi-agent workflow (`run_workflow`)**: Once your skills feel effortless, you can wrap `feature-pipeline` in a Python `run_workflow` script for hands-off parallel review + test generation + E2E verification.
