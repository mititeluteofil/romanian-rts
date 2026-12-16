import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHRONICLE_DEFAULT_MS,
  ChronicleQueue,
  MAX_CHRONICLE_QUEUE,
  type ChronicleEntry,
} from '../src/ui/chronicle';
import { Hud, type HudCallbacks } from '../src/ui/hud';

function makeEntry(overrides: Partial<ChronicleEntry> = {}): ChronicleEntry {
  return {
    faction: 'moldova',
    factionName: 'Moldova',
    color: '#d48b28',
    title: 'Moldova a inaugurat Cetatea Neamțului',
    joke: 'Ziduri groase cât o iarnă la Suceava.',
    tone: 'monument',
    ...overrides,
  };
}

describe('ChronicleQueue (pure headless FIFO state machine)', () => {
  it('stays completely free of DOM globals in headless Node', () => {
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined');
    expect(CHRONICLE_DEFAULT_MS).toBe(6500);
    expect(MAX_CHRONICLE_QUEUE).toBe(12);
  });

  it('activates the first entry immediately and expires after CHRONICLE_DEFAULT_MS (6500ms)', () => {
    const queue = new ChronicleQueue();
    const first = makeEntry({ id: 'mon-0' });

    expect(queue.active).toBeNull();
    expect(queue.pendingCount).toBe(0);

    expect(queue.enqueue(first, 1000)).toBe(true);
    expect(queue.active).toEqual(first);
    expect(queue.pendingCount).toBe(0);

    expect(queue.tick(1000 + CHRONICLE_DEFAULT_MS - 1)).toBe(false);
    expect(queue.active).toEqual(first);

    expect(queue.tick(1000 + CHRONICLE_DEFAULT_MS)).toBe(true);
    expect(queue.active).toBeNull();
    expect(queue.pendingCount).toBe(0);
    expect(queue.tick(20_000)).toBe(false);
  });

  it('honors custom positive durationMs and queues simultaneous entries in strict FIFO order', () => {
    const queue = new ChronicleQueue();
    const first = makeEntry({ id: 'e1', title: 'Primul', durationMs: 3000 });
    const second = makeEntry({ id: 'e2', title: 'Al doilea', faction: 'tara', factionName: 'Țara Românească' });
    const third = makeEntry({ id: 'e3', title: 'Al treilea', faction: 'ardeal', factionName: 'Ardeal' });

    expect(queue.enqueue(first, 500)).toBe(true);
    expect(queue.enqueue(second, 500)).toBe(true);
    expect(queue.enqueue(third, 500)).toBe(true);

    expect(queue.active).toEqual(first);
    expect(queue.pendingCount).toBe(2);

    // First expires at 500 + 3000 = 3500 -> advances to second with full 6500ms window
    expect(queue.tick(3499)).toBe(false);
    expect(queue.tick(3500)).toBe(true);
    expect(queue.active).toEqual(second);
    expect(queue.pendingCount).toBe(1);

    expect(queue.tick(3500 + CHRONICLE_DEFAULT_MS - 1)).toBe(false);
    expect(queue.tick(3500 + CHRONICLE_DEFAULT_MS)).toBe(true);
    expect(queue.active).toEqual(third);
    expect(queue.pendingCount).toBe(0);

    expect(queue.tick(10_000 + CHRONICLE_DEFAULT_MS)).toBe(true);
    expect(queue.active).toBeNull();
  });

  it('supports early dismissActive advancing immediately to the next queued item', () => {
    const queue = new ChronicleQueue();
    const first = makeEntry({ title: 'Unu' });
    const second = makeEntry({ title: 'Doi' });

    queue.enqueue(first, 100);
    queue.enqueue(second, 100);

    expect(queue.dismissActive(1200)).toBe(true);
    expect(queue.active).toEqual(second);
    expect(queue.pendingCount).toBe(0);

    // Second gets full 6500ms starting from dismiss timestamp 1200
    expect(queue.tick(1200 + CHRONICLE_DEFAULT_MS - 1)).toBe(false);
    expect(queue.active).toEqual(second);
    expect(queue.tick(1200 + CHRONICLE_DEFAULT_MS)).toBe(true);
    expect(queue.active).toBeNull();

    expect(queue.dismissActive(9000)).toBe(false);
  });

  it('suppresses duplicate id while active or queued, and allows re-enqueue after expiry or dismiss', () => {
    const queue = new ChronicleQueue();
    const activeItem = makeEntry({ id: 'vedenie:moldova', title: 'Vedenie 1' });
    const pendingItem = makeEntry({ id: 'era:tara:2', title: 'Era 2' });

    expect(queue.enqueue(activeItem, 0)).toBe(true);
    expect(queue.enqueue(makeEntry({ id: 'vedenie:moldova', title: 'Dup active' }), 50)).toBe(false);
    expect(queue.enqueue(pendingItem, 50)).toBe(true);
    expect(queue.enqueue(makeEntry({ id: 'era:tara:2', title: 'Dup pending' }), 60)).toBe(false);
    expect(queue.pendingCount).toBe(1);

    // Entries without id are never deduplicated
    expect(queue.enqueue(makeEntry({ title: 'Anonim' }), 70)).toBe(true);
    expect(queue.enqueue(makeEntry({ title: 'Anonim' }), 80)).toBe(true);
    expect(queue.pendingCount).toBe(3);

    // Dismiss active -> old id can be re-enqueued cleanly
    expect(queue.dismissActive(200)).toBe(true);
    expect(queue.active).toEqual(pendingItem);
    expect(queue.enqueue(activeItem, 210)).toBe(true);
    expect(queue.pendingCount).toBe(3);

    // Expire pendingItem -> its id can also be re-enqueued cleanly
    expect(queue.tick(200 + CHRONICLE_DEFAULT_MS)).toBe(true);
    expect(queue.enqueue(pendingItem, 200 + CHRONICLE_DEFAULT_MS)).toBe(true);
  });

  it('caps pending queue at MAX_CHRONICLE_QUEUE (12), dropping oldest pending while keeping active intact', () => {
    const queue = new ChronicleQueue();
    const active = makeEntry({ id: 'active', title: 'Activ' });
    expect(queue.enqueue(active, 0)).toBe(true);

    for (let i = 1; i <= MAX_CHRONICLE_QUEUE; i++) {
      expect(queue.enqueue(makeEntry({ id: `p${i}`, title: `Pending ${i}` }), 0)).toBe(true);
    }
    expect(queue.active).toEqual(active);
    expect(queue.pendingCount).toBe(MAX_CHRONICLE_QUEUE);

    // Duplicate id in saturated queue must be rejected BEFORE evicting oldest pending item
    expect(queue.enqueue(makeEntry({ id: 'p5', title: 'Dup p5' }), 0)).toBe(false);
    expect(queue.pendingCount).toBe(MAX_CHRONICLE_QUEUE);

    // 13th pending item drops p1 while keeping active untouched
    const overflow = makeEntry({ id: 'p13', title: 'Pending 13' });
    expect(queue.enqueue(overflow, 0)).toBe(true);
    expect(queue.active).toEqual(active);
    expect(queue.pendingCount).toBe(MAX_CHRONICLE_QUEUE);

    // Drain queue and verify p1 was dropped and p2..p13 arrive in FIFO order
    const titles: string[] = [];
    let t = 10;
    while (queue.dismissActive(t)) {
      if (queue.active) titles.push(queue.active.title);
      t += 10;
    }
    expect(titles).toEqual(Array.from({ length: MAX_CHRONICLE_QUEUE }, (_, idx) => `Pending ${idx + 2}`));
  });

  it('advances stale expired active entry on enqueue and resets cleanly on clear()', () => {
    const queue = new ChronicleQueue();
    const first = makeEntry({ id: 'first', title: 'First' });
    const next = makeEntry({ id: 'first', title: 'First Again' });

    queue.enqueue(first, 1000);
    // Without calling tick explicitly, enqueue at t = 1000 + 6500 expires stale active first
    expect(queue.enqueue(next, 1000 + CHRONICLE_DEFAULT_MS)).toBe(true);
    expect(queue.active).toEqual(next);
    expect(queue.pendingCount).toBe(0);

    queue.enqueue(makeEntry({ id: 'second', title: 'Second' }), 8000);
    expect(queue.pendingCount).toBe(1);
    queue.clear();
    expect(queue.active).toBeNull();
    expect(queue.pendingCount).toBe(0);
    expect(queue.enqueue(next, 8100)).toBe(true);
  });
});

