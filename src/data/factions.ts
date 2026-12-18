/**
 * Faction definitions. Everything faction-specific (names, colours, jokes,
 * unit stats, the signature ability, who cannot stand whom) lives in data so
 * a new faction or a new joke never needs engine changes.
 */

export type FactionId = 'ardeal' | 'moldova' | 'tara' | 'dobrogea' | 'oltenia' | 'otomani';

/** Classic four principalities (default 4-way setup). */
export const FACTION_IDS: readonly FactionId[] = ['ardeal', 'moldova', 'tara', 'dobrogea'];

/** All five playable principalities including Oltenia. */
export const PLAYABLE_FACTION_IDS: readonly FactionId[] = ['ardeal', 'moldova', 'tara', 'oltenia', 'dobrogea'];

/** Not playable: they only turn up when the tribute is late. */
export const RAIDERS: FactionId = 'otomani';

export const ALL_FACTION_IDS: readonly FactionId[] = [...PLAYABLE_FACTION_IDS, RAIDERS];

/** One fresh value per faction, for the simulation's per-faction tables. */
export function perFaction<T>(make: (faction: FactionId) => T): Record<FactionId, T> {
  return {
    ardeal: make('ardeal'),
    moldova: make('moldova'),
    tara: make('tara'),
    dobrogea: make('dobrogea'),
    oltenia: make('oltenia'),
    otomani: make('otomani'),
  };
}

export type UnitKind =
  | 'taran'
  | 'ostas'
  | 'smecher'
  | 'stegar'
  | 'iscoada'
  | 'preot'
  | 'arcas'
  | 'calaras'
  | 'berbec'
  | 'tun';

/** Everyone except the peasants marches with the army. */
export function isFighter(kind: UnitKind): boolean {
  return kind !== 'taran';
}

export interface UnitDef {
  readonly name: string;
  readonly hp: number;
  readonly damage: number;
  /** Ticks between two hits. */
  readonly cooldown: number;
  readonly costPrune: number;
  readonly costLemn: number;
  readonly costCredinta?: number;
  readonly trainTicks: number;
  /** Walking speed in percent, if not the faction's usual. */
  readonly speedPercent?: number;
  /** Units trained per queued slot (AoE3-style packs). Default 1. */
  readonly batchSize?: number;
}

export type AbilityId = 'palinca' | 'taunt' | 'rezolva' | 'plaja' | 'iures' | 'none';

export interface AbilityDef {
  readonly id: AbilityId;
  readonly name: string;
  readonly costPalinca: number;
  /** Ticks before it can be used again. */
  readonly cooldownTicks: number;
  readonly description: string;
}

export type LineKind =
  | 'select'
  | 'move'
  | 'wood'
  | 'plums'
  | 'build'
  | 'drink'
  | 'full'
  | 'attack'
  | 'die'
  | 'taunt'
  /** What an onlooker says when a scandal breaks out next to him. */
  | 'scandal';

/** Main-menu accordion copy for a playable faction. */
export interface FactionGuide {
  readonly strengths: string;
  readonly tradeoff: string;
  readonly advice: string;
}

/** Identifier of a #4d regional quirk line. */
export type FactionQuirkTag =
  | 'stubborn1'
  | 'stubborn2'
  | 'stubbornUnlock'
  | 'drunk'
  | 'drunkRefuse'
  | 'drunkSober'
  | 'coffee'
  | 'brawl'
  | 'ciubuc'
  | 'intimidate'
  | 'inland';

export interface FactionDef {
  readonly id: FactionId;
  readonly name: string;
  /** Belt / banner colour, 0xRRGGBB. */
  readonly color: number;
  /** Hat colour — clop in Ardeal, căciulă in Moldova… */
  readonly hatColor: number;
  /** What the soldiers wear over the shirt. */
  readonly coatColor: number;
  readonly weapon: 'axe' | 'sabre' | 'spear';
  /** Walking speed in percent. Ardeal is in no hurry. */
  readonly speedPercent: number;
  /** Construction time in percent. Ardeal builds slowly… */
  readonly buildTimePercent: number;
  /** …but what it builds, lasts. */
  readonly buildingHpPercent: number;
  /** What the food in the storehouse is called here. */
  readonly foodName: string;
  /** Whether the Ottomans send for tribute (Dobrogea already is theirs). */
  readonly paysHaraci: boolean;
  /** The Bucharest disease: in the present, its units crawl near their own court. */
  readonly traffic: boolean;
  /** The faction it cannot stand: +20% damage against it, and the AI's favourite target. */
  readonly rival: FactionId | null;
  /** What is said when marching on each of the others. */
  readonly quips: Readonly<Partial<Record<FactionId, string>>>;
  readonly units: Readonly<Record<UnitKind, UnitDef>>;
  readonly ability: AbilityDef;
  /** One line shown on the faction picker. */
  readonly motto: string;
  /** Villager work rate in percent (default 100). */
  readonly gatherRatePercent?: number;
  /** Extra load a villager carries per trip (default 0). */
  readonly carryBonus?: number;
  /** Main-menu accordion copy. */
  readonly guide: FactionGuide;
  readonly builtLine: string;
  readonly winLine: string;
  readonly loseLine: string;
  readonly lines: Readonly<Record<LineKind, readonly string[]>>;
}

