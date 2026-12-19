import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILDING_CATEGORIES, buildingsInCategory } from '../src/data/buildings';
import { eraBuildingName } from '../src/data/military';
import { formatRadialCost, GameSession } from '../src/render/GameSession';
import { MAX_TABLA, SUB, World, type SimEvent } from '../src/sim/world';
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
  clientWidth = 1280;
  clientHeight = 720;
  width = 0;
  height = 0;
  private _textContent = '';

  getContext(): Record<string, unknown> {
    const noop = () => {};
    return {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      imageSmoothingEnabled: true,
      setTransform: noop,
      clearRect: noop,
      save: noop,
      restore: noop,
      translate: noop,
      scale: noop,
      setLineDash: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      fill: noop,
      stroke: noop,
      rect: noop,
      clip: noop,
      fillRect: noop,
      strokeRect: noop,
      arc: noop,
      ellipse: noop,
      drawImage: noop,
      fillText: noop,
      measureText: () => ({ width: 20 }),
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: noop,
    };
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: this.width || 216, height: this.height || 156 };
  }

  setPointerCapture(): void {}
  hasPointerCapture(): boolean {
    return false;
  }
  removeEventListener(): void {}
  toDataURL(type = 'image/png'): string {
    return `data:${type};base64,AAA`;
  }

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
  const origLocation = (globalThis as { location?: unknown }).location;
  const origRaf = (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
  const origCaf = (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;
  const origHtmlEl = (globalThis as { HTMLElement?: unknown }).HTMLElement;
  const docListeners = new Map<string, Array<(e: unknown) => void>>();

  const fakeDocument = {
    activeElement: null as FakeElement | null,
    hidden: false,
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    addEventListener: (type: string, listener: (e: unknown) => void) => {
      const arr = docListeners.get(type) ?? [];
      arr.push(listener);
      docListeners.set(type, arr);
    },
    removeEventListener: () => {},
    getElementById: (id: string) => {
      let el = elementsById.get(id);
      if (!el) {
        el = new FakeElement(id.startsWith('btn-') ? 'button' : id === 'minimap' ? 'canvas' : 'div');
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
      devicePixelRatio: 1,
      addEventListener: () => {},
      removeEventListener: () => {},
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'Node', { value: FakeNode, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'HTMLElement', { value: FakeElement, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'location', {
    value: { search: '', reload: () => {} },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'requestAnimationFrame', { value: () => 1, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { value: () => {}, configurable: true, writable: true });

  return {
    elementsById,
    cleanup: () => {
      if (origDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true, writable: true });
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
      if (origNode === undefined) delete (globalThis as { Node?: unknown }).Node;
      else Object.defineProperty(globalThis, 'Node', { value: origNode, configurable: true, writable: true });
      if (origHtmlEl === undefined) delete (globalThis as { HTMLElement?: unknown }).HTMLElement;
      else Object.defineProperty(globalThis, 'HTMLElement', { value: origHtmlEl, configurable: true, writable: true });
      if (origLocation === undefined) delete (globalThis as { location?: unknown }).location;
      else Object.defineProperty(globalThis, 'location', { value: origLocation, configurable: true, writable: true });
      if (origRaf === undefined) delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
      else Object.defineProperty(globalThis, 'requestAnimationFrame', { value: origRaf, configurable: true, writable: true });
      if (origCaf === undefined) delete (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;
      else Object.defineProperty(globalThis, 'cancelAnimationFrame', { value: origCaf, configurable: true, writable: true });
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

describe('Metal industry UI: progressive HUD, radial metal costs, selection hints & Fog-aware Cronica', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('includes mina and uzina unlocked in Era 2 economie radial category and renames mina in Era 4', () => {
    const econ = buildingsInCategory('economie', 'moldova', 2, true);
    expect(econ).toContainEqual({ kind: 'mina', locked: false, unlockEra: 1 });
    expect(econ).toContainEqual({ kind: 'uzina', locked: false, unlockEra: 2 });
    expect(eraBuildingName('mina', 4)).toBe('Centru de Fier Vechi');
  });

  it('renders progressive #hud-stock, radial metal cost suffixes, action costs, mina/uzina hints, and Fog-aware Cronica', () => {
    const stub = installDomStub();
    try {
      const container = document.createElement('div') as unknown as HTMLElement;
      const session = new GameSession(container, {
        player: 'moldova',
        peaceful: true,
        difficulty: 'normal',
        mapScale: 0.5,
      });
      session.start();

      const internal = session as unknown as {
        world: World;
        hud: Hud;
        radialOpen: boolean;
        radialCategory: string | null;
        placing: { kind: string; tx: number; ty: number } | null;
        selectedBuilding: number | null;
        refreshHud: (time: number) => void;
        handleEvent: (event: SimEvent, time: number) => void;
        radialMenuState: () => RadialMenuState;
        selectionText: () => string;
        actionButtons: () => Array<{ id: string; label: string; detail?: string; enabled: boolean }>;
      };

      const world = internal.world;
      const stockEl = stub.elementsById.get('hud-stock')!;
      const toastEl = stub.elementsById.get('toast')!;

      // 1. Progressive #hud-stock: Era 0 hides both ⛏ and 🔩; stock/era progressively reveals them
      world.era.moldova = 0;
      world.stock.moldova.fier = 0;
      world.stock.moldova.tabla = 0;
      internal.refreshHud(1000);
      expect(stockEl.textContent).not.toContain('⛏');
      expect(stockEl.textContent).not.toContain('🔩');

      world.era.moldova = 1;
      internal.refreshHud(1010);
      expect(stockEl.textContent).toContain('· ⛏ 0');
      expect(stockEl.textContent).not.toContain('🔩');

      world.era.moldova = 2;
      world.stock.moldova.fier = 12;
      world.stock.moldova.tabla = 3;
      internal.refreshHud(1020);
      expect(stockEl.textContent).toContain('· ⛏ 12');
      expect(stockEl.textContent).toContain('· 🔩 3');

      // 2. Radial metal cost suffixes preserve non-metal formats and append F/T when non-zero
      internal.radialOpen = true;
      internal.radialCategory = 'economie';
      world.era.moldova = 1;
      expect(internal.radialMenuState().items.find((i) => i.kind === 'mina')?.costLabel).toBe('65 lemn');

      world.era.moldova = 3;
      const era3Items = internal.radialMenuState().items;
      expect(era3Items.find((i) => i.kind === 'bloc')?.costLabel).toBe('50L·1T');
      expect(era3Items.find((i) => i.kind === 'mina')?.costLabel).toBe('33 lemn');
      expect(era3Items.find((i) => i.kind === 'mina')?.name).toBe('Mină de fier');

      world.era.moldova = 4;
      const era4Items = internal.radialMenuState().items;
      expect(era4Items.find((i) => i.kind === 'mall')?.costLabel).toBe('210L·6T');
      expect(era4Items.find((i) => i.kind === 'mina')?.name).toBe('Centru de Fier Vechi');

      internal.radialCategory = 'religie';
      const relItems = internal.radialMenuState().items;
      expect(relItems.find((i) => i.kind === 'biserica')?.costLabel).toBe('113L·38P');

      internal.radialOpen = false;
      internal.radialCategory = null;

      // 3. Unit training & research buttons append fier/tablă when > 0
      world.era.moldova = 2;
      const asediu = world.placeBuilding('asediu', 'moldova', 6, 4, true);
      internal.selectedBuilding = asediu.id;
      const tunBtn = internal.actionButtons().find((b) => b.id === 'train:tun');
      expect(tunBtn?.detail).toBe('45 perje, 80 lemn, 3 tablă');
      const poligon = world.placeBuilding('poligon', 'moldova', 6, 7, true);
      internal.selectedBuilding = poligon.id;
      const arcasBtn = internal.actionButtons().find((b) => b.id === 'train:arcas');
      expect(arcasBtn?.detail).toBe('36 perje, 24 lemn, 6 fier'); // #4d: Moldova 2x Pușcaș pack

      world.era.moldova = 3;
      const uzina = world.placeBuilding('uzina', 'moldova', 10, 4, true);
      internal.selectedBuilding = uzina.id;
      const cincinalBtn = internal.actionButtons().find((b) => b.id === 'research:cincinal');
      expect(cincinalBtn?.detail).toBe('45 lemn, 30 perje, 10 fier');

      // 4. Placement hint near mountain + mina (mountain vs non-mountain) & uzina selection details
      const map = world.map;
      let mtnX = -1;
      let mtnY = -1;
      let flatX = -1;
      let flatY = -1;
      for (let y = 3; y < map.height - 4; y++) {
        for (let x = 3; x < map.width - 4; x++) {
          if (mtnX === -1 && world.canPlace('mina', x, y) && world.isFootprintNearMountain(x, y, 2)) {
            mtnX = x;
            mtnY = y;
          } else if (flatX === -1 && world.canPlace('mina', x, y, 'moldova') && !world.isFootprintNearMountain(x, y, 2)) {
            flatX = x;
            flatY = y;
          }
          if (mtnX !== -1 && flatX !== -1) break;
        }
        if (mtnX !== -1 && flatX !== -1) break;
      }
      expect(mtnX).toBeGreaterThanOrEqual(0);
      expect(flatX).toBeGreaterThanOrEqual(0);

      world.spawnUnit('moldova', mtnX, mtnY, 'iscoada');
      world.step();
      internal.placing = { kind: 'mina', tx: mtnX, ty: mtnY };
      expect(internal.selectionText()).toContain('aici se poate (+50% lângă munte!).');
      internal.placing = null;

      const mtnMina = world.placeBuilding('mina', 'moldova', mtnX, mtnY, true);
      internal.selectedBuilding = mtnMina.id;
      expect(internal.selectionText()).toContain('lângă munte (+50% fier)');

      const mina = world.placeBuilding('mina', 'moldova', flatX, flatY, true);
      internal.selectedBuilding = mina.id;
      expect(internal.selectionText()).toContain('fier vechi din curte');
      world.debuffs.moldova.panaCurent = 50;
      expect(internal.selectionText()).toContain('pană de curent!');
      world.debuffs.moldova.panaCurent = 0;

      expect(formatRadialCost(65, 0, 0, 0)).toBe('65 lemn');
      expect(formatRadialCost(90, 30, 0, 0)).toBe('90L·30P');
      expect(formatRadialCost(40, 0, 5, 0)).toBe('40L·5F');
      expect(formatRadialCost(80, 20, 5, 2)).toBe('80L·20P·5F·2T');

      internal.selectedBuilding = uzina.id;
      world.stock.moldova.tabla = 3;
      uzina.distillLeft = 0;
      expect(internal.selectionText()).toContain(`stă: îi trebuie 3 fier și 2 lemn (3/${MAX_TABLA} tablă)`);
      uzina.distillLeft = 30;
      expect(internal.selectionText()).toContain(`topește tablă (3/${MAX_TABLA})`);
      uzina.distillLeft = 0;
      world.stock.moldova.tabla = MAX_TABLA;
      expect(internal.selectionText()).toContain(`stoc plin (${MAX_TABLA}/${MAX_TABLA} tablă)`);
      world.debuffs.moldova.panaCurent = 50;
      expect(internal.selectionText()).toContain('pană de curent!');
      world.debuffs.moldova.panaCurent = 0;

      // 5. Fog-aware first-Uzina Cronica + Era 4 Centru de Fier Vechi toast + smelted bubble + cincinal toast
      const enemyCurte = world.courtOf('ardeal')!;
      const hiddenUzina = world.placeBuilding('uzina', 'ardeal', Math.min(map.width - 3, enemyCurte.tx + 3), enemyCurte.ty, true);
      expect(world.isBuildingVisibleTo('moldova', hiddenUzina)).toBe(false);
      internal.handleEvent({ type: 'built', buildingId: hiddenUzina.id }, 2000);
      expect(internal.hud.chronicleState().active).toBeNull();

      // Scout reveals hiddenUzina -> now Fog-aware announcement fires once
      world.spawnUnit('moldova', hiddenUzina.tx, Math.max(1, hiddenUzina.ty - 1), 'iscoada');
      world.step();
      expect(world.isBuildingVisibleTo('moldova', hiddenUzina)).toBe(true);
      internal.handleEvent({ type: 'built', buildingId: hiddenUzina.id }, 2100);
      expect(internal.hud.chronicleState().active?.title).toBe('Ardeal: Prima Uzină!');
      expect(internal.hud.chronicleState().active?.joke).toContain('Combinatul din Galați');

      // Second Ardeal Uzina does NOT repeat "Prima Uzină!"
      const secondEnemyUzina = world.placeBuilding('uzina', 'ardeal', Math.min(map.width - 3, enemyCurte.tx + 3), Math.max(1, enemyCurte.ty - 3), true);
      internal.handleEvent({ type: 'built', buildingId: secondEnemyUzina.id }, 2150);
      expect(internal.hud.chronicleState().pendingCount).toBe(0);

      // Player's own first Uzina also announces once
      internal.handleEvent({ type: 'built', buildingId: uzina.id }, 2200);
      expect(internal.hud.chronicleState().pendingCount).toBe(1);

      // Era 4 Centru de Fier Vechi toast
      world.era.moldova = 4;
      internal.handleEvent({ type: 'built', buildingId: mina.id }, 2300);
      expect(toastEl.textContent).toBe('Centru de Fier Vechi deschis! Cineva tot lasă calorifere pe lângă poartă.');

      // Smelted bubble
      const bubblesEl = stub.elementsById.get('bubbles')!;
      internal.handleEvent({ type: 'smelted', buildingId: uzina.id }, 2400);
      expect(bubblesEl.children.some((c) => c.textContent === '+1 tablă')).toBe(true);

      // Cincinal research toast
      internal.handleEvent({ type: 'researched', faction: 'moldova', techId: 'cincinal' }, 2500);
      expect(toastEl.textContent).toBe(
        'Cincinalul în 4 ani! Uzina duduie cu +35% — ce șuruburi rămân pe banc sunt piese de schimb.',
      );

      session.destroy();
    } finally {
      stub.cleanup();
    }
  });
});

describe('#4d pack labels & faction quirk bubbles', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  type Internal = {
    world: World;
    hud: Hud;
    selectedBuilding: number | null;
    handleEvent: (event: SimEvent, time: number) => void;
    actionButtons: () => Array<{ id: string; label: string; enabled: boolean }>;
  };
  function open(player: 'moldova' | 'ardeal' | 'oltenia', stub: ReturnType<typeof installDomStub>): Internal {
    void stub;
    const container = document.createElement('div') as unknown as HTMLElement;
    const session = new GameSession(container, { player, peaceful: true, difficulty: 'normal', mapScale: 0.5 });
    session.start();
    return session as unknown as Internal;
  }

  it('labels packs with N× prefix and keeps train:<kind> ids', () => {
    const stub = installDomStub();
    try {
      const m = open('moldova', stub);
      const court = m.world.buildings.find((b) => b.faction === 'moldova' && b.kind === 'curte')!;
      m.selectedBuilding = court.id;
      const taran = m.actionButtons().find((b) => b.id === 'train:taran');
      expect(taran?.label).toBe('3× Țăran nou');
      const tabara = m.world.placeBuilding('tabara', 'moldova', 6, 4, true);
      m.selectedBuilding = tabara.id;
      expect(m.actionButtons().find((b) => b.id === 'train:ostas')?.label).toBe('3× Răzeș nou');
      m.world.era.moldova = 2;
      const poligon = m.world.placeBuilding('poligon', 'moldova', 10, 4, true);
      m.selectedBuilding = poligon.id;
      expect(m.actionButtons().find((b) => b.id === 'train:arcas')?.label).toBe('2× Pușcaș nou');

      const a = open('ardeal', stub);
      const aCourt = a.world.buildings.find((b) => b.faction === 'ardeal' && b.kind === 'curte')!;
      a.selectedBuilding = aCourt.id;
      expect(a.actionButtons().find((b) => b.id === 'train:taran')?.label).toBe('Gospodar nou');

      const o = open('oltenia', stub);
      o.world.era.oltenia = 4;
      const grajd = o.world.placeBuilding('grajd', 'oltenia', 6, 4, true);
      o.selectedBuilding = grajd.id;
      expect(o.actionButtons().some((b) => b.label === 'Dacia 1300 tunată nou')).toBe(true);
    } finally {
      stub.cleanup();
    }
  });

  it('renders stubborn bubbles and the Oltenian brawl toast', () => {
    const stub = installDomStub();
    try {
      const m = open('moldova', stub);
      const peasant = m.world.units.find((u) => u.faction === 'moldova' && u.kind === 'taran')!;
      const say = vi.spyOn(m.hud, 'say');
      m.handleEvent({ type: 'factionQuirk', faction: 'moldova', unitId: peasant.id, tag: 'stubborn2' }, 0);
      expect(say).toHaveBeenCalledWith(`u${peasant.id}`, 'Și, și vrei, wăi?!', 0);

      const o = open('oltenia', stub);
      const unit = o.world.units.find((u) => u.faction === 'oltenia')!;
      const toast = vi.spyOn(o.hud, 'toast');
      o.handleEvent({ type: 'factionQuirk', faction: 'oltenia', unitId: unit.id, tag: 'brawl', count: 2 }, 0);
      expect(toast).toHaveBeenCalledWith('Iar s-au luat oltenii la bătaie între ei că stau degeaba! (-2 oameni)', 0, 5000);
      o.handleEvent({ type: 'factionQuirk', faction: 'oltenia', unitId: unit.id, tag: 'brawl', count: 1 }, 0);
      expect(toast).toHaveBeenLastCalledWith('Iar s-au luat oltenii la bătaie între ei că stau degeaba! (-1 om)', 0, 5000);
    } finally {
      stub.cleanup();
    }
  });
});

describe('Traseu (route) toggle: touch-friendly waypoint queue', () => {
  type Internal = {
    world: World;
    selectedUnits: Set<number>;
    routeMode: boolean;
    handleAction: (id: string) => void;
    handleTap: (tx: number, ty: number, hitUnit: undefined, hitBuilding: undefined, shift?: boolean) => void;
    actionButtons: () => Array<{ id: string; label: string; enabled: boolean; primary?: boolean }>;
  };

  it('queues taps as waypoints while on, and turns off with Lasă-i în pace', () => {
    const stub = installDomStub();
    try {
      const container = document.createElement('div') as unknown as HTMLElement;
      const session = new GameSession(container, { player: 'ardeal', peaceful: true, difficulty: 'normal', mapScale: 0.5 });
      session.start();
      const s = session as unknown as Internal;
      const unit = s.world.units.find((u) => u.faction === 'ardeal')!;
      const tile = (u: typeof unit) => ({ tx: Math.floor(u.x / SUB), ty: Math.floor(u.y / SUB) });
      const { tx, ty } = tile(unit);
      s.selectedUnits.add(unit.id);

      expect(s.actionButtons().find((b) => b.id === 'mode:route')?.label).toBe('Traseu');
      s.handleAction('mode:route');
      expect(s.routeMode).toBe(true);
      expect(s.actionButtons().find((b) => b.id === 'mode:route')).toMatchObject({ label: 'Traseu (atinge harta)', primary: true });

      // Open ground below the court (units spawn south of it).
      expect(s.world.buildingAt(tx + 4, ty + 3)).toBeUndefined();
      s.handleTap(tx + 4, ty + 3, undefined, undefined);
      s.handleTap(tx + 4, ty + 6, undefined, undefined);
      s.handleTap(tx, ty + 6, undefined, undefined);
      s.world.step();
      expect(unit.order.type).toBe('move');
      expect(unit.waypoints).toEqual([tx + 4, ty + 6, 0, tx, ty + 6, 0]);

      s.handleAction('deselect');
      expect(s.routeMode).toBe(false);
      expect(s.actionButtons().some((b) => b.id === 'mode:route')).toBe(false);
    } finally {
      stub.cleanup();
    }
  });
});
