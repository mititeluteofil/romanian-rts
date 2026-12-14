import type { BuildingCategory, BuildingCategoryDef, BuildingKind } from '../data/buildings';

export interface RadialBuildingItem {
  readonly kind: BuildingKind;
  readonly name: string;
  readonly costLabel: string;
  readonly description: string;
  readonly thumbnailUrl: string;
  readonly enabled: boolean;
  readonly locked: boolean;
  readonly eraLabel?: string;
  readonly built?: boolean;
  readonly builtBuildingId?: number;
}

export interface RadialMenuState {
  readonly open: boolean;
  readonly activeCategory: BuildingCategory | null;
  readonly categories: readonly BuildingCategoryDef[];
  readonly items: readonly RadialBuildingItem[];
}

export interface RadialLayoutInput {
  readonly anchor: { readonly x: number; readonly y: number } | null;
  readonly itemCount: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly nodeDiameter?: number;
  readonly topSafe?: number;
  readonly bottomSafe?: number;
}

export interface RadialLayoutResult {
  readonly cx: number;
  readonly cy: number;
  readonly ringRadius: number;
  readonly nodes: ReadonlyArray<{ readonly dx: number; readonly dy: number }>;
}

export interface RadialMenuCallbacks {
  readonly onSelectCategory: (cat: BuildingCategory) => void;
  readonly onSelectBuilding: (kind: BuildingKind) => void;
  readonly onSelectBuiltBuilding?: (buildingId: number) => void;
  readonly onBack: () => void;
  readonly onClose: () => void;
}

const DEFAULT_NODE_DIAMETER = 64;
const DEFAULT_TOP_SAFE = 96;
const DEFAULT_BOTTOM_SAFE = 96;
const MIN_RING_RADIUS = 76;
const EDGE_PADDING = 16;
export const OFF_SCREEN_MARGIN = 40;
const TOOLTIP_EDGE_MARGIN = 12;
const TOOLTIP_RING_GAP = 46;
const TOOLTIP_FALLBACK_HEIGHT = 56;
const SVG_NS = 'http://www.w3.org/2000/svg';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Computes screen-clamped center coordinates, dynamic ring radius, and relative
 * node offsets for the floating peasant radial menu.
 */
export function computeRadialLayout(input: RadialLayoutInput): RadialLayoutResult {
  const nodeDiameter = input.nodeDiameter ?? DEFAULT_NODE_DIAMETER;
  const nodeRadius = nodeDiameter / 2;
  const topSafe = input.topSafe ?? DEFAULT_TOP_SAFE;
  const bottomSafe = input.bottomSafe ?? DEFAULT_BOTTOM_SAFE;
  const itemCount = Math.max(0, input.itemCount);

  const minChordRadius =
    itemCount > 1 ? (nodeDiameter + 8) / (2 * Math.sin(Math.PI / itemCount)) : 0;
  const ringRadius = Math.max(MIN_RING_RADIUS, Math.ceil(minChordRadius));
  const margin = ringRadius + nodeRadius + EDGE_PADDING;

  const { anchor, viewportWidth, viewportHeight } = input;
  const anchorOffScreen =
    anchor === null ||
    anchor.x < -OFF_SCREEN_MARGIN ||
    anchor.x > viewportWidth + OFF_SCREEN_MARGIN ||
    anchor.y < -OFF_SCREEN_MARGIN ||
    anchor.y > viewportHeight + OFF_SCREEN_MARGIN;

  const rawX = anchorOffScreen ? viewportWidth / 2 : anchor.x;
  const rawY = anchorOffScreen ? viewportHeight / 2 : anchor.y;

  const cx = clamp(
    rawX,
    Math.min(margin, viewportWidth / 2),
    Math.max(viewportWidth - margin, viewportWidth / 2),
  );
  const cy = clamp(
    rawY,
    Math.min(topSafe + ringRadius + nodeRadius, viewportHeight / 2),
    Math.max(viewportHeight - bottomSafe - ringRadius - nodeRadius, viewportHeight / 2),
  );

  const startAngle = itemCount === 4 ? -Math.PI / 4 : -Math.PI / 2;
  const nodes: Array<{ readonly dx: number; readonly dy: number }> = [];
  for (let i = 0; i < itemCount; i++) {
    const angle = startAngle + (i * 2 * Math.PI) / itemCount;
    nodes.push({
      dx: Math.cos(angle) * ringRadius,
      dy: Math.sin(angle) * ringRadius,
    });
  }

  return { cx, cy, ringRadius, nodes };
}