interface FakeClassList {
  add: (...names: string[]) => void;
  remove: (...names: string[]) => void;
  toggle: (name: string, force?: boolean) => boolean;
  contains: (name: string) => boolean;
}

class FakeElement {
  readonly tagName: string;
  readonly classes = new Set<string>();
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
  parentNode: FakeElement | null = null;
  children: FakeElement[] = [];
  disabled = false;
  type = '';
  private _textContent = '';

  constructor(tagName: string) {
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

  setAttribute(_name: string, _value: string): void {}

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

  querySelector(selector: string): FakeElement | null {
    const wantClass = selector.startsWith('.') ? selector.slice(1) : null;
    for (const child of this.children) {
      if (wantClass && child.classes.has(wantClass)) return child;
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

  dispatchClick(): void {
    const ev = { type: 'click', target: this, stopPropagation: () => {}, preventDefault: () => {} };
    for (const fn of this.listeners.get('click') ?? []) fn(ev);
  }

  contains(target: unknown): boolean {
    if (target === this) return true;
    return this.children.some((c) => c.contains(target));
  }
}

function installHudDomStub(omitChronicle = false): {
  elementsById: Map<string, FakeElement>;
  cleanup: () => void;
} {
  const elementsById = new Map<string, FakeElement>();
  const origDocument = (globalThis as { document?: unknown }).document;
  const origWindow = (globalThis as { window?: unknown }).window;

  const fakeDocument = {
    activeElement: null,
    createElement: (tag: string) => new FakeElement(tag),
    getElementById: (id: string) => {
      if (omitChronicle && id === 'chronicle') return null;
      let el = elementsById.get(id);
      if (!el) {
        el = new FakeElement(id.startsWith('btn-') ? 'button' : id === 'chronicle' ? 'aside' : 'div');
        if (id === 'chronicle') el.classList.add('hidden');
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

  return {
    elementsById,
    cleanup: () => {
      if (origDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true, writable: true });
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
    },
  };
}

const noopCallbacks: HudCallbacks = {
  onAction: () => {},
  onRadialCategory: () => {},
  onRadialBuild: () => {},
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
};

describe('Hud #chronicle DOM integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders active entry, queue count badge, advances on click and expires on updateChronicle', () => {
    const stub = installHudDomStub(false);
    try {
      const hud = new Hud(noopCallbacks);
      const el = stub.elementsById.get('chronicle')!;
      expect(el.classList.contains('hidden')).toBe(true);
      expect(hud.chronicleState()).toEqual({ active: null, pendingCount: 0 });

      const first = makeEntry({ id: 'm1', title: 'Prima cronică', joke: 'Glumă unu' });
      const second = makeEntry({
        id: 'c2',
        faction: 'dobrogea',
        factionName: 'Dobrogea',
        color: '#2c8899',
        title: 'A doua cronică',
        joke: 'Glumă doi',
        tone: 'church',
      });

      expect(hud.pushChronicle(first, 1000)).toBe(true);
      expect(el.classList.contains('hidden')).toBe(false);
      expect(el.dataset.tone).toBe('monument');
      expect(el.styleMap.get('--chronicle-accent')).toBe('#d48b28');
      expect(el.querySelector('.chronicle-title')?.textContent).toBe('Prima cronică');
      expect(el.querySelector('.chronicle-joke')?.textContent).toBe('Glumă unu');
      expect(el.querySelector('.chronicle-queue')).toBeNull();
      expect(hud.chronicleState()).toEqual({ active: first, pendingCount: 0 });

      expect(hud.pushChronicle(second, 1100)).toBe(true);
      expect(el.querySelector('.chronicle-queue')?.textContent).toBe('+1 în coadă');
      expect(hud.chronicleState()).toEqual({ active: first, pendingCount: 1 });

      // Click dismisses active and advances immediately using performance.now()
      vi.spyOn(performance, 'now').mockReturnValue(1500);
      el.dispatchClick();
      expect(hud.chronicleState()).toEqual({ active: second, pendingCount: 0 });
      expect(el.classList.contains('hidden')).toBe(false);
      expect(el.dataset.tone).toBe('church');
      expect(el.styleMap.get('--chronicle-accent')).toBe('#2c8899');
      expect(el.querySelector('.chronicle-title')?.textContent).toBe('A doua cronică');
      expect(el.querySelector('.chronicle-queue')).toBeNull();

      // Update before expiry keeps second visible; at 1500 + 6500 hides #chronicle
      hud.updateChronicle(1500 + CHRONICLE_DEFAULT_MS - 1);
      expect(el.classList.contains('hidden')).toBe(false);
      hud.updateChronicle(1500 + CHRONICLE_DEFAULT_MS);
      expect(el.classList.contains('hidden')).toBe(true);
      expect(el.children).toHaveLength(0);
      expect(el.dataset.tone).toBeUndefined();
      expect(hud.chronicleState()).toEqual({ active: null, pendingCount: 0 });

      // Push and clear via clearChronicle() and destroy()
      hud.pushChronicle(first, 9000);
      expect(el.classList.contains('hidden')).toBe(false);
      hud.clearChronicle();
      expect(el.classList.contains('hidden')).toBe(true);
      expect(hud.chronicleState()).toEqual({ active: null, pendingCount: 0 });

      hud.pushChronicle(first, 9500);
      expect(el.classList.contains('hidden')).toBe(false);
      hud.destroy();
      expect(el.classList.contains('hidden')).toBe(true);
      expect(hud.chronicleState()).toEqual({ active: null, pendingCount: 0 });
    } finally {
      stub.cleanup();
    }
  });

  it('operates gracefully when #chronicle is absent from minimal DOM fixtures', () => {
    const stub = installHudDomStub(true);
    try {
      const hud = new Hud(noopCallbacks);
      const entry = makeEntry({ id: 'headless-dom' });
      expect(hud.pushChronicle(entry, 100)).toBe(true);
      expect(hud.chronicleState()).toEqual({ active: entry, pendingCount: 0 });
      hud.updateChronicle(100 + CHRONICLE_DEFAULT_MS);
      expect(hud.chronicleState()).toEqual({ active: null, pendingCount: 0 });
      hud.clearChronicle();
      hud.destroy();
    } finally {
      stub.cleanup();
    }
  });
});
