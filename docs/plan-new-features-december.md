# Unirea — December Feature Plan & Brainstorm (`plan/new-features-december`)

> **Status:** Active living roadmap (last synced **2026-12-17** on `feat/satirical-campaign`).  
> Goal: Evolve *Unirea* from a playtest-ready browser RTS into a richer, production-ready Web + Android game — while structuring `src/data/` so a **Civilization-like turn-based strategy (4X)** side-track shares the exact same lore, geography, buildings, churches, monuments, sprites, and voices.

## Roadmap & TODO Tracker (Synced 2026-12-17)

### Completed (Merged on `milestone-1-scaffold`)
- [x] **#1 Categorized Floating Peasant Radial Menu & Modernized Web HUD** *(PR #9, `2aa4475` — Android touch shell deferred to #5)*
- [x] **#2 Unique Principality Churches, `Credință`, `Preot` & Faith Victory** *(PR #10, `06e719e`)*
- [x] **#3 Monuments per Era (25 unique landmarks, `Religie` vs `Cultură` split) & #3b Bigger Maps (`216×156` / `432×312`), Buildable Bridges (`Pod`) & 90° Camera Rotation** *(PR #11, `39856dc`)*
- [x] **#4a Expanded Military Roster & Combat Triangle (`Poligon`, `Grajd` / `Service Auto`, `Atelier de asediu`, Era unit evolutions & `MAX_UNIT_CAP` raised to `72`/`84`)** *(PR #12, `1cfb4d5`)*
- [x] **#4b-1 3-State Fog of War, Church *Vedenie* Charm, *Cronica* Joke Queue & Fog Shroud Perf Fix** *(PR #13 `bbc813e`, PR #14 `5895797`)*
- [x] **#4b-2 Satirical Campaign (7 Missions)** *(PR #15, `7f7752a` — deterministic `CampaignRunner`, symmetric diplomacy hooks, campaign menu/HUD/save, 19 extracted core voice clips + `docs/voice-recording-checklist.md`)*

### In Progress (Design Spec on `feat/metal-industry`)
- [ ] **#4c Metal Industry (`Fier`, `Mină de fier` / `Centru de Fier Vechi`, `Tablă`, `Uzină`)** — side-step before #8; auto-extracting iron + `Uzină` smelting (`Fier + lemn → Tablă`) for `Pușcaș`, `Tun`, `Buldozer`, Era 4 Cars, `Bloc`, and `Mall` (see `docs/superpowers/specs/2026-12-17-metal-industry-design.md` & `docs/adr/0001-metal-industry-auto-vs-staffed.md`)

### Remaining TO DO
- [ ] **#4d Asimetrie Regională & Pachete de Unități (stil AoE3)** *(Next up after `#4c`, before `#8` `Târg` — Section 9: batch-spawning cheap low-HP villagers/units vs expensive elite fast-gatherers, asymmetric regional macro quirks + Romanian satire)*
- [ ] **#5 Separate Android Touch UI & Production Readiness** *(Section 1B & Section 6A)*:
  - [ ] Dual Web / Android HUD shells + `Auto / Web / Android` toggle + Playwright coverage for both layouts
  - [ ] Native Capacitor polish (`@capacitor/haptics`, `@capacitor/app` hardware Back button, landscape lock, notch/safe-area layout)
  - [ ] Bundle hygiene: move raw source audio (`public/voices/core/`, ~11.1 MB) outside `public/` (e.g. `tools/voice-src/`, gitignored)
  - [ ] Custom *Unirea* Android launcher icons/splash & signed `bundleRelease` (AAB) in `.github/workflows/android.yml` for Google Play Internal Testing
- [ ] **#6 Custom Voice Recordings & Voice Generation Pipeline** *(Section 6B & `docs/voice-recording-checklist.md`)*:
  - [ ] Record & wire missing voice packs — priority: `priest/` (+ `manifest.json`), `dobrogea/`, `oltenia/`, and Campaign intros/outros
  - [ ] Build optional `tools/voice-pipeline/` (`tools/voice-lines.json` + consented actor TTS/cloning + `ffmpeg` normalization)
