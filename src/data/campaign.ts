import type { Difficulty } from '../ai/skirmish';
import type { BuildingKind, TechId } from './buildings';
import type { FactionId, UnitKind } from './factions';
import type { PLACES } from './romania';
import type { Stock } from '../sim/world';

/** Canonical identifiers for the 7 satirical single-player campaign missions. */
export type CampaignMissionId =
  | 'm1_dobrogea'
  | 'm2_moldova'
  | 'm3_ardeal'
  | 'm4_oltenia'
  | 'm5_tara'
  | 'm6_unirea'
  | 'm7_prezent';

export type CampaignOriginAnchor =
  | { readonly kind: 'courtOffset'; readonly faction: FactionId; readonly dx: number; readonly dy: number }
  | { readonly kind: 'place'; readonly place: keyof typeof PLACES; readonly dx?: number; readonly dy?: number };

export interface PrebuiltBuildingDef {
  readonly kind: BuildingKind;
  /** Offset from the owning faction's court `(tx, ty)`. */
  readonly dx: number;
  readonly dy: number;
  readonly done?: boolean;
}

export interface StartUnitDef {
  readonly kind: UnitKind;
  readonly count: number;
  readonly role?: 'auras';
  readonly hpOverride?: number;
  readonly dx?: number;
  readonly dy?: number;
}

export interface CampaignRivalDef {
  readonly faction: FactionId;
  readonly era: number;
  readonly attacks: boolean;
  /** If true on `'usor'`, rival stays defensive only; on `'normal'`/`'greu'`, attacks per schedule. */
  readonly attacksOnlyAboveEasy?: boolean;
  /** Optional override for `SkirmishAi.firstAttackTick` in this mission. */
  readonly firstAttackTick?: number;
  readonly stock?: Readonly<Partial<Stock>>;
  readonly prebuilt?: readonly PrebuiltBuildingDef[];
  readonly startUnits?: readonly StartUnitDef[];
}

export interface CampaignWaveDef {
  readonly id: string;
  /** Nominal tick on `'normal'` difficulty. */
  readonly atTick: number;
  readonly faction: FactionId;
  readonly origin: CampaignOriginAnchor;
  /** Preferred target; defaults to attacking the player's court. */
  readonly attackPlayerCourt?: boolean;
  readonly units: readonly { readonly kind: UnitKind; readonly count: number }[];
  readonly alertTitle: string;
  readonly alertJoke: string;
}

export type BeatTrigger =
  | { readonly type: 'tick'; readonly tick: number }
  | { readonly type: 'waveSpawned'; readonly waveId: string }
  | { readonly type: 'objectiveDone'; readonly objectiveId: string };

export interface CampaignBeatDef {
  readonly id: string;
  readonly trigger: BeatTrigger;
  readonly speakerFaction: FactionId;
  readonly title: string;
  readonly joke: string;
}

export type ObjectivePredicate =
  | { readonly type: 'buildCount'; readonly kinds: readonly BuildingKind[]; readonly count: number }
  | { readonly type: 'unitCount'; readonly kind: UnitKind | 'fighter'; readonly count: number }
  | { readonly type: 'advanceEra'; readonly minEra: number }
  | { readonly type: 'repelWaves'; readonly waveIds: readonly string[] }
  | { readonly type: 'surviveTicks'; readonly ticks: number; readonly requireWaves?: readonly string[] }
  | { readonly type: 'destroyCourts'; readonly factions: readonly FactionId[] }
  | { readonly type: 'castVedenie' }
  | { readonly type: 'researchTech'; readonly techId: TechId }
  | { readonly type: 'faithOrConquest'; readonly rivalFactions: readonly FactionId[] }
  | { readonly type: 'unitAlive'; readonly role: 'auras' }
  | { readonly type: 'abilityEnemies'; readonly ability: 'plaja' | 'palinca'; readonly minTotal: number }
  | { readonly type: 'winUnderTicks'; readonly maxTicks: number }
  | { readonly type: 'noHaraciPaid' }
  | { readonly type: 'simultaneousUnits'; readonly requirements: readonly { readonly kind: UnitKind; readonly count: number }[] };

export interface CampaignObjectiveDef {
  readonly id: string;
  readonly label: string;
  readonly check: ObjectivePredicate;
}

export interface CampaignMissionDef {
  readonly id: CampaignMissionId;
  readonly number: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly title: string;
  readonly subtitle: string;
  readonly player: FactionId;
  readonly era: number;
  readonly eraLabel: string;
  readonly mapScale: 1 | 1.5;
  readonly seed: number;
  readonly activeFactions: readonly FactionId[];
  readonly startPlaces?: Readonly<Partial<Record<FactionId, keyof typeof PLACES>>>;
  /** Symmetric allied faction pairs (e.g. M4, M6, M7 coalitions). */
  readonly allies?: readonly (readonly [FactionId, FactionId])[];
  readonly haraci: boolean;
  readonly allowFaithVictory: boolean;
  readonly earlyHaraciTick?: number;
  readonly stock: Readonly<Partial<Stock>>;
  readonly prebuilt: readonly PrebuiltBuildingDef[];
  readonly startUnits: readonly StartUnitDef[];
  readonly extraPeasants?: number;
  readonly researched?: readonly TechId[];
  readonly rivals: readonly CampaignRivalDef[];
  readonly waves: readonly CampaignWaveDef[];
  readonly beats: readonly CampaignBeatDef[];
  readonly briefing: string;
  readonly primaryObjectives: readonly CampaignObjectiveDef[];
  readonly bonusObjective: CampaignObjectiveDef;
  readonly winPunchline: string;
  readonly losePunchline: string;
  readonly faithLosePunchline?: string;
}

