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

  test('opens floating categorized radial build menu, previews locked eras, and dismisses cleanly on outside click', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=moldova&peace=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#hud-title')).toContainText('Moldova');

    const idleBtn = page.locator('#btn-idle');
    await expect(idleBtn).toBeEnabled();
    await idleBtn.click();

    const buildBtn = page.locator('#actions button', { hasText: 'Construiește…' });
    await expect(buildBtn).toBeVisible();

    // Verify HUD layout: bottom-left minimap and bottom-right actions stay inside viewport without overlapping.
    const minimapBox = await page.locator('#minimap').boundingBox();
    const actionsBox = await page.locator('#actions').boundingBox();
    expect(minimapBox).not.toBeNull();
    expect(actionsBox).not.toBeNull();
    expect(minimapBox!.x).toBeGreaterThanOrEqual(0);
    expect(minimapBox!.y).toBeGreaterThan(400);
    expect(actionsBox!.x).toBeGreaterThan(minimapBox!.x + minimapBox!.width);
    expect(actionsBox!.x + actionsBox!.width).toBeLessThanOrEqual(1280);
    expect(actionsBox!.y + actionsBox!.height).toBeLessThanOrEqual(720);

    // Step 1: Open via Construiește… button and verify visible categories & bounds.
    await buildBtn.click();
    const radialMenu = page.locator('#radial-menu');
    await expect(radialMenu).not.toHaveClass(/hidden/);

    const catEcon = radialMenu.locator('[data-radial-cat="economie"]');
    const catMil = radialMenu.locator('[data-radial-cat="militar"]');
    const catDef = radialMenu.locator('[data-radial-cat="aparare"]');
    await expect(catEcon).toBeVisible();
    await expect(catMil).toBeVisible();
    await expect(catDef).toBeVisible();
    await expect(radialMenu.locator('[data-radial-cat="cultura"]')).toHaveCount(0);

    const step1Nodes = radialMenu.locator('.radial-node');
    const step1Count = await step1Nodes.count();
    expect(step1Count).toBe(3);
    for (let i = 0; i < step1Count; i++) {
      const nodeBox = await step1Nodes.nth(i).boundingBox();
      expect(nodeBox).not.toBeNull();
      expect(nodeBox!.x).toBeGreaterThanOrEqual(0);
      expect(nodeBox!.y).toBeGreaterThanOrEqual(0);
      expect(nodeBox!.x + nodeBox!.width).toBeLessThanOrEqual(1280);
      expect(nodeBox!.y + nodeBox!.height).toBeLessThanOrEqual(720);
    }

    // Step 2: Drill into Economie, verify unlocked, locked future-era, and hidden faction-only buildings.
    await catEcon.click();
    const livadaBtn = radialMenu.locator('[data-radial-build="livada"][data-locked="false"]');
    const gaterBtn = radialMenu.locator('[data-radial-build="gater"][data-locked="true"]');
    await expect(livadaBtn).toBeVisible();
    await expect(gaterBtn).toBeVisible();
    await expect(gaterBtn).toBeDisabled();
    await expect(gaterBtn.locator('.radial-cost')).toHaveText('Ep.2');
    await expect(radialMenu.locator('[data-radial-build="cherhana"]')).toHaveCount(0);

    // Locked building reveals tooltip on both hover and keyboard focus, staying inside viewport.
    const tooltip = radialMenu.locator('.radial-tooltip');
    await gaterBtn.hover();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('România Mare');
    const tooltipBox = await tooltip.boundingBox();
    expect(tooltipBox).not.toBeNull();
    expect(tooltipBox!.x).toBeGreaterThanOrEqual(0);
    expect(tooltipBox!.y).toBeGreaterThanOrEqual(0);
    expect(tooltipBox!.x + tooltipBox!.width).toBeLessThanOrEqual(1280);
    expect(tooltipBox!.y + tooltipBox!.height).toBeLessThanOrEqual(720);

    await gaterBtn.focus();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('România Mare');

    // Clicking an aria-disabled locked building neither closes the radial nor enters placement mode.
    await gaterBtn.dispatchEvent('click');
    await expect(radialMenu).not.toHaveClass(/hidden/);
    await expect(page.locator('#actions')).not.toContainText('Construiește aici');

    // At least one visible building thumbnail is a loaded PNG data URL.
    await expect
      .poll(async () =>
        radialMenu.locator('img.radial-thumb').evaluateAll((imgs) =>
          imgs.filter((node) => {
            const img = node as HTMLImageElement;
            const style = window.getComputedStyle(img);
            const rect = img.getBoundingClientRect();
            return (
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              rect.width > 0 &&
              rect.height > 0 &&
              (img.getAttribute('src') ?? '').startsWith('data:image/png') &&
              img.complete &&
              img.naturalWidth > 0
            );
          }).length,
        ),
      )
      .toBeGreaterThan(0);

    const step2Nodes = radialMenu.locator('.radial-node');
    const step2Count = await step2Nodes.count();
    expect(step2Count).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < step2Count; i++) {
      const nodeBox = await step2Nodes.nth(i).boundingBox();
      expect(nodeBox).not.toBeNull();
      expect(nodeBox!.x).toBeGreaterThanOrEqual(0);
      expect(nodeBox!.y).toBeGreaterThanOrEqual(0);
      expect(nodeBox!.x + nodeBox!.width).toBeLessThanOrEqual(1280);
      expect(nodeBox!.y + nodeBox!.height).toBeLessThanOrEqual(720);
    }

    // Pan radial anchor to the left viewport edge and verify tooltip stays clamped inside [0, 1280] x [0, 720].
    const initialRingBox = await radialMenu.locator('.radial-ring').boundingBox();
    expect(initialRingBox).not.toBeNull();
    const initialCenterX = initialRingBox!.x + initialRingBox!.width / 2;
    const panDragStartX = 1180;
    const panLeftDelta = Math.min(panDragStartX - 200, Math.max(0, initialCenterX - 60));
    if (panLeftDelta >= 20) {
      await page.mouse.move(panDragStartX, 300);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(panDragStartX - panLeftDelta, 300, { steps: 10 });
      await page.mouse.up({ button: 'right' });
      const movedRingBox = await radialMenu.locator('.radial-ring').boundingBox();
      expect(movedRingBox).not.toBeNull();
      expect(movedRingBox!.x).toBeLessThan(initialRingBox!.x);
    }
    await gaterBtn.hover();
    await expect(tooltip).toBeVisible();
    const edgeTooltipBox = await tooltip.boundingBox();
    expect(edgeTooltipBox).not.toBeNull();
    expect(edgeTooltipBox!.x).toBeGreaterThanOrEqual(0);
    expect(edgeTooltipBox!.y).toBeGreaterThanOrEqual(0);
    expect(edgeTooltipBox!.x + edgeTooltipBox!.width).toBeLessThanOrEqual(1280);
    expect(edgeTooltipBox!.y + edgeTooltipBox!.height).toBeLessThanOrEqual(720);

    // Escape steps back to Step 1, then second Escape closes the wheel.
    await page.keyboard.press('Escape');
    await expect(catEcon).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(radialMenu).toHaveClass(/hidden/);

    // Ctrl+C must not hijack clipboard shortcut to open radial.
    await page.keyboard.press('Control+KeyC');
    await expect(radialMenu).toHaveClass(/hidden/);

    // KeyC opens radial; clicking outside dismisses without issuing a move/gather order.
    await page.keyboard.press('KeyC');
    await expect(radialMenu).not.toHaveClass(/hidden/);
    await expect(catEcon).toBeVisible();

    const idleBefore = await idleBtn.textContent();
    expect(idleBefore).toMatch(/Liberi:\s*[1-9]/);
    const ringBox = await radialMenu.locator('.radial-ring').boundingBox();
    expect(ringBox).not.toBeNull();
    const outsideX = ringBox!.x > 160 ? ringBox!.x - 60 : ringBox!.x + ringBox!.width + 60;
    const outsideY = Math.max(200, Math.min(520, ringBox!.y + ringBox!.height / 2));
    await page.mouse.click(outsideX, outsideY);
    await expect(radialMenu).toHaveClass(/hidden/);
    await page.waitForTimeout(250);
    await expect(idleBtn).toHaveText(idleBefore!);

    // KeyC -> Economie -> Casă enters placement mode cleanly.
    await page.keyboard.press('KeyC');
    await expect(catEcon).toBeVisible();
    await catEcon.click();
    const casaBtn = radialMenu.locator('[data-radial-build="casa"]');
    await expect(casaBtn).toBeVisible();
    await casaBtn.click();

    await expect(radialMenu).toHaveClass(/hidden/);
    await expect(page.locator('#actions')).toContainText('Construiește aici');
    expect(errors).toEqual([]);
  });

  test('radial menu preserves DOM/focus on affordability updates, supports keyboard & touch tooltips, auto-closes on pause/deselect, and fits 360x640 mobile', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=moldova&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);

    const idleBtn = page.locator('#btn-idle');
    await expect(idleBtn).toBeEnabled();
    await idleBtn.click();

    // Open radial via keyboard and navigate Step 1 with Tab, ArrowRight, and Space (must not pause).
    await page.keyboard.press('KeyC');
    const radialMenu = page.locator('#radial-menu');
    await expect(radialMenu).not.toHaveClass(/hidden/);

    await page.keyboard.press('Tab');
    const firstFocused = await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.getAttribute('data-radial-cat'),
    );
    expect(firstFocused).toBe('economie');

    await page.keyboard.press('ArrowRight');
    const secondFocused = await page.evaluate(() =>
      (document.activeElement as HTMLElement | null)?.getAttribute('data-radial-cat'),
    );
    expect(secondFocused).not.toBeNull();
    expect(secondFocused).not.toBe(firstFocused);

    // Move back to Economie and activate with Space — must enter Step 2 without pausing.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Space');
    await expect(page.locator('#pause-banner')).toHaveClass(/hidden/);
    const livadaBtn = radialMenu.locator('[data-radial-build="livada"]');
    await expect(livadaBtn).toBeVisible();

    // Verify in-place DOM patching across affordability flips keeps node identity, focus, and tooltip.
    await livadaBtn.focus();
    const tooltip = radialMenu.locator('.radial-tooltip');
    await expect(tooltip).toBeVisible();

    await page.evaluate(() => {
      const btn = document.querySelector('#radial-menu [data-radial-build="livada"]');
      (window as unknown as Record<string, unknown>).__trackedLivadaBtn = btn;
      const api = (
        window as unknown as { __unirea?: { world?: { stock?: Record<string, { lemn: number }> } } }
      ).__unirea;
      if (api?.world?.stock?.moldova) api.world.stock.moldova.lemn = 0;
    });
    await expect(livadaBtn).toHaveAttribute('aria-disabled', 'true');
    await expect(tooltip).toBeVisible();

    const survivedZeroWood = await page.evaluate(() => {
      const tracked = (window as unknown as Record<string, unknown>).__trackedLivadaBtn;
      const current = document.querySelector('#radial-menu [data-radial-build="livada"]');
      return tracked === current && document.activeElement === current;
    });
    expect(survivedZeroWood).toBe(true);

    await page.evaluate(() => {
      const api = (
        window as unknown as { __unirea?: { world?: { stock?: Record<string, { lemn: number }> } } }
      ).__unirea;
      if (api?.world?.stock?.moldova) api.world.stock.moldova.lemn = 200;
    });
    await expect(livadaBtn).not.toHaveAttribute('aria-disabled', 'true');
    await expect(tooltip).toBeVisible();

    const survivedAffordFlip = await page.evaluate(() => {
      const tracked = (window as unknown as Record<string, unknown>).__trackedLivadaBtn;
      const current = document.querySelector('#radial-menu [data-radial-build="livada"]');
      return tracked === current && document.activeElement === current;
    });
    expect(survivedAffordFlip).toBe(true);

    // Touch-style tap (no prior hover/focus) on locked Ep.2 building reveals tooltip while staying open.
    await page.mouse.move(10, 10);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(tooltip).toHaveClass(/hidden/);
    const gaterBtn = radialMenu.locator('[data-radial-build="gater"][data-locked="true"]');
    await gaterBtn.dispatchEvent('click');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('România Mare');
    await expect(radialMenu).not.toHaveClass(/hidden/);

    // Auto-close on pause.
    await page.locator('#btn-pause').click();
    await expect(page.locator('#pause-banner')).toBeVisible();
    await expect(radialMenu).toHaveClass(/hidden/);
    await page.locator('#btn-resume').click();
    await expect(page.locator('#pause-banner')).toHaveClass(/hidden/);

    // Auto-close on deselect.
    await page.keyboard.press('KeyC');
    await expect(radialMenu).not.toHaveClass(/hidden/);
    await page.locator('#actions button', { hasText: 'Lasă-i în pace' }).click();
    await expect(radialMenu).toHaveClass(/hidden/);

    // Narrow mobile viewport (360x640): verify minimap/actions non-overlap and tooltip containment.
    await page.setViewportSize({ width: 360, height: 640 });
    await idleBtn.click();
    await page.keyboard.press('KeyC');
    await expect(radialMenu).not.toHaveClass(/hidden/);
    await radialMenu.locator('[data-radial-cat="economie"]').click();
    await gaterBtn.dispatchEvent('click');
    await expect(tooltip).toBeVisible();

    const mobileTooltipBox = await tooltip.boundingBox();
    expect(mobileTooltipBox).not.toBeNull();
    expect(mobileTooltipBox!.x).toBeGreaterThanOrEqual(0);
    expect(mobileTooltipBox!.y).toBeGreaterThanOrEqual(0);
    expect(mobileTooltipBox!.x + mobileTooltipBox!.width).toBeLessThanOrEqual(360);
    expect(mobileTooltipBox!.y + mobileTooltipBox!.height).toBeLessThanOrEqual(640);

    const mobileMinimapBox = await page.locator('#minimap').boundingBox();
    const mobileActionsBox = await page.locator('#actions').boundingBox();
    expect(mobileMinimapBox).not.toBeNull();
    expect(mobileActionsBox).not.toBeNull();
    const separatedHorizontally =
      mobileMinimapBox!.x + mobileMinimapBox!.width <= mobileActionsBox!.x + 1;
    const separatedVertically =
      mobileMinimapBox!.y + mobileMinimapBox!.height <= mobileActionsBox!.y + 1;
    expect(separatedHorizontally || separatedVertically).toBe(true);

    expect(errors).toEqual([]);
  });
});
