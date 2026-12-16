import type { FactionId } from './factions';

/** Signature curse-then-buff quirk identifier for each principality's Church. */
export type ChurchQuirkId = 'voronet' | 'biertan' | 'brancoveanu' | 'horezu' | 'dervent' | 'none';

/** Data-driven per-principality profile for the `'biserica'` building. */
export interface ChurchProfile {
  readonly faction: FactionId;
  readonly name: string;
  readonly era4Name?: string;
  readonly costPercent: number;
  readonly buildTimePercent: number;
  readonly hpPercent: number;
  readonly faithPercent: number;
  readonly garrisonCap: number;
  readonly convertTicks: number;
  readonly blessingDuration: number;
  readonly blessingDamageBonusPercent: number;
  readonly healAuraPercent: number;
  readonly quirk: ChurchQuirkId;
  readonly description: string;
  readonly joke: string;
  readonly civBonus: string;
}

const NEUTRAL_CHURCH_DEFAULTS = {
  costPercent: 100,
  buildTimePercent: 100,
  hpPercent: 100,
  faithPercent: 100,
  garrisonCap: 0,
  convertTicks: 35,
  blessingDuration: 250,
  blessingDamageBonusPercent: 0,
  healAuraPercent: 100,
} as const;

export const FAITH_VICTORY_GOAL = 500;
export const FAITH_VICTORY_TICKS = 600;
export const FAITH_CHURCH_LOSS = 150;
export const CHURCH_FAITH_WEIGHTS: readonly number[] = [100, 70, 50, 30];
export const BLESSING_COST = 40;
export const BLESSING_COOLDOWN_TICKS = 450;
export const BLESSING_PAUSE_TICKS = 20;
export const VEDENIE_COST = 35;
export const VEDENIE_DURATION_TICKS = 150;
export const VEDENIE_COOLDOWN_TICKS = 900;

export const CHURCHES: Readonly<Record<FactionId, ChurchProfile>> = {
  moldova: {
    ...NEUTRAL_CHURCH_DEFAULTS,
    faction: 'moldova',
    name: 'Mănăstire pictată',
    faithPercent: 125,
    quirk: 'voronet',
    description:
      'Produce cu +25% mai multă Credință. Când se termină sau la Slujbă de protecție, țăranii din preajmă admiră albastrul de Voroneț 2s, apoi muncesc cu +20% mai repede 20s.',
    joke: '„Ștefan a făcut 44, noi facem măcar una!”',
    civBonus: '+25% Credință din mănăstiri și elan de lucru după admirația frescelor.',
  },
  ardeal: {
    ...NEUTRAL_CHURCH_DEFAULTS,
    faction: 'ardeal',
    name: 'Biserică fortificată',
    buildTimePercent: 130,
    hpPercent: 135,
    garrisonCap: 6,
    quirk: 'biertan',
    description:
      'Se ridică cu +30% mai greu, dar are +35% trăinicie și adăpostește 6 țărani. Camera împăcării îi oprește 2s pe cei beți sau în scandal, apoi îi vindecă (+15 HP) și îi imunizează 30s.',
    joke: '„Încet o ridicăm, da’ n-o dărâmă nimeni.”',
    civBonus: 'Zid de cetate (+35% HP, 6 țărani adăpostiți) și vindecarea certurilor în Camera împăcării.',
  },
  tara: {
    ...NEUTRAL_CHURCH_DEFAULTS,
    faction: 'tara',
    name: 'Biserică Brâncovenească',
    era4Name: 'Catedrala Neamului',
    costPercent: 120,
    hpPercent: 115,
    quirk: 'brancoveanu',
    description:
      'Costă cu +20% mai mult și are +15% trăinicie. O dată la 6s ia acatist de la trupele dușmane din jur (+1 Credință per unitate, max 3); în Prezent devine Catedrala Neamului (99% gata).',
    joke: '„Încă un pic la turle și e gata, șefu’.”',
    civBonus: 'Colectează acatiste de la dușmanii din apropiere și se înalță în Prezent ca Catedrala Neamului.',
  },
  oltenia: {
    ...NEUTRAL_CHURCH_DEFAULTS,
    faction: 'oltenia',
    name: 'Mănăstire de piatră',
    convertTicks: 28,
    blessingDuration: 200,
    blessingDamageBonusPercent: 15,
    quirk: 'horezu',
    description:
      'Preoții convertesc cu +25% mai repede (28 ticks). Slujba de protecție dă +15% lovitură oștenilor, dar se termină mai iute (20s în loc de 25s).',
    joke: '„Gata vere, amin — pe ei!”',
    civBonus: 'Conversie rapidă și slujbă de luptă cu +15% atac pe durata binecuvântării.',
  },
  dobrogea: {
    ...NEUTRAL_CHURCH_DEFAULTS,
    faction: 'dobrogea',
    name: 'Mănăstire la malul mării',
    hpPercent: 80,
    healAuraPercent: 150,
    quirk: 'dervent',
    description:
      'Are -20% trăinicie, dar aura de vindecare a preoților este cu +50% mai puternică. Pelerinajul aduce +1 Pește la fiecare 2 Credință și +20% viteză de mers 20s după slujbă.',
    joke: '„Vin pelerinii și la mare!”',
    civBonus: 'Pelerinaj profitabil (+Pește), vindecare sporită (+50%) și picioare iuți după slujbă.',
  },
  otomani: {
    ...NEUTRAL_CHURCH_DEFAULTS,
    faction: 'otomani',
    name: 'Geamie',
    quirk: 'none',
    description: 'Poarta nu ridică mănăstiri.',
    joke: '',
    civBonus: '',
  },
};

/** Display name for a principality's Church in the given era. */
export function churchNameForEra(faction: FactionId, era: number): string {
  const profile = CHURCHES[faction];
  return era >= 4 && profile.era4Name ? profile.era4Name : profile.name;
}