- [ ] **#7 Mod de joc: „Invadatorii & Marile Imperii”** *(Section 7 — playable Ottomans, Polish-Lithuanian Commonwealth, Tsarist Russia, Habsburgs & borderland map expansion)*
- [ ] **#8 Piață (`Târg`), Comerț cu Resurse & Alianțe Dinamice în Multiplayer** *(Section 8 — Market building, caravans/tributes, lockstep diplomacy commands, ally gates & shared Fog of War / team victory)*
- [ ] **Side-Track: „Unirea Civ” (Turn-Based 4X Strategy Mode)** *(Section 5 — shared `src/data/`, `src/audio/`, `src/render/` + deterministic `src/civ/` hex engine & async `MatchRoom` multiplayer)*

---

## 1. Categorized Buildings & Dual UI (Web vs Android)

With Churches, Monuments, Stables, Archery/Firearms, Siege, and Bridges, `BUILD_MENU` in `src/data/buildings.ts` will grow from 12 buildings to **20+ buildings**, making a single flat action bar unusable.

### A. Build Menu Categories (4 Tabs)
| Category | Buildings |
| :--- | :--- |
| **Economie** | `Livadă`, `Casă`, `Han`, `Cherhana`, `Cazan`, `Târg / Piață` *(new)*, `Gater`, `Bloc`, `Mall` |
| **Militar** | `Tabără de oaste`, `Grajd` *(Stables)*, `Poligon` *(Ranged)*, `Atelier de asediu` *(Siege)* |
| **Apărare** | `Palisadă / Zid`, `Poartă`, `Turn de veghe`, `Pod` *(river ford bridges)* |
| **Credință & Cultură** | `Biserică / Mănăstire` *(unique per principality)*, `Monument` *(1 per era, unique per principality)* |

### B. Separate Platform Shells, Shared HUD Controller
Keep **one** headless HUD state/callback model (`src/ui/hud.ts` refactored into a controller + view shells) so gameplay state never diverges, while rendering **two purpose-built layouts**:

- **Detection**: `Capacitor.isNativePlatform()` + coarse pointer / narrow viewport fallback, plus a manual **UI Mode (`Auto / Web / Android`)** toggle in settings for fast browser testing & Playwright E2E coverage of both layouts.
- **Web / Desktop Shell**:
  - Compact bottom command card (3×4 / 4×3 grid) with category tabs and keyboard hotkeys (`Q/W/E/R`, `A/S/D/F`).
  - Hover tooltips showing costs, stats, and satirical Romanian descriptions.
  - Persistent corner minimap, resource bar with live income rates (`+lemn/m`, `+prune/m`, optional `+credință/m`), and desktop right-click smart orders.
- **Android / Touch Shell**:
  - Landscape-first, notch & safe-area aware (`env(safe-area-inset-*)`).
  - **Bottom-left thumb zone**: collapsible minimap + quick-jump pills (`Curte`, `Armată`, `Liberi`, `Luptă`).
  - **Bottom-right thumb zone**: 48dp+ category tabs opening a slide-up build drawer (auto-collapses after selecting a blueprint to place).
  - **Floating contextual action pills**: appear when units/buildings are selected (`Mută`, `Atacă-n drum`, `Chenar`, control groups `1–3`).
  - **Native Capacitor polish**: subtle haptics on orders/alerts (`@capacitor/haptics`) and Android hardware Back button handling (`@capacitor/app` to cancel build placement or toggle pause menu).

---

## 2. Churches (`Biserică`), Faith & Priests — Unique per Principality

Unlocks at a dedicated era (candidate: **Era 1 — Epoca fanariotă**, or **late Era 0 — Voievodat** with era-based visual upgrades in `src/render/isoSprites.ts`).

### A. Unique Church per Principality
| Principality | Unique Church | Regional Twist / Bonus |
| :--- | :--- | :--- |
| **Moldova** | **Mănăstire pictată** *(Voroneț / Putna style)* | Faster Faith generation + morale aura (*„Ștefan a făcut 44, noi facem măcar una!”*) |
| **Ardeal** | **Biserică fortificată** *(Biertan / Viscri style)* | High HP + `garrisonCap: 6` — doubles as a fortified refuge |
| **Țara Românească** | **Biserică Brâncovenească** → Era 4 upgrade: **Catedrala Neamului** | Wide buff aura; in 2024 it stays humorously *„99% în construcție”* while still giving full buffs |
| **Oltenia** | **Mănăstire de piatră** *(Horezu / Tismana style)* | Fiery combat fervor aura (+damage for nearby troops) |
| **Dobrogea** | **Mănăstire de la malul apei** *(Dervent / Histria style)* | Stronger passive healing aura & cheaper upkeep |

