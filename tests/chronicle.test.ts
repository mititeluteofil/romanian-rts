import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHRONICLE_DEFAULT_MS,
  ChronicleQueue,
  MAX_CHRONICLE_QUEUE,
  type ChronicleEntry,
} from '../src/ui/chronicle';
import { initCampaign } from '../src/ui/campaign';
import { recordMissionResult } from '../src/save';
import { Hud, type HudCallbacks, type HudObjectiveLine } from '../src/ui/hud';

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
  readonly attributes = new Map<string, string>();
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

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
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
    const wantTag = !wantClass ? selector.toLowerCase() : null;
    for (const child of this.children) {
      if (wantClass ? child.classes.has(wantClass) : child.tagName === wantTag) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  closest(selector: string): FakeElement | null {
    const wantTag = selector.toLowerCase();
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.tagName === wantTag) return cur;
      cur = cur.parentNode;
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
    let cur: FakeElement | null = this;
    while (cur) {
      for (const fn of cur.listeners.get('click') ?? []) fn(ev);
      cur = cur.parentNode;
    }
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

describe('Hud #actions in-place patching across cooldown ticks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Symptom: Hud.setActions() called replaceChildren() on every cooldown tick, detaching sibling buttons mid-click.
  it('patches label, detail <small>, primary class and disabled state in-place without replacing <button> DOM nodes, and rebuilds on id changes', () => {
    const stub = installHudDomStub(false);
    try {
      const onAction = vi.fn();
      const hud = new Hud({ ...noopCallbacks, onAction });
      const actionsEl = stub.elementsById.get('actions')!;

      hud.setActions([
        { id: 'blessing', label: 'Slujbă de protecție', detail: '45s', enabled: false },
        { id: 'research:clopot_alarma', label: 'Clopot de alarmă', detail: '40 🙏', enabled: true, primary: true },
      ]);

      expect(actionsEl.children).toHaveLength(2);
      const blessingBtn = actionsEl.children[0]!;
      const bellBtn = actionsEl.children[1]!;
      expect(blessingBtn.dataset.action).toBe('blessing');
      expect(blessingBtn.disabled).toBe(true);
      expect(blessingBtn.classList.contains('primary')).toBe(false);
      expect(blessingBtn.querySelector('small')?.textContent).toBe('45s');
      expect(bellBtn.dataset.action).toBe('research:clopot_alarma');
      expect(bellBtn.disabled).toBe(false);
      expect(bellBtn.classList.contains('primary')).toBe(true);

      const replaceSpy = vi.spyOn(actionsEl, 'replaceChildren');

      // Identical frame -> fast-path touches zero DOM
      hud.setActions([
        { id: 'blessing', label: 'Slujbă de protecție', detail: '45s', enabled: false },
        { id: 'research:clopot_alarma', label: 'Clopot de alarmă', detail: '40 🙏', enabled: true, primary: true },
      ]);
      expect(replaceSpy).not.toHaveBeenCalled();
      expect(actionsEl.children[0]).toBe(blessingBtn);
      expect(actionsEl.children[1]).toBe(bellBtn);

      // Cooldown tick + state change with identical button IDs -> patches in-place without replaceChildren
      hud.setActions([
        { id: 'blessing', label: 'Slujbă de protecție', detail: '44s', enabled: true, primary: true },
        { id: 'research:clopot_alarma', label: 'Clopot de alarmă', detail: '40 🙏', enabled: true, primary: true },
      ]);
      expect(replaceSpy).not.toHaveBeenCalled();
      expect(actionsEl.children[0]).toBe(blessingBtn);
      expect(actionsEl.children[1]).toBe(bellBtn);
      expect(blessingBtn.disabled).toBe(false);
      expect(blessingBtn.classList.contains('primary')).toBe(true);
      expect(blessingBtn.querySelector('small')?.textContent).toBe('44s');
      expect(blessingBtn.textContent).toBe('Slujbă de protecție44s');

      // Click delegation still works on patched button & sibling (including clicking inside <small>)
      blessingBtn.dispatchClick();
      (bellBtn.querySelector('small') ?? bellBtn).dispatchClick();
      expect(onAction).toHaveBeenNthCalledWith(1, 'blessing');
      expect(onAction).toHaveBeenNthCalledWith(2, 'research:clopot_alarma');

      // Detail removed, label updated, and primary cleared in-place
      hud.setActions([
        { id: 'blessing', label: 'Slujbă pregătită', enabled: true, primary: false },
        { id: 'research:clopot_alarma', label: 'Clopot de alarmă', detail: '40 🙏', enabled: false },
      ]);
      expect(replaceSpy).not.toHaveBeenCalled();
      expect(actionsEl.children[0]).toBe(blessingBtn);
      expect(actionsEl.children[1]).toBe(bellBtn);
      expect(blessingBtn.querySelector('small')).toBeNull();
      expect(blessingBtn.textContent).toBe('Slujbă pregătită');
      expect(blessingBtn.classList.contains('primary')).toBe(false);
      expect(bellBtn.disabled).toBe(true);
      expect(bellBtn.classList.contains('primary')).toBe(false);

      // Detail added back in-place
      hud.setActions([
        { id: 'blessing', label: 'Slujbă pregătită', detail: '40 🙏', enabled: true },
        { id: 'research:clopot_alarma', label: 'Clopot de alarmă', detail: '40 🙏', enabled: false },
      ]);
      expect(replaceSpy).not.toHaveBeenCalled();
      expect(actionsEl.children[0]).toBe(blessingBtn);
      expect(blessingBtn.querySelector('small')?.textContent).toBe('40 🙏');
      expect(blessingBtn.textContent).toBe('Slujbă pregătită40 🙏');

      // Reordering IDs -> rebuilds cleanly
      hud.setActions([
        { id: 'research:clopot_alarma', label: 'Clopot de alarmă', detail: '40 🙏', enabled: true },
        { id: 'blessing', label: 'Slujbă pregătită', detail: '40 🙏', enabled: true },
      ]);
      expect(replaceSpy).toHaveBeenCalledTimes(1);
      expect(actionsEl.children).toHaveLength(2);
      expect(actionsEl.children[0]).not.toBe(bellBtn);
      expect(actionsEl.children[0]!.dataset.action).toBe('research:clopot_alarma');
      expect(actionsEl.children[1]!.dataset.action).toBe('blessing');

      // Adding an ID -> rebuilds cleanly
      const reorderedFirst = actionsEl.children[0]!;
      hud.setActions([
        { id: 'research:clopot_alarma', label: 'Clopot de alarmă', detail: '40 🙏', enabled: true },
        { id: 'blessing', label: 'Slujbă pregătită', detail: '40 🙏', enabled: true },
        { id: 'vedenie', label: 'Vedenie', detail: '35 Credință · 15s', enabled: true },
      ]);
      expect(replaceSpy).toHaveBeenCalledTimes(2);
      expect(actionsEl.children).toHaveLength(3);
      expect(actionsEl.children[0]).not.toBe(reorderedFirst);
      expect(actionsEl.children[2]!.dataset.action).toBe('vedenie');

      // Removing an ID -> rebuilds cleanly
      hud.setActions([
        { id: 'vedenie', label: 'Vedenie', detail: '35 Credință · 15s', enabled: true },
      ]);
      expect(replaceSpy).toHaveBeenCalledTimes(3);
      expect(actionsEl.children).toHaveLength(1);
      expect(actionsEl.children[0]!.dataset.action).toBe('vedenie');
    } finally {
      stub.cleanup();
    }
  });
});

