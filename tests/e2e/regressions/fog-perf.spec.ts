import { expect, test } from '@playwright/test';

// Regression: fog-vedenie-chronicle caused 16 FPS at default zoom (~38ms/frame) and <2 FPS zoomed out (~875ms/frame) in Chromium.
test.describe('fog shroud live Chromium render performance regression', () => {
  test('renders default zoom, zoomed-out early fog, and zoomed-out 100%-explored fog under frame budget', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/?faction=ardeal&peace=1&perf=1');
    await expect(page.locator('#menu')).toHaveClass(/hidden/);
    await page.waitForFunction(
      () => {
        const api = (window as unknown as { __unirea?: { getState?: () => { tick?: number } } }).__unirea;
        return (api?.getState?.()?.tick ?? 0) >= 10;
      },
      { timeout: 15_000 },
    );

    const timings = await page.evaluate(async () => {
      const api = (
        window as unknown as {
          __unirea: {
            session: {
              player: string;
              paused: boolean;
              world: {
                courtOf: (f: string) => { tx: number; ty: number } | undefined;
                fog: { cells: Uint16Array; bumpVersion: () => void };
                vedenieTicks: Record<string, number>;
              };
              renderer: {
                controls: { centerOnTile: (tx: number, ty: number, zoom?: number) => void };
                render: (state: unknown) => void;
                drawExploredTreesAndFogShroud: (...args: unknown[]) => number;
              };
            };
          };
        }
      ).__unirea;
      const sess = api.session;
      const r = sess.renderer;
      const w = sess.world;
      const court = w.courtOf(sess.player)!;
      const prevPaused = sess.paused;
      sess.paused = true;
      const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
      const median = (vals: number[]): number => {
        const sorted = [...vals].sort((a, b) => a - b);
        return sorted[Math.floor(sorted.length / 2)]!;
      };

      try {
        const measure = async (
          zoom: number,
          exploreAll: boolean,
          vedenie: boolean,
        ): Promise<{ totalMs: number; fogMs: number }> => {
          w.vedenieTicks[sess.player] = vedenie ? 300 : 0;
          if (exploreAll) {
            const cells = w.fog.cells;
            for (let i = 0; i < cells.length; i++) cells[i] = cells[i]! | 0x3f;
            w.fog.bumpVersion();
          }
          r.controls.centerOnTile(court.tx + 1, court.ty + 1, zoom);
          const state = {
            world: w,
            player: sess.player,
            fogViewer: sess.player,
            alpha: 0.5,
            now: performance.now(),
            frame: 100,
            selectedUnits: new Set(),
            selectedBuilding: null,
            placement: null,
          };
          for (let i = 0; i < 6; i++) {
            r.render(state);
            await nextFrame();
          }

          const origFog = r.drawExploredTreesAndFogShroud.bind(r);
          let curFogMs = 0;
          r.drawExploredTreesAndFogShroud = (...args: unknown[]) => {
            const s = performance.now();
            const res = origFog(...args);
            curFogMs = performance.now() - s;
            return res;
          };

          const totalSamples: number[] = [];
          const fogSamples: number[] = [];
          try {
            for (let i = 0; i < 10; i++) {
              curFogMs = 0;
              const t0 = performance.now();
              r.render(state);
              totalSamples.push(performance.now() - t0);
              fogSamples.push(curFogMs);
              await nextFrame();
            }
          } finally {
            r.drawExploredTreesAndFogShroud = origFog;
          }
          return { totalMs: median(totalSamples), fogMs: median(fogSamples) };
        };

        const defaultZoom = await measure(1.15, false, false);
        const zoomedOutEarly = await measure(0.45, false, false);
        const defaultZoomExplored = await measure(1.15, true, false);
        const zoomedOutVedenie = await measure(0.45, true, true);
        const zoomedOutExplored = await measure(0.45, true, false);
        return {
          defaultZoomMs: defaultZoom.totalMs,
          zoomedOutEarlyMs: zoomedOutEarly.totalMs,
          defaultZoomExploredMs: defaultZoomExplored.totalMs,
          zoomedOutExploredMs: zoomedOutExplored.totalMs,
          zoomedOutFogPassMs: zoomedOutExplored.fogMs,
          zoomedOutVedenieMs: zoomedOutVedenie.totalMs,
        };
      } finally {
        sess.paused = prevPaused;
      }
    });

    expect(timings.defaultZoomMs).toBeLessThan(15);
    expect(timings.zoomedOutEarlyMs).toBeLessThan(15);
    expect(timings.defaultZoomExploredMs).toBeLessThan(15);
    expect(timings.zoomedOutFogPassMs).toBeLessThan(12);
    expect(timings.zoomedOutExploredMs).toBeLessThanOrEqual(timings.zoomedOutVedenieMs + 25);
    expect(timings.zoomedOutExploredMs).toBeLessThan(80);
    expect(errors).toEqual([]);
  });
});
