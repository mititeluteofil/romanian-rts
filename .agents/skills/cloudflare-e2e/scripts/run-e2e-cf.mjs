#!/usr/bin/env node
/**
 * Runs the full Playwright E2E suite (solo boot/UI + live 2-player MatchRoom
 * lockstep multiplayer) against the isolated Cloudflare E2E Worker.
 */

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const baseUrl = (
  process.env.E2E_BASE_URL || 'https://romanian-rts-e2e.mititelu-teofil.workers.dev'
).replace(/\/+$/, '');

function assertSafeE2eUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    console.error(`Refusing to run E2E against invalid URL: ${rawUrl}`);
    process.exit(1);
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'romanian-rts.mititelu-teofil.workers.dev' || host.startsWith('romanian-rts.')) {
    console.error(`Refusing to run E2E against live production Worker URL: ${rawUrl}`);
    process.exit(1);
  }
}

assertSafeE2eUrl(baseUrl);

const require = createRequire(import.meta.url);
const playwrightCli = require.resolve('@playwright/test/cli');
const extraArgs = process.argv.slice(2);

const result = spawnSync(process.execPath, [playwrightCli, 'test', ...extraArgs], {
  stdio: 'inherit',
  shell: false,
  env: {
    ...process.env,
    E2E_BASE_URL: baseUrl,
    E2E_ENABLE_RELAY: '1',
  },
});

if (result.error) {
  console.error('Failed to spawn Playwright CLI:', result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