describe('Task 3: Chronicle campaign tone & Hud.setObjectiveLines() checklist', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports tone="campaign" in ChronicleQueue and renders data-tone="campaign" on #chronicle', () => {
    const queue = new ChronicleQueue();
    const beat = makeEntry({
      id: 'm1_intro',
      faction: 'dobrogea',
      factionName: 'Dobrogea',
      color: '#2c8899',
      title: 'Ovidiu pe șezlong',
      joke: 'Până vine poșta de la Roma, ridică Cherhanaua!',
      tone: 'campaign',
    });
    expect(queue.enqueue(beat, 100)).toBe(true);
    expect(queue.active?.tone).toBe('campaign');

    const stub = installHudDomStub(false);
    try {
      const hud = new Hud(noopCallbacks);
      const el = stub.elementsById.get('chronicle')!;
      expect(hud.pushChronicle(beat, 200)).toBe(true);
      expect(el.classList.contains('hidden')).toBe(false);
      expect(el.dataset.tone).toBe('campaign');
      expect(el.querySelector('.chronicle-title')?.textContent).toBe('Ovidiu pe șezlong');
      hud.destroy();
    } finally {
      stub.cleanup();
    }
  });

  it('renders structured .hud-obj-row checklist lines with dirty-key caching and clean reversion to setObjective()', () => {
    const stub = installHudDomStub(false);
    try {
      const hud = new Hud(noopCallbacks);
      const objEl = stub.elementsById.get('hud-objective')!;
      const replaceSpy = vi.spyOn(objEl, 'replaceChildren');

      const lines: readonly HudObjectiveLine[] = [
        { text: '☑ Construiește o Cherhana (1/1)', done: true, kind: 'primary' },
        { text: '☐ Construiește un Poligon (0/1)', done: false, kind: 'primary' },
        { text: '☆ Bilet la șezlong (0/1)', done: false, kind: 'bonus' },
        { text: 'Val următor: 45s', kind: 'meta' },
      ];

      hud.setObjectiveLines(lines);
      expect(replaceSpy).toHaveBeenCalledTimes(1);
      expect(objEl.children).toHaveLength(4);

      const firstRow = objEl.children[0]!;
      const secondRow = objEl.children[1]!;
      const bonusRow = objEl.children[2]!;
      const metaRow = objEl.children[3]!;

      expect(firstRow.classList.contains('hud-obj-row')).toBe(true);
      expect(firstRow.classList.contains('done')).toBe(true);
      expect(firstRow.dataset.kind).toBe('primary');
      expect(firstRow.textContent).toBe('☑ Construiește o Cherhana (1/1)');

      expect(secondRow.classList.contains('done')).toBe(false);
      expect(secondRow.dataset.kind).toBe('primary');

      expect(bonusRow.dataset.kind).toBe('bonus');
      expect(bonusRow.classList.contains('bonus')).toBe(true);
      expect(bonusRow.classList.contains('done')).toBe(false);

      expect(metaRow.dataset.kind).toBe('meta');
      expect(metaRow.classList.contains('meta')).toBe(true);

      // Calling again with identical lines -> ZERO DOM mutation!
      hud.setObjectiveLines([
        { text: '☑ Construiește o Cherhana (1/1)', done: true, kind: 'primary' },
        { text: '☐ Construiește un Poligon (0/1)', done: false, kind: 'primary' },
        { text: '☆ Bilet la șezlong (0/1)', done: false, kind: 'bonus' },
        { text: 'Val următor: 45s', kind: 'meta' },
      ]);
      expect(replaceSpy).toHaveBeenCalledTimes(1);
      expect(objEl.children[0]).toBe(firstRow);

      // Updating bonus to done -> re-renders cleanly
      hud.setObjectiveLines([
        { text: '☑ Construiește o Cherhana (1/1)', done: true, kind: 'primary' },
        { text: '☐ Construiește un Poligon (0/1)', done: false, kind: 'primary' },
        { text: '★ Bilet la șezlong (1/1)', done: true, kind: 'bonus' },
      ]);
      expect(replaceSpy).toHaveBeenCalledTimes(2);
      expect(objEl.children).toHaveLength(3);
      expect(objEl.children[2]!.classList.contains('done')).toBe(true);

      // Transition back to plain text via setObjective() clears structured children & resets objectiveKey
      hud.setObjective('Țel: dărâmă curțile rivale');
      expect(objEl.children).toHaveLength(0);
      expect(objEl.textContent).toBe('Țel: dărâmă curțile rivale');

      // Calling setObjectiveLines again with the same previous lines re-renders (proves objectiveKey was reset)
      hud.setObjectiveLines([
        { text: '☑ Construiește o Cherhana (1/1)', done: true, kind: 'primary' },
        { text: '☐ Construiește un Poligon (0/1)', done: false, kind: 'primary' },
        { text: '★ Bilet la șezlong (1/1)', done: true, kind: 'bonus' },
      ]);
      expect(replaceSpy).toHaveBeenCalledTimes(3);
      expect(objEl.children).toHaveLength(3);

      // Calling setObjective('') after setObjectiveLines(...) clears .hud-obj-row children cleanly
      hud.setObjective('');
      expect(objEl.children).toHaveLength(0);
      expect(objEl.querySelector('.hud-obj-row')).toBeNull();
      expect(objEl.textContent).toBe('');

      // Even empty-text structured rows are cleared cleanly by setObjective('')
      hud.setObjectiveLines([{ text: '', kind: 'meta' }]);
      expect(objEl.children).toHaveLength(1);
      hud.setObjective('');
      expect(objEl.children).toHaveLength(0);
      expect(objEl.querySelector('.hud-obj-row')).toBeNull();

      // destroy() resets objectiveKey and clears children
      hud.destroy();
      expect(objEl.children).toHaveLength(0);
    } finally {
      stub.cleanup();
    }
  });

  it('initCampaign wires #campaign-panel 7 unlocked cards, briefing, continue/start, and #campaign-result actions', () => {
    const stub = installHudDomStub(false);
    const store = new Map<string, string>();
    Object.assign((globalThis as unknown as { window: Record<string, unknown> }).window, {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, String(v)),
        removeItem: (k: string) => store.delete(k),
      },
    });
    try {
      recordMissionResult('m1_dobrogea', 'normal', true, true);

      const launchMission = vi.fn();
      const returnToMenu = vi.fn();
      const ui = initCampaign({
        difficulty: () => 'greu',
        nickname: () => 'Mihai',
        launchMission,
        returnToMenu,
      });

      const menuBox = stub.elementsById.get('menu-box')!;
      const panel = stub.elementsById.get('campaign-panel')!;
      const openBadge = stub.elementsById.get('campaign-open-badge')!;
      const continueBtn = stub.elementsById.get('btn-campaign-continue')!;
      const listEl = stub.elementsById.get('campaign-list')!;
      const briefingTitle = stub.elementsById.get('campaign-briefing-title')!;
      const startBtn = stub.elementsById.get('btn-campaign-start')!;
      const backBtn = stub.elementsById.get('btn-campaign-back')!;
      const resultOverlay = stub.elementsById.get('campaign-result')!;
      const resultStatus = stub.elementsById.get('campaign-result-status')!;
      const resultNextBtn = stub.elementsById.get('btn-result-next')!;
      const resultRetryBtn = stub.elementsById.get('btn-result-retry')!;
      const resultMenuBtn = stub.elementsById.get('btn-result-menu')!;

      expect(openBadge.textContent).toBe('1/7 ✓ · 1/7 ★');
      expect(continueBtn.textContent).toBe('Continuă campania (M2)');
      expect(listEl.children).toHaveLength(7);

      // Click #btn-campaign-open -> opens panel & enters campaign-mode
      stub.elementsById.get('btn-campaign-open')!.dispatchClick();
      expect(menuBox.classList.contains('campaign-mode')).toBe(true);
      expect(panel.classList.contains('hidden')).toBe(false);
      expect(briefingTitle.textContent).toContain('M2');

      // Click M7 card -> updates .selected & aria-selected in-place without recreating card DOM nodes, updates briefing, launches M7
      const m2Card = listEl.children[1]!;
      const m7Card = listEl.children[6]!;
      expect(m2Card.classList.contains('selected')).toBe(true);
      expect(m2Card.getAttribute('aria-selected')).toBe('true');
      expect(m7Card.classList.contains('selected')).toBe(false);
      expect(m7Card.getAttribute('aria-selected')).toBe('false');

      m7Card.dispatchClick();
      expect(listEl.children[6]).toBe(m7Card);
      expect(listEl.children[1]).toBe(m2Card);
      expect(m2Card.classList.contains('selected')).toBe(false);
      expect(m2Card.getAttribute('aria-selected')).toBe('false');
      expect(m7Card.classList.contains('selected')).toBe(true);
      expect(m7Card.getAttribute('aria-selected')).toBe('true');
      expect(briefingTitle.textContent).toContain('M7');
      startBtn.dispatchClick();
      expect(launchMission).toHaveBeenLastCalledWith('m7_prezent', 'greu', 'Mihai');
      expect(menuBox.classList.contains('campaign-mode')).toBe(false);
      expect(panel.classList.contains('hidden')).toBe(true);

      // Reopen & test continue button -> launches recommended M2
      ui.open();
      continueBtn.dispatchClick();
      expect(launchMission).toHaveBeenLastCalledWith('m2_moldova', 'greu', 'Mihai');

      // Open & close via back button
      ui.open();
      backBtn.dispatchClick();
      expect(panel.classList.contains('hidden')).toBe(true);

      // Show Victory result on M2 -> next button visible and launches M3
      ui.showResult({
        missionId: 'm2_moldova',
        won: true,
        bonusAchieved: true,
        punchline: 'Bojdeuca e salvată!',
      });
      expect(resultOverlay.classList.contains('hidden')).toBe(false);
      expect(resultStatus.textContent).toBe('Victorie! ✓');
      expect(resultNextBtn.classList.contains('hidden')).toBe(false);
      resultNextBtn.dispatchClick();
      expect(launchMission).toHaveBeenLastCalledWith('m3_ardeal', 'greu', 'Mihai');
      expect(resultOverlay.classList.contains('hidden')).toBe(true);

      // Show Victory result on M7 -> next button hidden; retry relaunches M7
      ui.showResult({
        missionId: 'm7_prezent',
        won: true,
        bonusAchieved: false,
        punchline: 'Podium!',
      });
      expect(resultNextBtn.classList.contains('hidden')).toBe(true);
      resultRetryBtn.dispatchClick();
      expect(launchMission).toHaveBeenLastCalledWith('m7_prezent', 'greu', 'Mihai');

      // Show Defeat result on M1 -> next button hidden; menu calls returnToMenu
      ui.showResult({
        missionId: 'm1_dobrogea',
        won: false,
        bonusAchieved: false,
        punchline: 'Au luat umbrelele!',
      });
      expect(resultStatus.textContent).toBe('Înfrângere!');
      expect(resultNextBtn.classList.contains('hidden')).toBe(true);
      resultMenuBtn.dispatchClick();
      expect(resultOverlay.classList.contains('hidden')).toBe(true);
      expect(returnToMenu).toHaveBeenCalledTimes(1);

      // Calling open() while result overlay is visible defensively hides #campaign-result
      ui.showResult({
        missionId: 'm1_dobrogea',
        won: true,
        bonusAchieved: false,
        punchline: 'Încă o dată!',
      });
      expect(resultOverlay.classList.contains('hidden')).toBe(false);
      ui.open();
      expect(resultOverlay.classList.contains('hidden')).toBe(true);
      expect(panel.classList.contains('hidden')).toBe(false);
    } finally {
      stub.cleanup();
    }
  });
});
