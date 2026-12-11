import { expect, test, type Page } from '@playwright/test';

interface UnireaTestState {
  tick: number;
  checksum: number;
  player: string;
  units: number;
  buildings: number;
  stock: { lemn: number; prune: number };
  paused: boolean;
  speed: number;
  online: boolean;
  seed: number;
  desynced: boolean;
  perf: { fps: number; avgFrameMs: number; p95FrameMs: number; units: number; buildings: number; drawOps: number };
}

async function getState(page: Page): Promise<UnireaTestState | null> {
  return page.evaluate(() => {
    const api = (window as unknown as { __unirea?: { getState?: () => UnireaTestState } }).__unirea;
    return api?.getState ? api.getState() : null;
  });
}

test.describe('Unirea browser boot, UI flow & isometric renderer', () => {
  test('boots menu, launches Ardeal solo match, exercises HUD controls, saves and deletes save', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/?perf=1');
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#menu-factions button')).toHaveCount(5);

    // Set nickname & difficulty, then start as Ardeal.
    await page.locator('#menu-nickname').fill('Ștefan E2E');
    await page.locator('#menu-difficulty button[data-difficulty="greu"]').click();
    await expect(page.locator('#menu-difficulty button[data-difficulty="greu"]')).toHaveClass(/active/);

    await page.locator('#menu-factions button', { hasText: 'Ardeal' }).click();
    await expect(page.locator('#menu')).toHaveClass(/hidden/);

    // Isometric canvas mounts with real dimensions.
    const canvas = page.locator('#game canvas').first();
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(300);
    expect(box!.height).toBeGreaterThan(200);

    // HUD populates and simulation ticks deterministically.
    await expect(page.locator('#hud-title')).toContainText('Ardeal');
    await expect(page.locator('#hud-stock')).not.toBeEmpty();

    await expect
      .poll(async () => (await getState(page))?.tick ?? 0, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(8);

    const running = await getState(page);
    expect(running).not.toBeNull();
    expect(running!.player).toBe('ardeal');
    expect(running!.online).toBe(false);
    expect(running!.units).toBeGreaterThanOrEqual(3);
    expect(running!.buildings).toBeGreaterThanOrEqual(4);

    // Speed toggle cycles 1x -> 2x.
    await page.locator('#btn-speed').click();
    await expect(page.locator('#btn-speed')).toHaveText('2×');
    expect((await getState(page))?.speed).toBe(2);

    // Pause freezes simulation tick; Resume unfreezes it.
    await page.locator('#btn-pause').click();
    await expect(page.locator('#pause-banner')).toBeVisible();
    const pausedTick = (await getState(page))?.tick ?? 0;
    expect((await getState(page))?.paused).toBe(true);
    await page.waitForTimeout(250);
    expect((await getState(page))?.tick).toBe(pausedTick);

    await page.locator('#btn-resume').click();
    await expect(page.locator('#pause-banner')).toHaveClass(/hidden/);
    await expect
      .poll(async () => (await getState(page))?.tick ?? 0, { timeout: 5_000 })
      .toBeGreaterThan(pausedTick);

    // Save, return to menu, verify Continue card appears, then two-tap delete it.
    await page.locator('#btn-save').click();
    await page.locator('#btn-menu').click();
    await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
    await expect(page.locator('#btn-continue-save')).toBeVisible();
    await expect(page.locator('#btn-continue-save')).toContainText('Ștefan E2E · Ardeal');

    const delBtn = page.locator('#btn-delete-save');
    await delBtn.click();
    await expect(delBtn).toContainText('Sigur?');
    await delBtn.click();
    await expect(page.locator('#menu-continue')).toHaveClass(/hidden/);

    expect(errors).toEqual([]);
  });

  test('direct URL launch with stress units renders smoothly without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/?faction=moldova&peace=1&perf=1&stress=80');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#game canvas').first()).toBeVisible();

    await expect
      .poll(async () => (await getState(page))?.tick ?? 0, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(12);

    const state = await getState(page);
    expect(state).not.toBeNull();
    expect(state!.player).toBe('moldova');
    expect(state!.units).toBeGreaterThanOrEqual(80);
    expect(Number.isFinite(state!.perf.avgFrameMs)).toBe(true);
    expect(errors).toEqual([]);
  });
});