/** Curated 7-mission satirical campaign (*Campania României*). */
export const CAMPAIGN_MISSIONS: readonly CampaignMissionDef[] = [
  {
    id: 'm1_dobrogea',
    number: 1,
    title: 'Hai la mare',
    subtitle: 'Dobrogea · Epoca Voievodală',
    player: 'dobrogea',
    era: 0,
    eraLabel: 'Voievodat (1600)',
    mapScale: 1,
    seed: 1601,
    activeFactions: ['dobrogea'],
    haraci: false,
    allowFaithVictory: false,
    stock: { lemn: 180, prune: 100 },
    extraPeasants: 1,
    prebuilt: [{ kind: 'livada', dx: -3, dy: 2, done: true }],
    startUnits: [],
    rivals: [],
    waves: [
      {
        id: 'm1_wave_1',
        atTick: 900,
        faction: 'otomani',
        origin: { kind: 'courtOffset', faction: 'dobrogea', dx: -7, dy: 2 },
        attackPlayerCourt: true,
        units: [
          { kind: 'ostas', count: 3 },
          { kind: 'arcas', count: 1 },
        ],
        alertTitle: 'Solul Poartei la vad',
        alertJoke:
          'Pașa a auzit că aveți șezlonguri fără autorizație — trimite ienicerii după taxă de stațiune!',
      },
      {
        id: 'm1_wave_2',
        atTick: 1800,
        faction: 'otomani',
        origin: { kind: 'courtOffset', faction: 'dobrogea', dx: -8, dy: -3 },
        attackPlayerCourt: true,
        units: [
          { kind: 'ostas', count: 4 },
          { kind: 'arcas', count: 2 },
        ],
        alertTitle: 'Valul 2 la Pontul Euxin',
        alertJoke: 'Valul al doilea otoman trece vadul! Arcașii Poartei vor să închidă cherhanaua înainte de cină!',
      },
    ],
    beats: [
      {
        id: 'm1_intro',
        trigger: { type: 'tick', tick: 1 },
        speakerFaction: 'dobrogea',
        title: 'Ovidiu pe șezlong',
        joke: 'De două mii de ani aștept scrisoare de la Roma; până vine poșta, ridică Cherhanaua și un Poligon!',
      },
      {
        id: 'm1_pod_done',
        trigger: { type: 'objectiveDone', objectiveId: 'm1_pod' },
        speakerFaction: 'dobrogea',
        title: 'Inginerie dunăreană',
        joke: 'Spunea Mircea cel Bătrân la Rovine: pod să fie, că restul e bălăceală strategică!',
      },
      {
        id: 'm1_wave1_beat',
        trigger: { type: 'waveSpawned', waveId: 'm1_wave_1' },
        speakerFaction: 'dobrogea',
        title: 'Păcală la ghișeu',
        joke: 'Spune-i Pașei că bonul fiscal e pe fundul Mării Negre, iar umbrelele nu se impozitează!',
      },
      {
        id: 'm1_wave2_beat',
        trigger: { type: 'waveSpawned', waveId: 'm1_wave_2' },
        speakerFaction: 'dobrogea',
        title: 'Sirenele din Eforie',
        joke: 'Ovidiu își acoperă urechile: sirenele cântă fals, dar măcar îneacă zgomotul săgeților otomane!',
      },
    ],
    briefing:
      'Poetul Ovidiu tot scrie poezii triste la Tomis, Mircea cel Bătrân păzește vadurile Dunării de ieniceri, iar Păcală a jurat că nu pune mâna pe sabie până nu mănâncă un chefal proaspăt.',
    primaryObjectives: [
      {
        id: 'm1_cherhana',
        label: 'Construiește o Cherhana',
        check: { type: 'buildCount', kinds: ['cherhana'], count: 1 },
      },
      {
        id: 'm1_poligon',
        label: 'Construiește un Poligon',
        check: { type: 'buildCount', kinds: ['poligon'], count: 1 },
      },
      {
        id: 'm1_pod',
        label: 'Construiește un Pod peste apă',
        check: { type: 'buildCount', kinds: ['pod'], count: 1 },
      },
      {
        id: 'm1_fighters',
        label: 'Pregătește 6 luptători activi',
        check: { type: 'unitCount', kind: 'fighter', count: 6 },
      },
      {
        id: 'm1_repel',
        label: 'Respinge cele 2 valuri otomane',
        check: { type: 'repelWaves', waveIds: ['m1_wave_1', 'm1_wave_2'] },
      },
    ],
    bonusObjective: {
      id: 'm1_bonus_plaja',
      label: 'Bilet la șezlong: trimite cel puțin 1 dușman la plajă cu „Hai la mare”',
      check: { type: 'abilityEnemies', ability: 'plaja', minTotal: 1 },
    },
    winPunchline:
      'Tomisul e salvat! Ovidiu și-a luat abonament la beach-bar, iar ienicerii au rămas datori cu șezlongul.',
    losePunchline:
      'Ne-au luat și umbrelele, și cherhanaua. Până și Păcală a fugit cu barca la Bulgari!',
  },
  {
    id: 'm2_moldova',
    number: 2,
    title: 'Fără metal, wăi!',
    subtitle: 'Moldova · Epoca Cetăților',
    player: 'moldova',
    era: 0,
    eraLabel: 'Voievodat → Ep. Fanariotă',
    mapScale: 1,
    seed: 1602,
    activeFactions: ['moldova'],
    haraci: false,
    allowFaithVictory: false,
    stock: { lemn: 160, prune: 110 },
    extraPeasants: 1,
    prebuilt: [
      { kind: 'livada', dx: -3, dy: 2, done: true },
      { kind: 'tabara', dx: 4, dy: -2, done: true },
    ],
    startUnits: [
      { kind: 'ostas', count: 2, dx: 2, dy: 4 },
      { kind: 'stegar', count: 1, role: 'auras', hpOverride: 85, dx: 1, dy: 4 },
    ],
    rivals: [],
    waves: [
      {
        id: 'm2_wave_1',
        atTick: 750,
        faction: 'otomani',
        origin: { kind: 'courtOffset', faction: 'moldova', dx: 4, dy: 12 },
        attackPlayerCourt: true,
        units: [
          { kind: 'ostas', count: 3 },
          { kind: 'arcas', count: 2 },
        ],
        alertTitle: 'Straja Prutului',
        alertJoke: 'Ienicerii și arcașii Poartei trec Prutul spre Suceava! Pregătiți scuturile la hotar!',
      },
      {
        id: 'm2_wave_2',
        atTick: 1600,
        faction: 'otomani',
        origin: { kind: 'courtOffset', faction: 'moldova', dx: -5, dy: 12 },
        attackPlayerCourt: true,
        units: [
          { kind: 'ostas', count: 3 },
          { kind: 'calaras', count: 2 },
        ],
        alertTitle: 'Spânul cu Sipahii',
        alertJoke: 'Cavaleria otomană năvălește din codru! Aduceți sulițele pe flancuri!',
      },
      {
        id: 'm2_wave_3',
        atTick: 2500,
        faction: 'otomani',
        origin: { kind: 'courtOffset', faction: 'moldova', dx: 2, dy: 14 },
        attackPlayerCourt: true,
        units: [
          { kind: 'ostas', count: 4 },
          { kind: 'calaras', count: 2 },
          { kind: 'tun', count: 1 },
        ],
        alertTitle: 'Bombarda Poartei',
        alertJoke: 'Bateria grea a Poartei intră în bătaie cu tunul de asediu!',
      },
    ],
    beats: [
      {
        id: 'm2_intro',
        trigger: { type: 'tick', tick: 1 },
        speakerFaction: 'moldova',
        title: 'Sfatul de la Vaslui',
        joke: 'Ștefan a zis scurt: cine n-are sabie, pune mâna pe ciomag; cine are steag, să nu-l scape pe Auraș!',
      },
      {
        id: 'm2_wave1_beat',
        trigger: { type: 'waveSpawned', waveId: 'm2_wave_1' },
        speakerFaction: 'moldova',
        title: 'Muma lui Ștefan cel Mare',
        joke: 'Muma lui Ștefan încuie poarta cetății: «Du-te la oaste, nu veni acasă după cireșe!»',
      },
      {
        id: 'm2_wave2_beat',
        trigger: { type: 'waveSpawned', waveId: 'm2_wave_2' },
        speakerFaction: 'moldova',
        title: 'Harap-Alb în codru',
        joke: 'Auzi tropot prin codru, wăi! Nici Harap-Alb n-o văzut atâția sipahii la un loc fără să strige după Ochilă!',
      },
      {
        id: 'm2_wave3_beat',
        trigger: { type: 'waveSpawned', waveId: 'm2_wave_3' },
        speakerFaction: 'moldova',
        title: 'Stegarul Auraș',
        joke: 'Ștefan! Ăștia au METAL! Au adus tunul și nici măcar n-avem cască de protecție!',
      },
    ],
    briefing:
      'La Suceava și Iași bat tobele Poartei. Ștefan cel Mare a spus să nu deschideți porțile oricui („Așa zicea și Mama!”), Daniil Sihastrul vă roagă să intrați măcar în Epoca Cetăților, iar Ion Creangă cere să-i terminați Bojdeuca înainte să fugă băieții la cireșe.',
    primaryObjectives: [
      {
        id: 'm2_era1',
        label: 'Treci în Epoca Cetăților (Ep. 1)',
        check: { type: 'advanceEra', minEra: 1 },
      },
      {
        id: 'm2_bojdeuca',
        label: 'Ridică Bojdeuca lui Creangă',
        check: { type: 'buildCount', kinds: ['monument_1'], count: 1 },
      },
      {
        id: 'm2_repel',
        label: 'Respinge toate cele 3 valuri ale Poartei',
        check: { type: 'repelWaves', waveIds: ['m2_wave_1', 'm2_wave_2', 'm2_wave_3'] },
      },
    ],
    bonusObjective: {
      id: 'm2_bonus_auras',
      label: 'Auraș nemuritor: termină misiunea cu Stegarul Auraș în viață',
      check: { type: 'unitAlive', role: 'auras' },
    },
    winPunchline:
      'Așa, wăi! Bojdeuca e plină de cireșe, Balaurul s-a ascuns în codru, iar Pașa scrie recenzii proaste despre Moldova.',
    losePunchline:
      'S-a dus Cetatea, s-au dus și cireșele. Nică o să ne spună la toate poveștile că n-am știut să ținem scutul!',
  },
  {
    id: 'm3_ardeal',
    number: 3,
    title: 'Încet, dar trainic',
    subtitle: 'Ardeal · Epoca Cetăților (Apărare)',
    player: 'ardeal',
    era: 1,
    eraLabel: 'Epoca Fanariotă (1750)',
    mapScale: 1,
    seed: 1603,
    activeFactions: ['ardeal'],
    haraci: false,
    allowFaithVictory: false,
    stock: { lemn: 240, prune: 130, palinca: 3 },
    extraPeasants: 2,
    prebuilt: [
      { kind: 'livada', dx: -3, dy: 2, done: true },
      { kind: 'cazan', dx: 4, dy: -2, done: true },
      { kind: 'tabara', dx: -4, dy: -3, done: true },
    ],
    startUnits: [{ kind: 'ostas', count: 3, dx: 2, dy: 4 }],
    rivals: [],
    waves: [
      {
        id: 'm3_wave_1',
        atTick: 800,
        faction: 'otomani',
        origin: { kind: 'courtOffset', faction: 'ardeal', dx: -12, dy: 2 },
        attackPlayerCourt: true,
        units: [
          { kind: 'ostas', count: 4 },
          { kind: 'arcas', count: 2 },
        ],
        alertTitle: 'Ienicerii pe Mureș',
        alertJoke:
          'Bat turcii la poarta Ardealului! Badea Cârțan zice să nu te grăbești, dar nici să adormi pe zid!',
      },
      {
        id: 'm3_wave_2',
        atTick: 1550,
        faction: 'otomani',
        origin: { kind: 'courtOffset', faction: 'ardeal', dx: -12, dy: -3 },
        attackPlayerCourt: true,
        units: [
          { kind: 'ostas', count: 4 },
          { kind: 'calaras', count: 2 },
          { kind: 'berbec', count: 1 },
        ],
        alertTitle: 'Berbecii pe Târnava',
        alertJoke: 'Valul al doilea aduce un berbec de asediu și sipahii spre porțile Albei!',
      },
      {
        id: 'm3_wave_3',
        atTick: 2250,
        faction: 'otomani',
        origin: { kind: 'courtOffset', faction: 'ardeal', dx: -13, dy: 5 },
        attackPlayerCourt: true,
        units: [
          { kind: 'ostas', count: 5 },
          { kind: 'arcas', count: 2 },
          { kind: 'berbec', count: 2 },
        ],
        alertTitle: 'Marele Asediu la Alba',
        alertJoke:
          'Doi berbeci de asediu la porți! Meșterul Manole ține bolțarii, tu toarnă pălinca!',
      },
    ],
    beats: [
      {
        id: 'm3_intro',
        trigger: { type: 'tick', tick: 1 },
        speakerFaction: 'ardeal',
        title: 'Sfat Domol la Alba',
        joke: 'No, ascultă la Badea Cârțan: cine se grăbește ajunge obosit la bătălie. Pune două turnuri și-o biserică!',
      },
      {
        id: 'm3_zid_beat',
        trigger: { type: 'objectiveDone', objectiveId: 'm3_zid' },
        speakerFaction: 'ardeal',
        title: 'Meșterul Manole',
        joke: 'Zidul stă drept ca lumânarea! N-am zidit pe Ana, am pus numai bolțari sfințiți.',
      },
      {
        id: 'm3_wave2_beat',
        trigger: { type: 'tick', tick: 1200 },
        speakerFaction: 'ardeal',
        title: 'Corbul lui Corvin',
        joke: 'Legenda lui Dracula e pentru broșuri de turist — pe aici pălinca de prune adoarme oastea adversă pe loc!',
      },
      {
        id: 'm3_wave3_beat',
        trigger: { type: 'waveSpawned', waveId: 'm3_wave_3' },
        speakerFaction: 'ardeal',
        title: 'Asediul Apusenilor',
        joke: 'Iancu de Hunedoara ar zice să nu lăsăm niciun berbec să treacă de metereze!',
      },
    ],
    briefing:
      'Turcii bat în Munții Apuseni, dar în Ardeal nimeni nu se grăbește fără fundație adâncă. Meșterul Manole a promis că nu zidește pe nimeni în turn (că tot durează cu +30%), Matei Corvin a scăpat inelul în cazanul cu pălincă, iar turiștii întreabă unde stă Dracula.',
    primaryObjectives: [
      {
        id: 'm3_turn',
        label: 'Ridică 2 Turnuri de veghe',
        check: { type: 'buildCount', kinds: ['turn'], count: 2 },
      },
      {
        id: 'm3_biserica',
        label: 'Sfințește Biserica fortificată',
        check: { type: 'buildCount', kinds: ['biserica'], count: 1 },
      },
      {
        id: 'm3_zid',
        label: 'Înalță 6 dale de Zid / Poartă',
        check: { type: 'buildCount', kinds: ['zid', 'poarta'], count: 6 },
      },
      {
        id: 'm3_survive',
        label: 'Rezistă 4 minute și respinge cele 3 valuri',
        check: { type: 'surviveTicks', ticks: 2400, requireWaves: ['m3_wave_1', 'm3_wave_2', 'm3_wave_3'] },
      },
    ],
    bonusObjective: {
      id: 'm3_bonus_palinca',
      label: 'Cinsteală ardelenească: prinde 4+ dușmani la pahar cu „Stai să bem o pălincă”',
      check: { type: 'abilityEnemies', ability: 'palinca', minTotal: 4 },
    },
    winPunchline:
      'No, vezi? Ielele au dansat pe metereze, otomanii au adormit lângă cazan, iar Ardealul a rămas tot drept!',
    losePunchline:
      'Or dărâmat zidul înainte să se răcească pălinca. Nici Badea Cârțan n-o văzut așa rușine până la Roma!',
  },
  {
    id: 'm4_oltenia',
    number: 4,
    title: 'Cu toată lumea!',
    subtitle: 'Oltenia · Blitz & Ceață de război',
    player: 'oltenia',
    era: 1,
    eraLabel: 'Epoca Fanariotă (1750)',
    mapScale: 1.5,
    seed: 1604,
    activeFactions: ['oltenia', 'tara', 'dobrogea'],
    allies: [['tara', 'dobrogea']],
    haraci: false,
    allowFaithVictory: false,
    stock: { lemn: 180, prune: 150 },
    extraPeasants: 2,
    prebuilt: [
      { kind: 'livada', dx: -3, dy: 2, done: true },
      { kind: 'tabara', dx: 4, dy: -2, done: true },
      { kind: 'poligon', dx: -4, dy: -3, done: true },
      { kind: 'grajd', dx: 4, dy: 3, done: true },
    ],
    startUnits: [
      { kind: 'iscoada', count: 1, dx: 2, dy: 4 },
      { kind: 'ostas', count: 2, dx: 3, dy: 4 },
      { kind: 'calaras', count: 2, dx: 4, dy: 4 },
    ],
    rivals: [
      {
        faction: 'tara',
        era: 1,
        attacks: true,
        attacksOnlyAboveEasy: true,
        firstAttackTick: 1800,
        stock: { lemn: 120, prune: 100 },
        prebuilt: [
          { kind: 'livada', dx: -3, dy: 2, done: true },
          { kind: 'tabara', dx: 4, dy: -2, done: true },
        ],
        startUnits: [{ kind: 'ostas', count: 2, dx: -2, dy: 4 }],
      },
      {
        faction: 'dobrogea',
        era: 1,
        attacks: true,
        firstAttackTick: 1500,
        stock: { lemn: 120, prune: 100 },
        prebuilt: [
          { kind: 'livada', dx: -3, dy: 2, done: true },
          { kind: 'grajd', dx: 4, dy: -2, done: true },
        ],
        startUnits: [{ kind: 'arcas', count: 2, dx: -2, dy: 4 }],
      },
    ],
    waves: [
      {
        id: 'm4_dobrogea_raid',
        atTick: 900,
        faction: 'dobrogea',
        origin: { kind: 'courtOffset', faction: 'dobrogea', dx: -5, dy: 2 },
        attackPlayerCourt: true,
        units: [
          { kind: 'calaras', count: 2 },
          { kind: 'arcas', count: 2 },
        ],
        alertTitle: 'Raidul de la Constanța',
        alertJoke: 'Dobrogea trimite călărași și arcași spre tabăra Olteniei înainte să treceți Oltul!',
      },
    ],
    beats: [
      {
        id: 'm4_intro',
        trigger: { type: 'tick', tick: 1 },
        speakerFaction: 'oltenia',
        title: 'Jurământ la Padeș',
        joke: 'Vere, calul lui Făt-Frumos mănâncă jăratic, al nostru mănâncă praz! Caută-i prin ceață și dă năvală!',
      },
      {
        id: 'm4_fog_beat',
        trigger: { type: 'tick', tick: 600 },
        speakerFaction: 'oltenia',
        title: 'Nea Mărin',
        joke: 'Păi ce facem, mă, ne uităm la ceață? Trimite iscoada peste Olt, că Sfarmă-Piatră așteaptă ordin!',
      },
      {
        id: 'm4_raid_beat',
        trigger: { type: 'waveSpawned', waveId: 'm4_dobrogea_raid' },
        speakerFaction: 'oltenia',
        title: 'Mihai Viteazul la șa',
        joke: 'Când intră călărașii Olteniei în galop, până și marea își strânge prosoapele de pe plajă!',
      },
    ],
    briefing:
      'Tudor Vladimirescu ridică Pandurii, Iancu Jianu pregătește caii, iar Mihai Viteazul a zis să nu așteptați până mâine dacă puteți uni trei provincii azi. Țara Românească și Dobrogea s-au vorbit între ele să vă țină piept — Oltenii cu toată lumea!',
    primaryObjectives: [
      {
        id: 'm4_courts',
        label: 'Cercetează prin ceață și dărâmă Curțile din Țara Românească și Dobrogea',
        check: { type: 'destroyCourts', factions: ['tara', 'dobrogea'] },
      },
    ],
    bonusObjective: {
      id: 'm4_bonus_speed',
      label: 'Iureș fulger: câștigă sub 6 minute — „Nu stăm patru ore pe câmp!”',
      check: { type: 'winUnderTicks', maxTicks: 3600 },
    },
    winPunchline:
      'Oltenia a rezolvat tot înainte de cina mare! Nici Mihai Viteazul n-o făcut treaba așa din scurt!',
    losePunchline:
      'Ne-au prins între două curți și-am rămas fără cai. Să vezi ce ne zice Nea Mărin acasă!',
  },
  {
    id: 'm5_tara',
    number: 5,
    title: 'Lasă că se rezolvă',
    subtitle: 'Țara Românească · Credință, Vedenie & Birocrație',
    player: 'tara',
    era: 1,
    eraLabel: 'Epoca Fanariotă → România Mare',
    mapScale: 1.5,
    seed: 1605,
    activeFactions: ['tara', 'moldova'],
    haraci: true,
    earlyHaraciTick: 450,
    allowFaithVictory: true,
    stock: { lemn: 190, prune: 160, credinta: 90 },
    extraPeasants: 2,
    prebuilt: [
      { kind: 'livada', dx: -3, dy: 2, done: true },
      { kind: 'biserica', dx: 4, dy: -2, done: true },
      { kind: 'tabara', dx: -4, dy: -3, done: true },
    ],
    startUnits: [
      { kind: 'preot', count: 1, dx: 2, dy: 4 },
      { kind: 'ostas', count: 2, dx: 3, dy: 4 },
    ],
    rivals: [
      {
        faction: 'moldova',
        era: 1,
        attacks: true,
        firstAttackTick: 2400,
        stock: { lemn: 140, prune: 120, credinta: 60 },
        prebuilt: [
          { kind: 'livada', dx: -3, dy: 2, done: true },
          { kind: 'tabara', dx: 4, dy: -2, done: true },
          { kind: 'biserica', dx: -4, dy: -3, done: true },
        ],
      },
    ],
    waves: [],
    beats: [
      {
        id: 'm5_intro',
        trigger: { type: 'tick', tick: 1 },
        speakerFaction: 'tara',
        title: 'Salonul lui Caragiale',
        joke: 'Curat constituțional! Scoate Preotul la rugăciune și întreabă-l pe Cetățeanul turmentat cu cine votăm azi!',
      },
      {
        id: 'm5_haraci_beat',
        trigger: { type: 'tick', tick: 450 },
        speakerFaction: 'otomani',
        title: 'Solul de la Stambul',
        joke: 'Sultanul cere haraci! Țepeș șoptește din umbră: «Trimite-le un dosar cu șină, să le pierdem urma!»',
      },
      {
        id: 'm5_vedenie_beat',
        trigger: { type: 'objectiveDone', objectiveId: 'm5_vedenie' },
        speakerFaction: 'tara',
        title: 'Vedenia Babei Dochia',
        joke: 'S-o ridicat ceața ca cojoacele Babei Dochia! Acu’ vedem și unde ascund moldovenii prunele!',
      },
      {
        id: 'm5_dosar_beat',
        trigger: { type: 'objectiveDone', objectiveId: 'm5_dosar' },
        speakerFaction: 'tara',
        title: 'Brâncoveanu & Trahanache',
        joke: 'Dosarul cu șină a plecat spre Iași cu ștampilă rotundă și timbru fiscal!',
      },
    ],
    briefing:
      'Poarta vrea haraci, Moldova bate din pinteni la Focșani, și toată curtea e plină de Cațavenci și Cetățeni turmentați. Vlad Țepeș ar da țepe, dar Trahanache propune metoda modernă: Vedenie de la Zamolxis și un Dosar cu șină trimis la Iași!',
    primaryObjectives: [
      {
        id: 'm5_vedenie',
        label: 'Aruncă Vedenie din Biserică',
        check: { type: 'castVedenie' },
      },
      {
        id: 'm5_dosar',
        label: 'Treci în Ep. 2 și cercetează Dosar cu șină',
        check: { type: 'researchTech', techId: 'dosar' },
      },
      {
        id: 'm5_finish',
        label: 'Câștigă prin Credință (500 🙏 + 60s) SAU dărâmă Curtea Moldovei',
        check: { type: 'faithOrConquest', rivalFactions: ['moldova'] },
      },
    ],
    bonusObjective: {
      id: 'm5_bonus_no_haraci',
      label: 'Zero șpagă la Stambul: câștigă fără să plătești niciun Haraci',
      check: { type: 'noHaraciPaid' },
    },
    winPunchline:
      'Domnește pacea și birocrația! Cațavencu ține discursuri în gol, iar Sultanul încă mai caută ștampila pe dosar.',
    losePunchline:
      'Au trecut și cu armata, și cu acatistele peste noi — vorba lui Trahanache: ai puțintică răbdare, da’ nu chiar așa!',
    faithLosePunchline:
      'Te-a bătut Moldova la acatiste! Clopotele de la Putna au sunat mai tare decât tot salonul lui Caragiale.',
  },
  {
    id: 'm6_unirea',
    number: 6,
    title: 'Marea Unire (1918)',
    subtitle: 'Ardeal · Războiul Mare & Artileria',
    player: 'ardeal',
    era: 2,
    eraLabel: 'România Mare (1918)',
    mapScale: 1.5,
    seed: 1606,
    activeFactions: ['ardeal', 'moldova', 'tara', 'oltenia'],
    allies: [
      ['moldova', 'tara'],
      ['moldova', 'oltenia'],
      ['tara', 'oltenia'],
    ],
    haraci: false,
    allowFaithVictory: false,
    stock: { lemn: 240, prune: 200, credinta: 40, fier: 20, tabla: 6 },
    extraPeasants: 3,
    prebuilt: [
      { kind: 'livada', dx: -3, dy: 2, done: true },
      { kind: 'tabara', dx: 4, dy: -2, done: true },
      { kind: 'poligon', dx: -4, dy: -3, done: true },
      { kind: 'grajd', dx: 4, dy: 3, done: true },
      { kind: 'asediu', dx: -5, dy: 4, done: true },
      { kind: 'biserica', dx: 5, dy: -4, done: true },
      { kind: 'mina', dx: -6, dy: 0, done: true },
    ],
    startUnits: [
      { kind: 'arcas', count: 3, dx: 2, dy: 4 },
      { kind: 'calaras', count: 2, dx: 3, dy: 4 },
      { kind: 'tun', count: 1, dx: 1, dy: 4 },
    ],
    rivals: [
      {
        faction: 'moldova',
        era: 2,
        attacks: true,
        firstAttackTick: 2200,
        stock: { lemn: 150, prune: 130, fier: 12, tabla: 4 },
        prebuilt: [
          { kind: 'livada', dx: -3, dy: 2, done: true },
          { kind: 'tabara', dx: 4, dy: -2, done: true },
          { kind: 'poligon', dx: -4, dy: -3, done: true },
        ],
      },
      {
        faction: 'tara',
        era: 2,
        attacks: true,
        firstAttackTick: 2200,
        stock: { lemn: 150, prune: 130, fier: 12, tabla: 4 },
        prebuilt: [
          { kind: 'livada', dx: -3, dy: 2, done: true },
          { kind: 'tabara', dx: 4, dy: -2, done: true },
          { kind: 'grajd', dx: -4, dy: -3, done: true },
        ],
      },
      {
        faction: 'oltenia',
        era: 2,
        attacks: true,
        firstAttackTick: 2200,
        stock: { lemn: 150, prune: 130, fier: 12, tabla: 4 },
        prebuilt: [
          { kind: 'livada', dx: -3, dy: 2, done: true },
          { kind: 'tabara', dx: 4, dy: -2, done: true },
          { kind: 'asediu', dx: -4, dy: -3, done: true },
        ],
      },
    ],
    waves: [
      {
        id: 'm6_tara_vanguard',
        atTick: 950,
        faction: 'tara',
        origin: { kind: 'courtOffset', faction: 'tara', dx: -4, dy: -4 },
        attackPlayerCourt: true,
        units: [
          { kind: 'arcas', count: 2 },
          { kind: 'ostas', count: 2 },
        ],
        alertTitle: 'Avangarda de peste Carpați',
        alertJoke: 'Oastea din Țara Românească trece Carpații cu arcași și ostași spre Alba Iulia!',
      },
      {
        id: 'm6_moldova_oltenia',
        atTick: 1850,
        faction: 'oltenia',
        origin: { kind: 'courtOffset', faction: 'oltenia', dx: 2, dy: -5 },
        attackPlayerCourt: true,
        units: [
          { kind: 'calaras', count: 2 },
          { kind: 'arcas', count: 2 },
          { kind: 'tun', count: 1 },
        ],
        alertTitle: 'Coloana Coaliției',
        alertJoke:
          'Vin trupele unite dinspre Olt și Moldova cu tunuri grele! Generalul Grigorescu: «Pe aici nu se trece!»',
      },
    ],
    beats: [
      {
        id: 'm6_intro',
        trigger: { type: 'tick', tick: 1 },
        speakerFaction: 'ardeal',
        title: 'Proclamația de la Alba Iulia',
        joke: 'Crăișorul Munților Avram Iancu privește din Apuseni: astăzi adunăm toate provinciile sub un singur steag!',
      },
      {
        id: 'm6_wave1_beat',
        trigger: { type: 'waveSpawned', waveId: 'm6_tara_vanguard' },
        speakerFaction: 'tara',
        title: 'Ecaterina Teodoroiu',
        joke: 'Înainte, băieți, sunteți cu mine! Să arătăm că și peste creste ajunge glasul regimentului!',
      },
      {
        id: 'm6_monument_beat',
        trigger: { type: 'objectiveDone', objectiveId: 'm6_bonus_monument' },
        speakerFaction: 'ardeal',
        title: 'Regele Ferdinand & Regina Maria',
        joke: 'Bate clopotul la Catedrala Încoronării! Nici balaurul cu șapte capete nu ne mai desparte!',
      },
    ],
    briefing:
      'Anul 1918: Iuliu Maniu și Vasile Goldiș strâng oastea la Alba Iulia, Regina Maria împarte curaj spitalelor, iar în față stau trei armate neînțelese. Generalul Grigorescu a dat ordinul: „Pe aici nu se trece!”, iar Greuceanu a lustruit tunurile.',
    primaryObjectives: [
      {
        id: 'm6_courts',
        label: 'Învinge întreaga coaliție și dărâmă Curțile din Moldova, Țara Românească și Oltenia',
        check: { type: 'destroyCourts', factions: ['moldova', 'tara', 'oltenia'] },
      },
    ],
    bonusObjective: {
      id: 'm6_bonus_monument',
      label: 'Clopote la Alba Iulia: ridică Catedrala Încoronării înainte de victorie',
      check: { type: 'buildCount', kinds: ['monument_2'], count: 1 },
    },
    winPunchline:
      '1 Decembrie pe toată harta! De la Oradea la Constanța se cântă Hora Unirii — și nimeni nu mai cere pașaport la Turnu Roșu!',
    losePunchline:
      'S-au pus toate trei coalițiile pe noi ca la Mărăști fără muniție. Greuceanu mai are de ascuțit tunurile!',
  },
  {
    id: 'm7_prezent',
    number: 7,
    title: 'Fonduri & Scandal (2024)',
    subtitle: 'Țara Românească (București) · Prezent',
    player: 'tara',
    era: 4,
    eraLabel: 'Prezent (2024)',
    mapScale: 1.5,
    seed: 1607,
    activeFactions: ['tara', 'ardeal', 'moldova', 'dobrogea'],
    startPlaces: { tara: 'bucuresti' },
    allies: [
      ['ardeal', 'moldova'],
      ['ardeal', 'dobrogea'],
      ['moldova', 'dobrogea'],
    ],
    haraci: false,
    allowFaithVictory: false,
    stock: { lemn: 280, prune: 240, palinca: 2, fier: 25, tabla: 12 },
    extraPeasants: 3,
    prebuilt: [
      { kind: 'livada', dx: -3, dy: 2, done: true },
      { kind: 'grajd', dx: 4, dy: -2, done: true },
      { kind: 'asediu', dx: -4, dy: -3, done: true },
      { kind: 'bloc', dx: 4, dy: 3, done: true },
      { kind: 'mina', dx: 0, dy: -3, done: true },
      { kind: 'uzina', dx: 0, dy: 4, done: true },
    ],
    startUnits: [
      { kind: 'calaras', count: 2, dx: 2, dy: 4 },
      { kind: 'berbec', count: 1, dx: 3, dy: 4 },
    ],
    rivals: [
      {
        faction: 'ardeal',
        era: 4,
        attacks: true,
        firstAttackTick: 2200,
        stock: { lemn: 160, prune: 140, fier: 15, tabla: 8 },
        prebuilt: [
          { kind: 'livada', dx: -3, dy: 2, done: true },
          { kind: 'grajd', dx: 4, dy: -2, done: true },
          { kind: 'mina', dx: -3, dy: -1, done: true },
        ],
      },
      {
        faction: 'moldova',
        era: 4,
        attacks: true,
        firstAttackTick: 2200,
        stock: { lemn: 160, prune: 140, fier: 15, tabla: 8 },
        prebuilt: [
          { kind: 'livada', dx: -3, dy: 2, done: true },
          { kind: 'grajd', dx: 4, dy: -2, done: true },
          { kind: 'mina', dx: -3, dy: -1, done: true },
        ],
      },
      {
        faction: 'dobrogea',
        era: 4,
        attacks: true,
        firstAttackTick: 2200,
        stock: { lemn: 160, prune: 140, fier: 15, tabla: 8 },
        prebuilt: [
          { kind: 'livada', dx: -3, dy: 2, done: true },
          { kind: 'grajd', dx: 4, dy: -2, done: true },
          { kind: 'mina', dx: -3, dy: -1, done: true },
        ],
      },
    ],
    waves: [
      {
        id: 'm7_coalition_convoy',
        atTick: 1050,
        faction: 'dobrogea',
        origin: { kind: 'courtOffset', faction: 'dobrogea', dx: -6, dy: 2 },
        attackPlayerCourt: true,
        units: [
          { kind: 'calaras', count: 2 },
          { kind: 'berbec', count: 1 },
          { kind: 'smecher', count: 1 },
        ],
        alertTitle: 'Convoiul Coaliției pe Centură',
        alertJoke: 'Provincialii intră pe banda de autobuz cu buldozerul și șmecherii spre București!',
      },
    ],
    beats: [
      {
        id: 'm7_intro',
        trigger: { type: 'tick', tick: 1 },
        speakerFaction: 'tara',
        title: 'Dacii Liberi pe Centură',
        joke: 'Tunelurile din Bucegi au Wi-Fi, dar traficul din București bate orice blestem! Ridică Mall-ul și Pasajul Basarab!',
      },
      {
        id: 'm7_burebista',
        trigger: { type: 'tick', tick: 700 },
        speakerFaction: 'tara',
        title: 'Burebista & Etilotestul',
        joke: 'Atenție la filtre! Burebista a confiscat butoaiele, așa că baza rămân Bemveu-urile de Bulgaria și Băieții de băieți!',
      },
      {
        id: 'm7_convoy_beat',
        trigger: { type: 'waveSpawned', waveId: 'm7_coalition_convoy' },
        speakerFaction: 'tara',
        title: 'Păcală & Tândală în Trafic',
        joke: 'Păcală le face semn din sensul giratoriu: «Vinietă aveți, sau vă trimitem Băieții de băieți la control?»',
      },
      {
        id: 'm7_pasaj_beat',
        trigger: { type: 'objectiveDone', objectiveId: 'm7_pasaj' },
        speakerFaction: 'tara',
        title: 'Meșterul Manole pe Fonduri UE',
        joke: 'Pasajul Basarab e gata (cu excepția benzii trei)! Decebal claxonează victorios spre Victoriei!',
      },
    ],
    briefing:
      '2024, capitala e blocată la Pasajul Basarab: Decebal și Traian stau bară la bară în Bemveu de Bulgaria, Dacii liberi sapă tuneluri energetice sub Bucegi fără autorizație, iar Burebista a interzis pălinca pe motiv de etilotest. Ridică Mall-ul, inaugurează pasajul și închide coaliția provincială!',
    primaryObjectives: [
      {
        id: 'm7_mall',
        label: 'Deschide Mall-ul',
        check: { type: 'buildCount', kinds: ['mall'], count: 1 },
      },
      {
        id: 'm7_pasaj',
        label: 'Inaugurează Pasajul Basarab',
        check: { type: 'buildCount', kinds: ['monument_4'], count: 1 },
      },
      {
        id: 'm7_courts',
        label: 'Dărâmă toate cele 3 Curți rivale',
        check: { type: 'destroyCourts', factions: ['ardeal', 'moldova', 'dobrogea'] },
      },
    ],
    bonusObjective: {
      id: 'm7_bonus_brigada',
      label: 'Brigada de București: ai simultan în viață 4× Bemveu de Bulgaria și 2× Băieți de băieți',
      check: {
        type: 'simultaneousUnits',
        requirements: [
          { kind: 'calaras', count: 4 },
          { kind: 'smecher', count: 2 },
        ],
      },
    },
    winPunchline:
      'Bucureștiul a rămas singur pe podium: avem Mall, avem Pasaj, Păcală e CEO la PNRR, iar strigoii s-au angajat la Uber!',
    losePunchline:
      'Ne-au blocat pe avarii între Mall și Centură! Nici tunelurile dacice n-au mai scos primăria din faliment.',
  },
];

