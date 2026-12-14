import { describe, expect, it } from 'vitest';
import { computeRadialLayout, OFF_SCREEN_MARGIN } from '../src/ui/radialMenu';

describe('computeRadialLayout', () => {
  it('falls back to viewport center when anchor is null or off-screen', () => {
    const nullResult = computeRadialLayout({
      anchor: null,
      itemCount: 4,
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    expect(nullResult.cx).toBe(640);
    expect(nullResult.cy).toBe(360);

    const offScreenResult = computeRadialLayout({
      anchor: { x: -200, y: 1200 },
      itemCount: 4,
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    expect(offScreenResult.cx).toBe(640);
    expect(offScreenResult.cy).toBe(360);
  });

  it('clamps near-edge anchors so every node remains inside safe bounds', () => {
    const nodeDiameter = 64;
    const nodeRadius = nodeDiameter / 2;
    const topSafe = 96;
    const bottomSafe = 96;
    const viewportWidth = 1280;
    const viewportHeight = 720;

    for (const anchor of [
      { x: 10, y: 15 },
      { x: 1270, y: 710 },
    ]) {
      const layout = computeRadialLayout({
        anchor,
        itemCount: 8,
        viewportWidth,
        viewportHeight,
        nodeDiameter,
        topSafe,
        bottomSafe,
      });

      expect(layout.nodes).toHaveLength(8);
      for (const node of layout.nodes) {
        const nx = layout.cx + node.dx;
        const ny = layout.cy + node.dy;
        expect(nx).toBeGreaterThanOrEqual(nodeRadius + 16 - 1e-6);
        expect(nx).toBeLessThanOrEqual(viewportWidth - nodeRadius - 16 + 1e-6);
        expect(ny).toBeGreaterThanOrEqual(topSafe + nodeRadius - 1e-6);
        expect(ny).toBeLessThanOrEqual(viewportHeight - bottomSafe - nodeRadius + 1e-6);
      }
    }
  });

  it('expands ringRadius dynamically for 8 nodes so adjacent nodes never overlap', () => {
    const nodeDiameter = 64;
    const layout = computeRadialLayout({
      anchor: { x: 640, y: 360 },
      itemCount: 8,
      viewportWidth: 1280,
      viewportHeight: 720,
      nodeDiameter,
    });

    expect(layout.ringRadius).toBeGreaterThanOrEqual(76);
    expect(layout.nodes).toHaveLength(8);

    for (let i = 0; i < layout.nodes.length; i++) {
      const a = layout.nodes[i]!;
      const b = layout.nodes[(i + 1) % layout.nodes.length]!;
      const dist = Math.hypot(b.dx - a.dx, b.dy - a.dy);
      expect(dist).toBeGreaterThanOrEqual(nodeDiameter + 4);
    }
  });

  it('places 4 category nodes symmetrically at equal distance ringRadius from origin', () => {
    const layout = computeRadialLayout({
      anchor: { x: 640, y: 360 },
      itemCount: 4,
      viewportWidth: 1280,
      viewportHeight: 720,
    });

    expect(layout.nodes).toHaveLength(4);
    for (const node of layout.nodes) {
      expect(Math.hypot(node.dx, node.dy)).toBeCloseTo(layout.ringRadius, 5);
    }

    for (let i = 0; i < layout.nodes.length; i++) {
      const a = layout.nodes[i]!;
      const b = layout.nodes[(i + 1) % layout.nodes.length]!;
      expect(Math.hypot(b.dx - a.dx, b.dy - a.dy)).toBeCloseTo(Math.SQRT2 * layout.ringRadius, 5);
    }
  });

  it('keeps anchors within OFF_SCREEN_MARGIN clamped to the nearest edge instead of snapping to center', () => {
    const nearEdge = computeRadialLayout({
      anchor: { x: -(OFF_SCREEN_MARGIN - 5), y: 360 },
      itemCount: 4,
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    expect(nearEdge.cx).toBeLessThan(300);

    const farOffScreen = computeRadialLayout({
      anchor: { x: -(OFF_SCREEN_MARGIN + 5), y: 360 },
      itemCount: 4,
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    expect(farOffScreen.cx).toBe(640);
  });
});