const SMECHER: UnitDef = {
  name: 'Băiat de băiat',
  hp: 95,
  damage: 16,
  cooldown: 8,
  costPrune: 80,
  costLemn: 0,
  trainTicks: 120,
  speedPercent: 130,
};

const BERBEC: UnitDef = {
  name: 'Berbec',
  hp: 180,
  damage: 15,
  cooldown: 16,
  costPrune: 35,
  costLemn: 60,
  trainTicks: 130,
  speedPercent: 68,
};

const TUN: UnitDef = {
  name: 'Tun',
  hp: 95,
  damage: 18,
  cooldown: 22,
  costPrune: 45,
  costLemn: 80,
  trainTicks: 150,
  speedPercent: 62,
};

export const STEGAR: UnitDef = {
  name: 'Stegar (Auraș)',
  hp: 45,
  damage: 0,
  cooldown: 12,
  costPrune: 20,
  costLemn: 10,
  trainTicks: 80,
  speedPercent: 115,
};

export const ISCOADA: UnitDef = {
  name: 'Iscoadă',
  hp: 30,
  damage: 3,
  cooldown: 9,
  costPrune: 12,
  costLemn: 0,
  trainTicks: 50,
  speedPercent: 145,
};

export const PREOT: UnitDef = {
  name: 'Preot',
  hp: 35,
  damage: 0,
  cooldown: 10,
  costPrune: 20,
  costLemn: 0,
  costCredinta: 15,
  trainTicks: 100,
  speedPercent: 95,
};

/** Whether `attacker` gets the regional rivalry damage bonus against `victim` ("Oltenii cu toată lumea"). */
export function isRival(attacker: FactionId, victim: FactionId): boolean {
  if (attacker === victim || victim === RAIDERS || attacker === RAIDERS) return false;
  if (attacker === 'oltenia' || victim === 'oltenia') return true;
  return FACTIONS[attacker].rival === victim;
}

