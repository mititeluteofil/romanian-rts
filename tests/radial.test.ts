import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILDING_CATEGORIES } from '../src/data/buildings';
import { Hud } from '../src/ui/hud';
import {
  computeRadialLayout,
  formatRadialTooltip,
  OFF_SCREEN_MARGIN,
  RadialBuildMenu,
  serializeRadialState,
  type RadialBuildingItem,
  type RadialMenuState,
} from '../src/ui/radialMenu';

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

  it('places 5 category nodes (Economie, Militar, Aparare, Religie, Cultura) in a non-overlapping pentagon', () => {
    const nodeDiameter = 64;
    const layout = computeRadialLayout({
      anchor: { x: 640, y: 360 },
      itemCount: 5,
      viewportWidth: 1280,
      viewportHeight: 720,
      nodeDiameter,
    });
    expect(layout.nodes).toHaveLength(5);
    for (let i = 0; i < layout.nodes.length; i++) {
      const a = layout.nodes[i]!;
      const b = layout.nodes[(i + 1) % layout.nodes.length]!;
      expect(Math.hypot(b.dx - a.dx, b.dy - a.dy)).toBeGreaterThanOrEqual(nodeDiameter + 4);
    }
  });
});

interface FakeClassList {
  add: (...names: string[]) => void;
  remove: (...names: string[]) => void;
  toggle: (name: string, force?: boolean) => boolean;
  contains: (name: string) => boolean;
}

class FakeNode {
  parentNode: FakeElement | null = null;
  children: FakeElement[] = [];

  contains(target: unknown): boolean {
    if (target === this) return true;
    for (const child of this.children) {
      if (child.contains(target)) return true;
    }
    return false;
  }
}

class FakeElement extends FakeNode {
  readonly tagName: string;
  readonly classes = new Set<string>();
  readonly attrs = new Map<string, string>();
  readonly dataset: Record<string, string | undefined> = {};
  readonly listeners = new Map<string, Array<(e: unknown) => void>>();
  readonly styleMap = new Map<string, string>();
  readonly style = {
    transform: '',
    setProperty: (k: string, v: string) => {
      this.styleMap.set(k, v);
    },
    removeProperty: (k: string) => {
      this.styleMap.delete(k);
    },
  };
  disabled = false;
  type = '';
  src = '';
  alt = '';
  offsetWidth = 220;
  offsetHeight = 40;
  private _textContent = '';

  constructor(tagName: string) {
    super();
    this.tagName = tagName.toLowerCase();
  }

  get textContent(): string {
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map((c) => c.textContent).join('');
  }

  set textContent(value: string) {
    this._textContent = value;
    this.children = [];
  }

  get className(): string {
    return [...this.classes].join(' ');
  }

  set className(value: string) {
    this.classes.clear();
    for (const part of value.split(/\s+/).filter(Boolean)) this.classes.add(part);
  }

