import { expect, test, type Page } from '@playwright/test';

interface UnireaTestState {
  tick: number;
  checksum: number;
  player: string;
  units: number;
  buildings: number;
  online: boolean;
  seed: number;
  desynced: boolean;
}

async function getState(page: Page): Promise<UnireaTestState | null> {
  return page.evaluate(() => {
    const api = (window as unknown as { __unirea?: { getState?: () => UnireaTestState } }).__unirea;
    return api?.getState ? api.getState() : null;
  });
}

const relayEnabled = process.env.E2E_ENABLE_RELAY === '1';

test.describe('2-player online multiplayer lockstep (MatchRoom Durable Object)', () => {
  test.skip(
    !relayEnabled,
    'Requires a live Worker /relay endpoint (run via `npm run test:e2e:cf` or set E2E_ENABLE_RELAY=1 + E2E_BASE_URL).',
  );

  test('host creates room, guest joins, both exchange commands and advance past hash check without desync', async ({ browser }) => {
    // Crossing tick 156 at 10 Hz (~15.6s) plus lobby setup & remote relay latency needs headroom.
    test.setTimeout(60_000);
    const hostCtx = await browser.newContext();
    const guestCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    const guest = await guestCtx.newPage();

    const hostErrors: string[] = [];
    const guestErrors: string[] = [];
    host.on('pageerror', (e) => hostErrors.push(`host pageerror: ${e.message}`));
    guest.on('pageerror', (e) => guestErrors.push(`guest pageerror: ${e.message}`));
    host.on('console', (m) => {
      if (m.type() === 'error') hostErrors.push(`host console.error: ${m.text()}`);
    });
    guest.on('console', (m) => {
      if (m.type() === 'error') guestErrors.push(`guest console.error: ${m.text()}`);
    });

    try {
      await Promise.all([host.goto('/?perf=1'), guest.goto('/?perf=1')]);

      // Host opens multiplayer and creates a lobby room.
      await host.locator('#menu-nickname').fill('GazdaE2E');
      await host.locator('#btn-mp-open').click();
      await host.locator('#btn-mp-create').click();

      await expect(host.locator('#mp-lobby')).toBeVisible();
      const roomCode = (await host.locator('#mp-room-code').textContent())?.trim() ?? '';
      expect(roomCode).toMatch(/^[A-HJKMNP-Z2-9]{5}$/);
      await expect(host.locator('#mp-players li')).toHaveCount(1);
      await expect(host.locator('#btn-mp-start')).toBeDisabled();

      // Guest opens multiplayer and joins the host's room code.
      await guest.locator('#menu-nickname').fill('OaspeteE2E');
      await guest.locator('#btn-mp-open').click();
      await guest.locator('#mp-code').fill(roomCode);
      await guest.locator('#btn-mp-join').click();

      await expect(guest.locator('#mp-lobby')).toBeVisible();
      await expect(host.locator('#mp-players li')).toHaveCount(2);
      await expect(guest.locator('#mp-players li')).toHaveCount(2);
      await expect(host.locator('#btn-mp-start')).toBeEnabled();

      // Host starts the lockstep match.
      await host.locator('#btn-mp-start').click();

      await expect(host.locator('#menu')).toHaveClass(/hidden/);
      await expect(guest.locator('#menu')).toHaveClass(/hidden/);

      // Wait for initial pre-agreed turns to pass, then issue real gameplay commands on both peers
      // (select an idle peasant and send a garrison command) so non-empty turn merging is exercised.
      await expect
        .poll(async () => (await getState(host))?.tick ?? 0, { timeout: 15_000 })
        .toBeGreaterThanOrEqual(6);
      await expect(host.locator('#btn-idle')).toBeEnabled();
      await expect(guest.locator('#btn-idle')).toBeEnabled();
      await host.locator('#btn-idle').click();
      await host.keyboard.press('KeyG');
      await guest.locator('#btn-idle').click();
      await guest.keyboard.press('KeyG');

      // LockstepSink sends turns every TURN_TICKS=3 and attaches `hash` when tick % 50 === 0,
      // so the first relay hash check occurs at lcm(3, 50) = tick 150 (turn 51, applied at tick 153).
      // Poll past tick 156 on both peers to prove a real MatchRoom hash comparison succeeded.
      await expect
        .poll(async () => (await getState(host))?.tick ?? 0, { timeout: 35_000 })
        .toBeGreaterThanOrEqual(156);
      await expect
        .poll(async () => (await getState(guest))?.tick ?? 0, { timeout: 35_000 })
        .toBeGreaterThanOrEqual(156);

      const hostState = await getState(host);
      const guestState = await getState(guest);
      expect(hostState).not.toBeNull();
      expect(guestState).not.toBeNull();

      expect(hostState!.online).toBe(true);
      expect(guestState!.online).toBe(true);
      expect(hostState!.seed).toBe(guestState!.seed);
      expect(hostState!.player).toBe('ardeal');
      expect(guestState!.player).toBe('moldova');
      expect(hostState!.desynced).toBe(false);
      expect(guestState!.desynced).toBe(false);
      await expect(host.locator('#net-banner')).toHaveClass(/hidden/);
      await expect(guest.locator('#net-banner')).toHaveClass(/hidden/);

      // Cleanly leave the match so the MatchRoom Durable Object resets to empty.
      await host.locator('#btn-menu').click();
      await guest.locator('#btn-menu').click();

      expect(hostErrors).toEqual([]);
      expect(guestErrors).toEqual([]);
    } finally {
      await hostCtx.close();
      await guestCtx.close();
    }
  });
});