### B. Faith Mechanics (Open Design Choice)
- **Option 1 — Cooldown Blessings & Church Techs (lean RTS HUD)**: No 4th resource; Church unlocks researches and timed active blessings paid in wood/plums or cooldown.
- **Option 2 — Dedicated `Credință` (🙏) Resource (stronger bridge to Civ-TBS)**: Churches and Priests generate passive Faith spent on Priests, Blessings, and Faith upgrades.

### C. Priest Unit (`Preot`) & Custom Priest Audio
- Trained at the principality's Church; wired to custom recorded priest voice clips in `src/audio/sound.ts`.
- **Abilities**:
  - *Tămâiere / Vindecare*: heals nearby friendly units and cleanses `scandal` / `drunk` debuffs (*„Sfeștanie la oaste!”*).
  - *Spovedanie / Convertire* (classic *Wololo* homage): chants at an enemy soldier until they join your principality.
- **Church Techs**:
  - *Clopot de alarmă*: earlier Ottoman raid warnings + garrison fire-rate boost.
  - *Acatist pentru recoltă*: `+15%` orchard & wood output.
  - *Sfeștanie la cazan*: improves faction ability / Pălincă efficiency.
  - *Cutia milei cu POS* *(Era 4 Prezent)*: passive resource trickle from nearby units/buildings.

---

## 3. Monuments — Unique Landmark per Principality *Per Era*

One unique Monument per Principality per Era (**5 principalities × 5 eras = 25 landmarks**). Limit 1 per era per faction; grants a signature passive buff + Cultural Prestige points (unlocking an optional **Monument / Cultural Victory** in RTS, and mapping **1:1 to Wonders** in the Civ-TBS side-track).

| Era | Moldova | Ardeal | Țara Românească | Oltenia | Dobrogea |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **0 · Voievodat (1600)** | Cetatea Neamțului | Castelul Corvinilor | Turnul Chindiei | Cula de la Măldărești | Cetatea Enisala |
| **1 · Fanariotă (1750)** | **Bojdeuca lui Creangă** *(tech/villager buff + „Punguța cu doi bani”)* | Cetatea Alba Carolina | Palatul Mogoșoaia | Podul lui Dumnezeu | Farul Genovez |
| **2 · România Mare (1918)** | Palatul Culturii (Iași) | Catedrala Încoronării | Ateneul Român | **Coloana Infinitului** *(Brâncuși)* | **Cazinoul din Constanța** *(„în renovare din 1918”)* |
| **3 · Epoca de Aur (1975)** | Barajul Bicaz | **Transfăgărășan** | **Casa Poporului** *(4×4, massive HP, „se vede din spațiu”)* | **Porțile de Fier** *(major production boost)* | Canalul Dunăre–Marea Neagră |
| **4 · Prezent (2024)** | **Autostrada A8** *(„șantier etern, dar dă speranță”)* | **Metroul din Cluj** *(„la anul e gata!”)* | Pasajul Basarab / Arena Națională | Stadionul Ion Oblemenco | Scena de la Vama Veche |

---

## 4. Expanded Military Roster, Map Scale & Campaign

### A. Completing the Combat Triangle
- **`Grajd` (Stables)** → **Cavalry (`Călăraș` / `Haiduc călare`)**: fast raider countering ranged units & villagers.
  - *Era 4 joke evolution*: `Grajd` rebrands to **`Service Auto / Parcare`** training a fast *„Dacia 1300 / Bemveu cu numere de Bulgaria”* skirmisher.
- **`Poligon` (Archery / Firearms)** → **Ranged (`Arcaș` → `Pușcaș` in Era 2+)**: fragile, high DPS from behind melee lines.
- **`Atelier de asediu` (Siege)** → **`Berbec` / `Tun`** *(Era 3–4: **`Buldozer`**)*: breaks walls, gates, watchtowers, and Fortified Churches — also naturally triggers Stegarul Auraș's *„Ștefan! Ăștia au metal!”* reaction.

### B. Larger Map & Higher Population Ceiling
- Add a **`Foarte Mare` (`2.5×` → `360 × 260`)** map scale option alongside existing scales so large bases with Churches, Stables, Walls, and Era Monuments have real breathing room.
- Raise `MAX_UNIT_CAP` in `src/sim/world.ts` from `48` toward `64–80`.
- Verify viewport culling & offscreen terrain caching in `src/render/IsoRenderer.ts` and benchmark with `npm run test:perf:sim` so Android WebView stays smooth.