  readonly classList: FakeClassList = {
    add: (...names) => {
      for (const n of names) this.classes.add(n);
    },
    remove: (...names) => {
      for (const n of names) this.classes.delete(n);
    },
    toggle: (name, force) => {
      const next = force ?? !this.classes.has(name);
      if (next) this.classes.add(name);
      else this.classes.delete(name);
      return next;
    },
    contains: (name) => this.classes.has(name),
  };

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    if (name === 'src') this.src = value;
  }

  getAttribute(name: string): string | null {
    if (name === 'src' && this.src) return this.src;
    return this.attrs.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  append(...nodes: FakeElement[]): void {
    for (const n of nodes) {
      if (n.parentNode) n.parentNode.removeChild(n);
      n.parentNode = this;
      this.children.push(n);
    }
  }

  appendChild(node: FakeElement): FakeElement {
    this.append(node);
    return node;
  }

  prepend(...nodes: FakeElement[]): void {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]!;
      if (n.parentNode) n.parentNode.removeChild(n);
      n.parentNode = this;
      this.children.unshift(n);
    }
  }

  replaceChildren(...nodes: FakeElement[]): void {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }

  removeChild(node: FakeElement): void {
    const idx = this.children.indexOf(node);
    if (idx !== -1) this.children.splice(idx, 1);
    node.parentNode = null;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  matches(selector: string): boolean {
    if (selector.includes(',')) {
      return selector.split(',').some((part) => this.matches(part.trim()));
    }
    if (selector === 'button') return this.tagName === 'button';
    if (selector === '[data-radial-build]') return Boolean(this.dataset.radialBuild);
    if (selector.startsWith('.')) return this.classes.has(selector.slice(1));
    const attrMatch = selector.match(/^\[data-radial-build="([^"]+)"\]$/);
    if (attrMatch) return this.dataset.radialBuild === attrMatch[1];
    const catMatch = selector.match(/^\[data-radial-cat="([^"]+)"\]$/);
    if (catMatch) return this.dataset.radialCat === catMatch[1];
    return false;
  }

  closest(selector: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  querySelector(selector: string): FakeElement | null {
    for (const child of this.children) {
      if (child.matches(selector)) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  addEventListener(type: string, listener: (e: unknown) => void, opts?: { signal?: AbortSignal }): void {
    if (opts?.signal?.aborted) return;
    const arr = this.listeners.get(type) ?? [];
    arr.push(listener);
    this.listeners.set(type, arr);
    opts?.signal?.addEventListener('abort', () => {
      const cur = this.listeners.get(type);
      if (!cur) return;
      const idx = cur.indexOf(listener);
      if (idx !== -1) cur.splice(idx, 1);
    });
  }

  dispatchEvent(event: { type: string; target?: FakeElement; relatedTarget?: FakeElement | null; stopPropagation?: () => void; preventDefault?: () => void }): void {
    const ev = {
      stopPropagation: () => {},
      preventDefault: () => {},
      ...event,
      target: event.target ?? this,
    };
    let cur: FakeElement | null = this;
    while (cur) {
      for (const fn of cur.listeners.get(ev.type) ?? []) fn(ev);
      cur = cur.parentNode;
    }
  }

  focus(): void {
    if (typeof document !== 'undefined') {
      (document as unknown as { activeElement: FakeElement | null }).activeElement = this;
    }
  }
}

function installDomStub(): {
  elementsById: Map<string, FakeElement>;
  cleanup: () => void;
} {
  const elementsById = new Map<string, FakeElement>();
  const origDocument = (globalThis as { document?: unknown }).document;
  const origWindow = (globalThis as { window?: unknown }).window;
  const origNode = (globalThis as { Node?: unknown }).Node;

  const fakeDocument = {
    activeElement: null as FakeElement | null,
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    getElementById: (id: string) => {
      let el = elementsById.get(id);
      if (!el) {
        el = new FakeElement(id.startsWith('btn-') ? 'button' : 'div');
        elementsById.set(id, el);
      }
      return el;
    },
  };

  Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'window', {
    value: {
      innerWidth: 1280,
      innerHeight: 720,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'Node', { value: FakeNode, configurable: true, writable: true });

  return {
    elementsById,
    cleanup: () => {
      if (origDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true, writable: true });
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
      if (origNode === undefined) delete (globalThis as { Node?: unknown }).Node;
      else Object.defineProperty(globalThis, 'Node', { value: origNode, configurable: true, writable: true });
    },
  };
}

describe('RadialBuildMenu monument built badge, serialization & camera jump', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const baseMonument: RadialBuildingItem = {
    kind: 'monument_0',
    name: 'Cetatea Neamțului',
    costLabel: '104L·40P',
    description: 'Fortăreață voievodală.',
    thumbnailUrl: 'data:image/png;base64,AAA',
    enabled: true,
    locked: false,
  };

  it('serializes built & builtBuildingId changes across unbuilt, Santier and Construit transitions', () => {
    const mkState = (item: RadialBuildingItem): RadialMenuState => ({
      open: true,
      activeCategory: 'cultura',
      categories: BUILDING_CATEGORIES,
      items: [item],
    });
    const kUnbuilt = serializeRadialState(mkState(baseMonument));
    const kSantier = serializeRadialState(
      mkState({ ...baseMonument, built: true, builtBuildingId: 42, costLabel: 'Șantier' }),
    );
    const kConstruit = serializeRadialState(
      mkState({ ...baseMonument, built: true, builtBuildingId: 42, costLabel: 'Construit' }),
    );
    const kRebuilt = serializeRadialState(
      mkState({ ...baseMonument, built: true, builtBuildingId: 99, costLabel: 'Construit' }),
    );
    expect(new Set([kUnbuilt, kSantier, kConstruit, kRebuilt]).size).toBe(4);
  });

  it('formats built monument tooltip with Construit/Santier and jump hint', () => {
    expect(formatRadialTooltip(baseMonument)).toBe('Cetatea Neamțului · 104L·40P — Fortăreață voievodală.');
    expect(
      formatRadialTooltip({ ...baseMonument, built: true, builtBuildingId: 42, costLabel: 'Construit' }),
    ).toBe('Cetatea Neamțului · Construit — Fortăreață voievodală. · Click pentru a sări la monument');
    expect(
      formatRadialTooltip({ ...baseMonument, built: true, builtBuildingId: 42, costLabel: 'Șantier' }),
    ).toBe('Cetatea Neamțului · Șantier — Fortăreață voievodală. · Click pentru a sări la monument');
  });

  it('renders golden built badge, stays clickable, jumps on click, and patches transitions in place', () => {
    const stub = installDomStub();
    try {
      const root = document.createElement('div') as unknown as HTMLElement;
      const onSelectCategory = vi.fn();
      const onSelectBuilding = vi.fn();
      const onSelectBuiltBuilding = vi.fn();
      const menu = new RadialBuildMenu(root, {
        onSelectCategory,
        onSelectBuilding,
        onSelectBuiltBuilding,
        onBack: () => {},
        onClose: () => {},
      });

      // Step 1: 5 categories including religie & cultura with distinct SVG icons
      menu.setState({
        open: true,
        activeCategory: null,
        categories: BUILDING_CATEGORIES,
        items: [],
      });
      const rootFake = root as unknown as FakeElement;
      const relBtn = rootFake.querySelector('[data-radial-cat="religie"]');
      const cultBtn = rootFake.querySelector('[data-radial-cat="cultura"]');
      expect(relBtn).not.toBeNull();
      expect(cultBtn).not.toBeNull();
      const relPaths = relBtn!.querySelector('.radial-cat-icon')?.children.map((c) => c.getAttribute('d'));
      const cultPaths = cultBtn!.querySelector('.radial-cat-icon')?.children.map((c) => c.getAttribute('d'));
      expect(relPaths).not.toEqual(cultPaths);

      // Step 2: Unbuilt monument first
      menu.setState({
        open: true,
        activeCategory: 'cultura',
        categories: BUILDING_CATEGORIES,
        items: [baseMonument],
      });
      const btn = rootFake.querySelector('[data-radial-build="monument_0"]')!;
      expect(btn).not.toBeNull();
      expect(btn.classList.contains('built')).toBe(false);
      expect(btn.dataset.built).toBe('false');
      expect(btn.querySelector('.radial-built-badge')).toBeNull();

      // Transition to Santier -> same button patched in place with golden checkmark badge
      menu.setState({
        open: true,
        activeCategory: 'cultura',
        categories: BUILDING_CATEGORIES,
        items: [{ ...baseMonument, built: true, builtBuildingId: 42, costLabel: 'Șantier', enabled: false }],
      });
      expect(rootFake.querySelector('[data-radial-build="monument_0"]')).toBe(btn);
      expect(btn.classList.contains('built')).toBe(true);
      expect(btn.dataset.built).toBe('true');
      expect(btn.classList.contains('unaffordable')).toBe(false);
      expect(btn.getAttribute('aria-disabled')).toBeNull();
      expect(btn.querySelector('.radial-built-badge')?.textContent).toBe('✓');

      // Transition to Construit
      menu.setState({
        open: true,
        activeCategory: 'cultura',
        categories: BUILDING_CATEGORIES,
        items: [{ ...baseMonument, built: true, builtBuildingId: 42, costLabel: 'Construit', enabled: true }],
      });
      expect(btn.querySelector('.radial-cost')?.textContent).toBe('Construit');

      // Clicking triggers onSelectBuiltBuilding(42), NOT onSelectBuilding
      btn.dispatchEvent({ type: 'click', target: btn });
      expect(onSelectBuiltBuilding).toHaveBeenCalledTimes(1);
      expect(onSelectBuiltBuilding).toHaveBeenCalledWith(42);
      expect(onSelectBuilding).not.toHaveBeenCalled();

      // Hover shows built tooltip with jump instruction
      btn.dispatchEvent({ type: 'pointermove', target: btn });
      const tooltip = rootFake.querySelector('.radial-tooltip')!;
      expect(tooltip.classList.contains('hidden')).toBe(false);
      expect(tooltip.textContent).toContain('Cetatea Neamțului · Construit — Fortăreață voievodală.');
      expect(tooltip.textContent).toContain('Click pentru a sări la monument');

      // Destroyed monument reverts cleanly back to unbuilt without leaving .built or badge
      menu.setState({
        open: true,
        activeCategory: 'cultura',
        categories: BUILDING_CATEGORIES,
        items: [baseMonument],
      });
      expect(btn.classList.contains('built')).toBe(false);
      expect(btn.dataset.built).toBe('false');
      expect(btn.querySelector('.radial-built-badge')).toBeNull();
    } finally {
      stub.cleanup();
    }
  });

  it('Hud forwards optional onRadialJumpBuilding callback to RadialBuildMenu', () => {
    const stub = installDomStub();
    try {
      const onRadialJumpBuilding = vi.fn();
      const hud = new Hud({
        onAction: () => {},
        onRadialCategory: () => {},
        onRadialBuild: () => {},
        onRadialJumpBuilding,
        onRadialBack: () => {},
        onRadialClose: () => {},
        onHaraci: () => {},
        onBoxSelect: () => {},
        onIdlePeasant: () => {},
        onPause: () => {},
        onSpeed: () => {},
        onSave: () => {},
        onMute: () => {},
        onMenu: () => {},
      });

      hud.setRadial({
        open: true,
        activeCategory: 'cultura',
        categories: BUILDING_CATEGORIES,
        items: [{ ...baseMonument, built: true, builtBuildingId: 77, costLabel: 'Construit' }],
      });
      const radialRoot = stub.elementsById.get('radial-menu')!;
      const btn = radialRoot.querySelector('[data-radial-build="monument_0"]')!;
      btn.dispatchEvent({ type: 'click', target: btn });
      expect(onRadialJumpBuilding).toHaveBeenCalledWith(77);
      hud.destroy();
    } finally {
      stub.cleanup();
    }
  });
});
