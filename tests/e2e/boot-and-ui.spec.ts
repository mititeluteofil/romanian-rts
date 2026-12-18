import { expect, test, type Page } from '@playwright/test';

interface UnireaTestState {
  tick: number;
  checksum: number;
  player: string;
  nickname?: string;
  difficulty?: string;
  missionId?: string | null;
  units: number;
  buildings: number;
  stock: { lemn: number; prune: number; credinta?: number };
  paused: boolean;
  speed: number;
  rotation?: number;
  mapWidth?: number;
  mapHeight?: number;
  online: boolean;
  seed: number;
  desynced: boolean;
  vedenieTicks?: number;
  chronicleActive?: {
    id?: string;
    faction: string;
    factionName: string;
    title: string;
    joke: string;
    tone: string;
  } | null;
  chroniclePending?: number;
  perf: { fps: number; avgFrameMs: number; p95FrameMs: number; units: number; buildings: number; drawOps: number };
}

/** #4d: Moldovan peasants may refuse orders (RNG timed by wall clock in the browser); pin them obedient for tests about something else. */
async function pinMoldovaObedience(page: Page): Promise<void> {
  await page.evaluate(() => {
    const api = (window as unknown as { __unirea: { world: { units: Array<{ faction: string; kind: string; factionQuirkTick: number }> } } }).__unirea;
    for (const u of api.world.units) if (u.faction === 'moldova' && u.kind === 'taran') u.factionQuirkTick = 1_000_000_000;
  });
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
    await page.locator('#btn-start-solo').click();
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
    test.setTimeout(60_000);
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
    const catRel = radialMenu.locator('[data-radial-cat="religie"]');
    const catCult = radialMenu.locator('[data-radial-cat="cultura"]');
    await expect(catEcon).toBeVisible();
    await expect(catMil).toBeVisible();
    await expect(catDef).toBeVisible();
    await expect(catRel).toBeVisible();
    await expect(catCult).toBeVisible();

    const step1Nodes = radialMenu.locator('.radial-node');
    const step1Count = await step1Nodes.count();
    expect(step1Count).toBe(5);
    for (let i = 0; i < step1Count; i++) {
      const nodeBox = await step1Nodes.nth(i).boundingBox();
      expect(nodeBox).not.toBeNull();
      expect(nodeBox!.x).toBeGreaterThanOrEqual(0);
      expect(nodeBox!.y).toBeGreaterThanOrEqual(0);
      expect(nodeBox!.x + nodeBox!.width).toBeLessThanOrEqual(1280);
      expect(nodeBox!.y + nodeBox!.height).toBeLessThanOrEqual(720);
    }

    // Step 1b: Drill into Religie, verify Era 1 locked Mănăstire pictată & Voroneț tooltip, then Escape back.
    await catRel.click();
    const bisericaLockedBtn = radialMenu.locator('[data-radial-build="biserica"][data-locked="true"]');
    await expect(bisericaLockedBtn).toBeVisible();
    await expect(bisericaLockedBtn).toBeDisabled();
    await expect(bisericaLockedBtn.locator('.radial-cost')).toHaveText('Ep.1');
    await expect(bisericaLockedBtn.locator('.radial-label')).toHaveText('Mănăstire pictată');

    const tooltip = radialMenu.locator('.radial-tooltip');
    await bisericaLockedBtn.hover();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('Epoca fanariotă');
    await expect(tooltip).toContainText('Voroneț');

    await page.keyboard.press('Escape');
    await expect(catEcon).toBeVisible();

    // Step 1c: Drill into Cultură, verify Era 0 Cetatea Neamțului + locked Era 1 Bojdeuca lui Creangă (no biserica).
    await catCult.click();
    await expect(radialMenu.locator('[data-radial-build="biserica"]')).toHaveCount(0);
    const monument0Btn = radialMenu.locator('[data-radial-build="monument_0"][data-locked="false"]');
    const monument1Btn = radialMenu.locator('[data-radial-build="monument_1"][data-locked="true"]');
    await expect(monument0Btn).toBeVisible();
    await expect(monument0Btn.locator('.radial-label')).toHaveText('Cetatea Neamțului');
    await expect(monument0Btn.locator('.radial-cost')).toHaveText('104L·46P');
    await expect(monument1Btn).toBeVisible();
    await expect(monument1Btn).toBeDisabled();
    await expect(monument1Btn.locator('.radial-label')).toHaveText('Bojdeuca lui Creangă');
    await expect(monument1Btn.locator('.radial-cost')).toHaveText('Ep.1');

    await monument1Btn.hover();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('Epoca fanariotă');
    await expect(tooltip).toContainText('Creangă');
    await expect(tooltip).toContainText('Punguța cu doi bani');

    await page.keyboard.press('Escape');
    await expect(catEcon).toBeVisible();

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

  test('displays Faith HUD, unique Church controls, Priest mixed-tap routing, Faith countdown & Peaceful milestone without audio 404s', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=tara&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#hud-title')).toContainText('Țara Românească');

    // Era 0 hides Credință in #hud-stock; Era 1 reveals 🙏 0.
    await expect(page.locator('#hud-stock')).not.toContainText('🙏');
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea?: {
          world?: {
            era: Record<string, number>;
            stock: Record<string, { lemn: number; prune: number; credinta: number }>;
          };
        };
      }).__unirea;
      if (api?.world) {
        api.world.era.tara = 1;
        api.world.stock.tara!.lemn = 300;
        api.world.stock.tara!.prune = 200;
      }
    });
    await expect(page.locator('#hud-stock')).toContainText('🙏 0');

    // Unlocked Religie radial entry shows Biserică Brâncovenească + dual wood/food cost pill.
    await page.locator('#btn-idle').click();
    await page.keyboard.press('KeyC');
    const radialMenu = page.locator('#radial-menu');
    await radialMenu.locator('[data-radial-cat="religie"]').click();
    const churchNode = radialMenu.locator('[data-radial-build="biserica"][data-locked="false"]');
    await expect(churchNode).toBeVisible();
    await expect(churchNode).not.toHaveAttribute('aria-disabled', 'true');
    await expect(churchNode.locator('.radial-label')).toHaveText('Biserică Brâncovenească');
    await expect(churchNode.locator('.radial-cost')).toHaveText('90L·30P');
    await churchNode.click();
    await expect(page.locator('#actions')).toContainText('Construiește aici');
    await page.locator('#actions button[data-action="place:cancel"]').click();

    // Place a finished Church, select it, and verify Preot training, Blessing, Faith techs & Era 4 label.
    const churchId = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea?: {
          world: {
            map: { width: number; height: number };
            courtOf: (f: string) => { tx: number; ty: number } | undefined;
            canPlace: (k: string, x: number, y: number) => boolean;
            placeBuilding: (k: string, f: string, x: number, y: number, done: boolean) => { id: number };
          };
          session: {
            selectedUnits: Set<number>;
            selectedBuilding: number | null;
          };
        };
      }).__unirea!;
      const court = api.world.courtOf('tara')!;
      let px = court.tx;
      let py = court.ty + 4;
      outer: for (let r = 2; r <= 12; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const x = court.tx + dx;
            const y = court.ty + dy;
            if (api.world.canPlace('biserica', x, y)) {
              px = x;
              py = y;
              break outer;
            }
          }
        }
      }
      const b = api.world.placeBuilding('biserica', 'tara', px, py, true);
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = b.id;
      return b.id;
    });

    await expect(page.locator('#hud-selection')).toContainText('Biserică Brâncovenească');
    const trainPriestBtn = page.locator('#actions button[data-action="train:preot"]');
    await expect(trainPriestBtn).toBeVisible();
    await expect(trainPriestBtn.locator('small')).toHaveText('20 prune');
    const blessingBtn = page.locator('#actions button[data-action="blessing"]');
    await expect(blessingBtn).toBeVisible();
    await expect(blessingBtn).toBeDisabled();
    await expect(blessingBtn.locator('small')).toHaveText('40 🙏');
    await expect(page.locator('#actions button[data-action="research:clopot_alarma"] small')).toHaveText('40 🙏');

    // Train first Priest (0 🙏), verify second Priest shows 15 🙏, and test Slujbă de protecție + Era 4 rebrand.
    await trainPriestBtn.click();
    await expect
      .poll(async () =>
        page.evaluate((cid) => {
          const api = (window as unknown as {
            __unirea: { world: { getBuilding: (id: number) => { queue: string[]; trainLeft: number } | undefined } };
          }).__unirea;
          return api.world.getBuilding(cid)?.queue.length ?? 0;
        }, churchId),
      )
      .toBeGreaterThan(0);

    await page.evaluate((cid) => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            stock: Record<string, { credinta: number }>;
            getBuilding: (id: number) => { trainLeft: number } | undefined;
          };
          sound: {
            unlock: () => void;
            voice: (ctx: { faction: string; unitKind: string; kind: string; text: string }, roll: () => number) => void;
          };
        };
      }).__unirea;
      const b = api.world.getBuilding(cid);
      if (b) b.trainLeft = 1;
      api.world.stock.tara!.credinta = 120;
      api.sound.unlock();
      api.sound.voice({ faction: 'tara', unitKind: 'preot', kind: 'convert', text: 'Amin!' }, () => 0);
      api.sound.voice({ faction: 'tara', unitKind: 'preot', kind: 'chant', text: 'Wololo!' }, () => 0);
    }, churchId);

    await expect
      .poll(async () =>
        page.evaluate(() => {
          const api = (window as unknown as { __unirea: { world: { units: Array<{ faction: string; kind: string }> } } }).__unirea;
          return api.world.units.some((u) => u.faction === 'tara' && u.kind === 'preot');
        }),
      )
      .toBe(true);
    await expect(trainPriestBtn.locator('small')).toHaveText('20 prune, 15 🙏');

    await expect(blessingBtn).toBeEnabled();
    await blessingBtn.click();
    await expect(blessingBtn).toBeDisabled();
    await expect(blessingBtn.locator('small')).toContainText('s');

    // Research non-debuff Faith tech and verify it announces as self-research (not sent to a rival).
    await page.locator('#actions button[data-action="research:clopot_alarma"]').click();
    await expect
      .poll(async () =>
        page.evaluate((cid) => {
          const api = (window as unknown as {
            __unirea: { world: { getBuilding: (id: number) => { researching?: string | null } | undefined } };
          }).__unirea;
          return api.world.getBuilding(cid)?.researching ?? null;
        }, churchId),
      )
      .toBe('clopot_alarma');
    await page.evaluate((cid) => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            era: Record<string, number>;
            getBuilding: (id: number) => { researchLeft?: number } | undefined;
          };
        };
      }).__unirea;
      const b = api.world.getBuilding(cid);
      if (b && (b.researchLeft ?? 0) > 1) b.researchLeft = 1;
      api.world.era.tara = 4;
    }, churchId);

    await expect(page.locator('#hud-selection')).toContainText('Catedrala Neamului (99% gata)');
    await expect(page.locator('#toast')).toContainText('Cercetare gata: Clopot de alarmă');
    await expect(page.locator('#toast')).not.toContainText('trimisă către');

    // Mixed selection tap on enemy unit splits attack (fighter) and convert (preot); tap on enemy building escorts Priest safely.
    const mixedUnitTap = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            map: { isPassable: (x: number, y: number) => boolean; width: number; height: number };
            courtOf: (f: string) => { tx: number; ty: number } | undefined;
            spawnUnit: (f: string, x: number, y: number, kind: string) => { id: number; x: number; y: number };
            units: Array<{ id: number; faction: string; kind: string; x: number; y: number }>;
          };
          renderer: {
            controls: { centerOnTile: (x: number, y: number, z?: number) => void };
          };
          session: {
            selectedUnits: Set<number>;
            selectedBuilding: number | null;
          };
        };
      }).__unirea;
      const priest = api.world.units.find((u) => u.faction === 'tara' && u.kind === 'preot')!;
      const court = api.world.courtOf('tara')!;
      let sx = court.tx + 2;
      let sy = court.ty + 5;
      let ex = sx + 8;
      let ey = sy;
      outer: for (let y = Math.max(4, court.ty - 6); y < Math.min(api.world.map.height - 4, court.ty + 10); y++) {
        for (let x = Math.max(4, court.tx - 6); x < Math.min(api.world.map.width - 12, court.tx + 10); x++) {
          if (api.world.map.isPassable(x, y) && api.world.map.isPassable(x + 8, y)) {
            const occupied = api.world.units.some(
              (u) => Math.hypot(u.x / 256 - (x + 8), u.y / 256 - y) < 6,
            );
            if (!occupied) {
              sx = x;
              sy = y;
              ex = x + 8;
              ey = y;
              break outer;
            }
          }
        }
      }
      const fighter = api.world.spawnUnit('tara', sx, sy, 'ostas');
      const enemy = api.world.spawnUnit('moldova', ex, ey, 'ostas');
      api.session.selectedBuilding = null;
      api.session.selectedUnits.clear();
      api.session.selectedUnits.add(priest.id);
      api.session.selectedUnits.add(fighter.id);
      api.renderer.controls.centerOnTile(ex, ey, 1.1);
      return { priestId: priest.id, fighterId: fighter.id, enemyId: enemy.id };
    });

    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const enemyScreen = await page.evaluate((eid) => {
      const api = (window as unknown as {
        __unirea: {
          world: { getUnit: (id: number) => { x: number; y: number } | undefined };
          renderer: {
            controls: { zoom: number };
            tileToScreen: (tx: number, ty: number, z?: number) => { x: number; y: number };
          };
        };
      }).__unirea;
      const u = api.world.getUnit(eid)!;
      const pt = api.renderer.tileToScreen(u.x / 256, u.y / 256, 0);
      return { x: pt.x, y: pt.y - 10 * api.renderer.controls.zoom };
    }, mixedUnitTap.enemyId);

    await page.mouse.click(enemyScreen.x, enemyScreen.y);
    await expect
      .poll(async () =>
        page.evaluate(({ priestId, fighterId }) => {
          const api = (window as unknown as {
            __unirea: { world: { getUnit: (id: number) => { order: { type: string } } | undefined } };
          }).__unirea;
          return {
            priest: api.world.getUnit(priestId)?.order.type,
            fighter: api.world.getUnit(fighterId)?.order.type,
          };
        }, mixedUnitTap),
      )
      .toEqual({ priest: 'convert', fighter: 'attack' });

    // Reveal Moldova's court via friendly Iscoada scout, then verify tapping enemy building sends fighter to attack and moves Priest to a safe escort tile instead of melee.
    const enemyCourtScreen = await page.evaluate(async () => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            map: { isPassable: (x: number, y: number) => boolean };
            courtOf: (f: string) => { tx: number; ty: number } | undefined;
            spawnUnit: (f: string, x: number, y: number, kind: string) => { id: number };
            ensureFog: () => void;
            units: Array<{ x: number; y: number }>;
          };
          renderer: {
            controls: { centerOnTile: (x: number, y: number, z?: number) => void; zoom: number };
            tileToScreen: (tx: number, ty: number, z?: number) => { x: number; y: number };
          };
        };
      }).__unirea;
      const mc = api.world.courtOf('moldova')!;
      let scoutSpot: { tx: number; ty: number } | null = null;
      scoutOuter: for (let d = 5; d <= 8; d++) {
        for (const [dx, dy] of [
          [-d, 0],
          [0, -d],
          [d, 0],
          [0, d],
        ] as const) {
          const sx = mc.tx + 1 + dx;
          const sy = mc.ty + 1 + dy;
          if (api.world.map.isPassable(sx, sy)) {
            scoutSpot = { tx: sx, ty: sy };
            break scoutOuter;
          }
        }
      }
      if (scoutSpot) {
        api.world.spawnUnit('tara', scoutSpot.tx, scoutSpot.ty, 'iscoada');
        api.world.ensureFog();
      }
      api.renderer.controls.centerOnTile(mc.tx + 1.5, mc.ty + 1.5, 1.1);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const z = api.renderer.controls.zoom;
      const candidates = [
        { tx: mc.tx + 0.4, ty: mc.ty + 0.4 },
        { tx: mc.tx + 2.6, ty: mc.ty + 0.4 },
        { tx: mc.tx + 0.4, ty: mc.ty + 2.6 },
        { tx: mc.tx + 1.5, ty: mc.ty + 1.5 },
      ];
      for (const c of candidates) {
        const pt = api.renderer.tileToScreen(c.tx, c.ty, 0);
        const blockedByUnit = api.world.units.some((u) => {
          const up = api.renderer.tileToScreen(u.x / 256, u.y / 256, 0);
          return Math.hypot(up.x - pt.x, up.y - 10 * z - pt.y) < 32 * z;
        });
        if (!blockedByUnit) return pt;
      }
      return api.renderer.tileToScreen(mc.tx + 0.5, mc.ty + 0.5, 0);
    });
    await page.mouse.click(enemyCourtScreen.x, enemyCourtScreen.y);
    await expect
      .poll(async () =>
        page.evaluate(({ priestId, fighterId }) => {
          const api = (window as unknown as {
            __unirea: { world: { getUnit: (id: number) => { order: { type: string } } | undefined } };
          }).__unirea;
          return {
            priest: api.world.getUnit(priestId)?.order.type,
            fighter: api.world.getUnit(fighterId)?.order.type,
          };
        }, mixedUnitTap),
      )
      .toEqual({ priest: 'move', fighter: 'attack' });

    // Trigger Faith Victory countdown at 500 Credință and verify live HUD countdown.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: { world: { stock: Record<string, { credinta: number }> } };
      }).__unirea;
      api.world.stock.tara!.credinta = 500;
    });
    await expect(page.locator('#hud-objective')).toContainText('Slujba ta împlinește minunea');
    await expect(page.locator('#chronicle')).toContainText('Victorie prin Credință');

    // Peaceful mode at 500 Credință shows one-time pilgrimage milestone toast without triggering countdown.
    await page.goto('/?faction=moldova&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            stock: Record<string, { credinta: number }>;
            courtOf: (f: string) => { tx: number; ty: number } | undefined;
            canPlace: (k: string, x: number, y: number) => boolean;
            placeBuilding: (k: string, f: string, x: number, y: number, done: boolean) => void;
          };
        };
      }).__unirea;
      const court = api.world.courtOf('moldova')!;
      outer: for (let r = 2; r <= 12; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (api.world.canPlace('biserica', court.tx + dx, court.ty + dy)) {
              api.world.placeBuilding('biserica', 'moldova', court.tx + dx, court.ty + dy, true);
              break outer;
            }
          }
        }
      }
      api.world.stock.moldova!.credinta = 500;
    });
    await expect(page.locator('#toast')).toContainText('500 Credință! Ai ridicat un adevărat pelerinaj!');
    const peacefulCheck = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: { world: { faithCountdown: Record<string, number>; winner: string | null } };
      }).__unirea;
      return { cd: api.world.faithCountdown.moldova, winner: api.world.winner };
    });
    expect(peacefulCheck).toEqual({ cd: 0, winner: null });

    expect(errors).toEqual([]);
  });

  test('places and finishes Era 0 Monument, jumps camera via built radial badge, and reflects Monument HUD discounts', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=moldova&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await pinMoldovaObedience(page);
    await expect(page.locator('#hud-title')).toContainText('Moldova');

    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: { world: { stock: Record<string, { lemn: number; prune: number }> } };
      }).__unirea;
      api.world.stock.moldova!.lemn = 250;
      api.world.stock.moldova!.prune = 200;
    });

    await page.locator('#btn-idle').click();
    await page.keyboard.press('KeyC');
    const radialMenu = page.locator('#radial-menu');
    await radialMenu.locator('[data-radial-cat="cultura"]').click();

    const unbuiltBtn = radialMenu.locator('[data-radial-build="monument_0"][data-locked="false"][data-built="false"]');
    await expect(unbuiltBtn).toBeVisible();
    await expect(unbuiltBtn).not.toHaveAttribute('aria-disabled', 'true');
    await unbuiltBtn.click();

    await expect(radialMenu).toHaveClass(/hidden/);
    await expect(page.locator('#hud-selection')).toContainText('Cetatea Neamțului');
    const placeOkBtn = page.locator('#actions button[data-action="place:ok"]');
    await expect(placeOkBtn).toBeEnabled();
    await placeOkBtn.click();

    await expect(page.locator('#toast')).toContainText('Șantier deschis: Cetatea Neamțului!');

    const monument = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { buildings: Array<{ id: number; faction: string; kind: string; tx: number; ty: number; done: boolean }> };
        };
      }).__unirea;
      return api.world.buildings.find((b) => b.faction === 'moldova' && b.kind === 'monument_0')!;
    });
    expect(monument).toBeDefined();

    // While under construction, Cultură shows Șantier + ✓ built badge.
    await page.keyboard.press('KeyC');
    await radialMenu.locator('[data-radial-cat="cultura"]').click();
    const santierBtn = radialMenu.locator('[data-radial-build="monument_0"][data-built="true"]');
    await expect(santierBtn).toBeVisible();
    await expect(santierBtn.locator('.radial-cost')).toHaveText('Șantier');
    await expect(santierBtn.locator('.radial-built-badge')).toHaveText('✓');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Fast-forward construction to completion.
    await page.evaluate((id) => {
      const api = (window as unknown as {
        __unirea: { world: { getBuilding: (bid: number) => { buildLeft: number } | undefined } };
      }).__unirea;
      const b = api.world.getBuilding(id);
      if (b) b.buildLeft = 1;
    }, monument.id);
    await expect(page.locator('#chronicle')).toContainText('Moldova a inaugurat Cetatea Neamțului');

    // Pan camera away, reopen Cultură radial, and click built monument_0 to jump & select it.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { units: Array<{ id: number; faction: string; kind: string }> };
          renderer: { controls: { centerOnTile: (tx: number, ty: number) => void } };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      const peasant = api.world.units.find((u) => u.faction === 'moldova' && u.kind === 'taran')!;
      api.session.selectedBuilding = null;
      api.session.selectedUnits.clear();
      api.session.selectedUnits.add(peasant.id);
      api.renderer.controls.centerOnTile(8, 8);
    });

    await page.keyboard.press('KeyC');
    await radialMenu.locator('[data-radial-cat="cultura"]').click();
    const builtBtn = radialMenu.locator('[data-radial-build="monument_0"][data-built="true"]');
    await expect(builtBtn).toBeVisible();
    await expect(builtBtn).not.toHaveAttribute('aria-disabled', 'true');
    await expect(builtBtn.locator('.radial-cost')).toHaveText('Construit');
    await expect(builtBtn.locator('.radial-built-badge')).toHaveText('✓');
    await builtBtn.hover();
    await expect(radialMenu.locator('.radial-tooltip')).toContainText('Click pentru a sări la monument');

    await builtBtn.click();
    await expect(radialMenu).toHaveClass(/hidden/);
    await expect(page.locator('#hud-selection')).toContainText('Cetatea Neamțului');
    await expect(page.locator('#hud-selection')).toContainText('adăpost 0/4');

    const camCenter = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: { renderer: { controls: { centerTile: { tx: number; ty: number } } } };
      }).__unirea;
      return api.renderer.controls.centerTile;
    });
    expect(Math.hypot(camCenter.tx - (monument.tx + 1.5), camCenter.ty - (monument.ty + 1.5))).toBeLessThan(0.5);

    // Verify Țara Românească Monument discounts (Palatul Mogoșoaia + Ateneul Român) render in #actions.
    await page.goto('/?faction=tara&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            era: Record<string, number>;
            courtOf: (f: string) => { id: number; tx: number; ty: number } | undefined;
            canPlace: (k: string, x: number, y: number) => boolean;
            placeBuilding: (k: string, f: string, x: number, y: number, done: boolean) => { id: number };
          };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      api.world.era.tara = 2;
      const court = api.world.courtOf('tara')!;
      for (const kind of ['monument_1', 'monument_2']) {
        outer: for (let r = 2; r <= 14; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              if (api.world.canPlace(kind, court.tx + dx, court.ty + dy)) {
                api.world.placeBuilding(kind, 'tara', court.tx + dx, court.ty + dy, true);
                break outer;
              }
            }
          }
        }
      }
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = court.id;
    });

    await expect(page.locator('#actions button[data-action="advance"] small')).toHaveText('120 lemn, 120 prune');
    await expect(page.locator('#actions button[data-action="research:topor"] small')).toHaveText('20 lemn, 20 prune');

    // Start training a peasant so court is busy and bribe button renders with Palatul Mogoșoaia -25% discount (15 prune).
    await page.locator('#actions button[data-action="train:taran"]').click();
    await expect(page.locator('#actions button[data-action="bribe"] small')).toHaveText('15 prune');

    expect(errors).toEqual([]);
  });

  test('rotates 4-way 90 degrees via Q/E and HUD buttons, locks center tile, picks units accurately, and saves rotation', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=ardeal&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#hud-title')).toContainText('Ardeal');

    const rotLeftBtn = page.locator('#btn-rot-left');
    const rotRightBtn = page.locator('#btn-rot-right');
    await expect(rotLeftBtn).toBeVisible();
    await expect(rotRightBtn).toBeVisible();
    await expect(rotLeftBtn).toHaveText('⟲');
    await expect(rotRightBtn).toHaveText('⟳');

    const initialCam = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: { renderer: { controls: { rotation: number; centerTile: { tx: number; ty: number } } } };
      }).__unirea;
      return { rotation: api.renderer.controls.rotation, center: api.renderer.controls.centerTile };
    });
    expect(initialCam.rotation).toBe(0);

    // HUD buttons cycle rotation and keep center tile locked
    await rotRightBtn.click();
    const afterRight = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          renderer: {
            controls: {
              rotation: number;
              centerTile: { tx: number; ty: number };
              screenToTile: (sx: number, sy: number) => { tx: number; ty: number };
            };
          };
        };
      }).__unirea;
      return {
        rotation: api.renderer.controls.rotation,
        center: api.renderer.controls.centerTile,
        pickedCenter: api.renderer.controls.screenToTile(640, 360),
      };
    });
    expect(afterRight.rotation).toBe(1);
    expect(Math.hypot(afterRight.center.tx - initialCam.center.tx, afterRight.center.ty - initialCam.center.ty)).toBeLessThan(0.01);
    expect(Math.hypot(afterRight.pickedCenter.tx - initialCam.center.tx, afterRight.pickedCenter.ty - initialCam.center.ty)).toBeLessThan(0.5);

    await rotLeftBtn.click();
    expect((await getState(page))?.rotation).toBe(0);

    // Q / E keyboard shortcuts (and Ctrl+E modifier ignored)
    await page.keyboard.press('KeyQ');
    expect((await getState(page))?.rotation).toBe(3);

    await page.keyboard.press('KeyE');
    expect((await getState(page))?.rotation).toBe(0);

    await page.keyboard.press('KeyE');
    await page.keyboard.press('KeyE');
    expect((await getState(page))?.rotation).toBe(2);

    await page.keyboard.press('Control+KeyE');
    expect((await getState(page))?.rotation).toBe(2);

    // Screen picking while rotated 180° accurately selects a friendly peasant
    const targetUnit = await page.evaluate(async () => {
      const api = (window as unknown as {
        __unirea: {
          world: { units: Array<{ id: number; faction: string; kind: string; x: number; y: number }> };
          renderer: {
            controls: { centerOnTile: (x: number, y: number, z?: number) => void; zoom: number };
            tileToScreen: (tx: number, ty: number, z?: number) => { x: number; y: number };
          };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      const peasant = api.world.units.find((u) => u.faction === 'ardeal' && u.kind === 'taran')!;
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = null;
      api.renderer.controls.centerOnTile(peasant.x / 256, peasant.y / 256, 1.2);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const pt = api.renderer.tileToScreen(peasant.x / 256, peasant.y / 256, 0);
      return { id: peasant.id, x: pt.x, y: pt.y - 10 * api.renderer.controls.zoom };
    });

    await page.mouse.click(targetUnit.x, targetUnit.y);
    await expect
      .poll(async () =>
        page.evaluate((uid) => {
          const api = (window as unknown as {
            __unirea: { session: { selectedUnits: Set<number> } };
          }).__unirea;
          return api.session.selectedUnits.has(uid);
        }, targetUnit.id),
      )
      .toBe(true);

    // Saving and resuming preserves camera rotation
    await page.locator('#btn-save').click();
    await page.locator('#btn-menu').click();
    await expect(page.locator('#btn-continue-save')).toBeVisible();
    await page.locator('#btn-continue-save').click();
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect.poll(async () => (await getState(page))?.rotation).toBe(2);

    expect(errors).toEqual([]);
  });

  test('places and completes a bridge (pod) span across river/ford via radial menu', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=moldova&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await pinMoldovaObedience(page);

    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: { world: { stock: Record<string, { lemn: number }> } };
      }).__unirea;
      api.world.stock.moldova!.lemn = 300;
    });

    await page.locator('#btn-idle').click();
    await page.keyboard.press('KeyC');
    const radialMenu = page.locator('#radial-menu');
    await radialMenu.locator('[data-radial-cat="aparare"]').click();
    const podBtn = radialMenu.locator('[data-radial-build="pod"][data-locked="false"]');
    await expect(podBtn).toBeVisible();
    await podBtn.click();
    await expect(radialMenu).toHaveClass(/hidden/);

    const span = await page.evaluate(async () => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            map: { width: number; height: number };
            courtOf: (f: string) => { tx: number; ty: number } | undefined;
            canPlace: (
              kind: string,
              tx: number,
              ty: number,
              faction?: string,
              extra?: ReadonlyArray<{ tx: number; ty: number }>,
            ) => boolean;
          };
          renderer: {
            controls: { centerOnTile: (tx: number, ty: number, z?: number) => void };
            tileToScreen: (tx: number, ty: number, z?: number) => { x: number; y: number };
          };
        };
      }).__unirea;
      const court = api.world.courtOf('moldova')!;
      let first: { tx: number; ty: number } | null = null;
      let second: { tx: number; ty: number } | null = null;
      outer: for (let r = 2; r <= 48; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const tx = court.tx + dx;
            const ty = court.ty + dy;
            if (!api.world.canPlace('pod', tx, ty, 'moldova')) continue;
            for (const [ox, oy] of [
              [1, 0],
              [0, 1],
              [-1, 0],
              [0, -1],
            ] as const) {
              if (api.world.canPlace('pod', tx + ox, ty + oy, 'moldova', [{ tx, ty }])) {
                first = { tx, ty };
                second = { tx: tx + ox, ty: ty + oy };
                break outer;
              }
            }
          }
        }
      }
      if (!first || !second) throw new Error('No 2-tile bridge span found near Moldova');
      api.renderer.controls.centerOnTile(first.tx + 0.5, first.ty + 0.5, 1.25);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return {
        first,
        second,
        p1: api.renderer.tileToScreen(first.tx + 0.5, first.ty + 0.5, 0),
        p2: api.renderer.tileToScreen(second.tx + 0.5, second.ty + 0.5, 0),
      };
    });

    await page.mouse.click(span.p1.x, span.p1.y);
    const lineBtn = page.locator('#actions button[data-action="place:line"]');
    await expect(lineBtn).toBeEnabled();
    await lineBtn.click();

    await page.mouse.click(span.p2.x, span.p2.y);
    const okBtn = page.locator('#actions button[data-action="place:ok"]');
    await expect(okBtn).toContainText('Construiește șirul (2)');
    await okBtn.click();

    await expect
      .poll(async () =>
        page.evaluate(({ first, second }) => {
          const api = (window as unknown as {
            __unirea: {
              world: {
                buildings: Array<{ kind: string; tx: number; ty: number; buildLeft: number; done: boolean }>;
              };
            };
          }).__unirea;
          const b1 = api.world.buildings.find((b) => b.kind === 'pod' && b.tx === first.tx && b.ty === first.ty);
          const b2 = api.world.buildings.find((b) => b.kind === 'pod' && b.tx === second.tx && b.ty === second.ty);
          if (b1 && !b1.done && b1.buildLeft > 1) b1.buildLeft = 1;
          if (b2 && !b2.done && b2.buildLeft > 1) b2.buildLeft = 1;
          return Boolean(b1?.done && b2?.done);
        }, span),
      )
      .toBe(true);

    const bridgeSet = await page.evaluate(({ first, second }) => {
      const api = (window as unknown as {
        __unirea: {
          world: { map: { bridge: Uint8Array; index: (x: number, y: number) => number } };
        };
      }).__unirea;
      return (
        api.world.map.bridge[api.world.map.index(first.tx, first.ty)] === 1 &&
        api.world.map.bridge[api.world.map.index(second.tx, second.ty)] === 1
      );
    }, span);
    expect(bridgeSet).toBe(true);
    expect(errors).toEqual([]);
  });

  test('boots 432x312 large map via #menu-map-large without console or page errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?perf=1');
    await expect(page.locator('#menu')).toBeVisible();

    const largeCheckbox = page.locator('#menu-map-large');
    await largeCheckbox.check();
    await expect(largeCheckbox).toBeChecked();

    await page.locator('#menu-factions button', { hasText: 'Moldova' }).click();
    await page.locator('#btn-start-solo').click();
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#game canvas').first()).toBeVisible();

    await expect
      .poll(async () => (await getState(page))?.tick ?? 0, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(4);

    const state = await getState(page);
    expect(state).not.toBeNull();
    expect(state!.mapWidth).toBe(432);
    expect(state!.mapHeight).toBe(312);

    // Rotate once on large 432x312 map too to ensure chunk rebuild & minimap downsample work seamlessly
    await page.keyboard.press('KeyE');
    expect((await getState(page))?.rotation).toBe(1);
    await page.waitForTimeout(150);

    expect(errors).toEqual([]);
  });

  test('renders militar radial wheel, Era 1 asediu with locked Tun Ep.2, Era 4 Service Auto & vehicle renames, and projectile/quirk VFX without errors', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=tara&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#hud-title')).toContainText('Țara Românească');

    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: { world: { stock: Record<string, { lemn: number; prune: number }> } };
      }).__unirea;
      api.world.stock.tara!.lemn = 1200;
      api.world.stock.tara!.prune = 1200;
    });

    // Era 0 peasant 'militar' wheel shows 4 nodes: tabara, poligon, grajd unlocked, and asediu locked (Ep.1).
    await page.locator('#btn-idle').click();
    await page.keyboard.press('KeyC');
    const radialMenu = page.locator('#radial-menu');
    await expect(radialMenu).not.toHaveClass(/hidden/);
    await radialMenu.locator('[data-radial-cat="militar"]').click();

    const milNodes = radialMenu.locator('.radial-node');
    await expect(milNodes).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const box = await milNodes.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(1280);
      expect(box!.y + box!.height).toBeLessThanOrEqual(720);
    }

    const tabaraBtn = radialMenu.locator('[data-radial-build="tabara"][data-locked="false"]');
    const poligonBtn = radialMenu.locator('[data-radial-build="poligon"][data-locked="false"]');
    const grajdBtn = radialMenu.locator('[data-radial-build="grajd"][data-locked="false"]');
    const asediuLockedBtn = radialMenu.locator('[data-radial-build="asediu"][data-locked="true"]');
    await expect(tabaraBtn).toBeVisible();
    await expect(poligonBtn).toBeVisible();
    await expect(poligonBtn.locator('.radial-label')).toHaveText('Poligon');
    await expect(grajdBtn).toBeVisible();
    await expect(grajdBtn.locator('.radial-label')).toHaveText('Grajd');
    await expect(asediuLockedBtn).toBeVisible();
    await expect(asediuLockedBtn).toBeDisabled();
    await expect(asediuLockedBtn.locator('.radial-cost')).toHaveText('Ep.1');
    await expect(asediuLockedBtn.locator('.radial-label')).toHaveText('Atelier de asediu');

    await expect
      .poll(async () =>
        radialMenu.locator('img.radial-thumb').evaluateAll((imgs) =>
          imgs.filter((node) => {
            const img = node as HTMLImageElement;
            return (img.getAttribute('src') ?? '').startsWith('data:image/png') && img.complete && img.naturalWidth > 0;
          }).length,
        ),
      )
      .toBe(4);

    // Place & finish Poligon via the radial wheel.
    await poligonBtn.click();
    await expect(radialMenu).toHaveClass(/hidden/);
    await expect(page.locator('#actions')).toContainText('Construiește aici');
    await page.locator('#actions button[data-action="place:ok"]').click();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const api = (window as unknown as {
            __unirea: {
              world: { buildings: Array<{ faction: string; kind: string; buildLeft: number; done: boolean }> };
            };
          }).__unirea;
          const b = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'poligon');
          if (b && !b.done && b.buildLeft > 1) b.buildLeft = 1;
          return Boolean(b?.done);
        }),
      )
      .toBe(true);

    // Place & finish Grajd via the radial wheel.
    await page.locator('#btn-idle').click();
    await page.keyboard.press('KeyC');
    await radialMenu.locator('[data-radial-cat="militar"]').click();
    await grajdBtn.click();
    await page.locator('#actions button[data-action="place:ok"]').click();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const api = (window as unknown as {
            __unirea: {
              world: { buildings: Array<{ faction: string; kind: string; buildLeft: number; done: boolean }> };
            };
          }).__unirea;
          const b = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'grajd');
          if (b && !b.done && b.buildLeft > 1) b.buildLeft = 1;
          return Boolean(b?.done);
        }),
      )
      .toBe(true);

    // Advance to Era 1, verify asediu unlocks in radial wheel, and place & finish it.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            era: Record<string, number>;
            stock: Record<string, { lemn: number; prune: number; fier: number; tabla: number }>;
          };
        };
      }).__unirea;
      api.world.era.tara = 1;
      api.world.stock.tara!.lemn = 1500;
      api.world.stock.tara!.prune = 1500;
      api.world.stock.tara!.fier = 500;
      api.world.stock.tara!.tabla = 500;
    });

    await page.locator('#btn-idle').click();
    await page.keyboard.press('KeyC');
    await radialMenu.locator('[data-radial-cat="militar"]').click();
    const asediuBtn = radialMenu.locator('[data-radial-build="asediu"][data-locked="false"]');
    await expect(asediuBtn).toBeVisible();
    await expect(asediuBtn).not.toHaveAttribute('aria-disabled', 'true');
    await asediuBtn.click();
    await page.locator('#actions button[data-action="place:ok"]').click();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const api = (window as unknown as {
            __unirea: {
              world: { buildings: Array<{ faction: string; kind: string; buildLeft: number; done: boolean }> };
            };
          }).__unirea;
          const b = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'asediu');
          if (b && !b.done && b.buildLeft > 1) b.buildLeft = 1;
          return Boolean(b?.done);
        }),
      )
      .toBe(true);

    // Verify Poligon & Grajd action bars in Era 1.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { buildings: Array<{ id: number; faction: string; kind: string }> };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      const poligon = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'poligon')!;
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = poligon.id;
    });
    await expect(page.locator('#hud-selection')).toContainText('Poligon');
    await expect(page.locator('#actions button[data-action="train:arcas"]')).toBeEnabled();
    await expect(page.locator('#actions button[data-action="train:arcas"]')).toContainText('Arcaș de curte');
    await expect(page.locator('#actions button[data-action="research:tinta_sticla"]')).toBeEnabled();

    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { buildings: Array<{ id: number; faction: string; kind: string }> };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      const grajd = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'grajd')!;
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = grajd.id;
    });
    await expect(page.locator('#hud-selection')).toContainText('Grajd');
    await expect(page.locator('#actions button[data-action="train:calaras"]')).toBeEnabled();
    await expect(page.locator('#actions button[data-action="train:calaras"]')).toContainText('Călăraș');
    await expect(page.locator('#actions button[data-action="research:potcoave_foc"]')).toBeEnabled();

    // Verify Era 1 Asediu shows enabled Berbec and disabled Tun (Ep. 2 (România Mare)), then train Berbec.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { buildings: Array<{ id: number; faction: string; kind: string }> };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      const asediu = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'asediu')!;
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = asediu.id;
    });
    await expect(page.locator('#hud-selection')).toContainText('Atelier de asediu');
    const berbecTrainBtn = page.locator('#actions button[data-action="train:berbec"]');
    const tunLockedBtn = page.locator('#actions button[data-action="train:tun"]');
    await expect(berbecTrainBtn).toBeVisible();
    await expect(berbecTrainBtn).toBeEnabled();
    await expect(berbecTrainBtn).toContainText('Berbec');
    await expect(tunLockedBtn).toBeVisible();
    await expect(tunLockedBtn).toBeDisabled();
    await expect(tunLockedBtn).toContainText('Tun');
    await expect(tunLockedBtn.locator('small')).toHaveText('Ep. 2 (România Mare)');

    await berbecTrainBtn.click();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const api = (window as unknown as {
            __unirea: {
              world: {
                buildings: Array<{ faction: string; kind: string; trainLeft: number }>;
                units: Array<{ faction: string; kind: string }>;
              };
            };
          }).__unirea;
          const b = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'asediu');
          if (b && b.trainLeft > 1) b.trainLeft = 1;
          return api.world.units.some((u) => u.faction === 'tara' && u.kind === 'berbec');
        }),
      )
      .toBe(true);

    // Advance to Era 2 -> Tun unlocks on Asediu and Poligon shows Pușcaș de gardă.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            era: Record<string, number>;
            stock: Record<string, { lemn: number; prune: number; fier: number; tabla: number }>;
          };
        };
      }).__unirea;
      api.world.era.tara = 2;
      api.world.stock.tara!.lemn = 1500;
      api.world.stock.tara!.prune = 1500;
      api.world.stock.tara!.fier = 500;
      api.world.stock.tara!.tabla = 500;
    });
    await expect(tunLockedBtn).toBeEnabled();
    await expect(tunLockedBtn).toContainText('Tun nou');

    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { buildings: Array<{ id: number; faction: string; kind: string }> };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      const poligon = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'poligon')!;
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = poligon.id;
    });
    await expect(page.locator('#actions button[data-action="train:arcas"]')).toContainText('Pușcaș de gardă');

    // Advance to Era 4 -> Grajd renames to Service Auto (both HUD & radial), and trains Bemveu de Bulgaria.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            era: Record<string, number>;
            stock: Record<string, { lemn: number; prune: number; fier: number; tabla: number }>;
            buildings: Array<{ id: number; faction: string; kind: string }>;
          };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      api.world.era.tara = 4;
      api.world.stock.tara!.lemn = 2000;
      api.world.stock.tara!.prune = 2000;
      api.world.stock.tara!.fier = 500;
      api.world.stock.tara!.tabla = 500;
      const grajd = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'grajd')!;
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = grajd.id;
    });
    await expect(page.locator('#hud-selection')).toContainText('Service Auto');
    await expect(page.locator('#hud-selection')).not.toContainText('Grajd');
    const calarasTrainBtn = page.locator('#actions button[data-action="train:calaras"]');
    await expect(calarasTrainBtn).toBeEnabled();
    await expect(calarasTrainBtn).toContainText('Bemveu de Bulgaria');

    // Train a Bemveu de Bulgaria, select it, and verify Era 4 unit naming.
    await calarasTrainBtn.click();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const api = (window as unknown as {
            __unirea: {
              world: {
                buildings: Array<{ faction: string; kind: string; trainLeft: number }>;
                units: Array<{ faction: string; kind: string }>;
              };
            };
          }).__unirea;
          const b = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'grajd');
          if (b && b.trainLeft > 1) b.trainLeft = 1;
          return api.world.units.some((u) => u.faction === 'tara' && u.kind === 'calaras');
        }),
      )
      .toBe(true);

    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { units: Array<{ id: number; faction: string; kind: string }> };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      const car = api.world.units.find((u) => u.faction === 'tara' && u.kind === 'calaras')!;
      api.session.selectedBuilding = null;
      api.session.selectedUnits.clear();
      api.session.selectedUnits.add(car.id);
    });
    await expect(page.locator('#hud-selection')).toContainText('Bemveu de Bulgaria — viață');

    // Multi-selection summary shows Era 4 unit display names.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { units: Array<{ id: number; faction: string; kind: string }> };
          session: { selectedUnits: Set<number> };
        };
      }).__unirea;
      const ram = api.world.units.find((u) => u.faction === 'tara' && u.kind === 'berbec')!;
      api.session.selectedUnits.add(ram.id);
    });
    await expect(page.locator('#hud-selection')).toContainText('Bemveu de Bulgaria');
    await expect(page.locator('#hud-selection')).toContainText('Buldozer');
    await expect(page.locator('#hud-selection')).toContainText('aleși');

    // Verify Era 4 Asediu shows Buldozer and Era 4 radial wheel shows Service Auto.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { buildings: Array<{ id: number; faction: string; kind: string }> };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      const asediu = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'asediu')!;
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = asediu.id;
    });
    await expect(page.locator('#actions button[data-action="train:berbec"]')).toContainText('Buldozer');

    await page.locator('#btn-idle').click();
    await page.keyboard.press('KeyC');
    await radialMenu.locator('[data-radial-cat="militar"]').click();
    await expect(radialMenu.locator('[data-radial-build="grajd"] .radial-label')).toHaveText('Service Auto');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Exercise ranged projectile 'hit' + Stegar 'metal' militaryQuirk live without errors or audio 404s.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            map: { isPassable: (x: number, y: number) => boolean; width: number; height: number };
            courtOf: (f: string) => { tx: number; ty: number } | undefined;
            canPlace: (k: string, x: number, y: number) => boolean;
            placeBuilding: (k: string, f: string, x: number, y: number, done: boolean) => { id: number };
            spawnUnit: (f: string, x: number, y: number, kind: string) => { id: number };
            issue: (cmd: { type: string; faction: string; unitIds: number[]; targetId: number }) => void;
          };
          renderer: { controls: { centerOnTile: (tx: number, ty: number, z?: number) => void } };
        };
      }).__unirea;
      const court = api.world.courtOf('tara')!;
      let bx = court.tx;
      let by = court.ty + 6;
      outer: for (let r = 4; r <= 16; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const x = court.tx + dx;
            const y = court.ty + dy;
            if (api.world.canPlace('casa', x, y) && api.world.map.isPassable(x + 5, y)) {
              bx = x;
              by = y;
              break outer;
            }
          }
        }
      }
      const target = api.world.placeBuilding('casa', 'moldova', bx, by, true);
      const tun = api.world.spawnUnit('tara', bx + 5, by, 'tun');
      const stegar = api.world.spawnUnit('tara', bx + 4, by, 'stegar');
      api.renderer.controls.centerOnTile(bx + 2, by, 1.1);
      api.world.issue({ type: 'attack', faction: 'tara', unitIds: [tun.id], targetId: target.id });
      void stegar;
    });

    await expect(page.locator('#bubbles')).toContainText('Ștefan! Ăștia au metal!', { timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  test('progresses metal industry HUD, Economie radial labels, Cronica, Cincinalul în 4 ani, and Era 4 Service Auto without errors', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    const radialMenu = page.locator('#radial-menu');
    const setTaraEraAndStock = async (
      era: number,
      stock: { lemn?: number; prune?: number; fier?: number; tabla?: number },
    ) => {
      await page.evaluate(
        ({ era: nextEra, stock: nextStock }) => {
          const api = (window as unknown as {
            __unirea: {
              world: {
                era: Record<string, number>;
                stock: Record<string, { lemn: number; prune: number; fier: number; tabla: number }>;
              };
            };
          }).__unirea;
          api.world.era.tara = nextEra;
          Object.assign(api.world.stock.tara!, nextStock);
        },
        { era, stock },
      );
    };
    const openRadialCategory = async (category: 'economie' | 'militar') => {
      await page.locator('#btn-idle').click();
      await page.keyboard.press('KeyC');
      await expect(radialMenu).not.toHaveClass(/hidden/);
      await radialMenu.locator(`[data-radial-cat="${category}"]`).click();
    };
    const finishRadialPlacement = async (buildKind: string) => {
      await radialMenu.locator(`[data-radial-build="${buildKind}"][data-locked="false"]`).click();
      await expect(radialMenu).toHaveClass(/hidden/);
      await expect(page.locator('#actions button[data-action="place:ok"]')).toBeEnabled();
      await page.locator('#actions button[data-action="place:ok"]').click();
      await expect
        .poll(async () =>
          page.evaluate((kind) => {
            const api = (window as unknown as {
              __unirea: {
                world: { buildings: Array<{ faction: string; kind: string; buildLeft: number; done: boolean }> };
              };
            }).__unirea;
            const b = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === kind);
            if (b && !b.done && b.buildLeft > 1) b.buildLeft = 1;
            return Boolean(b?.done);
          }, buildKind),
        )
        .toBe(true);
    };
    const selectTaraBuilding = async (buildKind: string) => {
      await page.evaluate((kind) => {
        const api = (window as unknown as {
          __unirea: {
            world: { buildings: Array<{ id: number; faction: string; kind: string }> };
            session: { selectedUnits: Set<number>; selectedBuilding: number | null };
          };
        }).__unirea;
        const b = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === kind)!;
        api.session.selectedUnits.clear();
        api.session.selectedBuilding = b.id;
      }, buildKind);
    };

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=tara&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#hud-title')).toContainText('Țara Românească');

    // Era 0: #hud-stock shows wood & plums, while ⛏ (fier) and 🔩 (tabla) stay hidden.
    const hudStock = page.locator('#hud-stock');
    await expect(hudStock).toContainText('🪵');
    await expect(hudStock).toContainText('🫐');
    await expect(hudStock).not.toContainText('⛏');
    await expect(hudStock).not.toContainText('🔩');

    // Era 1 (Epoca fanariotă): #hud-stock reveals ⛏; Economie radial unlocks mina and locks uzina (Ep.2).
    await setTaraEraAndStock(1, { lemn: 500, prune: 500 });
    await expect(page.locator('#hud-title')).toContainText('Epoca fanariotă');
    await expect(hudStock).toContainText('⛏');
    await expect(hudStock).not.toContainText('🔩');

    await openRadialCategory('economie');
    const minaBtn = radialMenu.locator('[data-radial-build="mina"][data-locked="false"]');
    await expect(minaBtn).toBeVisible();
    await expect(minaBtn).toBeEnabled();
    await expect(minaBtn).not.toHaveAttribute('aria-disabled', 'true');
    await expect(minaBtn.locator('.radial-label')).toHaveText('Mină de fier');
    await expect(minaBtn.locator('.radial-cost')).toHaveText('65 lemn');

    const uzinaLockedBtn = radialMenu.locator('[data-radial-build="uzina"][data-locked="true"]');
    await expect(uzinaLockedBtn).toBeVisible();
    await expect(uzinaLockedBtn).toBeDisabled();
    await expect(uzinaLockedBtn.locator('.radial-cost')).toHaveText('Ep.2');

    // Place & finish mina cleanly, then verify selection details describe mountain bonus or scrapyard fallback.
    await finishRadialPlacement('mina');
    await selectTaraBuilding('mina');
    await expect(page.locator('#hud-selection')).toContainText('Mină de fier');
    await expect(page.locator('#hud-selection')).toContainText(/(?:\+50%|fier vechi)/);

    // Era 2 (România Mare): #hud-stock reveals 🔩; place & finish uzina -> Galați Cronica + tablă stock details.
    await setTaraEraAndStock(2, { fier: 40, lemn: 500, prune: 500 });
    await expect(page.locator('#hud-title')).toContainText('România Mare');
    await expect(hudStock).toContainText('🔩');

    await openRadialCategory('economie');
    const uzinaBtn = radialMenu.locator('[data-radial-build="uzina"][data-locked="false"]');
    await expect(uzinaBtn).toBeVisible();
    await expect(uzinaBtn).toBeEnabled();
    await expect(uzinaBtn.locator('.radial-label')).toHaveText('Uzină');
    await expect(uzinaBtn.locator('.radial-cost')).toHaveText('95 lemn');
    await finishRadialPlacement('uzina');

    const chronicle = page.locator('#chronicle');
    await expect(chronicle).toBeVisible();
    await expect(chronicle).toContainText('Prima Uzină!');
    await expect(chronicle).toContainText('Galați');
    await chronicle.click();

    await selectTaraBuilding('uzina');
    await expect(page.locator('#hud-selection')).toContainText('Uzină');
    await expect(page.locator('#hud-selection')).toContainText(/tablă \(\d+\/40/);

    // Era 4 (Prezent): Economie radial renames mina -> Centru de Fier Vechi, shows mall 6T, Uzină researches cincinal, and Service Auto charges tablă.
    await setTaraEraAndStock(4, { fier: 40, tabla: 20, lemn: 1000, prune: 1000 });
    await expect(page.locator('#hud-title')).toContainText('Prezent');

    await openRadialCategory('economie');
    await expect(radialMenu.locator('[data-radial-build="mina"] .radial-label')).toHaveText('Centru de Fier Vechi');
    const mallBtn = radialMenu.locator('[data-radial-build="mall"][data-locked="false"]');
    await expect(mallBtn).toBeVisible();
    await expect(mallBtn).toBeEnabled();
    await expect(mallBtn.locator('.radial-cost')).toContainText('6T');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await selectTaraBuilding('uzina');
    const cincinalBtn = page.locator('#actions button[data-action="research:cincinal"]');
    await expect(cincinalBtn).toBeVisible();
    await expect(cincinalBtn).toBeEnabled();
    await expect(cincinalBtn).toContainText('Cincinalul în 4 ani');
    await expect(cincinalBtn.locator('small')).toContainText('10 fier');

    await cincinalBtn.click();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const api = (window as unknown as {
            __unirea: {
              world: {
                buildings: Array<{ faction: string; kind: string; researching?: string; researchLeft?: number }>;
                hasTech: (f: string, id: string) => boolean;
              };
            };
          }).__unirea;
          const u = api.world.buildings.find((x) => x.faction === 'tara' && x.kind === 'uzina');
          if (u && u.researching === 'cincinal' && (u.researchLeft ?? 0) > 1) {
            u.researchLeft = 1;
          }
          return api.world.hasTech('tara', 'cincinal');
        }),
      )
      .toBe(true);
    await expect(page.locator('#toast')).toContainText('Cincinalul în 4 ani');

    // Place & finish grajd (Service Auto in Era 4) and confirm car training shows tablă cost.
    await openRadialCategory('militar');
    const serviceAutoBtn = radialMenu.locator('[data-radial-build="grajd"][data-locked="false"]');
    await expect(serviceAutoBtn).toBeVisible();
    await expect(serviceAutoBtn.locator('.radial-label')).toHaveText('Service Auto');
    await finishRadialPlacement('grajd');

    await selectTaraBuilding('grajd');
    await expect(page.locator('#hud-selection')).toContainText('Service Auto');
    const carBtn = page.locator('#actions button[data-action="train:calaras"]');
    await expect(carBtn).toBeVisible();
    await expect(carBtn).toBeEnabled();
    await expect(carBtn).toContainText('Bemveu de Bulgaria');
    await expect(carBtn.locator('small')).toContainText('tablă');

    expect(errors).toEqual([]);
  });

  test('enforces Fog of War, Church Vedenie reveal & expiry, and non-overlapping FIFO Cronica queue without errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=moldova&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await pinMoldovaObedience(page);
    await expect(page.locator('#hud-title')).toContainText('Moldova');

    await expect
      .poll(async () => (await getState(page))?.tick ?? 0, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(2);

    // 1. Distant rival court & units start hidden under Fog of War (Unexplored = 0) on both canvas & minimap.
    const initialFog = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            courtOf: (f: string) => { id: number; tx: number; ty: number } | undefined;
            units: Array<{ id: number; faction: string }>;
            fogState: (f: string, tx: number, ty: number) => number;
            isBuildingVisibleTo: (f: string, b: { id: number; tx: number; ty: number }) => boolean;
            isUnitVisibleTo: (f: string, u: { id: number; faction: string }) => boolean;
          };
        };
      }).__unirea;
      const tc = api.world.courtOf('tara')!;
      const enemyUnit = api.world.units.find((u) => u.faction === 'tara')!;
      return {
        tc,
        fog: api.world.fogState('moldova', tc.tx + 1, tc.ty + 1),
        courtVisible: api.world.isBuildingVisibleTo('moldova', tc),
        unitVisible: api.world.isUnitVisibleTo('moldova', enemyUnit),
      };
    });
    expect(initialFog.fog).toBe(0);
    expect(initialFog.courtVisible).toBe(false);
    expect(initialFog.unitVisible).toBe(false);

    // Minimap renders Unexplored distant court as dark fog [20, 18, 16] (not faction gold/blue).
    await expect
      .poll(async () =>
        page.evaluate(({ tx, ty }) => {
          const api = (window as unknown as {
            __unirea: { world: { map: { width: number; height: number } } };
          }).__unirea;
          const mm = document.getElementById('minimap') as HTMLCanvasElement;
          const ctx = mm.getContext('2d')!;
          const px = Math.min(mm.width - 1, Math.floor((tx / api.world.map.width) * mm.width));
          const py = Math.min(mm.height - 1, Math.floor((ty / api.world.map.height) * mm.height));
          const d = ctx.getImageData(px, py, 1, 1).data;
          return [d[0], d[1], d[2]];
        }, { tx: initialFog.tc.tx + 1, ty: initialFog.tc.ty + 1 }),
      )
      .toEqual([20, 18, 16]);

    // Pan camera over hidden Țara court: main canvas draws dark shroud #141210, and tapping it neither selects nor attacks it.
    const hiddenTapPt = await page.evaluate(async ({ tx, ty }) => {
      const api = (window as unknown as {
        __unirea: {
          renderer: {
            controls: { centerOnTile: (x: number, y: number, z?: number) => void };
            tileToScreen: (x: number, y: number, z?: number) => { x: number; y: number };
          };
        };
      }).__unirea;
      api.renderer.controls.centerOnTile(tx + 1.5, ty + 1.5, 1.15);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return api.renderer.tileToScreen(tx + 1.5, ty + 1.5, 0);
    }, initialFog.tc);

    const hiddenCanvasRgb = await page.evaluate((pt) => {
      const canvas = document.querySelector('#game canvas') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      const scaleX = canvas.width / Math.max(1, canvas.clientWidth);
      const scaleY = canvas.height / Math.max(1, canvas.clientHeight);
      const d = ctx.getImageData(Math.round(pt.x * scaleX), Math.round(pt.y * scaleY), 1, 1).data;
      return { r: d[0]!, g: d[1]!, b: d[2]! };
    }, hiddenTapPt);
    expect(hiddenCanvasRgb.r).toBeLessThanOrEqual(28);
    expect(hiddenCanvasRgb.g).toBeLessThanOrEqual(26);
    expect(hiddenCanvasRgb.b).toBeLessThanOrEqual(24);

    // Tapping fogged court with nothing selected does not select the hidden enemy court.
    await page.mouse.click(hiddenTapPt.x, hiddenTapPt.y);
    const afterEmptyTap = await page.evaluate(() => {
      const api = (window as unknown as { __unirea: { session: { selectedBuilding: number | null } } }).__unirea;
      return api.session.selectedBuilding;
    });
    expect(afterEmptyTap).toBeNull();
    await expect(page.locator('#hud-selection')).toHaveText('Nimic ales');

    // Selecting a friendly peasant and tapping the hidden enemy court issues a move order (not attack).
    await page.locator('#btn-idle').click();
    const idleOrderAfterTap = await page.evaluate(async ({ tx, ty }) => {
      const api = (window as unknown as {
        __unirea: {
          renderer: {
            controls: { centerOnTile: (x: number, y: number, z?: number) => void };
            tileToScreen: (x: number, y: number, z?: number) => { x: number; y: number };
          };
        };
      }).__unirea;
      api.renderer.controls.centerOnTile(tx + 1.5, ty + 1.5, 1.15);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return api.renderer.tileToScreen(tx + 1.5, ty + 1.5, 0);
    }, initialFog.tc);
    await page.mouse.click(idleOrderAfterTap.x, idleOrderAfterTap.y);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const api = (window as unknown as {
            __unirea: {
              world: { units: Array<{ faction: string; kind: string; order: { type: string } }> };
            };
          }).__unirea;
          return api.world.units.find((u) => u.faction === 'moldova' && u.kind === 'taran' && u.order.type === 'move')?.order.type ?? null;
        }),
      )
      .toBe('move');

    // 2. Building placement over an Unexplored tile is blocked (disabled place:ok + neutral unexplored text).
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { stock: Record<string, { lemn: number; prune: number; credinta: number }>; era: Record<string, number> };
        };
      }).__unirea;
      api.world.stock.moldova!.lemn = 500;
      api.world.stock.moldova!.prune = 400;
    });
    await page.locator('#btn-idle').click();
    await page.keyboard.press('KeyC');
    const radialMenu = page.locator('#radial-menu');
    await radialMenu.locator('[data-radial-cat="economie"]').click();
    await radialMenu.locator('[data-radial-build="casa"][data-locked="false"]').click();
    await expect(radialMenu).toHaveClass(/hidden/);

    const unexploredPlacePt = await page.evaluate(async () => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            map: { width: number; height: number; isPassable: (x: number, y: number) => boolean };
            fogState: (f: string, tx: number, ty: number) => number;
          };
          renderer: {
            controls: { centerOnTile: (x: number, y: number, z?: number) => void };
            tileToScreen: (x: number, y: number, z?: number) => { x: number; y: number };
          };
        };
      }).__unirea;
      const w = api.world.map.width;
      const h = api.world.map.height;
      let ux = Math.floor(w / 2);
      let uy = Math.floor(h / 2);
      outer: for (let y = 12; y < h - 12; y += 2) {
        for (let x = 12; x < w - 12; x += 2) {
          if (
            api.world.fogState('moldova', x, y) === 0 &&
            api.world.fogState('moldova', x + 1, y) === 0 &&
            api.world.fogState('moldova', x, y + 1) === 0 &&
            api.world.fogState('moldova', x + 1, y + 1) === 0 &&
            api.world.map.isPassable(x, y)
          ) {
            ux = x;
            uy = y;
            break outer;
          }
        }
      }
      api.renderer.controls.centerOnTile(ux + 1, uy + 1, 1.15);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return api.renderer.tileToScreen(ux + 1, uy + 1, 0);
    });
    await page.mouse.click(unexploredPlacePt.x, unexploredPlacePt.y);
    await expect(page.locator('#actions button[data-action="place:ok"]')).toBeDisabled();
    await expect(page.locator('#hud-selection')).toContainText('loc necercetat');
    await page.locator('#actions button[data-action="place:cancel"]').click();

    // 3. Scouting with Iscoada walks from outside sight range into range and reveals Țara court on canvas & minimap.
    await page.evaluate(({ tx, ty }) => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            map: { width: number; height: number; isPassable: (x: number, y: number) => boolean };
            spawnUnit: (f: string, x: number, y: number, kind: string) => { id: number };
            ensureFog: () => void;
            issue: (cmd: { type: string; faction: string; unitIds: number[]; tx: number; ty: number }) => void;
          };
        };
      }).__unirea;
      let startX = tx - 13;
      let startY = ty + 1;
      let destX = tx - 4;
      let destY = ty + 1;
      for (const sign of [-1, 1] as const) {
        const sx = Math.max(4, Math.min(api.world.map.width - 5, tx + 1 + sign * 14));
        const dx = Math.max(4, Math.min(api.world.map.width - 5, tx + 1 + sign * 5));
        if (api.world.map.isPassable(sx, ty + 1) && api.world.map.isPassable(dx, ty + 1)) {
          startX = sx;
          startY = ty + 1;
          destX = dx;
          destY = ty + 1;
          break;
        }
      }
      const scout = api.world.spawnUnit('moldova', startX, startY, 'iscoada');
      api.world.ensureFog();
      api.world.issue({ type: 'move', faction: 'moldova', unitIds: [scout.id], tx: destX, ty: destY });
    }, initialFog.tc);

    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const api = (window as unknown as {
              __unirea: {
                world: {
                  courtOf: (f: string) => { id: number; tx: number; ty: number } | undefined;
                  fogState: (f: string, tx: number, ty: number) => number;
                  isBuildingVisibleTo: (f: string, b: { id: number; tx: number; ty: number }) => boolean;
                };
              };
            }).__unirea;
            const tc = api.world.courtOf('tara')!;
            return {
              fog: api.world.fogState('moldova', tc.tx + 1, tc.ty + 1),
              visible: api.world.isBuildingVisibleTo('moldova', tc),
            };
          }),
        { timeout: 10_000 },
      )
      .toEqual({ fog: 2, visible: true });

    await expect
      .poll(async () =>
        page.evaluate(({ tx, ty }) => {
          const api = (window as unknown as {
            __unirea: { world: { map: { width: number; height: number } } };
          }).__unirea;
          const mm = document.getElementById('minimap') as HTMLCanvasElement;
          const ctx = mm.getContext('2d')!;
          const px = Math.min(mm.width - 1, Math.floor((tx / api.world.map.width) * mm.width));
          const py = Math.min(mm.height - 1, Math.floor((ty / api.world.map.height) * mm.height));
          const d = ctx.getImageData(px, py, 1, 1).data;
          return d[0] !== 20 || d[1] !== 18 || d[2] !== 16;
        }, { tx: initialFog.tc.tx + 1, ty: initialFog.tc.ty + 1 }),
      )
      .toBe(true);

    // 4. Church Vedenie charm (35 Credință, 15s global reveal + #chronicle card + expiry snap-back to 0).
    const vedenieSetup = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            era: Record<string, number>;
            stock: Record<string, { credinta: number }>;
            courtOf: (f: string) => { id: number; tx: number; ty: number } | undefined;
            canPlace: (k: string, x: number, y: number) => boolean;
            placeBuilding: (k: string, f: string, x: number, y: number, done: boolean) => { id: number };
            fogState: (f: string, tx: number, ty: number) => number;
            isBuildingVisibleTo: (f: string, b: { id: number; tx: number; ty: number }) => boolean;
          };
          session: { selectedUnits: Set<number>; selectedBuilding: number | null };
        };
      }).__unirea;
      api.world.era.moldova = 1;
      api.world.stock.moldova!.credinta = 60;
      const court = api.world.courtOf('moldova')!;
      let churchId = -1;
      outer: for (let r = 2; r <= 12; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (api.world.canPlace('biserica', court.tx + dx, court.ty + dy)) {
              churchId = api.world.placeBuilding('biserica', 'moldova', court.tx + dx, court.ty + dy, true).id;
              break outer;
            }
          }
        }
      }
      api.session.selectedUnits.clear();
      api.session.selectedBuilding = churchId;
      const dc = api.world.courtOf('dobrogea')!;
      return {
        dc,
        dobrogeaFogBefore: api.world.fogState('moldova', dc.tx + 1, dc.ty + 1),
        dobrogeaVisibleBefore: api.world.isBuildingVisibleTo('moldova', dc),
      };
    });
    expect(vedenieSetup.dobrogeaFogBefore).toBe(0);
    expect(vedenieSetup.dobrogeaVisibleBefore).toBe(false);

    const vedenieBtn = page.locator('#actions button[data-action="vedenie"]');
    await expect(vedenieBtn).toBeVisible();
    await expect(vedenieBtn).toBeEnabled();
    await expect(vedenieBtn).toContainText('Vedenie');
    await expect(vedenieBtn.locator('small')).toHaveText('35 Credință · 15s');

    await vedenieBtn.click();

    await expect.poll(async () => (await getState(page))?.vedenieTicks ?? 0).toBeGreaterThan(0);
    await expect(vedenieBtn).toBeDisabled();
    await expect(vedenieBtn.locator('small')).toContainText('Aștepți');
    await expect(page.locator('#hud-objective')).toContainText('Vedenie:');

    const chronicle = page.locator('#chronicle');
    await expect(chronicle).toBeVisible();
    await expect(chronicle).toContainText('Vedenie peste toată țara');
    await expect(chronicle).toContainText('Tot ce mișcă-n țară se vede 15 secunde!');

    const duringVedenie = await page.evaluate((dc) => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            stock: Record<string, { credinta: number }>;
            fogState: (f: string, tx: number, ty: number) => number;
            isBuildingVisibleTo: (f: string, b: { id: number; tx: number; ty: number }) => boolean;
          };
        };
      }).__unirea;
      return {
        credinta: api.world.stock.moldova!.credinta,
        fog: api.world.fogState('moldova', dc.tx + 1, dc.ty + 1),
        visible: api.world.isBuildingVisibleTo('moldova', dc),
      };
    }, vedenieSetup.dc);
    expect(duringVedenie.credinta).toBeGreaterThanOrEqual(25);
    expect(duringVedenie.credinta).toBeLessThanOrEqual(28);
    expect(duringVedenie.fog).toBe(2);
    expect(duringVedenie.visible).toBe(true);

    // Dismiss Vedenie card so queue starts clean, then fast-forward Vedenie expiry and assert snap-back to Unexplored (0).
    await chronicle.click();
    await expect(chronicle).toHaveClass(/hidden/);

    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: { world: { vedenieTicks: Record<string, number> } };
      }).__unirea;
      api.world.vedenieTicks.moldova = 1;
    });
    await expect.poll(async () => (await getState(page))?.vedenieTicks ?? -1).toBe(0);

    const afterExpiry = await page.evaluate((dc) => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            fogState: (f: string, tx: number, ty: number) => number;
            isBuildingVisibleTo: (f: string, b: { id: number; tx: number; ty: number }) => boolean;
          };
        };
      }).__unirea;
      return {
        fog: api.world.fogState('moldova', dc.tx + 1, dc.ty + 1),
        visible: api.world.isBuildingVisibleTo('moldova', dc),
      };
    }, vedenieSetup.dc);
    expect(afterExpiry).toEqual({ fog: 0, visible: false });

    // 5. Simultaneous milestone events queue in FIFO order (+1 în coadă), avoid overlapping HUD boxes, and advance on click.
    const simSites = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: {
            map: { isPassable: (x: number, y: number) => boolean };
            courtOf: (f: string) => { tx: number; ty: number } | undefined;
            canPlace: (k: string, x: number, y: number) => boolean;
            placeBuilding: (
              k: string,
              f: string,
              x: number,
              y: number,
              done: boolean,
            ) => { id: number; tx: number; ty: number; buildLeft: number };
            spawnUnit: (f: string, x: number, y: number, kind: string) => { id: number };
            issue: (cmd: { type: string; faction: string; unitIds: number[]; tx: number; ty: number }) => void;
          };
        };
      }).__unirea;
      const court = api.world.courtOf('moldova')!;
      const placeUnfinished = (kind: string) => {
        for (let r = 2; r <= 18; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              if (api.world.canPlace(kind, court.tx + dx, court.ty + dy)) {
                return api.world.placeBuilding(kind, 'moldova', court.tx + dx, court.ty + dy, false);
              }
            }
          }
        }
        throw new Error(`Could not place ${kind}`);
      };
      const adjacentPassable = (bx: number, by: number): { tx: number; ty: number } => {
        for (let dy = -1; dy <= 3; dy++) {
          for (let dx = -1; dx <= 3; dx++) {
            const x = bx + dx;
            const y = by + dy;
            if (api.world.map.isPassable(x, y)) return { tx: x, ty: y };
          }
        }
        return { tx: bx - 1, ty: by };
      };
      const mon = placeUnfinished('monument_0');
      const church = placeUnfinished('biserica');
      mon.buildLeft = 80;
      church.buildLeft = 80;
      const s1 = adjacentPassable(mon.tx, mon.ty);
      const s2 = adjacentPassable(church.tx, church.ty);
      const b1 = api.world.spawnUnit('moldova', s1.tx, s1.ty, 'taran');
      const b2 = api.world.spawnUnit('moldova', s2.tx, s2.ty, 'taran');
      // #4d: builders are not about the Moldovan stubborn quirk; pin them obedient.
      (b1 as unknown as { factionQuirkTick: number }).factionQuirkTick = 1_000_000_000;
      (b2 as unknown as { factionQuirkTick: number }).factionQuirkTick = 1_000_000_000;
      api.world.issue({ type: 'act', faction: 'moldova', unitIds: [b1.id], tx: mon.tx, ty: mon.ty });
      api.world.issue({ type: 'act', faction: 'moldova', unitIds: [b2.id], tx: church.tx, ty: church.ty });
      return { monId: mon.id, churchId: church.id, b1Id: b1.id, b2Id: b2.id };
    });

    await expect
      .poll(async () =>
        page.evaluate(({ b1Id, b2Id }) => {
          const api = (window as unknown as {
            __unirea: {
              world: { getUnit: (id: number) => { order: { type: string; phase?: string } } | undefined };
            };
          }).__unirea;
          const u1 = api.world.getUnit(b1Id);
          const u2 = api.world.getUnit(b2Id);
          return (
            u1?.order.type === 'build' &&
            u1.order.phase === 'working' &&
            u2?.order.type === 'build' &&
            u2.order.phase === 'working'
          );
        }, simSites),
      )
      .toBe(true);

    await page.evaluate(({ monId, churchId }) => {
      const api = (window as unknown as {
        __unirea: {
          world: { getBuilding: (id: number) => { buildLeft: number } | undefined };
        };
      }).__unirea;
      const mon = api.world.getBuilding(monId);
      const church = api.world.getBuilding(churchId);
      if (mon) mon.buildLeft = 1;
      if (church) church.buildLeft = 1;
    }, simSites);

    await expect(chronicle).toBeVisible();
    await expect(chronicle).toContainText('Moldova a inaugurat Cetatea Neamțului');
    const queueBadge = chronicle.locator('.chronicle-queue');
    await expect(queueBadge).toBeVisible();
    await expect(queueBadge).toHaveText('+1 în coadă');
    expect((await getState(page))?.chroniclePending).toBe(1);

    // Check #chronicle fits inside 1280x720 viewport and never overlaps HUD elements.
    const boxes = await page.evaluate(() => {
      const boxOf = (id: string) => {
        const el = document.getElementById(id);
        if (!el || el.classList.contains('hidden')) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      return {
        chronicle: boxOf('chronicle'),
        topbar: boxOf('topbar'),
        info: boxOf('info'),
        minimap: boxOf('minimap'),
        actions: boxOf('actions'),
        haraci: boxOf('haraci-box'),
      };
    });
    expect(boxes.chronicle).not.toBeNull();
    expect(boxes.chronicle!.x).toBeGreaterThanOrEqual(0);
    expect(boxes.chronicle!.y).toBeGreaterThanOrEqual(0);
    expect(boxes.chronicle!.right).toBeLessThanOrEqual(1280);
    expect(boxes.chronicle!.bottom).toBeLessThanOrEqual(720);
    for (const other of [boxes.topbar, boxes.info, boxes.minimap, boxes.actions, boxes.haraci]) {
      if (!other || other.width === 0 || other.height === 0) continue;
      const overlaps = !(
        boxes.chronicle!.right <= other.x ||
        other.right <= boxes.chronicle!.x ||
        boxes.chronicle!.bottom <= other.y ||
        other.bottom <= boxes.chronicle!.y
      );
      expect(overlaps).toBe(false);
    }

    // Click #chronicle to advance to the queued church joke, then click again to dismiss.
    await chronicle.click();
    await expect(chronicle).toBeVisible();
    await expect(chronicle).toContainText('Moldova a sfințit Mănăstire pictată');
    await expect(chronicle).toContainText('Ștefan a făcut 44');
    await expect(queueBadge).toHaveCount(0);
    expect((await getState(page))?.chroniclePending).toBe(0);

    await chronicle.click();
    await expect(chronicle).toHaveClass(/hidden/);
    expect((await getState(page))?.chronicleActive).toBeNull();

    expect(errors).toEqual([]);
  });

  test('faction accordion selects, expands, collapses and starts Moldova with pack labels and stubborn bubbles', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.goto('/?perf=1');
    await expect(page.locator('#menu')).toBeVisible();
    const heads = page.locator('#menu-factions button');
    await expect(heads).toHaveCount(5);
    const head = (id: string) => page.locator(`#menu-factions button[data-faction="${id}"]`);
    const details = (id: string) => page.locator(`#faction-details-${id}`);
    const start = page.locator('#btn-start-solo');

    await expect(head('ardeal')).toHaveAttribute('aria-pressed', 'true');
    for (const h of await heads.all()) await expect(h).toHaveAttribute('aria-expanded', 'false');
    for (const d of await page.locator('#menu-factions .faction-details').all()) await expect(d).toBeHidden();
    await expect(start).toHaveText('Începe partida (Ardeal)');

    await head('moldova').click();
    await expect(head('moldova')).toHaveAttribute('aria-pressed', 'true');
    await expect(head('moldova')).toHaveAttribute('aria-expanded', 'true');
    await expect(details('moldova')).toBeVisible();
    await expect(details('moldova')).toContainText('3× Țăran');
    await expect(head('ardeal')).toHaveAttribute('aria-pressed', 'false');
    await expect(start).toHaveText('Începe partida (Moldova)');

    await head('moldova').click();
    await expect(head('moldova')).toHaveAttribute('aria-expanded', 'false');
    await expect(details('moldova')).toBeHidden();
    await expect(head('moldova')).toHaveAttribute('aria-pressed', 'true');
    await expect(start).toHaveText('Începe partida (Moldova)');

    await head('ardeal').click();
    await expect(head('ardeal')).toHaveAttribute('aria-pressed', 'true');
    await expect(head('ardeal')).toHaveAttribute('aria-expanded', 'true');
    await expect(head('moldova')).toHaveAttribute('aria-expanded', 'false');
    await expect(head('moldova')).toHaveAttribute('aria-pressed', 'false');

    await head('moldova').click();
    await start.click();
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    expect((await getState(page))?.player).toBe('moldova');

    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: { world: { courtOf: (f: string) => { id: number }; paused?: boolean }; session: { selectedBuilding: number | null } };
      }).__unirea;
      api.session.selectedBuilding = api.world.courtOf('moldova').id;
    });
    await expect(page.locator('#actions button[data-action="train:taran"]')).toContainText('3× Țăran nou');

    const tile = await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea: {
          world: { units: Array<{ id: number; faction: string; kind: string; x: number; y: number; stubbornLeft: number; factionQuirkTick: number }>; issue: (c: unknown) => void };
          renderer: { controls: { centerOnTile: (x: number, y: number, z?: number) => void } };
        };
      }).__unirea;
      const u = api.world.units.find((v) => v.faction === 'moldova' && v.kind === 'taran')!;
      const tx = Math.floor(u.x / 256);
      const ty = Math.floor(u.y / 256);
      api.renderer.controls.centerOnTile(tx, ty, 1.1);
      u.stubbornLeft = 2;
      u.factionQuirkTick = 35;
      api.world.issue({ type: 'move', faction: 'moldova', unitIds: [u.id], tx: tx + 3, ty });
      return { id: u.id, tx, ty };
    });
    await expect(page.locator('#bubbles')).toContainText('Și, și vrei, wăi?!');
    await page.evaluate((t) => {
      const api = (window as unknown as { __unirea: { world: { issue: (c: unknown) => void } } }).__unirea;
      api.world.issue({ type: 'move', faction: 'moldova', unitIds: [t.id], tx: t.tx + 4, ty: t.ty });
    }, tile);
    await expect(page.locator('#bubbles')).toContainText('cursorul la cap');

    expect(errors).toEqual([]);
  });

  test('Campaign drawer lists all 7 unlocked missions and launches M1 from menu', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.goto('/');
    await expect(page.locator('#menu')).toBeVisible();

    await page.locator('#btn-campaign-open').click();
    await expect(page.locator('#campaign-panel')).toBeVisible();
    await expect(page.locator('#btn-start-solo')).toBeHidden();

    const cards = page.locator('#campaign-list .campaign-card');
    await expect(cards).toHaveCount(7);
    for (let i = 0; i < 7; i++) {
      await expect(cards.nth(i)).toBeVisible();
    }

    await page.locator('.campaign-card[data-mission="m2_moldova"]').click();
    await expect(page.locator('#campaign-briefing')).toContainText('Bojdeuca lui Creangă');

    await page.locator('.campaign-card[data-mission="m1_dobrogea"]').click();
    await page.locator('#btn-campaign-start').click();

    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#hud-title')).toContainText('Dobrogea');

    const objRows = page.locator('#hud-objective .hud-obj-row');
    await expect(objRows.first()).toBeVisible();
    await expect(page.locator('#hud-objective')).toContainText('☐');

    const chronicle = page.locator('#chronicle[data-tone="campaign"]');
    await expect(chronicle).toBeVisible();
    await expect(chronicle).toContainText('Ovidiu');

    expect(errors).toEqual([]);
  });

  test('Campaign ?mission=m1_dobrogea boots directly, preserves nickname & difficulty on retry, and resumes mid-mission save cleanly', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().includes('/voices/')) {
        errors.push(`HTTP ${res.status()}: ${res.url()}`);
      }
    });

    await page.addInitScript(() => {
      if (window.localStorage.getItem('__e2e_seed_nick') !== '1') {
        window.localStorage.setItem('__e2e_seed_nick', '1');
        window.localStorage.setItem('unirea.nickname.v1', 'Stefan');
      }
    });

    await page.goto('/?mission=m1_dobrogea&difficulty=greu&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#hud-title')).toContainText('Dobrogea');

    const objRows = page.locator('#hud-objective .hud-obj-row');
    await expect(objRows.first()).toBeVisible();
    await expect(page.locator('#hud-objective')).toContainText('☐');

    const chronicle = page.locator('#chronicle[data-tone="campaign"]');
    await expect(chronicle).toBeVisible();
    await expect(chronicle).toContainText('Ovidiu');

    const initialState = await getState(page);
    expect(initialState?.missionId).toBe('m1_dobrogea');
    expect(initialState?.nickname).toBe('Stefan');
    expect(initialState?.difficulty).toBe('greu');

    await page.locator('#btn-save').click();
    const savedInfo = await page.evaluate(() => {
      const raw = window.localStorage.getItem('unirea.save.v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        nickname?: string;
        campaign?: { missionId?: string; difficulty?: string };
      };
      return {
        nickname: parsed.nickname ?? null,
        missionId: parsed.campaign?.missionId ?? null,
        difficulty: parsed.campaign?.difficulty ?? null,
      };
    });
    expect(savedInfo).toEqual({
      nickname: 'Stefan',
      missionId: 'm1_dobrogea',
      difficulty: 'greu',
    });

    // Trigger deterministic defeat by destroying Dobrogea's court.
    await page.evaluate(() => {
      const api = (window as unknown as {
        __unirea?: {
          world?: { courtOf: (f: string) => { hp: number } | undefined };
        };
      }).__unirea;
      const court = api?.world?.courtOf('dobrogea');
      if (!court) throw new Error('Dobrogea court missing');
      court.hp = 0;
    });

    const resultOverlay = page.locator('#campaign-result');
    await expect(resultOverlay).toBeVisible();
    await expect(resultOverlay).toContainText('Ne-au luat și umbrelele, și cherhanaua');
    await expect(page.locator('#btn-result-retry')).toBeVisible();
    await expect(page.locator('#btn-result-menu')).toBeVisible();
    await expect(page.locator('#btn-result-next')).toHaveClass(/hidden/);

    // Retry from Result Card: must preserve stored nickname and mission difficulty without wiping localStorage.
    await page.locator('#btn-result-retry').click();
    await expect(resultOverlay).toHaveClass(/hidden/);
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#hud-title')).toContainText('Dobrogea');
    await expect
      .poll(async () => (await getState(page))?.tick ?? 0, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(2);

    const storedNicknameAfterRetry = await page.evaluate(() => window.localStorage.getItem('unirea.nickname.v1'));
    expect(storedNicknameAfterRetry).toBe('Stefan');
    const retryState = await getState(page);
    expect(retryState?.missionId).toBe('m1_dobrogea');
    expect(retryState?.nickname).toBe('Stefan');
    expect(retryState?.difficulty).toBe('greu');

    // Save mid-mission, return to menu, toggle difficulty away, then Continue save and confirm resume + difficulty sync.
    await page.locator('#btn-save').click();
    await page.locator('#btn-menu').click();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#btn-continue-save')).toBeVisible();
    await expect(page.locator('#btn-continue-save')).toContainText('Campanie M1');
    await expect(page.locator('#btn-continue-save')).toContainText('Greu');

    await page.locator('#menu-difficulty button[data-difficulty="usor"]').click();
    await expect(page.locator('#menu-difficulty button[data-difficulty="usor"]')).toHaveClass(/active/);

    await page.locator('#btn-continue-save').click();
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await expect(page.locator('#hud-title')).toContainText('Dobrogea');
    await expect(page.locator('#hud-objective .hud-obj-row').first()).toBeVisible();

    const resumedBeforeTick = (await getState(page))?.tick ?? 0;
    await expect
      .poll(async () => (await getState(page))?.tick ?? 0, { timeout: 10_000 })
      .toBeGreaterThan(resumedBeforeTick);

    const resumedState = await getState(page);
    expect(resumedState?.missionId).toBe('m1_dobrogea');
    expect(resumedState?.nickname).toBe('Stefan');
    expect(resumedState?.difficulty).toBe('greu');

    await page.locator('#btn-menu').click();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#menu-difficulty button[data-difficulty="greu"]')).toHaveClass(/active/);

    expect(errors).toEqual([]);
  });
});