### C. Satirical Campaign (6–7 Handcrafted Scenarios)
Scripted scenario definitions running directly on deterministic `World` (custom map setups, objectives, dialogue triggers, voice lines):
1. **Dobrogea — „Hai la mare” (Tutorial / Practice)**: Safe build-up behind the barrier learning categories, gathering, and controls.
2. **Moldova — „Fără metal, wăi!”**: Hold off Ottoman waves with Răzeși, Stegarul Auraș, and a painted Monastery; build *Bojdeuca lui Creangă*.
3. **Ardeal — „Încet, dar trainic”**: Fortify Carpathian passes with walls, watchtowers, and a Fortified Church powered by Pălincă.
4. **Oltenia — „Cu toată lumea!”**: Fast cavalry & Pandur blitz across southern Romania.
5. **Țara Românească — „Lasă că se rezolvă”**: Fanariot survival using bribes, *Dosar cu șină*, and Priests.
6. **Marea Unire (1918)**: Multi-front grand union scenario.
7. **Prezent (2024) — „Fonduri & Scandal”**: Race for Era 4 Monuments & Mall amidst ANAF checks, Bucharest traffic, and *Băieți de băieți*.

---

## 5. Side-Track Plan: "Unirea Civ" (Turn-Based 4X Strategy)

Turn-based strategy is a natural companion to the RTS — especially on **Android**, where one-handed/commute play shines without real-time micro pressure.

### Architectural Alignment (Shared Core, Two Engines)
Keep all shared content cleanly separated from real-time simulation:

```text
src/
├── data/          # SHARED: Factions, Eras, Buildings, Churches, Monuments, Units, Techs, Voices, Romania Geo
├── audio/         # SHARED: SoundEngine & Voice Pack
├── render/        # SHARED: Isometric sprites, icons & elevation palettes
├── sim/           # Track A: Deterministic Real-Time RTS Engine (World, A*, lockstep)
└── civ/           # Track B: Deterministic Turn-Based 4X Engine (hex map from data/romania.ts)
```

### Civ-Mode Pillars Reusing RTS Data
- **Hex Map from `src/data/romania.ts`**: Rasterize the exact same `[lon, lat]` borders, Carpathians, rivers, passes, and `PLACES` onto a `~40×30` or `60×45` strategic hex grid.
- **Yields**: *Prune* (Food), *Lemn* (Production), *Galbeni / Fonduri UE* (Gold), *Credință* (Faith), *Șmecherie / Cultură* (Culture/Monuments).
- **Cities & Expansion**: Capitals + settleable Romanian cities (Cluj, Sibiu, Brașov, Suceava, Galați, Timișoara, Tulcea).
- **Wonders**: All 25 unique Era Monuments from Section 3.
- **Diplomacy**: Ottoman *Haraci*, *Râci și dușmănii* modifiers, *Mica / Marea Unire* alliances, *Dosar cu șină* espionage, Era 4 EU Funds voting.
- **Victory Conditions**: Domination, Cultural (Monuments + Mall), Religious (Faith / 44 Monasteries), or Diplomatic Union.
- **Multiplayer Bonus**: Turn-based state transitions can even reuse the existing Cloudflare Durable Object `MatchRoom` relay (`worker/index.ts`) for async/turn-based play!

---

## 6. Production Readiness on Android & Voice Generation Workflow

### A. Android Production Checklist
- **Bundle hygiene (urgent)**: Move raw source audio (`public/voices/core/`, currently ~11.1 MB) **outside `public/`** (e.g. `tools/voice-src/`, gitignored) so `vite build` and `cap sync android` do not inflate the web bundle or APK.
- **Testing & Distribution**:
  - Replace default Capacitor launcher icons/splash with *Unirea* pixel-art assets.
  - Lock landscape orientation and test touch ergonomics on real Android devices.
  - Extend `.github/workflows/android.yml` with signed `bundleRelease` (AAB) for **Google Play Internal Testing** so friends/testers get automatic updates.
- **Determinism & E2E**: All new buildings/units/faith state must persist in `src/save.ts`, update `world.checksum()`, pass `npm run verify`, and have Playwright coverage for both Web and Android UI layouts.

### B. Voice Generation Workflow (Text Prompt → Character Voice)
> **Production / Legal Note**: Cloning or shipping clips ripped from a real comedian's stand-up show without permission creates copyright and likeness-rights risk for public Web / Play Store releases. For production, record **consented** 5–15 min voice references (yourself, friends, or hired Romanian voice actors — one archetype per principality + Priest) before running voice synthesis.