export const FACTIONS: Readonly<Record<FactionId, FactionDef>> = {
  ardeal: {
    id: 'ardeal',
    name: 'Ardeal',
    color: 0x2e7d32,
    hatColor: 0x1b1b1b,
    coatColor: 0x56613f,
    weapon: 'axe',
    speedPercent: 80,
    buildTimePercent: 130,
    buildingHpPercent: 150,
    gatherRatePercent: 135,
    carryBonus: 2,
    foodName: 'Prune',
    paysHaraci: true,
    traffic: false,
    rival: 'tara',
    quips: {
      moldova: 'Voi alergați, noi ajungem.',
      tara: 'Destul am plătit io pentru voi, miticilor.',
      dobrogea: 'No, venim la mare, da’ nu la plajă.',
      oltenia: 'No, cu voi tot timpu’ îi grabă și harță.',
    },
    units: {
      // #4d: Gospodar: dear, sturdy and a faster worker (see gatherRatePercent / carryBonus).
      taran: { name: 'Gospodar', hp: 45, damage: 3, cooldown: 10, costPrune: 22, costLemn: 0, trainTicks: 100 },
      // Mountain guard with an axe: slow, dear, hard to put down.
      ostas: { name: 'Plăieș', hp: 80, damage: 10, cooldown: 12, costPrune: 25, costLemn: 10, trainTicks: 120 },
      // Not from around here: dear, and he does not slow down for anybody.
      smecher: SMECHER,
      stegar: STEGAR,
      iscoada: ISCOADA,
      preot: PREOT,
      arcas: {
        name: 'Vânător de munte',
        hp: 46,
        damage: 9,
        cooldown: 14,
        costPrune: 25,
        costLemn: 15,
        trainTicks: 95,
        speedPercent: 80,
      },
      calaras: {
        name: 'Husar',
        hp: 108,
        damage: 11,
        cooldown: 12,
        costPrune: 45,
        costLemn: 15,
        trainTicks: 115,
        speedPercent: 135,
      },
      berbec: {
        name: 'Berbec de fier',
        hp: 215,
        damage: 16,
        cooldown: 18,
        costPrune: 35,
        costLemn: 65,
        trainTicks: 145,
        speedPercent: 60,
      },
      tun: {
        name: 'Tun de cetate',
        hp: 115,
        damage: 18,
        cooldown: 24,
        costPrune: 45,
        costLemn: 85,
        trainTicks: 165,
        speedPercent: 58,
      },
    },
    ability: {
      id: 'palinca',
      name: 'Stai să bem o pălincă',
      costPalinca: 3,
      cooldownTicks: 0,
      description:
        'Toți ai tăi stau la un pahar, iar dușmanii din preajmă stau și mai mult. După aia ai tăi lucrează și dau mai tare.',
    },
    motto: '„No, om face noi și casa aceea, da’ amu’ stai să bem un pic de pălincă.”',
    guide: {
      strengths: 'Gospodari de elită: 22 prune, 45 viață, muncesc cu 35% mai repede și cară 7 (9 cu toporul).',
      tradeoff: 'Pauza de cafea: din când în când un gospodar lasă unealta 2,5s — „Poate mâine după o cafă…”.',
      advice: 'Fă mai puțini țărani, dar ține-i la treabă: un gospodar trage cât doi.',
    },
    builtLine: 'No, vezi că s-o făcut.',
    winLine: 'No, vezi că s-o putut. Am rămas numa’ noi. Amu’ putem sta.',
    loseLine: 'No, asta-i: ne-or luat curtea. Om face alta, da’ mai încet.',
    lines: {
      select: [
        'No, ce-i?',
        'Zî, mă.',
        'Amu’ ce mai vrei?',
        'No, servus.',
        'Nem tudom.',
        'Atunci ce cauți pe harta mea?!',
      ],
      move: [
        'No, mă duc… da’ încet.',
        'Las’ că ajung io.',
        'Om mere noi, nu-i grabă.',
        'Poate mâine după o cafă…',
        'Apăi înainte de muncă…',
      ],
      wood: ['No, hai la pădure.', 'Tăiem, da’ nu chiar tot azi.', 'Un lemn, două… ajunge.'],
      plums: ['Prunele-s sfinte.', 'Din asta iasă pălinca.', 'No, la prune!'],
      build: [
        'No, numai bine bem o pălincă, ne cunoaștem…',
        'Om face noi și casa aceea…',
        'Încet, că-i trainic.',
        'D-apăi mai vedem cum iasă.',
      ],
      drink: ['No, noroc!', 'Să trăiești!', 'Doamne-ajută!', 'Asta-i de-a bună.'],
      full: ['Nu mai încăpem, mă.', 'Îs destui acolo.'],
      attack: ['No, hai, da’ pe rând.', 'Îl batem, da’ fără grabă.', 'Apăi dacă trebe, trebe.'],
      die: ['No, asta-i.', 'Apăi am fost.', 'No, ni…'],
      taunt: ['No, hai, mă!', 'Atunci ce cauți pe harta mea?!'],
      scandal: [
        'No, ce-i gălăgia asta?',
        'D-apăi ăștia nu-s de-ai noști.',
        'No, mă uit și io un pic.',
        'Exact ca moldovenii, nu fac nimic!',
      ],
    },
  },

  moldova: {
    id: 'moldova',
    name: 'Moldova',
    color: 0xb71c1c,
    hatColor: 0x6d6d6d,
    coatColor: 0x7a3b2b,
    weapon: 'sabre',
    speedPercent: 115,
    buildTimePercent: 100,
    buildingHpPercent: 100,
    foodName: 'Perje',
    paysHaraci: true,
    traffic: false,
    rival: 'tara',
    quips: {
      ardeal: 'Până vă urniți voi, noi am gătat, wăi.',
      tara: 'Capitala trebuia să fie la Ieși, wăi!',
      dobrogea: 'Venim la mare, bre, cu tot cu sărmăluțe.',
      oltenia: 'Băi oltenilor, cu toată lumea vă certați?!',
    },
    units: {
      // #4d: peasants come in packs of 3.
      taran: { name: 'Țăran', hp: 20, damage: 2, cooldown: 10, costPrune: 36, costLemn: 0, trainTicks: 110, batchSize: 3 },
      // Free peasant with a sabre: cheap, quick, comes in numbers.
      ostas: { name: 'Răzeș', hp: 40, damage: 7, cooldown: 8, costPrune: 36, costLemn: 12, trainTicks: 100, batchSize: 3 },
      smecher: SMECHER,
      stegar: STEGAR,
      iscoada: ISCOADA,
      preot: PREOT,
      arcas: {
        name: 'Arcaș de codru',
        hp: 28,
        damage: 7,
        cooldown: 11,
        costPrune: 36,
        costLemn: 24,
        trainTicks: 105,
        speedPercent: 115,
        batchSize: 2,
      },
      calaras: {
        name: 'Călăraș',
        hp: 85,
        damage: 10,
        cooldown: 9,
        costPrune: 38,
        costLemn: 15,
        trainTicks: 95,
        speedPercent: 155,
      },
      berbec: BERBEC,
      tun: TUN,
    },
    ability: {
      id: 'taunt',
      name: 'Și vrei, wăi?',
      costPalinca: 0,
      cooldownTicks: 300,
      description:
        'Un răzeș îi ia la întrebări pe dușmanii din preajmă: toți sar pe el, iar el încasează doar pe jumătate.',
    },
    motto: '„Și vrei, wăi? Și vrei, wăi?”',
    guide: {
      strengths: 'Pachete ieftine: 3× Țăran pe 36 perje, 3× Răzeș, 2× Arcaș / Pușcaș dintr-o singură comandă.',
      tradeoff: 'Țărani încăpățânați: uneori refuză ordinul — „Și vrei, wăi?”. Mai insistă de două ori și pornesc. Din când în când câte unul se îmbată și umblă random pe hartă.',
      advice: 'Umple harta cu oameni, dar ridică repede case: pachetele umplu populația de trei ori mai repede.',
    },
    builtLine: 'Gata-i, wăi!',
    winLine: 'Și mai vrei, wăi? Nimica nu mai vrei! Am rămas numa’ noi.',
    loseLine: 'Of, wăi… ne-o luat curtea. De la Ștefan n-am mai pățit așa ceva.',
    lines: {
      select: [
        'Și vrei, wăi?',
        'Și-i, bre?',
        'Zî, wăi!',
        'Aista-s eu.',
        'Nu înțeleg nimic!',
        'De ce suntem noi astăzi aici?',
      ],
      move: [
        'Amuș, amuș!',
        'Mă duc, wăi, mă duc!',
        'Hai că-ncolo e Ardealul!',
        'În Italia nu-ți dă nimeni cu click-ul în cap!',
        'Moară mama dacă văd ceva!',
        'Când e cald ne faci și vânt!',
      ],
      wood: ['Amuș îl tai, wăi.', 'La pădure, bre!'],
      plums: ['Perje, nu prune, wăi!', 'Hai la perje.'],
      build: ['Fă o cocioabă!', 'Îl fac amuș, wăi.', 'Gata-i până mâine.'],
      drink: ['Hai noroc, bre!', 'Să fii sănătos, wăi!', 'Apăi dacă-i pe gratis…'],
      full: ['Nu-i loc, wăi.'],
      attack: [
        'Pe ei, wăi!',
        'Cap de bour!',
        'Ștefan! Ăștia au metal!',
        'Ca Ștefan la Podul Înalt!',
        'Cu pumnii ne batem noi!',
        'Serios, ne batem cu ei?!',
      ],
      die: ['Of, wăi…', 'M-o ajuns, bre.', 'Eu-s alergic la metal!'],
      taunt: [
        'Și vrei, wăi? Și vrei, wăi?!',
        'ȘI VREI, WĂI?!',
        'Mai tare, domnule!',
        'Te bag în șase saci!',
      ],
      scandal: [
        'Uăi, se bat!',
        'Ia uite, bre, scandal!',
        'Și-o fi având, wăi?',
        'Sper să nu cânte Voltaj!',
      ],
    },
  },

  tara: {
    id: 'tara',
    name: 'Țara Românească',
    color: 0xf2c230,
    hatColor: 0x2b3a67,
    coatColor: 0x2b3a67,
    weapon: 'sabre',
    speedPercent: 100,
    buildTimePercent: 100,
    buildingHpPercent: 100,
    foodName: 'Prune',
    paysHaraci: true,
    traffic: true,
    rival: 'ardeal',
    quips: {
      ardeal: 'Hai, bă, mai repede, că ne prinde seara!',
      moldova: 'Stați, bă, liniștiți acolo la voi.',
      dobrogea: 'Litoralu’ e al nostru, bă, de la Mircea.',
      oltenia: 'Tot de la Craiova veniți, bă!',
    },
    units: {
      taran: { name: 'Țăran', hp: 25, damage: 2, cooldown: 10, costPrune: 15, costLemn: 0, trainTicks: 80 },
      // Hired foot soldier: nothing special, always available.
      ostas: { name: 'Dorobanț', hp: 54, damage: 7, cooldown: 9, costPrune: 20, costLemn: 5, trainTicks: 90 },
      // At home in the malls of the capital: cheaper, and quicker to turn up.
      smecher: { ...SMECHER, costPrune: 45, trainTicks: 90 },
      stegar: STEGAR,
      iscoada: ISCOADA,
      preot: PREOT,
      arcas: {
        name: 'Arcaș de curte',
        hp: 34,
        damage: 6,
        cooldown: 10,
        costPrune: 25,
        costLemn: 15,
        trainTicks: 85,
      },
      calaras: {
        name: 'Călăraș',
        hp: 85,
        damage: 10,
        cooldown: 10,
        costPrune: 40,
        costLemn: 15,
        trainTicks: 100,
        speedPercent: 150,
      },
      berbec: BERBEC,
      tun: TUN,
    },
    ability: {
      id: 'rezolva',
      name: 'Lasă, că se rezolvă',
      costPalinca: 0,
      cooldownTicks: 600,
      description:
        'Tot ce e în lucru — șantiere, oameni la rând, schimbarea vremurilor — se termină pe loc. O dată din patru nu se rezolvă nimic și te costă 30 de prune.',
    },
    motto: '„Lasă, bă, că se rezolvă.”',
    guide: {
      strengths: 'Ciubuc la depozit: 1 din 5 transporturi aduce +1 în plus. „Bagă sabia-n teacă!” — prima lovitură sperie dușmanii din jur: −20% putere timp de 4s.',
      tradeoff: 'Dorobanți și arcași de curte ceva mai firavi (54 și 34 viață, lovesc mai încet).',
      advice: 'Intră tu primul în luptă: o lovitură de dorobanț moaie tot pâlcul dușman.',
    },
    builtLine: 'S-a rezolvat, șefu’.',
    winLine: 'Ați văzut, bă? S-a rezolvat. Toată țara-i a noastră.',
    loseLine: 'Nu s-a mai rezolvat, bă. Ne-au luat curtea.',
    lines: {
      select: ['Da, boss!', 'Zi, bă.', 'Care-i treaba?', 'Ascult, șefu’.', 'Să știe!', 'Hai, bă, băiatule!'],
      move: [
        'Mă duc, bă, mă duc.',
        'Imediat, șefu’.',
        'Da, boss!',
        'Bă, nu cred că ne batem azi!',
      ],
      wood: ['Tăiem, bă, că altfel nu se face.', 'Hai la lemne.', 'Hai să producem ceva pentru societate!'],
      plums: ['Culegem, șefu’.', 'Astea-s pentru țuică, nu?', 'Auraș, lasă steagul, hai la muncă!'],
      build: [
        'Facem, să știe!',
        'Lasă, că se rezolvă.',
        'Îl facem, bă, n-ai grijă.',
        'Faci o cocioabă cu ăștia și dai faliment!',
      ],
      drink: ['Hai noroc, bă!', 'Să ne trăiești, șefu’!', 'Asta-i tare, bă.'],
      full: ['Nu mai e loc, bă.'],
      attack: ['Pe ei, bă!', 'Bagă sabia-n teacă că te tai singur!', 'Lasă-i pe mâna mea.'],
      die: ['M-au rezolvat, bă…', 'Aoleu…'],
      taunt: ['Ce vrei, bă?!', 'Să știe!', 'Ia uite ce față are!'],
      scandal: ['Ia uite, bă, circ!', 'Iar ăștia…', 'Stai să filmez.'],
    },
  },

  dobrogea: {
    id: 'dobrogea',
    name: 'Dobrogea',
    color: 0x00838f,
    hatColor: 0xb53a2a,
    coatColor: 0x1f5a7a,
    weapon: 'spear',
    speedPercent: 100,
    buildTimePercent: 100,
    buildingHpPercent: 100,
    foodName: 'Pește',
    paysHaraci: false,
    traffic: false,
    rival: 'tara',
    quips: {
      ardeal: 'Veniți la mare o dată pe an și faceți pe deștepții.',
      moldova: 'La noi nu-i cu „wăi”, îi cu briză.',
      tara: 'Ajunge cu weekendu’ vostru la Vama!',
      oltenia: 'Lăsați prazul, că la mare-i cu pește!',
    },
    units: {
      taran: { name: 'Țăran', hp: 25, damage: 2, cooldown: 10, costPrune: 15, costLemn: 0, trainTicks: 80 },
      // A sailor with a harpoon: the weakest soldier on the map, and the cheapest.
      ostas: { name: 'Marinar', hp: 36, damage: 6, cooldown: 9, costPrune: 20, costLemn: 6, trainTicks: 85, batchSize: 2 },
      smecher: SMECHER,
      stegar: STEGAR,
      iscoada: ISCOADA,
      preot: PREOT,
      arcas: {
        name: 'Arbaletier',
        hp: 38,
        damage: 6,
        cooldown: 11,
        costPrune: 22,
        costLemn: 15,
        trainTicks: 80,
      },
      calaras: {
        name: 'Călăreț de stepă',
        hp: 88,
        damage: 10,
        cooldown: 10,
        costPrune: 38,
        costLemn: 15,
        trainTicks: 100,
        speedPercent: 150,
      },
      berbec: BERBEC,
      tun: { ...TUN, name: 'Tun de coastă' },
    },
    ability: {
      id: 'plaja',
      name: 'Hai la mare',
      costPalinca: 0,
      cooldownTicks: 450,
      description:
        'Oștenii dușmani din preajma curții lasă armele și se duc la plajă. Cât stau acolo, plătesc: 5 pești de căciulă.',
    },
    motto: '„Hai la mare, că-i păcat de vreme.”',
    guide: {
      strengths: 'Marinari în perechi: 2× Marinar pe 20 pește, plus Cherhana și bonusurile de pe coastă.',
      tradeoff: 'Dor de mare: departe de apă, vaduri și poduri (peste 6 pătrățele) lovesc cu −10%.',
      advice: 'Luptă pe lângă Dunăre și mare; pe uscat adu și arbaletieri.',
    },
    builtLine: 'Gata, a ieșit la țanc.',
    winLine: 'Au plecat toți acasă. A rămas marea, și noi cu ea.',
    loseLine: 'Ne-au luat curtea. Măcar marea n-o pot lua.',
    lines: {
      select: ['Zi, căpitane.', 'Aici!', 'Ce bate vântu’?', 'La ordin.'],
      move: ['Pe-acolo-i vânt bun.', 'Ridic ancora.', 'Mă duc, căpitane.'],
      wood: ['Lemn de barcă, bun.', 'Tai, da’ mi-e dor de apă.'],
      plums: ['Prune? Eu-s cu peștele.', 'Hai și la livadă.'],
      build: ['O fac ca pe-o barcă.', 'Să țină la furtună.'],
      drink: ['Hai noroc, la valuri!', 'Pentru cei de pe mare!'],
      full: ['Nu mai încape nici un cârlig.'],
      attack: ['La abordaj!', 'Îi dăm la fund.', 'Harponu’ sus!'],
      die: ['Mă duc la fund…', 'Spuneți-i mării…'],
      taunt: ['Hai la apă, dacă ai curaj!'],
      scandal: ['Ca-n port, la descărcat.', 'Iar s-au luat ăștia la harță.'],
    },
  },

  oltenia: {
    id: 'oltenia',
    name: 'Oltenia',
    color: 0xd84315,
    hatColor: 0x263238,
    coatColor: 0x8d3b1e,
    weapon: 'sabre',
    speedPercent: 112,
    buildTimePercent: 95,
    buildingHpPercent: 100,
    foodName: 'Praz',
    paysHaraci: true,
    traffic: false,
    rival: 'tara',
    quips: {
      ardeal: 'Până beți voi pălinca, noi v-am luat curtea, vere!',
      moldova: 'Ia uite-l și pe moldoveanul ăsta, vere!',
      tara: 'Fără Craiova nu rezolvați nimic la București!',
      dobrogea: 'Venim peste Dunăre, vere!',
    },
    units: {
      taran: { name: 'Oltean', hp: 25, damage: 4, cooldown: 9, costPrune: 15, costLemn: 0, trainTicks: 70 },
      ostas: { name: 'Pandur', hp: 48, damage: 8, cooldown: 8, costPrune: 30, costLemn: 8, trainTicks: 95, batchSize: 2 },
      smecher: { ...SMECHER, costPrune: 55, trainTicks: 100 },
      stegar: STEGAR,
      iscoada: ISCOADA,
      preot: PREOT,
      arcas: {
        name: 'Prăștier',
        hp: 36,
        damage: 7,
        cooldown: 9,
        costPrune: 22,
        costLemn: 12,
        trainTicks: 75,
        speedPercent: 115,
      },
      calaras: {
        name: 'Haiduc călare',
        hp: 72,
        damage: 10,
        cooldown: 9,
        costPrune: 64,
        costLemn: 24,
        trainTicks: 115,
        speedPercent: 160,
        batchSize: 2,
      },
      berbec: {
        name: 'Berbec iute',
        hp: 165,
        damage: 16,
        cooldown: 14,
        costPrune: 35,
        costLemn: 55,
        trainTicks: 120,
        speedPercent: 75,
      },
      tun: {
        name: 'Tun cu fitil scurt',
        hp: 90,
        damage: 18,
        cooldown: 18,
        costPrune: 45,
        costLemn: 75,
        trainTicks: 140,
        speedPercent: 66,
      },
    },
    ability: {
      id: 'iures',
      name: 'Oltenii cu toată lumea!',
      costPalinca: 0,
      cooldownTicks: 360,
      description:
        'Iureș oltenesc: toți ai tăi prind putere și iuțeală la mânie, fără să mai stea la discuții.',
    },
    motto: '„Oltenii cu toată lumea — nu stăm patru ore pe câmp!”',
    guide: {
      strengths: 'Pâlcuri iuți: 2× Pandur, 2× Haiduc călare (în Prezent Dacia vine singură), olteni harnici la 15 praz.',
      tradeoff: 'Bătaie între ai tăi: 6+ ostași care stau degeaba 45s se iau la harță și pică unul (doi, de la 12 în sus).',
      advice: 'Nu-i ține la poartă: trimite-i la atac sau pune-i la treabă — oltenii nu stau patru ore pe câmp.',
    },
    builtLine: 'Făcurăm și asta, vere!',
    winLine: 'Băturăm pe toată lumea, vere! De la Craiova până la mare!',
    loseLine: 'Ne luară curtea, vere… da’ ne întoarcem noi!',
    lines: {
      select: ['Zi, vere!', 'Ce fuse?', 'Aici sunt, mânca-ți-aș!', 'Gata de harță!'],
      move: ['Fugă, vere!', 'Nu stăm patru ore pe câmp!', 'Mergem la Craiova!'],
      wood: ['Tăiarăm pădurea, vere!', 'Dă toporu’ încoa’!'],
      plums: ['Praz și prune, forță!', 'Culeserăm tot!'],
      build: ['O ridicăm acuma, vere!', 'Nu stăm pe gânduri!'],
      drink: ['Hai noroc, vere!', 'Zaibăr de-ăl bun!'],
      full: ['Nu mai încăpem, vere!'],
      attack: ['Pe ei, cu toată lumea!', 'Bagă sabia-n teacă că te tai singur!', 'Din Craiova, fără frică!'],
      die: ['Aoleu, mânca-ți-aș…', 'Mă dovediră…'],
      taunt: ['Cu toată lumea ne batem, vere!', 'Bagă sabia-n teacă!'],
      scandal: ['Ia uite-i, vere, se luară!', 'Stai că mă bag și eu!'],
    },
  },

  otomani: {
    id: 'otomani',
    name: 'Poarta',
    color: 0xc62828,
    hatColor: 0xf2f2f2,
    coatColor: 0x9a1f1f,
    weapon: 'sabre',
    speedPercent: 100,
    buildTimePercent: 100,
    buildingHpPercent: 100,
    foodName: 'Peșcheș',
    paysHaraci: false,
    traffic: false,
    rival: null,
    quips: {},
    units: {
      taran: { name: 'Hamal', hp: 25, damage: 2, cooldown: 10, costPrune: 0, costLemn: 0, trainTicks: 1 },
      // Come to collect: as tough as a plăieș, and there is always more than one.
      ostas: { name: 'Ienicer', hp: 70, damage: 9, cooldown: 10, costPrune: 0, costLemn: 0, trainTicks: 1 },
      smecher: SMECHER,
      stegar: STEGAR,
      iscoada: ISCOADA,
      preot: PREOT,
      arcas: {
        name: 'Arcaș ienicer',
        hp: 40,
        damage: 7,
        cooldown: 11,
        costPrune: 0,
        costLemn: 0,
        trainTicks: 1,
      },
      calaras: {
        name: 'Sipahiu',
        hp: 95,
        damage: 11,
        cooldown: 10,
        costPrune: 0,
        costLemn: 0,
        trainTicks: 1,
        speedPercent: 145,
      },
      berbec: BERBEC,
      tun: {
        name: 'Bombardă',
        hp: 110,
        damage: 18,
        cooldown: 24,
        costPrune: 0,
        costLemn: 0,
        trainTicks: 1,
        speedPercent: 60,
      },
    },
    ability: { id: 'none', name: '', costPalinca: 0, cooldownTicks: 0, description: '' },
    motto: '',
    guide: {
      strengths: '',
      tradeoff: '',
      advice: '',
    },
    builtLine: '',
    winLine: '',
    loseLine: '',
    lines: {
      select: ['Unde-i haraciul?', 'Peșcheș, efendi!'],
      move: ['Haide, haide!'],
      wood: ['Haide!'],
      plums: ['Haide!'],
      build: ['Haide!'],
      drink: ['Asta nu-i șerbet…', 'Numai un pic, să nu afle aga.'],
      full: ['Yok.'],
      attack: ['Haraciul, bre!', 'Plata la Poartă!'],
      die: ['Aman…', 'Vai de zilele mele, efendi…'],
      taunt: ['Haide!'],
      scandal: ['Ce-i zarva asta, bre?', 'La Stambul nu-i așa ceva.'],
    },
  },
};

