import type { BuildingKind } from './buildings';
import type { FactionId } from './factions';

export type MonumentKind = 'monument_0' | 'monument_1' | 'monument_2' | 'monument_3' | 'monument_4';
export type MonumentEra = 0 | 1 | 2 | 3 | 4;

/** Data-driven per-principality, per-era profile for unique Era Monuments. */
export interface MonumentProfile {
  readonly faction: FactionId;
  readonly era: MonumentEra;
  readonly name: string;
  readonly description: string;
  readonly joke: string;
  readonly civBonus: string;
  readonly displaySuffix?: string;
  readonly costPercent?: number;
  readonly pruneCostPercent?: number;
  readonly buildTimePercent?: number;
  readonly hpPercent?: number;
  readonly hpOverride?: number;
  readonly garrisonCap?: number;
  readonly firesArrows?: boolean;
  readonly towerRangeBonus?: number;
  readonly wallTowerHpPercent?: number;
  readonly nearbyBuildingArmorPercent?: number;
  readonly nearbyFighterArmorPercent?: number;
  readonly buildSpeedBonusPercent?: number;
  readonly moveSpeedBonusPercent?: number;
  readonly fighterSpeedBonusPercent?: number;
  readonly gatherBonusPercent?: number;
  readonly carryBonus?: number;
  readonly fordFullSpeed?: boolean;
  readonly faithBonusPercent?: number;
  readonly armyDamageBonusPercent?: number;
  readonly techTimeDiscountPercent?: number;
  readonly eraTechCostDiscountPercent?: number;
  readonly bribeCostDiscountPercent?: number;
  readonly bribeSuccessOverride?: number;
  readonly cherhanaSpeedBonusPercent?: number;
  readonly gaterCazanSpeedBonusPercent?: number;
  readonly euFundsBonusPercent?: number;
  readonly popCapBonus?: number;
  readonly removeTraffic?: boolean;
  readonly smecherTrainDiscountPercent?: number;
  readonly iuresCooldownDiscountPercent?: number;
  readonly plajaRadiusBonusPercent?: number;
  readonly plajaFeeMultiplier?: number;
  readonly healAuraPer10?: number;
  readonly onStartPruneFee?: number;
  readonly onFinishPruneFee?: number;
  readonly onFinishPauseTicks?: number;
  readonly periodicWearHp?: number;
  readonly periodicWearIntervalTicks?: number;
  readonly periodicPauseTicks?: number;
  readonly periodicPauseIntervalTicks?: number;
  readonly periodicPauseText?: string;
  readonly trickleLemn?: number;
  readonly tricklePrune?: number;
  readonly trickleIntervalTicks?: number;
}

const MONUMENT_ERA_MAP: Readonly<Partial<Record<BuildingKind, MonumentEra>>> = {
  monument_0: 0,
  monument_1: 1,
  monument_2: 2,
  monument_3: 3,
  monument_4: 4,
};

export const MONUMENTS: Readonly<
  Record<
    FactionId,
    readonly [MonumentProfile, MonumentProfile, MonumentProfile, MonumentProfile, MonumentProfile]
  >