**Automated Pipeline (`tools/voice-pipeline/`):**
1. **Reference Prep**: Isolate clean speech (denoise / trim laughter & silence via `demucs` / `ffmpeg`) into `tools/voice-src/<character>/`.
2. **Script-Driven Manifest**: Author all jokes in `tools/voice-lines.json` (`{ id, character, faction, unitKind, eventKind, text, tone }`).
3. **Voice Synthesis Engine**:
   - *Cloud API (best Romanian diacritics & comedic intonation)*: ElevenLabs Multilingual v2/v3 voice cloning (with consented voices) or Gemini TTS.
   - *Local GPU / Open-Source*: Coqui XTTS-v2, F5-TTS, or Chatterbox / Fish Speech (iterate offline; tune phonetic spelling for regionalisms like *„uăi”*, *„amuș”*, *„mânca-ți-aș”*).
4. **Audio Post-Processing & Codegen**:
   - Batch-encode with `ffmpeg` (`-ac 1 -ar 22050 -b:a 48k`, silence trim, `-16 LUFS` normalization → ~8–12 KB/clip).
   - Output into `public/voices/<faction>/` and auto-generate a typed manifest imported by `src/audio/sound.ts`.

---

## 7. Mod de joc: „Invadatorii & Marile Imperii” *(Backlog post-campanie)*

Un mod dedicat (Skirmish + Multiplayer + eventuale scenarii extra) în care poți juca nu doar cu cele 5 principate românești, ci și cu marile puteri și popoare migratoare care au tot bătut la porțile țării:

- **Imperiul Otoman / Turcii (`otomani` promovabilă ca facțiune jucabilă):** Ieniceri, Sipahii, Bombarde, mecanici inversate de *Haraci* și *Pașalâc*, replici satirice dinspre Stambul.
- **Uniunea Polono-Lituaniană / Polonezii:** *Husari Înaripați* (cavalerie grea de șoc), *Șleahtă* indecisă la vot (*Liberum Veto* cu pauze comice), rivalitate istorică pe Moldova (*Codrii Cosminului*).
- **Imperiul Țarist / Rușii:** *Cazaci* mobili, artilerie grea și „eliberare frățească” peste Prut, cu bonus/penalizare de iarnă și fortificații masive.
- **Imperiul Habsburgic / Austro-Ungaria:** Grenadieri imperiali, fortificații Vauban pe Ardeal, taxe și birocrație vieneză cu ștampilă dublă.
- **Candidați extra (Hanatul Tătarilor din Crimeea / Regatul Ungariei / Imperiul Bulgar):** raiduri fulger pe cai ușori și hărțuire economică la granițe.
- **Extindere hartă (`src/data/romania.ts`):** transformarea zonelor de frontieră („Străinătate” din afara granițelor) în capete de pod jucabile (Sudul Dunării, Bugeac/Nistru, Galiția, Câmpia Panonică).

---

## 8. Piață (`Târg`), Comerț cu Resurse & Alianțe Dinamice în Multiplayer *(Backlog)*

Construiește direct peste fundația simetrică de diplomație introdusă în `#4b-2` (`World.allyMask`, `areAllies()`, `areHostile()`, `setAllied()`):

- **Clădire economică `Târg / Piață`:** curs dinamic de schimb între `lemn`, `prune`, `fier`, `tablă`, `pălincă` și `credință`, plus trimitere de **caravane / tributuri** între jucători în timp real.
- **Diplomație activă în Multiplayer (Lockstep Commands):** propuneri de *Alianță*, *Armistițiu temporar* sau *Trădare cu preaviz* trimise determinist prin `CommandSink`, folosind `World.setAllied(a, b, allied)` (care oprește automat atacurile/convertirile active între aliați).
- **Integrare cu porți și viziune:** acces aliat prin `Poartă` (`gateOwner`) și opțiune de *Fog of War* partajat între aliați (plus condiție de victorie pe echipe în `removeDead()` și `stepFaithVictory()`).

---

## 9. Asimetrie Regională & Pachete de Unități (stil AoE3) — „Fiecare cu apucăturile lui” *(Next after `#4c`, before `#8`)*

Sistem de **asimetrie echilibrată combinată cu umor regional**, inspirat din *Age of Empires III* (ex: Rusia care scoate `3` țărani sau `10` streleți ieftini dintr-un foc cu HP mai mic vs Franța cu *Coureur* scumpi care adună mult mai repede), ca fiecare principat să aibă un stil real de joc, nu doar bonusuri cosmetice:

