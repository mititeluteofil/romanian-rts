import type { BuildingCategory, BuildingKind } from '../data/buildings';
import { ChronicleQueue, type ChronicleEntry } from './chronicle';
import { armTwoTap } from './confirm';
import { RadialBuildMenu, type RadialMenuState } from './radialMenu';

const BUBBLE_MS = 2200;

interface Bubble {
  readonly el: HTMLDivElement;
  expiresAt: number;
}

interface ActionButtonNode {
  readonly button: HTMLButtonElement;
  readonly label: HTMLSpanElement;
  small: HTMLElement | null;
}

export interface ActionButton {
  readonly id: string;
  readonly label: string;
  /** Small second line, usually the price. */
  readonly detail?: string;
  readonly enabled: boolean;
  readonly primary?: boolean;
}

export interface HudObjectiveLine {
  readonly text: string;
  readonly done?: boolean;
  readonly kind?: 'primary' | 'bonus' | 'meta';
}

export interface HaraciPrompt {
  readonly amount: number;
  readonly food: string;
  readonly secondsLeft: number;
  readonly canPay: boolean;
}

export interface HudCallbacks {
  readonly onAction: (id: string) => void;
  readonly onRadialCategory: (cat: BuildingCategory) => void;
  readonly onRadialBuild: (kind: BuildingKind) => void;
  readonly onRadialJumpBuilding?: (buildingId: number) => void;
  readonly onRadialBack: () => void;
  readonly onRadialClose: () => void;
  readonly onHaraci: (pay: boolean) => void;
  readonly onRotate?: (delta: -1 | 1) => void;
  readonly onBoxSelect: () => void;
  readonly onIdlePeasant: () => void;
  readonly onPause: () => void;
  readonly onSpeed: () => void;
  readonly onSave: () => void;
  readonly onMute: () => void;
  readonly onMenu: () => void;
  readonly onAbandon?: () => void;
}

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id} in index.html`);
  return el as T;
}

/**
 * HTML overlay on top of the game canvas. Menus and text live in the DOM
 * (crisp diacritics, easy layout); only the world itself is drawn by Phaser.
 * Every setter is cheap to call each frame: the DOM is touched only on change.
 */
export class Hud {
  readonly minimapCanvas = byId<HTMLCanvasElement>('minimap');
  private readonly factionDot = byId<HTMLSpanElement>('hud-faction-dot');
  private readonly title = byId<HTMLSpanElement>('hud-title');
  private readonly stock = byId<HTMLSpanElement>('hud-stock');
  private readonly region = byId<HTMLDivElement>('hud-region');
  private readonly objective = byId<HTMLDivElement>('hud-objective');
  private readonly selection = byId<HTMLDivElement>('hud-selection');
  private readonly toastEl = byId<HTMLDivElement>('toast');
  private readonly actions = byId<HTMLDivElement>('actions');
  private readonly debug = byId<HTMLDivElement>('debug');
  private readonly bubbleLayer = byId<HTMLDivElement>('bubbles');
  private readonly rotLeftBtn = document.getElementById('btn-rot-left') as HTMLButtonElement | null;
  private readonly rotRightBtn = document.getElementById('btn-rot-right') as HTMLButtonElement | null;
  private readonly boxBtn = byId<HTMLButtonElement>('btn-box');
  private readonly idleBtn = byId<HTMLButtonElement>('btn-idle');
  private readonly pauseBtn = byId<HTMLButtonElement>('btn-pause');
  private readonly speedBtn = byId<HTMLButtonElement>('btn-speed');
  private readonly saveBtn = byId<HTMLButtonElement>('btn-save');
  private readonly muteBtn = byId<HTMLButtonElement>('btn-mute');
  private readonly menuBtn = byId<HTMLButtonElement>('btn-menu');
  private readonly pauseBanner = byId<HTMLDivElement>('pause-banner');
  private readonly resumeBtn = byId<HTMLButtonElement>('btn-resume');
  private readonly abandonBtn = document.getElementById('btn-abandon') as HTMLButtonElement | null;
  private readonly haraciBox = byId<HTMLDivElement>('haraci-box');
  private readonly haraciText = byId<HTMLDivElement>('haraci-text');
  private readonly haraciTimer = byId<HTMLDivElement>('haraci-timer');
  private readonly haraciYesBtn = byId<HTMLButtonElement>('btn-haraci-yes');
  private readonly haraciNoBtn = byId<HTMLButtonElement>('btn-haraci-no');
  private readonly chronicleEl = document.getElementById('chronicle') as HTMLElement | null;
  private readonly chronicle = new ChronicleQueue();
  private renderedChronicleActive: ChronicleEntry | null = null;
  private renderedChroniclePending = -1;
  private readonly radial: RadialBuildMenu;
  private readonly bubbles = new Map<string, Bubble>();
  private readonly ac = new AbortController();
  private actionsKey = '';
  private actionsIdsKey = '';
  private actionNodes: ActionButtonNode[] = [];
  private objectiveKey = '';
  private toastUntil = Infinity;

  constructor(callbacks: HudCallbacks) {
    const signal = this.ac.signal;
    this.radial = new RadialBuildMenu(byId('radial-menu'), {
      onSelectCategory: (cat) => callbacks.onRadialCategory(cat),
      onSelectBuilding: (kind) => callbacks.onRadialBuild(kind),
      onSelectBuiltBuilding: (buildingId) => callbacks.onRadialJumpBuilding?.(buildingId),
      onBack: () => callbacks.onRadialBack(),
      onClose: () => callbacks.onRadialClose(),
    });
    this.actions.addEventListener(
      'click',
      (event) => {
        const button = (event.target as HTMLElement).closest('button');
        if (button && !button.disabled && button.dataset.action) callbacks.onAction(button.dataset.action);
      },
      { signal },
    );
    this.rotLeftBtn?.addEventListener('click', () => callbacks.onRotate?.(-1), { signal });
    this.rotRightBtn?.addEventListener('click', () => callbacks.onRotate?.(1), { signal });
    this.boxBtn.addEventListener('click', () => callbacks.onBoxSelect(), { signal });
    this.idleBtn.addEventListener('click', () => callbacks.onIdlePeasant(), { signal });
    this.pauseBtn.addEventListener('click', () => callbacks.onPause(), { signal });
    this.resumeBtn.addEventListener('click', () => callbacks.onPause(), { signal });
    if (this.abandonBtn) {
      armTwoTap(this.abandonBtn, 'Sigur? Atinge iar ca să ștergi', () => callbacks.onAbandon?.(), signal);
    }
    this.speedBtn.addEventListener('click', () => callbacks.onSpeed(), { signal });
    this.saveBtn.addEventListener('click', () => callbacks.onSave(), { signal });
    this.muteBtn.addEventListener('click', () => callbacks.onMute(), { signal });
    this.menuBtn.addEventListener('click', () => callbacks.onMenu(), { signal });
    this.haraciYesBtn.addEventListener('click', () => callbacks.onHaraci(true), { signal });
    this.haraciNoBtn.addEventListener('click', () => callbacks.onHaraci(false), { signal });
    this.chronicleEl?.addEventListener(
      'click',
      () => {
        if (this.chronicle.dismissActive(performance.now())) this.renderChronicle();
      },
      { signal },
    );
  }

  destroy(): void {
    this.ac.abort();
    this.radial.destroy();
    for (const b of this.bubbles.values()) b.el.remove();
    this.bubbles.clear();
    this.actionsKey = '';
    this.actionsIdsKey = '';
    this.actionNodes = [];
    this.actions.replaceChildren();
    this.objectiveKey = '';
    this.objective.textContent = '';
    this.pauseBanner.classList.add('hidden');
    this.setOnline(false);
    this.haraciBox.classList.add('hidden');
    this.hideToast();
    this.clearChronicle();
  }

  private static set(el: HTMLElement, text: string): void {
    if (el.textContent !== text) el.textContent = text;
  }

  setFactionColor(hex: number): void {
    this.factionDot.style.setProperty('--faction-color', `#${hex.toString(16).padStart(6, '0')}`);
  }

  setTitle(text: string): void {
    Hud.set(this.title, text);
  }

  setStock(text: string): void {
    Hud.set(this.stock, text);
  }

  setRegion(text: string): void {
    Hud.set(this.region, text);
  }

  setObjective(text: string): void {
    const hadStructured = this.objectiveKey !== '' || this.objective.children.length > 0;
    this.objectiveKey = '';
    if (hadStructured) {
      this.objective.textContent = text;
    } else {
      Hud.set(this.objective, text);
    }
  }

  /** Render structured campaign checklist lines with dirty-key caching (zero DOM churn on identical frames). */
  setObjectiveLines(lines: readonly HudObjectiveLine[]): void {
    let key = 'L:';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      key += `${i > 0 ? '\x1e' : ''}${line.kind ?? 'primary'}\x1f${line.done ? '1' : '0'}\x1f${line.text}`;
    }
    if (key === this.objectiveKey) return;
    this.objectiveKey = key;

    const rows = lines.map((line) => {
      const kind = line.kind ?? 'primary';
      const row = document.createElement('div');
      row.className = `hud-obj-row ${kind}`;
      if (line.done) row.classList.add('done');
      row.dataset.kind = kind;
      row.textContent = line.text;
      return row;
    });
    this.objective.replaceChildren(...rows);
  }

  setSelection(text: string): void {
    Hud.set(this.selection, text);
  }

  setDebug(text: string): void {
    Hud.set(this.debug, text);
  }

  setBoxSelect(active: boolean): void {
    this.boxBtn.classList.toggle('active', active);
  }

  setIdleCount(count: number): void {
    Hud.set(this.idleBtn, `Liberi: ${count}`);
    this.idleBtn.disabled = count === 0;
  }

  setPaused(paused: boolean): void {
    Hud.set(this.pauseBtn, paused ? 'Continuă' : 'Pauză');
    this.pauseBtn.classList.toggle('active', paused);
    this.pauseBanner.classList.toggle('hidden', !paused);
  }

  /** Online matches share one clock and are not saved: hide pause, speed and save. */
  setOnline(online: boolean): void {
    for (const btn of [this.pauseBtn, this.speedBtn, this.saveBtn]) btn.classList.toggle('hidden', online);
  }

  setSpeed(speed: number): void {
    Hud.set(this.speedBtn, `${speed}×`);
    this.speedBtn.classList.toggle('active', speed > 1);
  }

  setMuted(muted: boolean): void {
    Hud.set(this.muteBtn, muted ? 'Mut' : 'Sonor');
    this.muteBtn.classList.toggle('muted', muted);
  }

  /** Persistent corner prompt with live countdown and Yes / No tribute buttons. */
  setHaraci(prompt: HaraciPrompt | null): void {
    if (!prompt) {
      this.haraciBox.classList.add('hidden');
      this.haraciBox.classList.remove('urgent');
      return;
    }
    this.haraciBox.classList.remove('hidden');
    this.haraciBox.classList.toggle('urgent', prompt.secondsLeft <= 10);
    Hud.set(this.haraciText, `Haraci Poartă: ${prompt.amount} ${prompt.food}`);
    Hud.set(this.haraciTimer, `Timp rămas: ${prompt.secondsLeft} s`);
    Hud.set(this.haraciYesBtn, 'Da, plătesc');
    this.haraciYesBtn.disabled = !prompt.canPay;
    Hud.set(this.haraciNoBtn, 'Nu plătesc');
  }

  /** Replace or patch the action bar; DOM is updated only when buttons actually change. */
  setActions(buttons: readonly ActionButton[]): void {
    const key = JSON.stringify(buttons);
    if (key === this.actionsKey) return;
    this.actionsKey = key;

    const idsKey = buttons.length === 0 ? '' : `${buttons.length}\0${buttons.map((b) => b.id).join('\0')}`;
    if (idsKey === this.actionsIdsKey && this.canPatchActions(buttons.length)) {
      for (let i = 0; i < buttons.length; i++) {
        Hud.patchActionNode(this.actionNodes[i]!, buttons[i]!);
      }
      return;
    }

    this.actionsIdsKey = idsKey;
    this.actionNodes = buttons.map((b) => Hud.createActionNode(b));
    this.actions.replaceChildren(...this.actionNodes.map((n) => n.button));
  }

  private canPatchActions(count: number): boolean {
    if (this.actionNodes.length !== count || this.actions.children.length !== count) return false;
    for (let i = 0; i < count; i++) {
      if (this.actions.children[i] !== this.actionNodes[i]!.button) return false;
    }
    return true;
  }

  private static createActionNode(action: ActionButton): ActionButtonNode {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.action = action.id;
    const label = document.createElement('span');
    button.appendChild(label);
    const node: ActionButtonNode = { button, label, small: null };
    Hud.patchActionNode(node, action);
    return node;
  }

  private static patchActionNode(node: ActionButtonNode, action: ActionButton): void {
    if (node.button.disabled !== !action.enabled) node.button.disabled = !action.enabled;
    node.button.classList.toggle('primary', Boolean(action.primary));
    Hud.set(node.label, action.label);
    if (action.detail) {
      if (!node.small) {
        node.small = document.createElement('small');
        node.button.appendChild(node.small);
      }
      Hud.set(node.small, action.detail);
    } else if (node.small) {
      node.small.remove();
      node.small = null;
    }
  }

  /** Show a message above the action bar. `ms` omitted = until replaced. */
  toast(text: string, now: number, ms?: number): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('hidden');
    this.toastUntil = ms === undefined ? Infinity : now + ms;
  }

  hideToast(): void {
    this.toastEl.classList.add('hidden');
    this.toastUntil = Infinity;
  }

  /** Enqueue a global milestone/satire card into the Cronica side-banner queue. */
  pushChronicle(entry: ChronicleEntry, nowMs: number): boolean {
    const added = this.chronicle.enqueue(entry, nowMs);
    this.renderChronicle();
    return added;
  }

  /** Advance expired Cronica banners and sync the DOM card if state changed. */
  updateChronicle(nowMs: number): void {
    if (this.chronicle.tick(nowMs)) this.renderChronicle();
  }

  /** Clear active and pending Cronica entries and hide the banner. */
  clearChronicle(): void {
    this.chronicle.clear();
    this.renderChronicle();
  }

  chronicleState(): { active: ChronicleEntry | null; pendingCount: number } {
    return {
      active: this.chronicle.active,
      pendingCount: this.chronicle.pendingCount,
    };
  }

  private renderChronicle(): void {
    const el = this.chronicleEl;
    if (!el) return;
    const active = this.chronicle.active;
    const pending = this.chronicle.pendingCount;
    if (active === this.renderedChronicleActive && pending === this.renderedChroniclePending) return;
    this.renderedChronicleActive = active;
    this.renderedChroniclePending = pending;

    if (!active) {
      el.classList.add('hidden');
      delete el.dataset.tone;
      el.style.removeProperty('--chronicle-accent');
      el.replaceChildren();
      return;
    }

    el.classList.remove('hidden');
    el.dataset.tone = active.tone;
    el.style.setProperty('--chronicle-accent', active.color);

    const head = document.createElement('div');
    head.className = 'chronicle-head';

    const badge = document.createElement('span');
    badge.className = 'chronicle-badge';
    badge.textContent = `Cronica · ${active.factionName}`;
    head.appendChild(badge);

    const meta = document.createElement('span');
    meta.className = 'chronicle-meta';
    if (pending > 0) {
      const queuePill = document.createElement('span');
      queuePill.className = 'chronicle-queue';
      queuePill.textContent = `+${pending} în coadă`;
      meta.appendChild(queuePill);
    }
    const closeIcon = document.createElement('span');
    closeIcon.className = 'chronicle-close';
    closeIcon.setAttribute('aria-hidden', 'true');
    closeIcon.textContent = '×';
    meta.appendChild(closeIcon);
    head.appendChild(meta);

    const titleEl = document.createElement('div');
    titleEl.className = 'chronicle-title';
    titleEl.textContent = active.title;

    const jokeEl = document.createElement('div');
    jokeEl.className = 'chronicle-joke';
    jokeEl.textContent = active.joke;

    const hintEl = document.createElement('div');
    hintEl.className = 'chronicle-hint';
    hintEl.textContent = pending > 0 ? 'Atinge pentru următoarea' : 'Atinge pentru a închide';

    el.replaceChildren(head, titleEl, jokeEl, hintEl);
  }

  /** Speech bubble anchored to a key ("u12" for a unit, "b3" for a building). */
  say(key: string, text: string, now: number): void {
    let bubble = this.bubbles.get(key);
    if (!bubble) {
      const el = document.createElement('div');
      el.className = 'bubble';
      this.bubbleLayer.appendChild(el);
      bubble = { el, expiresAt: 0 };
      this.bubbles.set(key, bubble);
    }
    bubble.el.textContent = text;
    bubble.expiresAt = now + BUBBLE_MS;
  }

  setRadial(state: RadialMenuState): void {
    this.radial.setState(state);
  }

  isRadialOpen(): boolean {
    return this.radial.isOpen();
  }

  containsRadialTarget(target: EventTarget | null): boolean {
    return this.radial.contains(target);
  }

  focusRadial(direction: 1 | -1 = 1): boolean {
    return this.radial.focusNext(direction);
  }

  /** Reposition bubbles (clamped inside viewport margins), expire old ones and the toast. */
  update(
    now: number,
    screenPosition: (key: string) => { x: number; y: number } | undefined,
    radialAnchor?: { x: number; y: number } | null,
  ): void {
    if (now > this.toastUntil) this.hideToast();
    this.updateChronicle(now);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (const [key, bubble] of this.bubbles) {
      const pos = now < bubble.expiresAt ? screenPosition(key) : undefined;
      if (!pos) {
        bubble.el.remove();
        this.bubbles.delete(key);
        continue;
      }
      const halfW = Math.min(vw * 0.45, Math.max(40, bubble.el.offsetWidth / 2));
      const clampedX = Math.max(halfW + 8, Math.min(vw - halfW - 8, pos.x));
      const clampedY = Math.max(48, Math.min(vh - 16, pos.y));
      bubble.el.style.transform = `translate(calc(${clampedX.toFixed(1)}px - 50%), calc(${clampedY.toFixed(1)}px - 100% - 10px))`;
    }
    if (this.radial.isOpen()) {
      this.radial.setAnchor(radialAnchor ?? null, vw, vh);
    }
  }
}
