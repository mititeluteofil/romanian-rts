# Unirea — AI Workflow Quick Guide

A short, visual handbook for building features, squashing bugs into permanent tests, and shipping safely — without ever breaking your friends' live game.

---

## 1. Pick Your Path

```mermaid
flowchart TD
    Start["What are you doing?"] --> Big["Big / ambiguous feature"]
    Start --> Small["Small / clear tweak"]
    Start --> Bug["Bug, desync, or UI glitch"]

    Big --> SP1["Superpowers: brainstorm -> plan -> worktree"]
    SP1 --> Impl["Implement + deterministic tests"]
    Small --> FP1["feature-pipeline: quick Refine spec"]
    FP1 --> Impl

    Bug --> Debug["systematic-debugging (if tricky)"]
    Debug --> Red["bug-to-test: write failing RED test"]
    Red --> Fix["Minimal fix -> GREEN -> generalize"]
    Fix --> Learn["Update AGENTS.md / checklist.md"]
    Learn --> Verify

    Impl --> Verify["npm run verify (~6s local)"]
    Verify --> E2E["Playwright E2E (local or romanian-rts-e2e)"]
    E2E --> PR["Open PR -> milestone-1-scaffold"]
    PR --> CI["GitHub Actions CI checks"]
    CI --> Merge["Merge PR -> Auto-deploy live romanian-rts"]
```

---

## 2. What to Type (Cheat Sheet)

| Goal | What to say in chat | What happens automatically |
| :--- | :--- | :--- |
| **Big feature** | *"Let's brainstorm and build `<feature>`"* | Superpowers designs & plans → implements with TDD → runs `npm run verify` + E2E → reviews & preps PR |
| **Small tweak** | *"Use `feature-pipeline` to `<change>`"* | Quick spec → code + tests → `npm run verify` → Playwright E2E → retro |
| **Fix a bug forever** | *"Use `bug-to-test` for `<symptom>`"* | Proves deterministic **RED** test → fixes (**GREEN**) → generalizes invariant → updates `AGENTS.md` / `checklist.md` |
| **Test live multiplayer** | *"Run `cloudflare-e2e`"* | Deploys to **`romanian-rts-e2e`** → runs live HTTP/WebSocket smoke + 2-player Chromium lockstep test |

---

## 3. How Superpowers + Repo Workflow Fit Together

Think of them as two layers that never fight each other:

```mermaid
flowchart LR
    subgraph Process["Superpowers (HOW to engineer)"]
        P1["brainstorming & writing-plans"]
        P2["using-git-worktrees & subagents"]
        P3["systematic-debugging & TDD"]
        P4["verification & code review"]
    end

    subgraph Repo["romanian-rts Workflow (PROJECT rules & gates)"]
        R1["AGENTS.md (determinism & pitfalls)"]
        R2["checklist.md & bug-to-test"]
        R3["npm run verify + test:e2e + cloudflare-e2e"]
        R4[".agents/hooks.json (deploy safety guard)"]
    end

    Process --> Repo
```

- **Superpowers** brings engineering discipline (planning, isolation, root-cause debugging, reviews).
- **Your repo workflow** enforces `romanian-rts` rules (`src/sim/` determinism, `world.checksum()`, `save.ts`), runs the actual test/perf/E2E gates, and locks in lessons in Git so the repo gets smarter every week.
- **`AGENTS.md` and `.agents/hooks.json` always win** — even inside Superpowers subagents.

---

## 4. Where Everything Runs (and Why Friends Are Safe)

```mermaid
flowchart LR
    Local["Your PC (Local)"] -->|npm run verify & test:e2e| LocalOK["Vitest + Perf + Local Chromium"]
    Local -->|npm run deploy:e2e| Stage["Cloudflare: romanian-rts-e2e (Isolated E2E)"]
    Local -->|npm run test:e2e:cf| Stage
    Local -->|git push feat/... -> PR| GH["GitHub Actions CI"]
    GH -->|Merge to milestone-1-scaffold| Prod["Cloudflare: romanian-rts (LIVE for friends)"]
```

| Command | Runs where | Speed | What it checks |
| :--- | :--- | :---: | :--- |
| `npm run verify` | Local Node.js | ~6s | Typecheck + 88+ unit/regression tests + 4 sim/lockstep/iso perf budgets + Vite build |
| `npm run test:e2e` | Local Chromium | ~10s | Boot, menu, isometric canvas, HUD, pause/speed, save/delete, stress render |
| `npm run deploy:e2e` | Cloudflare (`romanian-rts-e2e`) | ~12s | Deploys current branch to isolated Worker + `MatchRoom` Durable Object |
| `npm run smoke:e2e` | Local → `romanian-rts-e2e` | ~2s | Live HTTP `/` + `/relay` 426 + 2-peer `MatchRoom` WebSocket turn sync |
| `npm run test:e2e:cf` | Local Chromium → `romanian-rts-e2e` | ~25s | Full browser E2E + live **2-player multiplayer lockstep** (`desynced === false`) |

### Built-in Safety Guardrails
- **Cannot accidentally overwrite friends' game**: `.agents/hooks.json` hard-blocks any `wrangler deploy` missing `--env e2e`, and forces explicit confirmation before pushing directly to `milestone-1-scaffold` or `main`.
- **100% Cloudflare Free plan**: E2E tests run locally or in GitHub Actions (free) against the free `romanian-rts-e2e` Worker — no paid Cloudflare Containers needed.

---

## 5. Self-Improvement Loop (Why Bugs Stay Dead)

```mermaid
flowchart LR
    B["Bug found by you or friends"] --> T["1. Deterministic RED test in tests/regressions/ or tests/e2e/"]
    T --> F["2. Fix -> GREEN + npm run verify"]
    F --> I["3. Generalize over src/data/ if possible"]
    I --> M["4. Add 1 line to AGENTS.md or checklist.md"]
    M --> Future["Every future PR & AI session catches it automatically"]
```

---

## 6. Prompting from Your Phone

With **Google Antigravity Remote Control** enabled, open `https://antigravity.google.com` on your phone (or **Add to Home Screen** as a PWA). It uses your Gemini subscription and automatically loads `AGENTS.md`, `.agents/skills/`, and Superpowers so you can trigger features, `bug-to-test`, and PRs on the go.