- **Principiu de bază (Cost vs Cantitate vs Calitate):** Unele regiuni joacă pe **pachete ieftine și multe** (`batchSize > 1`, preț mai mic per unitate, HP redus per om), altele pe **elitism scump și rezistent** (țărani sau oșteni mai scumpi care adună/lovesc mai tare și rezistă mai mult), iar altele pe **tempo / economie pasivă**.
- **Arhetipuri propuse pe cele 5 principate *(de rafinat la `/brainstorming #4d`)*:**
  - **Moldova** *(stil Rusia AoE3 — „Venim cu tot satul, wăi!”)*: scoate țăranii și oștenii/pușcașii **în pachet** (`2–3` țărani sau `3–5` luptători la o comandă, cost mai mic pe cap de om, HP individual mai scăzut). Ideală pentru hărțuire numerică și refacere rapidă după raiduri.
  - **Ardeal** *(stil Franța AoE3 — „Lucru’ ardelenesc: scump o dată, te ține o viață!”)*: țărani și trupe mai scumpe și ușor mai lente la recrutare, dar cu **HP mai mare, capacitate mai bună de cărat și viteză sporită de strâns lemne/prune** (complementar cu fortificațiile trainice).
  - **Oltenia** *(tempo / „glass-cannon” — „Intru primu’, vere, vedem după aia!”)*: recrutare rapidă, pachete agile de cavalerie/panduri cu daune mari la impact și deschidere agresivă, echilibrate prin armură/HP mai subțire în schimburi lungi.
  - **Țara Românească** *(mercantil / „combinații” — „Las’ că se rezolvă pe combinații!”)*: unități de sprijin / upgrade-uri și vehicule mai accesibile cu efecte de grup și șpagă, balansate de micile sincope birocratice și trafic.
  - **Dobrogea** *(venit pasiv / maritim — „Noi stăm la umbră, sezonul produce!”)*: economie mai puțin dependentă de numărul de țărani (`Cherhana`, pescuit, bonusuri costiere) cu garnizoană mai scumpă dar eficientă lângă apă și poduri.
- **Sinergie cu `#7` Invadatorii & Marile Imperii:** Exact aceeași infrastructură (`batchSize`, multiplicatori de cost/HP/recoltare per facțiune, calcul determinist la `unitCap` și `cancelQueue`) va alimenta și puterile invadatoare (ex: pachete rusești de streleți/cazaci, husari polonezi scumpi de șoc, corpuri disciplinate habsburgice).
- **Notă tehnică (Determinism & AI):** Definit complet declarativ în `src/data/factions.ts`; `World` gestionează determinist `batchSize` (spawn multiplu pe tile-uri libere sau până la `unitCap`), costul/rambursarea exactă și `World.checksum()`, fără comenzi noi de rețea.

---

## Open Decisions to Refine Next

- [x] **Faith Resource vs Cooldown Blessings**: *Resolved in #2 (`06e719e`)* — went with dedicated `Credință` resource, unique Churches, Priests, Church blessings/quirks, and Faith Victory.
- [x] **First Implementation Slice**: *Resolved in #1–#4* — shipped Categorized Web Radial HUD, Churches, Monuments + Bigger Maps/Bridges/Rotation, Military Roster, Fog of War, and Campaign first; deferred Android Touch Shell to #5.
- [x] **Monument Rules**: *Resolved in #3 (`39856dc`)* — `3×3` footprint, limit 1 per era per faction (rebuildable), Era Buff Landmarks only (no separate Cultural Victory countdown; Conquest & Faith remain win conditions).
- [ ] **Android UI Scope & Release Track**: Confirm target Android devices/aspect ratios, touch gesture map, and Play Internal Testing signing setup before starting #5.
- [ ] **Voice Pipeline Target**: Record custom `priest/` + faction clips directly (per `docs/voice-recording-checklist.md`) vs setting up local GPU TTS / API voice cloning in `tools/voice-pipeline/`.
- [ ] **Confirmed Upcoming Sequence**: `#4c` Metal Industry → **`#4d` Asimetrie Regională (stil AoE3)** → **`#8` `Târg` & Diplomație MP** (alongside `#5` Android UI, `#6` Voices, `#7` „Invadatorii & Marile Imperii”, and „Unirea Civ” 4X).
