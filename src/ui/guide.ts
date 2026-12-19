import { PATCH_NOTES, PATCH_TAG_LABEL } from '../data/patchNotes';

/**
 * Main-menu info dialog: a short "how to play" page and the patch journal.
 * Pure DOM (no innerHTML), built once on first open.
 */

type GuideTab = 'guide' | 'patches';

interface GuideSection {
  readonly title: string;
  readonly lines: readonly string[];
}

const GUIDE_SECTIONS: readonly GuideSection[] = [
  {
    title: 'Scopul',
    lines: [
      'Alegi un principat în anul 1600, îți crești gospodăria și treci prin cinci epoci, până în 2024.',
      'Câștigi ținând piept vecinilor (sau prin credință). În modul „Fără război” ajungi la mall. Poarta cere haraci din când în când: plătești sau nu, dar nu fără urmări.',
    ],
  },
  {
    title: 'Primii pași',
    lines: [
      'Țăranii taie lemn din păduri și culeg fructe din livezi. Apasă pe un țăran, apoi pe pădure sau livadă.',
      'Cu un țăran selectat, „Construiește…” (sau tasta C) deschide meniul radial: case, livezi, cazarmă, biserică și restul.',
      'La curte antrenezi țărani noi și treci în epoca următoare când ai adunat destule resurse.',
      'Taste rapide pentru țărani liberi: Tab sau I. Clădirile de apărare adăpostesc țăranii (G, sau „La adăpost!”).',
    ],
  },
  {
    title: 'Comenzi',
    lines: [
      'Selectezi cu clic sau atingere; dublu clic pe o unitate le alege pe toate de același fel.',
      'Cu unități alese, atingi pământul ca să se miște, un copac să taie, o livadă să culeagă, un dușman să-l atace.',
      'Traseu: Shift+clic (sau butonul „Traseu” pe touch) pune mai multe puncte de drum la coadă. Funcționează și cu „Atacă în drum”.',
      'Grupuri de control: Ctrl/Shift + 1, 2, 3 le salvează, apoi 1, 2, 3 le cheamă.',
    ],
  },
  {
    title: 'Camera și controale',
    lines: [
      'PC: WASD sau săgeți, ori clic dreapta / mijloc + tragere pentru deplasare; rotița pentru zoom.',
      'Q și E rotesc harta din 90° în 90°. B pornește selecția cu chenar (tragerea cu clic stânga face același lucru).',
      'Touch: tragi ca să te deplasezi, ciupești pentru zoom, atingi ca să selectezi sau să dai comenzi. Pe harta mică din colț atingi sau tragi ca să sari în alt loc.',
      'Space sau P pune pauză; butoanele din bară schimbă viteza, salvează și opresc sunetul.',
    ],
  },
  {
    title: 'Multiplayer',
    lines: [
      '„Multiplayer online” creează o cameră cu cod de 5 caractere. Prietenii intră cu codul, fiecare pe principatul lui, iar AI-ul le ține pe celelalte.',
      'Online nu există pauză, accelerare sau salvare.',
    ],
  },
];

function buildGuide(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'info-guide';
  for (const section of GUIDE_SECTIONS) {
    const wrap = document.createElement('section');
    const h = document.createElement('h3');
    h.textContent = section.title;
    const ul = document.createElement('ul');
    for (const line of section.lines) {
      const li = document.createElement('li');
      li.textContent = line;
      ul.appendChild(li);
    }
    wrap.append(h, ul);
    root.appendChild(wrap);
  }
  return root;
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('ro-RO', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function buildPatches(): HTMLElement {
  const root = document.createElement('div');
  root.className = 'info-patches';
  for (const note of PATCH_NOTES) {
    const entry = document.createElement('article');
    entry.className = 'patch-entry';
    const head = document.createElement('header');
    const h = document.createElement('h3');
    h.textContent = note.title;
    const meta = document.createElement('time');
    meta.dateTime = note.date;
    meta.textContent = note.ref ? `${formatDate(note.date)} · ${note.ref}` : formatDate(note.date);
    head.append(h, meta);
    const ul = document.createElement('ul');
    for (const item of note.items) {
      const li = document.createElement('li');
      const tag = document.createElement('span');
      tag.className = `patch-tag patch-tag-${item.tag}`;
      tag.textContent = PATCH_TAG_LABEL[item.tag];
      li.append(tag, document.createTextNode(` ${item.text}`));
      ul.appendChild(li);
    }
    entry.append(head, ul);
    root.appendChild(entry);
  }
  return root;
}

export interface GuideUi {
  open(tab?: GuideTab): void;
  close(): void;
}

export function initGuide(): GuideUi {
  const dialog = document.getElementById('info-modal');
  const body = document.getElementById('info-body');
  const closeBtn = document.getElementById('btn-info-close');
  const tabGuide = document.getElementById('info-tab-guide');
  const tabPatches = document.getElementById('info-tab-patches');
  const openGuide = document.getElementById('btn-guide-open');
  const openPatches = document.getElementById('btn-patches-open');
  if (!dialog || !body || !closeBtn || !tabGuide || !tabPatches) {
    return { open: () => {}, close: () => {} };
  }

  let guideEl: HTMLElement | null = null;
  let patchesEl: HTMLElement | null = null;
  let current: GuideTab = 'guide';
  let returnFocus: HTMLElement | null = null;

  const show = (tab: GuideTab): void => {
    current = tab;
    const isGuide = tab === 'guide';
    tabGuide.setAttribute('aria-selected', String(isGuide));
    tabPatches.setAttribute('aria-selected', String(!isGuide));
    tabGuide.classList.toggle('active', isGuide);
    tabPatches.classList.toggle('active', !isGuide);
    guideEl ??= buildGuide();
    patchesEl ??= buildPatches();
    body.replaceChildren(isGuide ? guideEl : patchesEl);
    body.scrollTop = 0;
  };

  const close = (): void => {
    if (dialog.classList.contains('hidden')) return;
    dialog.classList.add('hidden');
    returnFocus?.focus();
    returnFocus = null;
  };

  const open = (tab: GuideTab = current): void => {
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    show(tab);
    dialog.classList.remove('hidden');
    closeBtn.focus();
  };

  openGuide?.addEventListener('click', () => open('guide'));
  openPatches?.addEventListener('click', () => open('patches'));
  tabGuide.addEventListener('click', () => show('guide'));
  tabPatches.addEventListener('click', () => show('patches'));
  closeBtn.addEventListener('click', close);
  // Click on the dimmed backdrop (not the card) closes.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.code === 'Escape' && !dialog.classList.contains('hidden')) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }, true);

  return { open, close };
}