/** Look up a campaign mission definition by ID, returning `undefined` if unknown. */
export function getCampaignMission(id: string): CampaignMissionDef | undefined {
  return CAMPAIGN_MISSIONS.find((m) => m.id === id);
}

/** Return the next mission in `1 -> 7` order, or `null` after `m7_prezent`. */
export function nextCampaignMission(id: CampaignMissionId): CampaignMissionDef | null {
  const idx = CAMPAIGN_MISSIONS.findIndex((m) => m.id === id);
  if (idx === -1 || idx + 1 >= CAMPAIGN_MISSIONS.length) return null;
  return CAMPAIGN_MISSIONS[idx + 1] ?? null;
}

/**
 * Scale wave timing and stack counts deterministically for the chosen difficulty:
 * - `'usor'`: `+15%` later (`Math.round`), non-hero/non-siege stacks reduced by `1` (min `1`)
 * - `'normal'`: baseline
 * - `'greu'`: `-10%` earlier (`Math.round`), primary infantry/cavalry stacks increased by `+1`
 */
export function scaleWaveForDifficulty(
  wave: CampaignWaveDef,
  difficulty: Difficulty,
): { spawnTick: number; units: readonly { readonly kind: UnitKind; readonly count: number }[] } {
  if (difficulty === 'usor') {
    return {
      spawnTick: Math.round(wave.atTick * 1.15),
      units: wave.units.map(({ kind, count }) => {
        const isHeroOrSiege = kind === 'berbec' || kind === 'tun' || kind === 'stegar';
        return { kind, count: isHeroOrSiege ? count : Math.max(1, count - 1) };
      }),
    };
  }
  if (difficulty === 'greu') {
    return {
      spawnTick: Math.round(wave.atTick * 0.9),
      units: wave.units.map(({ kind, count }) => {
        const isPrimaryCombat = kind === 'ostas' || kind === 'arcas' || kind === 'calaras' || kind === 'smecher';
        return { kind, count: isPrimaryCombat ? count + 1 : count };
      }),
    };
  }
  return {
    spawnTick: wave.atTick,
    units: wave.units.map(({ kind, count }) => ({ kind, count })),
  };
}