> = {
  moldova: [
    {
      faction: 'moldova',
      era: 0,
      name: 'Cetatea Neamțului',
      costPercent: 115,
      garrisonCap: 4,
      firesArrows: true,
      wallTowerHpPercent: 20,
      description:
        'Costă cu +15% mai mult, dar adăpostește 4 țărani, trage cu săgeți și întărește zidurile, porțile și turnurile cu +20%.',
      joke: '„Nu deschid poarta nici pentru soacră, d-apoi pentru oastea dușmană.”',
      civBonus: '+20% rezistență pe ziduri/turnuri și fortăreață de apărare voievodală.',
    },
    {
      faction: 'moldova',
      era: 1,
      name: 'Bojdeuca lui Creangă',
      periodicPauseTicks: 20,
      periodicPauseIntervalTicks: 600,
      periodicPauseText: 'La cireșe!',
      techTimeDiscountPercent: 20,
      trickleLemn: 15,
      tricklePrune: 15,
      trickleIntervalTicks: 500,
      description:
        'Din când în când oamenii mai fug „La cireșe!” 2s, dar cercetările merg cu 20% mai iute și Punguța cu doi bani aduce +15 lemne și +15 prune la fiecare 50s.',
      joke: '„Nu știu alții cum sunt, dar eu când mă gândesc la bojdeucă, mai găsesc doi bani în punguță.”',
      civBonus: '-20% timp de cercetare și venit periodic din Punguța cu doi bani.',
    },
    {
      faction: 'moldova',
      era: 2,
      name: 'Palatul Culturii (Iași)',
      costPercent: 110,
      pruneCostPercent: 115,
      faithBonusPercent: 15,
      gatherBonusPercent: 15,
      description:
        'Costă cu +10% mai mult lemn și +15% mai multe prune, dar aduce +15% Credință și +15% spor la strâns.',
      joke: '„365 de încăperi: câte una pentru fiecare zi în care țăranii chiar muncesc.”',
      civBonus: '+15% Credință din biserici și +15% eficiență la recoltare.',
    },
    {
      faction: 'moldova',
      era: 3,
      name: 'Barajul Bicaz',
      periodicPauseTicks: 15,
      periodicPauseIntervalTicks: 600,
      periodicPauseText: 'Se umple lacul!',
      gaterCazanSpeedBonusPercent: 35,
      popCapBonus: 10,
      description:
        'Se oprește lumea 1.5s să privească apele, dar gaterul și cazanul merg cu +35% mai tare și limita de populație crește cu +10.',
      joke: '„Avem curent, avem apă, mai facem loc de încă zece verișori.”',
      civBonus: '+35% producție în gater/cazan și +10 limită de populație.',
    },
    {
      faction: 'moldova',
      era: 4,
      name: 'Autostrada A8',
      displaySuffix: ' (Șantier etern · 12%)',
      costPercent: 115,
      moveSpeedBonusPercent: 20,
      description:
        'Costă cu +15% mai mult și rămâne etern în lucru la 12%, dar cumva toate trupele tale se mișcă cu +20% mai repede.',
      joke: '„Studiul de fezabilitate merge brici; asfaltul îl turnăm după campania următoare.”',
      civBonus: '+20% viteză de deplasare pentru toate unitățile.',
    },
  ],
  ardeal: [
    {
      faction: 'ardeal',
      era: 0,
      name: 'Castelul Corvinilor',
      buildTimePercent: 125,
      garrisonCap: 4,
      firesArrows: true,
      nearbyFighterArmorPercent: 15,
      description:
        'Se ridică cu +25% mai încet, dar adăpostește 4 țărani, trage cu săgeți și protejează oștenii din jur (-15% daune primite).',
      joke: '„Podul mobil e ridicat. Cine n-are invitație așteaptă în șanț.”',
      civBonus: 'Fortăreață cu săgeți și -15% daune primite de oștenii din preajmă.',
    },
    {
      faction: 'ardeal',
      era: 1,
      name: 'Cetatea Alba Carolina',
      buildTimePercent: 130,
      hpOverride: 1200,
      buildSpeedBonusPercent: 20,
      description:
        'Se construiește cu +30% mai greu, dar are o trăinicie uriașă (1200 bază) și grăbește toate șantierele tale cu +20%.',
      joke: '„Bastioanele în stea nu se fac în pripă, da’ nici nu le clintește tunul.”',
      civBonus: 'Citadelă Vauban aproape indestructibilă și +20% viteză de construcție.',
    },
    {
      faction: 'ardeal',
      era: 2,
      name: 'Catedrala Încoronării',
      onFinishPauseTicks: 25,
      carryBonus: 2,
      faithBonusPercent: 20,
      description:
        'La inaugurare toți cei din jur stau 2.5s la ceremonie, apoi țăranii duc cu +2 mai mult în spate și bisericile produc +20% Credință.',
      joke: '„Festivitatea durează nițel, dar după aceea merge treaba ca unsă.”',
      civBonus: '+2 capacitate de transport și +20% Credință.',
    },
    {
      faction: 'ardeal',
      era: 3,
      name: 'Transfăgărășan',
      buildTimePercent: 130,
      moveSpeedBonusPercent: 25,
      description:
        'Se croiește cu +30% mai greu prin munți, dar oferă +25% viteză de deplasare întregii oști și tuturor țăranilor.',
      joke: '„Șapte ace de păr mai încolo ajungem sigur înaintea dușmanului.”',
      civBonus: '+25% viteză de mișcare pe orice drum.',
    },
    {
      faction: 'ardeal',
      era: 4,
      name: 'Metroul din Cluj',
      periodicPauseTicks: 10,
      periodicPauseIntervalTicks: 550,
      periodicPauseText: 'Gata la anul!',
      euFundsBonusPercent: 35,
      wallTowerHpPercent: 20,
      description:
        'Lumea se oprește din când în când 1s strigând „Gata la anul!”, dar Fondurile UE cresc cu +35% și zidurile/turnurile primesc +20% rezistență.',
      joke: '„Stația e deja pe hartă; tunelul vine cu tranșa următoare de la Bruxelles.”',
      civBonus: '+35% Fonduri UE și +20% rezistență pe fortificații.',
    },
  ],
  tara: [
    {
      faction: 'tara',
      era: 0,
      name: 'Turnul Chindiei',
      hpPercent: 85,
      firesArrows: true,
      towerRangeBonus: 2,
      description:
        'Are cu 15% mai puțină trăinicie, dar trage cu săgeți și mărește raza tuturor turnurilor și fortificațiilor cu +2 dale.',
      joke: '„De sus din turn se vede și cine fură prune din livada vecină.”',
      civBonus: '+2 rază de tragere pentru turnuri, curți și fortificații.',
    },
    {
      faction: 'tara',
      era: 1,
      name: 'Palatul Mogoșoaia',
      onFinishPruneFee: 10,
      bribeCostDiscountPercent: 25,
      bribeSuccessOverride: 9,
      description:
        'La terminare cere 10 prune pentru protocol, dar ieftinește șpaga cu 25% și o face să reușească 9 dăți din 10.',
      joke: '„Un coș cu prune la recepție și dosarul trece fără întrebări.”',
      civBonus: '-25% cost la șpagă și șansă 9/10 de reușită.',
    },
    {
      faction: 'tara',
      era: 2,
      name: 'Ateneul Român',
      onStartPruneFee: 15,
      eraTechCostDiscountPercent: 20,
      description:
        '„Dați un leu pentru Ateneu!” — cere +15 prune la începutul șantierului, dar ieftinește toate cercetările și trecerile de epocă cu 20%.',
      joke: '„Dați un leu, că pe urmă toate reformele vă ies la reducere!”',
      civBonus: '-20% cost pentru trecerea în epoca următoare și pentru tehnologii.',
    },
    {
      faction: 'tara',
      era: 3,
      name: 'Casa Poporului',
      costPercent: 140,
      buildTimePercent: 140,
      hpOverride: 2200,
      popCapBonus: 12,
      nearbyFighterArmorPercent: 15,
      description:
        'Costă și durează cu +40% mai mult, dar are 2200 HP de bază, adaugă +12 la limita de populație și apără oștenii din jur (-15% daune).',
      joke: '„Cea mai grea clădire din lume — nici cutremurul, nici asediul n-o mișcă.”',
      civBonus: 'Colos defensiv (+12 populație și aură -15% daune pentru oșteni).',
    },
    {
      faction: 'tara',
      era: 4,
      name: 'Pasajul Basarab',
      onFinishPauseTicks: 20,
      removeTraffic: true,
      smecherTrainDiscountPercent: 25,
      description:
        'La inaugurare se claxonează 2s, dar scoate blocajul de trafic din jurul Curții și antrenează șmecherii cu 25% mai repede.',
      joke: '„De când s-a dat drumul la pasaj, nici șmecherii nu mai stau la semafor.”',
      civBonus: 'Elimină penalizarea de trafic din jurul Curții și grăbește șmecherii (+25%).',
    },
  ],
  oltenia: [
    {
      faction: 'oltenia',
      era: 0,
      name: 'Cula de la Măldărești',
      onFinishPauseTicks: 10,
      firesArrows: true,
      nearbyBuildingArmorPercent: 15,
      description:
        'Vecinii stau 1s la taifas când e gata, dar cula trage cu săgeți și reduce cu 15% daunele primite de clădirile din jur.',
      joke: '„La culă ne strângem când vine prăpădul — și nici acoperișul nu scârțâie.”',
      civBonus: 'Turn boieresc cu aură -15% daune pe clădirile aliate din jur.',
    },
    {
      faction: 'oltenia',
      era: 1,
      name: 'Podul lui Dumnezeu',
      costPercent: 115,
      fordFullSpeed: true,
      carryBonus: 1,
      description:
        'Costă cu +15% mai mult, dar unitățile tale trec vadurile cu viteză plină și țăranii cară cu +1 resursă în plus.',
      joke: '„Nu ne trebuie bac, nici pod de lemn — trecem vadul ca pe bulevard!”',
      civBonus: 'Viteză deplină prin vaduri și +1 capacitate de cărat.',
    },
    {
      faction: 'oltenia',
      era: 2,
      name: 'Coloana Infinitului',
      periodicPauseTicks: 15,
      periodicPauseIntervalTicks: 550,
      periodicPauseText: 'Asta-i artă?!',
      armyDamageBonusPercent: 15,
      faithBonusPercent: 15,
      description:
        'Trupele din jur mai întreabă 1.5s „Asta-i artă?!”, dar oastea lovește cu +15% mai tare și bisericile produc +15% Credință.',
      joke: '„Nu știu ce-a vrut sculptorul, dar după ce-o vezi dai mai tare cu ghioaga!”',
      civBonus: '+15% atac pentru oaste și +15% Credință.',
    },
    {
      faction: 'oltenia',
      era: 3,
      name: 'Porțile de Fier',
      costPercent: 120,
      trickleLemn: 15,
      tricklePrune: 15,
      trickleIntervalTicks: 400,
      description:
        'Costă cu +20% mai mult, dar hidrocentrala pompează constant +15 lemne și +15 prune la fiecare 40s.',
      joke: '„Dunărea trage la turbină, noi doar numărăm kilowații și prunele.”',
      civBonus: 'Venit constant de resurse (+15 lemne, +15 prune / 40s).',
    },
    {
      faction: 'oltenia',
      era: 4,
      name: 'Stadionul Ion Oblemenco',
      periodicPauseTicks: 15,
      periodicPauseIntervalTicks: 550,
      periodicPauseText: 'Știința!',
      iuresCooldownDiscountPercent: 35,
      fighterSpeedBonusPercent: 15,
      description:
        'Suporterii mai strigă 1.5s „Știința!”, dar Iureșul se încarcă cu 35% mai iute și luptătorii aleargă cu +15% mai repede.',
      joke: '„Când răsună tribuna, nici nu mai aștepți fluierul arbitrului!”',
      civBonus: '-35% timp de reîncărcare la Iureș și +15% viteză pentru luptători.',
    },
  ],
  dobrogea: [
    {
      faction: 'dobrogea',
      era: 0,
      name: 'Cetatea Enisala',
      hpPercent: 90,
      firesArrows: true,
      cherhanaSpeedBonusPercent: 20,
      description:
        'Are cu 10% mai puțină trăinicie, dar trage cu săgeți spre mal și sporește pescuitul cherhanalelor cu +20%.',
      joke: '„De pe stâncă păzim lacul și numărăm bărcile cu chefal.”',
      civBonus: 'Fort de coastă cu săgeți și +20% ritm la cherhanale.',
    },
    {
      faction: 'dobrogea',
      era: 1,
      name: 'Farul Genovez',
      cherhanaSpeedBonusPercent: 25,
      healAuraPer10: 2,
      description:
        'Lumina farului grăbește cherhanalele cu +25% și vindecă treptat unitățile aliate din apropiere (+2 HP / s).',
      joke: '„Pe ceață sau pe furtună, bărcile tot la far trag — și rănile se închid.”',
      civBonus: '+25% producție la cherhanale și aură de vindecare.',
    },
    {
      faction: 'dobrogea',
      era: 2,
      name: 'Cazinoul din Constanța',
      periodicWearHp: 6,
      periodicWearIntervalTicks: 80,
      trickleLemn: 10,
      tricklePrune: 25,
      trickleIntervalTicks: 450,
      description:
        'În renovare din 1918: pierde câte 6 HP la 8s (minim 150 HP), dar atrage turiști și aduce +10 lemne și +25 prune la 45s.',
      joke: '„Schela face parte din farmecul falezii — și tot lasă lumea bani la intrare.”',
      civBonus: 'Venit turistic bogat (+10 lemne, +25 prune / 45s) cu întreținere periodică.',
    },
    {
      faction: 'dobrogea',
      era: 3,
      name: 'Canalul Dunăre–Marea Neagră',
      buildTimePercent: 125,
      moveSpeedBonusPercent: 20,
      trickleLemn: 10,
      tricklePrune: 12,
      trickleIntervalTicks: 400,
      description:
        'Se sapă cu +25% mai greu, dar mărește viteza unităților cu +20% și aduce +10 lemne și +12 prune la 40s din taxele de navigație.',
      joke: '„Scurtătura până la mare se plătește din primul convoi de barje.”',
      civBonus: '+20% viteză de deplasare și taxe portuare periodice.',
    },
    {
      faction: 'dobrogea',
      era: 4,
      name: 'Scena de la Vama Veche',
      periodicPauseTicks: 20,
      periodicPauseIntervalTicks: 600,
      periodicPauseText: 'Răsărit la Vama…',
      plajaRadiusBonusPercent: 50,
      plajaFeeMultiplier: 2,
      description:
        'Lumea se oprește 2s pentru „Răsărit la Vama…”, dar abilitatea Plajă acoperă cu +50% mai mult și dublează taxa de șezlong.',
      joke: '„Nu mai pleacă nimeni până la răsărit — și șezlongul s-a scumpit dublu!”',
      civBonus: '+50% rază și 2× venit din taxa de Plajă.',
    },
  ],
  otomani: [
    {
      faction: 'otomani',
      era: 0,
      name: 'Monument Otoman I',
      description: 'Monument imperial al Porții.',
      joke: '',
      civBonus: '',
    },
    {
      faction: 'otomani',
      era: 1,
      name: 'Monument Otoman II',
      description: 'Monument imperial al Porții.',
      joke: '',
      civBonus: '',
    },
    {
      faction: 'otomani',
      era: 2,
      name: 'Monument Otoman III',
      description: 'Monument imperial al Porții.',
      joke: '',
      civBonus: '',
    },
    {
      faction: 'otomani',
      era: 3,
      name: 'Monument Otoman IV',
      description: 'Monument imperial al Porții.',
      joke: '',
      civBonus: '',
    },
    {
      faction: 'otomani',
      era: 4,
      name: 'Monument Otoman V',
      description: 'Monument imperial al Porții.',
      joke: '',
      civBonus: '',
    },
  ],
};

/** Type guard for the five Era Monument building kinds (`monument_0`..`monument_4`). */
export function isMonumentKind(kind: BuildingKind): kind is MonumentKind {
  return MONUMENT_ERA_MAP[kind] !== undefined;
}

/** Returns the 0..4 era index for a Monument `BuildingKind`, or `null` otherwise. */
export function monumentEraIndex(kind: BuildingKind): MonumentEra | null {
  return MONUMENT_ERA_MAP[kind] ?? null;
}

/** Looks up the faction-specific Monument profile for a building kind, if it is a Monument. */
export function monumentProfile(
  faction: FactionId,
  kind: BuildingKind,
): MonumentProfile | undefined {
  const era = monumentEraIndex(kind);
  return era === null ? undefined : MONUMENTS[faction][era];
}

/** Returns the display name of a Monument, appending `displaySuffix` once construction is done. */
export function monumentDisplayName(
  faction: FactionId,
  kind: BuildingKind,
  done = true,
): string {
  const profile = monumentProfile(faction, kind);
  if (!profile) return '';
  return done && profile.displaySuffix ? `${profile.name}${profile.displaySuffix}` : profile.name;
}
