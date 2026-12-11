---
name: cloudflare-e2e
description: >-
  Use this skill to safely deploy the current branch to the isolated Cloudflare
  E2E Worker (romanian-rts-e2e), verify live static assets and the /relay
  Durable Object WebSocket endpoint, and run Playwright E2E tests against it.
---

# Isolated Cloudflare E2E Deployment & Verification

> **Safety rule**: Never deploy to the default `romanian-rts` Worker (live for friends). Always target `--env e2e` (`romanian-rts-e2e`).

## Target Environment
- **Worker name**: `romanian-rts-e2e`
- **URL**: `https://romanian-rts-e2e.mititelu-teofil.workers.dev`
- **Relay endpoint**: `wss://romanian-rts-e2e.mititelu-teofil.workers.dev/relay?room=<id>`

## Steps
1. **Local preflight**:
   - Run `npm run verify` (or `npm run typecheck && npm test && npm run build`) so broken builds never waste a deploy.
   - Optionally check packaging first with `npm run deploy:e2e:dry`.
2. **Deploy to isolated E2E Worker**:
   - Run `npm run deploy:e2e` (executes `wrangler deploy --env e2e`).
3. **Smoke-test the live deployment**:
   - Run [scripts/smoke-check.mjs](./scripts/smoke-check.mjs):
     ```bash
     node .agents/skills/cloudflare-e2e/scripts/smoke-check.mjs
     ```
   - Verifies HTTP `200` on `/`, HTTP `426` on `/relay`, and a real 2-peer WebSocket lockstep turn through the `MatchRoom` Durable Object (`desync === false`).
4. **Run Playwright E2E against the live E2E instance**:
   - Run Playwright with `E2E_BASE_URL=https://romanian-rts-e2e.mititelu-teofil.workers.dev` (e.g., `npm run test:e2e:cf`).
   - Verify browser boot, UI flow, 2-player WebSocket lockstep sync (`desync === false`), and zero console/page errors.
5. **Debug failures with Cloudflare Observability**:
   - If the Worker or Durable Object misbehaves, inspect `romanian-rts-e2e` traces/logs or run `npx wrangler tail --env e2e` (never touch `romanian-rts`).
6. **Report**:
   - Output the deployed version ID, live E2E URL, smoke-test results, and Playwright E2E pass/fail summary.
