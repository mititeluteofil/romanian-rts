/**
 * Player-facing patch journal shown from the main menu ("Jurnal de patch-uri").
 *
 * Newest entry FIRST. When you ship something players can notice, add an entry
 * at the top (tests/patchNotes.test.ts guards the shape and the ordering).
 * Text is Romanian, like the rest of the UI; keep each line to one short sentence.
 */

export type PatchTag = 'nou' | 'schimbat' | 'reparat' | 'tehnic';

export interface PatchItem {
  readonly tag: PatchTag;
  readonly text: string;
}

export interface PatchNote {
  /** Short label shown as the entry heading, e.g. "Traseu". */
  readonly title: string;
  /** ISO date (YYYY-MM-DD) of the deploy. */
  readonly date: string;
  /** Optional pull request / milestone number, shown as "#19". */
  readonly ref?: string;
  readonly items: readonly PatchItem[];
}

export const PATCH_TAG_LABEL: Readonly<Record<PatchTag, string>> = {
  nou: 'Nou',
  schimbat: 'Schimbat',
  reparat: 'Reparat',
  tehnic: 'Tehnic',
};

export const PATCH_NOTES: readonly PatchNote[] = [
  {
    title: 'Traseu: puncte de drum în coadă',
    date: '2026-12-19',
    items: [
      { tag: 'nou', text: 'Shift+clic pe hartă adaugă puncte de drum la coadă, pentru mers și pentru „Atacă în drum”. Un ordin simplu șterge traseul.' },
      { tag: 'nou', text: 'Butonul „Traseu” face același lucru pe touch: atinge harta de mai multe ori, iar unitățile merg pe rând la fiecare punct.' },
      { tag: 'nou', text: 'Ecranul principal are acum „Cum se joacă” și acest jurnal de patch-uri.' },
    ],
  },
  {
    title: 'Moldova: țărani cam băuți',
    date: '2026-12-18',
    ref: '#19',
    items: [
      { tag: 'nou', text: 'Din când în când câte un țăran moldovean se îmbată, pornește la atac într-o direcție la întâmplare și se ia la harță pe drum.' },
      { tag: 'nou', text: 'Primele două ordine date unui țăran băut sunt refuzate, al treilea îl trezește. Un preot îl poate trezi și el.' },
    ],
  },
  {
    title: 'Asimetrie regională',
    date: '2026-12-18',
    ref: '#18',
    items: [
      { tag: 'nou', text: 'Fiecare principat are pachete regionale de unități și ciudățenii proprii: pauze de cafea la Ardeal, ciubuc la Țara Românească, ceartă prietenească la Oltenia, dor de mare la Dobrogea.' },
      { tag: 'nou', text: 'Selectorul de principat arată puncte forte, compromisuri și un sfat pentru fiecare.' },
    ],
  },
  {
    title: 'Fier, tablă și cincinal',
    date: '2026-12-18',
    ref: '#16',
    items: [
      { tag: 'nou', text: 'Industrie nouă: fier și tablă, mina, Centrul de Fier Vechi și uzina.' },
      { tag: 'nou', text: 'Cincinalul și o doză serioasă de umor industrial în interfață.' },
    ],
  },
  {
    title: 'Campanie și voci',
    date: '2026-12-17',
    ref: '#15',
    items: [
      { tag: 'nou', text: 'Campania României: 7 misiuni satirice, cu obiective, bonusuri și stele.' },
      { tag: 'nou', text: '19 replici vocale noi pentru unități și clădiri.' },
    ],
  },
  {
    title: 'Ceață, Vedenie și Cronica',
    date: '2026-12-17',
    ref: '#13',
    items: [
      { tag: 'nou', text: 'Ceața războiului în 3 stări: neexplorat, explorat și vizibil.' },
      { tag: 'nou', text: 'Vedenia de la biserică și o coadă de glume în Cronica Țării.' },
      { tag: 'reparat', text: 'Ceața se desenează mai ușor pe hărțile mari, iar mișcările AI-ului nu mai reîmprospătează harta mică a jucătorului (#14).' },
    ],
  },
  {
    title: 'Armata: poligon, grajd, asediu',
    date: '2026-12-16',
    ref: '#12',
    items: [
      { tag: 'nou', text: 'Poligon, Grajd / Service Auto și atelier de asediu.' },
      { tag: 'nou', text: 'Triunghiul luptei, asediu cu împroșcare, patru unități militare noi și unități care își schimbă numele și înfățișarea odată cu epoca.' },
    ],
  },
  {
    title: 'Monumente, poduri, rotire',
    date: '2026-12-14',
    ref: '#11',
    items: [
      { tag: 'nou', text: 'Monument pentru fiecare epocă, hărți mai mari și poduri care se pot construi.' },
      { tag: 'nou', text: 'Camera se rotește din 90° în 90° (Q / E).' },
    ],
  },
  {
    title: 'Credință și biserici',
    date: '2026-12-14',
    ref: '#10',
    items: [
      { tag: 'nou', text: 'Biserică unică pentru fiecare principat, resursa credință și preoți.' },
      { tag: 'nou', text: 'Victorie prin credință.' },
    ],
  },
  {
    title: 'Meniu radial de construcții',
    date: '2026-12-14',
    ref: '#9',
    items: [
      { tag: 'schimbat', text: 'Țăranul are un meniu radial pe categorii pentru construcții, iar interfața e reînnoită.' },
    ],
  },
  {
    title: 'Randare izometrică',
    date: '2026-12-09',
    ref: '#6',
    items: [
      { tag: 'schimbat', text: 'Phaser a fost înlocuit cu un randor izometric 2D în unghi.' },
      { tag: 'tehnic', text: 'Teste de performanță pentru simulare și teste Playwright cu 2 jucători (#7).' },
    ],
  },
  {
    title: 'Multiplayer online',
    date: '2026-11-19',
    ref: '#5',
    items: [
      { tag: 'nou', text: 'Camere cu cod de 5 caractere: joci cu prietenii, restul principatelor le ține calculatorul.' },
      { tag: 'nou', text: 'Poreclă, garnizoane în clădiri și ștergerea partidei salvate.' },
    ],
  },
];
