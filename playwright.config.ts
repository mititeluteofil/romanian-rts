import { defineConfig } from '@playwright/test';

const remoteUrl = process.env.E2E_BASE_URL?.trim();

if (remoteUrl) {
  let parsed: URL;
  try {
    parsed = new URL(remoteUrl);
  } catch {
    throw new Error(`Invalid E2E_BASE_URL (${remoteUrl}).`);
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'romanian-rts.mititelu-teofil.workers.dev' || host.startsWith('romanian-rts.')) {
    throw new Error(
      `Refusing to run E2E against live production Worker URL (${remoteUrl}). Use https://romanian-rts-e2e.mititelu-teofil.workers.dev instead.`,
    );
  }
}

const baseURL = (remoteUrl || 'http://127.0.0.1:4173').replace(/\/+$/, '');

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL,
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],
  webServer: remoteUrl
    ? undefined
    : {
        command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: !process.env.CI,
        timeout: 20_000,
      },
});