/**
 * The mall crowd talks the same wherever it was raised. `scandal` here is
 * what he shouts when he starts one.
 */
export const SMECHER_LINES: Readonly<Record<LineKind, readonly string[]>> = {
  select: ['Zi, șefu’.', 'Care-i treaba?', 'Știi cine-s eu?'],
  move: ['Merg, da’ cu mașina.', 'Imediat, șefu’.', 'Hai că vin, nu mă stresa.'],
  wood: ['Eu, la lemne? Hai, mă…'],
  plums: ['Eu nu culeg, eu cumpăr.'],
  build: ['Am un băiat care face.'],
  drink: ['Dă și la băiatu’!', 'Asta-i pe bune, nu de la mall.'],
  full: ['Nu-i de mine acolo.'],
  attack: ['Îl fac, șefu’!', 'Ce te uiți, bă?', 'Lasă-l pe mine.'],
  die: ['Nu mă lăsa, șefu’…', 'Sună-l pe tata…'],
  taunt: ['Ce vrei, bă?!'],
  scandal: ['CE TE UIȚI, BĂ?!', 'Știi cine-i tata?!', 'Hai afară, dacă ai curaj!', 'Mie-mi zici, bă?!'],
};

export const STEGAR_LINES: Readonly<Record<LineKind, readonly string[]>> = {
  select: ['Pentru că sunt alergic la metal!', 'Eu am băț și pânză!', 'E o onoare să fii stegar!'],
  move: ['Cap de bour!', 'Când e cald vă fac și vânt!', 'Plec primul, cu fața de supărat!'],
  wood: ['Eu țin steagul, nu toporul!'],
  plums: ['Stegarul nu culege!'],
  build: ['Vă fac vânt cât munciți!'],
  drink: ['Doar o gură, să nu ruginească bățul!'],
  full: ['Nu încape steagul acolo!'],
  attack: ['Cap de bour!', 'Ștefan! Ăștia au metal!', 'Cu băț și pânză înainte!'],
  die: ['Eu-s alergic la metal!', 'Țineți steagul sus…'],
  taunt: ['Cap de bour!', 'Când e cald vă fac și vânt!'],
  scandal: ['Băi jderilor, gata cu caterinca!'],
};