const CATEGORY_ICON_PATHS: Readonly<Record<BuildingCategory, readonly string[]>> = {
  economie: [
    'M3 10.5 12 3l9 7.5',
    'M5 9.5V20h14V9.5',
    'M9.5 20v-5.5h5V20',
  ],
  militar: [
    'M14.5 17.5 3 6V3h3l11.5 11.5',
    'M13 19l6-6',
    'M16 16l4 4',
    'M14.5 6.5 18 3h3v3l-3.5 3.5',
    'M5 14l4 4',
    'M7 17l-3 3',
  ],
  aparare: [
    'M12 3 4 6.5v5.2c0 4.9 3.4 9.1 8 10.3 4.6-1.2 8-5.4 8-10.3V6.5L12 3Z',
    'M12 8v7',
    'M9 11h6',
  ],
  religie: [
    'M12 3v4',
    'M10 5h4',
    'M8 11a4 4 0 0 1 8 0v9H8v-9Z',
    'M5 20h14',
  ],
  cultura: [
    'M3 9 12 4l9 5H3Z',
    'M6 9v8',
    'M12 9v8',
    'M18 9v8',
    'M4 17h16',
    'M3 20h18',
  ],
};

function createCategoryIcon(category: BuildingCategory): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('radial-cat-icon');

  for (const d of CATEGORY_ICON_PATHS[category]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function serializeStructure(state: RadialMenuState): string {
  if (!state.open) return 'closed';
  if (state.activeCategory === null) {
    return `step1|${state.categories.map((c) => c.id).join(',')}`;
  }
  return `step2|${state.activeCategory}|${state.items.map((item) => item.kind).join(',')}`;
}

export function serializeRadialState(state: RadialMenuState): string {
  if (!state.open) return 'closed';
  const cats = state.categories.map((c) => `${c.id}:${c.label}`).join(',');
  const items = state.items
    .map(
      (item) =>
        `${item.kind}|${item.name}|${item.costLabel}|${item.description}|${item.thumbnailUrl}|${item.enabled ? 1 : 0}|${item.locked ? 1 : 0}|${item.eraLabel ?? ''}|${item.built ? 1 : 0}|${item.builtBuildingId ?? ''}`,
    )
    .join(';');
  return `open|${state.activeCategory ?? ''}|${cats}|${items}`;
}

export function formatRadialTooltip(item: RadialBuildingItem): string {
  const detail = item.built
    ? item.costLabel === 'Șantier'
      ? 'Șantier'
      : 'Construit'
    : item.locked
      ? item.eraLabel
        ? `Deblocat în ${item.eraLabel}`
        : 'Blocat'
      : item.costLabel;
  const base = `${item.name} · ${detail} — ${item.description}`;
  return item.built ? `${base} · Click pentru a sări la monument` : base;
}

/**
 * Two-step floating peasant radial build menu rendered inside `#radial-menu`.
 */
export class RadialBuildMenu {
  private readonly root: HTMLElement;
  private readonly callbacks: RadialMenuCallbacks;
  private readonly anchorEl: HTMLDivElement;
  private readonly ringEl: HTMLDivElement;
  private readonly tooltipEl: HTMLDivElement;
  private readonly ac = new AbortController();

  private nodeEls: HTMLButtonElement[] = [];
  private centerEl: HTMLButtonElement | null = null;
  private nodeByKind = new Map<BuildingKind, HTMLButtonElement>();
  private itemByKind = new Map<BuildingKind, RadialBuildingItem>();
  private activeTooltipKind: BuildingKind | null = null;
  private stateKey = '';
  private structureKey = '';
  private open = false;
  private lastAnchor: { x: number; y: number } | null = null;
  private lastViewportWidth = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
  private lastViewportHeight = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 720;
  private lastLayout: RadialLayoutResult | null = null;
  private lastTransformKey = '';
  private lastViewportKey = '';
  private lastNodeLayoutKey = '';

  constructor(root: HTMLElement, callbacks: RadialMenuCallbacks) {
    this.root = root;
    this.callbacks = callbacks;

    this.anchorEl = document.createElement('div');
    this.anchorEl.className = 'radial-anchor';

    this.ringEl = document.createElement('div');
    this.ringEl.className = 'radial-ring';

    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'radial-tooltip hidden';
    this.tooltipEl.setAttribute('role', 'status');

    this.anchorEl.append(this.ringEl, this.tooltipEl);
    this.root.replaceChildren(this.anchorEl);
    this.root.classList.add('hidden');
    this.root.setAttribute('aria-hidden', 'true');

    this.bindEvents();
  }

  private bindEvents(): void {
    const signal = this.ac.signal;

    this.anchorEl.addEventListener(
      'pointerdown',
      (event) => {
        if ((event.target as HTMLElement | null)?.closest('.radial-node, .radial-center')) {
          event.stopPropagation();
        }
      },
      { signal },
    );

    this.anchorEl.addEventListener(
      'click',
      (event) => {
        const button = (event.target as HTMLElement | null)?.closest('button');
        if (!button) return;
        event.stopPropagation();
        if (button.disabled || button.getAttribute('aria-disabled') === 'true') {
          if (button.dataset.radialBuild) {
            this.updateTooltipForButton(button);
          }
          return;
        }

        const cat = button.dataset.radialCat as BuildingCategory | undefined;
        if (cat) {
          this.callbacks.onSelectCategory(cat);
          return;
        }

        const kind = button.dataset.radialBuild as BuildingKind | undefined;
        if (kind) {
          const item = this.itemByKind.get(kind);
          if (item?.built) {
            if (item.builtBuildingId !== undefined) {
              this.callbacks.onSelectBuiltBuilding?.(item.builtBuildingId);
            }
            return;
          }
          this.callbacks.onSelectBuilding(kind);
          return;
        }

        const centerAction = button.dataset.radialCenter;
        if (centerAction === 'back') {
          this.callbacks.onBack();
        } else if (centerAction === 'close') {
          this.callbacks.onClose();
        }
      },
      { signal },
    );

    this.anchorEl.addEventListener(
      'keydown',
      (event) => {
        if (!this.open) return;
        if (event.code === 'ArrowRight' || event.code === 'ArrowDown') {
          event.preventDefault();
          event.stopPropagation();
          this.focusNext(1);
        } else if (event.code === 'ArrowLeft' || event.code === 'ArrowUp') {
          event.preventDefault();
          event.stopPropagation();
          this.focusNext(-1);
        } else if (event.code === 'Home') {
          const buttons = this.focusableButtons();
          if (buttons.length > 0) {
            event.preventDefault();
            event.stopPropagation();
            buttons[0]!.focus();
          }
        } else if (event.code === 'End') {
          const buttons = this.focusableButtons();
          if (buttons.length > 0) {
            event.preventDefault();
            event.stopPropagation();
            buttons[buttons.length - 1]!.focus();
          }
        } else if (event.code === 'Tab') {
          event.preventDefault();
          event.stopPropagation();
          this.focusNext(event.shiftKey ? -1 : 1);
        }
      },
      { signal },
    );

    this.anchorEl.addEventListener(
      'pointermove',
      (event) => {
        const buildBtn =
          (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-radial-build]') ?? null;
        this.updateTooltipForButton(buildBtn);
      },
      { signal },
    );

    this.anchorEl.addEventListener(
      'pointerleave',
      () => {
        this.hideTooltip();
      },
      { signal },
    );

    this.anchorEl.addEventListener(
      'focusin',
      (event) => {
        const buildBtn =
          (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-radial-build]') ?? null;
        this.updateTooltipForButton(buildBtn);
      },
      { signal },
    );

    this.anchorEl.addEventListener(
      'focusout',
      (event) => {
        const next =
          (event.relatedTarget as HTMLElement | null)?.closest<HTMLButtonElement>('[data-radial-build]') ?? null;
        this.updateTooltipForButton(next);
      },
      { signal },
    );
  }

  private focusableButtons(): HTMLButtonElement[] {
    return this.centerEl ? [...this.nodeEls, this.centerEl] : [...this.nodeEls];
  }

  contains(target: EventTarget | null): boolean {
    return target instanceof Node && this.root.contains(target);
  }

  focusNext(direction: 1 | -1 = 1): boolean {
    if (!this.open) return false;
    const buttons = this.focusableButtons();
    if (buttons.length === 0) return false;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const idx = buttons.indexOf(active as HTMLButtonElement);
    const nextIdx =
      idx === -1
        ? direction > 0
          ? 0
          : buttons.length - 1
        : (idx + direction + buttons.length) % buttons.length;
    buttons[nextIdx]!.focus();
    return true;
  }

  private updateTooltipForButton(button: HTMLButtonElement | null): void {
    const kind = button?.dataset.radialBuild as BuildingKind | undefined;
    if (!kind) {
      this.hideTooltip();
      return;
    }
    this.updateTooltipForKind(kind);
  }

  private updateTooltipForKind(kind: BuildingKind): void {
    const item = this.itemByKind.get(kind);
    if (!item) {
      this.hideTooltip();
      return;
    }
    this.activeTooltipKind = kind;
    const nextText = formatRadialTooltip(item);
    const wasHidden = this.tooltipEl.classList.contains('hidden');
    const textChanged = this.tooltipEl.textContent !== nextText;
    if (textChanged) {
      this.tooltipEl.textContent = nextText;
    }
    this.tooltipEl.classList.remove('hidden');
    if (wasHidden || textChanged) {
      this.updateTooltipPosition();
    }
  }

  private updateTooltipPosition(): void {
    if (this.tooltipEl.classList.contains('hidden')) return;
    const layout =
      this.lastLayout ??
      computeRadialLayout({
        anchor: this.lastAnchor,
        itemCount: this.nodeEls.length,
        viewportWidth: this.lastViewportWidth,
        viewportHeight: this.lastViewportHeight,
      });
    const vw = this.lastViewportWidth;
    const vh = this.lastViewportHeight;
    const rawWidth = this.tooltipEl.offsetWidth;
    const tooltipWidth = rawWidth > 0 ? rawWidth : Math.min(vw * 0.84, 380);
    const rawHeight = this.tooltipEl.offsetHeight;
    const tooltipHeight = rawHeight > 0 ? rawHeight : TOOLTIP_FALLBACK_HEIGHT;
    const halfWidth = tooltipWidth / 2;
    const minCenter = TOOLTIP_EDGE_MARGIN + halfWidth;
    const maxCenter = vw - TOOLTIP_EDGE_MARGIN - halfWidth;
    const clampedCenter = minCenter > maxCenter ? vw / 2 : clamp(layout.cx, minCenter, maxCenter);
    const tooltipDx = clampedCenter - layout.cx;

    const topEdge = layout.cy - layout.ringRadius - TOOLTIP_RING_GAP - tooltipHeight;
    const bottomEdge = layout.cy + layout.ringRadius + TOOLTIP_RING_GAP + tooltipHeight;
    const spaceAbove = layout.cy - layout.ringRadius - TOOLTIP_RING_GAP;
    const spaceBelow = vh - (layout.cy + layout.ringRadius + TOOLTIP_RING_GAP);
    const placeBelow =
      topEdge < TOOLTIP_EDGE_MARGIN &&
      (bottomEdge <= vh - TOOLTIP_EDGE_MARGIN || spaceBelow > spaceAbove);

    this.tooltipEl.style.setProperty('--tooltip-dx', `${tooltipDx.toFixed(1)}px`);
    this.tooltipEl.classList.toggle('below', placeBelow);
  }

  private hideTooltip(): void {
    this.activeTooltipKind = null;
    this.tooltipEl.classList.add('hidden');
    this.tooltipEl.classList.remove('below');
    this.tooltipEl.style.removeProperty('--tooltip-dx');
    this.tooltipEl.textContent = '';
  }

  private patchBuildingButton(btn: HTMLButtonElement, item: RadialBuildingItem): void {
    const isBuilt = Boolean(item.built);
    const isLocked = !isBuilt && item.locked;
    btn.classList.toggle('built', isBuilt);
    btn.classList.toggle('locked', isLocked);
    btn.classList.toggle('unaffordable', !isBuilt && !isLocked && !item.enabled);
    btn.dataset.locked = isLocked ? 'true' : 'false';
    btn.dataset.built = isBuilt ? 'true' : 'false';
    if (!isBuilt && (isLocked || !item.enabled)) {
      btn.setAttribute('aria-disabled', 'true');
    } else {
      btn.removeAttribute('aria-disabled');
    }
    btn.setAttribute('aria-label', item.name);

    const existingThumb = btn.querySelector<HTMLImageElement>('.radial-thumb');
    if (item.thumbnailUrl) {
      if (existingThumb) {
        if (existingThumb.getAttribute('src') !== item.thumbnailUrl) {
          existingThumb.src = item.thumbnailUrl;
        }
      } else {
        const thumb = document.createElement('img');
        thumb.className = 'radial-thumb';
        thumb.src = item.thumbnailUrl;
        thumb.alt = '';
        btn.prepend(thumb);
      }
    } else if (existingThumb) {
      existingThumb.remove();
    }

    const labelEl = btn.querySelector<HTMLSpanElement>('.radial-label');
    if (labelEl && labelEl.textContent !== item.name) {
      labelEl.textContent = item.name;
    }

    const costEl = btn.querySelector<HTMLSpanElement>('.radial-cost');
    if (costEl && costEl.textContent !== item.costLabel) {
      costEl.textContent = item.costLabel;
    }

    const existingBadge = btn.querySelector<HTMLSpanElement>('.radial-built-badge');
    if (isBuilt) {
      if (!existingBadge) {
        const badge = document.createElement('span');
        badge.className = 'radial-built-badge';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = '✓';
        btn.append(badge);
      }
    } else if (existingBadge) {
      existingBadge.remove();
    }
  }

  setState(state: RadialMenuState): void {
    const nextKey = serializeRadialState(state);
    if (nextKey === this.stateKey) return;
    this.stateKey = nextKey;
    this.open = state.open;

    this.root.classList.toggle('hidden', !state.open);
    this.root.setAttribute('aria-hidden', state.open ? 'false' : 'true');

    if (!state.open) {
      this.nodeEls = [];
      this.centerEl = null;
      this.nodeByKind.clear();
      this.itemByKind.clear();
      this.structureKey = 'closed';
      this.lastLayout = null;
      this.lastNodeLayoutKey = '';
      this.hideTooltip();
      this.anchorEl.replaceChildren(this.ringEl, this.tooltipEl);
      return;
    }

    const nextStructKey = serializeStructure(state);
    if (nextStructKey === this.structureKey) {
      if (state.activeCategory === null) {
        for (let i = 0; i < state.categories.length; i++) {
          const cat = state.categories[i]!;
          const btn = this.nodeEls[i];
          if (!btn) continue;
          btn.setAttribute('aria-label', cat.label);
          const labelEl = btn.querySelector<HTMLSpanElement>('.radial-label');
          if (labelEl && labelEl.textContent !== cat.label) {
            labelEl.textContent = cat.label;
          }
        }
      } else {
        for (const item of state.items) {
          this.itemByKind.set(item.kind, item);
          const btn = this.nodeByKind.get(item.kind);
          if (btn) this.patchBuildingButton(btn, item);
        }
        if (this.activeTooltipKind !== null) {
          this.updateTooltipForKind(this.activeTooltipKind);
        }
      }
      return;
    }

    const hadFocus =
      typeof document !== 'undefined' &&
      document.activeElement instanceof Node &&
      this.anchorEl.contains(document.activeElement);

    this.structureKey = nextStructKey;
    this.hideTooltip();
    this.itemByKind.clear();
    this.nodeByKind.clear();

    const nextNodes: HTMLButtonElement[] = [];
    const centerBtn = document.createElement('button');
    centerBtn.type = 'button';
    centerBtn.className = 'radial-center';

    if (state.activeCategory === null) {
      centerBtn.dataset.radialCenter = 'close';
      centerBtn.setAttribute('aria-label', 'Închide');
      centerBtn.textContent = '✕';

      for (const cat of state.categories) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'radial-node';
        btn.dataset.radialCat = cat.id;
        btn.setAttribute('aria-label', cat.label);

        const label = document.createElement('span');
        label.className = 'radial-label';
        label.textContent = cat.label;

        btn.append(createCategoryIcon(cat.id), label);
        nextNodes.push(btn);
      }
    } else {
      centerBtn.dataset.radialCenter = 'back';
      centerBtn.setAttribute('aria-label', 'Înapoi la categorii');
      centerBtn.textContent = '← Înapoi';

      for (const item of state.items) {
        this.itemByKind.set(item.kind, item);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'radial-node';
        btn.dataset.radialBuild = item.kind;

        const label = document.createElement('span');
        label.className = 'radial-label';
        label.textContent = item.name;

        const cost = document.createElement('span');
        cost.className = 'radial-cost';
        cost.textContent = item.costLabel;

        btn.append(label, cost);
        this.patchBuildingButton(btn, item);
        this.nodeByKind.set(item.kind, btn);
        nextNodes.push(btn);
      }
    }

    this.nodeEls = nextNodes;
    this.centerEl = centerBtn;
    this.lastNodeLayoutKey = '';
    this.anchorEl.replaceChildren(this.ringEl, ...nextNodes, centerBtn, this.tooltipEl);
    this.applyLayout();

    if (hadFocus) {
      (this.nodeEls[0] ?? this.centerEl)?.focus();
    }
  }

  setAnchor(
    anchor: { x: number; y: number } | null,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    this.lastAnchor = anchor ? { x: anchor.x, y: anchor.y } : null;
    this.lastViewportWidth = viewportWidth;
    this.lastViewportHeight = viewportHeight;
    if (!this.open) return;
    this.applyLayout();
  }

  private applyLayout(): void {
    const layout = computeRadialLayout({
      anchor: this.lastAnchor,
      itemCount: this.nodeEls.length,
      viewportWidth: this.lastViewportWidth,
      viewportHeight: this.lastViewportHeight,
    });
    this.lastLayout = layout;

    const transformKey = `${layout.cx.toFixed(1)},${layout.cy.toFixed(1)},${layout.ringRadius}`;
    const transformChanged = transformKey !== this.lastTransformKey;
    if (transformChanged) {
      this.lastTransformKey = transformKey;
      this.anchorEl.style.transform = `translate(${layout.cx}px, ${layout.cy}px)`;
      this.anchorEl.style.setProperty('--ring-r', `${layout.ringRadius}px`);
    }

    const viewportKey = `${this.lastViewportWidth}x${this.lastViewportHeight}`;
    const viewportChanged = viewportKey !== this.lastViewportKey;
    if (viewportChanged) {
      this.lastViewportKey = viewportKey;
    }

    const nodeLayoutKey = `${layout.ringRadius}:${layout.nodes.length}`;
    if (nodeLayoutKey !== this.lastNodeLayoutKey) {
      this.lastNodeLayoutKey = nodeLayoutKey;
      for (let i = 0; i < this.nodeEls.length; i++) {
        const nodeEl = this.nodeEls[i]!;
        const offset = layout.nodes[i]!;
        nodeEl.style.setProperty('--dx', `${offset.dx}px`);
        nodeEl.style.setProperty('--dy', `${offset.dy}px`);
      }
    }

    if ((transformChanged || viewportChanged) && !this.tooltipEl.classList.contains('hidden')) {
      this.updateTooltipPosition();
    }
  }

  isOpen(): boolean {
    return this.open;
  }

  destroy(): void {
    this.ac.abort();
    this.nodeEls = [];
    this.centerEl = null;
    this.nodeByKind.clear();
    this.itemByKind.clear();
    this.activeTooltipKind = null;
    this.open = false;
    this.lastLayout = null;
    this.stateKey = '';
    this.structureKey = '';
    this.lastTransformKey = '';
    this.lastViewportKey = '';
    this.root.replaceChildren();
    this.root.classList.add('hidden');
    this.root.setAttribute('aria-hidden', 'true');
  }
}
