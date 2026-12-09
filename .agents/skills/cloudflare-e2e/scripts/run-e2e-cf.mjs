#!/usr/bin/env node
/**
 * Runs the full Playwright E2E suite (solo boot/UI + live 2-player MatchRoom
 * lockstep multiplayer) against the isolated Cloudflare E2E Worker.
 */

import { spawnSync } from 'node:child_process';

const baseUrl = (
  process.env.E2E_BASE_URL || 'https://romanian-rts-e2e.mititelu-teofil.workers.dev'
).replace(/\/+$/, '');

if (/\/\/romanian-rts\./i.test(baseUrl)) {
  console.error(`Refusing to run E2E against live production Worker URL: ${baseUrl}`);
  process.exit(1);
}

const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const extraArgs = process.argv.slice(2);

const result = spawnSync(npxCmd, ['playwright', 'test', ...extraArgs], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    E2E_BASE_URL: baseUrl,
    E2E_ENABLE_RELAY: '1',
  },
});

process.exit(result.status ?? 1);