export const ISCOADA_LINES: Readonly<Record<LineKind, readonly string[]>> = {
  select: ['Șșșt! Sunt iscoadă!', 'Am ochelarii la mine!', 'Spune, încotro?'],
  move: ['Pe furiș…', 'Nu mă vede nimeni!', 'Mă strecor prin pădure.'],
  wood: ['Eu doar număr copacii.'],
  plums: ['Iau doar două pentru drum.'],
  build: ['Stau de șase!'],
  drink: ['Una mică, pentru curaj!'],
  full: ['Prea multă lume acolo.'],
  attack: ['Te-am văzut primul!', 'Din umbră!'],
  die: ['M-au dibuit…', 'Au văzut iscoada…'],
  taunt: ['Nici nu știi de unde vin!'],
  scandal: ['Stau în tufiș și iau notițe.'],
};

/** Comedic Romanian Priest lines routed by `LineKind` and Priest special actions. */
export const PRIEST_LINES: Readonly<Record<LineKind, readonly string[]>> = {
  select: ['Doamne-ajută, fiule!', 'Cu ce acatist vii?', 'Ascult, să fie primit!'],
  move: ['Merg cu cădelnița!', 'Pe cărarea cea dreaptă!', 'Îndată, cu pace!'],
  wood: ['Eu binecuvântez toporul, nu-l țin.'],
  plums: ['Astea-s pentru prescură și colivă, nu?'],
  build: ['Pun o rugăciune la temelie!'],
  drink: ['Doar o gură de vin bisericesc!', 'Pentru sângele domniei tale!'],
  full: ['Nu mai încape nici o strană acolo!'],
  attack: ['Nu lovesc, doar îl spovedesc!', 'Stai să-i fac o sfeștanie!'],
  die: ['Doamne, primește-mă…', 'A căzut cădelnița…'],
  taunt: ['Pocăiește-te, păgânule!'],
  scandal: ['Potoliți-vă, fraților, că-i păcat!', 'Sfeștanie la toată lumea!'],
};

export const PRIEST_SPECIAL_LINES: Readonly<{
  readonly heal: readonly string[];
  readonly chant: readonly string[];
  readonly convert: readonly string[];
  readonly blessing: readonly string[];
}> = {
  heal: ['Sfeștanie la oaste!', 'Sănătate și mântuire!', 'Să se lege rana!'],
  chant: ['Miluiește, Doamne…', 'Wololo, fiule, vino la noi!', 'Lasă rătăcirea și treci încoa’!'],
  convert: ['De azi ții cu noi, amin!', 'Bine ai venit în strană!', 'S-a spovedit și s-a întors!'],
  blessing: ['Doamne miluiește…', 'Slujbă de protecție peste oaste!', 'Să fie cu pace și armură!'],
};

/** What a unit says when its #4d regional quirk fires (rendered as a bubble + matched voice clip). */
export const FACTION_QUIRK_LINES: Readonly<Record<FactionQuirkTag, readonly string[]>> = {
  stubborn1: ['Și vrei, wăi?'],
  stubborn2: ['Și, și vrei, wăi?!'],
  stubbornUnlock: ['Hai wăi, atâta mă fuți cu cursorul la cap!'],
  drunk: ['Ei se îmbată și umblă random pe hartă!'],
  drunkRefuse: ['Suntem razna!'],
  drunkSober: ['Hai wăi, la muncă, că mi-a trecut!'],
  coffee: ['Poate mâine după o cafă…', 'Mâine ne apucăm…'],
  brawl: ['Cu toată lumea ne batem, vere!', 'Nu stăm patru ore pe câmp!'],
  ciubuc: ['Hai să producem ceva pentru societate!'],
  intimidate: ['Bagă sabia-n teacă, că te tai singur!', 'Puterea intimidării!'],
  inland: ['Aici e modul practice, să prinzi regulile…', 'Să prinzi regulile, că marea-i departe!'],
};
