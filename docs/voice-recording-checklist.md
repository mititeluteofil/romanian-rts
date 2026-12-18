# Voice Recording Checklist & Audio Coverage (`public/voices/`)

Ghid complet pentru înregistrările vocale ale jocului *Unirea* — ce am extras deja din înregistrarea sursă (`public/voices/core/`) și ce rămâne de înregistrat de tine (Preoți, Dobrogea, Oltenia, lipsuri pe facțiuni și **Campania de 7 misiuni**).

---

## 1. Specificații tehnice de înregistrare

- **Format final în repo:** `.mp3` **mono (`1` canal), `44100 Hz`, `64 kbps`** (sau îmi dai `.wav`/`.m4a`/`.ogg` și le normalizez cu `ffmpeg`: `highpass=f=85`, denoise, `-16 LUFS` loudness).
- **Durată ideală per replică:**
  - Replici scurte de unități (`select`, `move`, `attack`, `die`): **`0.8s – 3.0s`**, dicție clară, fără pauză mare la început/sfârșit.
  - Replici de campanie / victorii / rugăciuni Preot (`chant`, `faithCountdown`, `intro`): **`2.5s – 6.0s`**, intonație teatrală/comedică.
- **Anti-404 manifest (`public/voices/priest/manifest.json`):** `SoundEngine` verifică manifestul înainte să ceară clipuri `priest/*.mp3`. Când adaugi fișiere în `public/voices/priest/`, trece numele lor și în `clips` (de ex. `{ "clips": ["select.mp3", "chant.mp3", ...] }`).

---

## 2. Ce este deja acoperit (60 de clipuri live în `public/voices/`)

- **41 clipuri originale** (`ardeal/` ×6, `moldova/` ×21, `tara/` ×12, `common/muie-baiazid.mp3`).
- **19 clipuri noi extrase & verificate auditiv din `public/voices/core/`:**
  - `dobrogea/modul-practice.mp3` — *„Poți să joci și cu dobrogenii, dar doar la modul practice.”*
  - `dobrogea/prinzi-regulile.mp3` — *„Cu ei mai mult să prinzi regulile, știi?”*
  - `oltenia/toata-lumea.mp3` — *„Moldovenii cu bucureștenii, bucureștenii cu ardelenii, ardelenii cu moldovenii, oltenii cu toată lumea!”*
  - `oltenia/patru-ore.mp3` — *„Stăm de patru ore, mă!”*
  - `moldova/auras-steag.mp3` — *„Auraș, n-ai plecat, măi?! Dă-i drumu’, măi! Dă-i cu steagu-n ei!”*
  - `moldova/eminescu.mp3` — *„Este Eminescu!”*
  - `ardeal/maine-ne-apucam.mp3` — *„Poate mâine ne apucăm!”*
  - `tara/mall-tarani.mp3` — *„Joci cu bucureștenii, prima dată trebuie să construiești un mall ca să generezi țărani!”*
  - `common/pregatiti.mp3` — *„Sunteți pregătiți? Perfect. Bun. Ha!”*
  - `common/biserica.mp3` — *„Am fost la biserică.”*
  - `common/mai-aproape.mp3` — *„Data viitoare ne poziționăm noi mai aproape!”*
  - `common/chef-ucid.mp3` — *„Nu știu, eu am chef să ucid.”*
  - `common/luptam-turcii.mp3` — *„Bă, ne luptăm cu turcii, înțelegi?!”*
  - `common/suntem-razna.mp3` — *„Suntem razna!”*
  - `common/tara-unita.mp3` — *„De-a lungul istoriei ne-am chinuit atât de mult să ținem țara asta unită!”*
  - `common/dam-drumul.mp3` — *„Să dăm drumul la jocul ăsta!”*
  - `common/umbla-random.mp3` — *„Ei se îmbată și umblă random pe hartă!”*
  - `common/puterea-intimidarii.mp3` — *„Și te duci la luptă fără arme, doar cu puterea intimidării!”*
  - `common/vorbeste-frumos.mp3` — *„Bă, bă! Te rog frumos, vorbește frumos de mine!”*

---

## 3. Ce lipsește de înregistrat — Facțiuni, Preoți & Mecanici noi

### A. Preot (`public/voices/priest/` + update `manifest.json`) — **Prioritate mare**
*(Momentan folosește fallback synth; 0 clipuri reale înregistrate)*

| Fișier | Eveniment | Exemplu de replică (voce groasă de popă / satirică) |
|---|---|---|
| `select.mp3` | Selectare Preot | *„Doamne-ajută, fiule! Ai adus și tu o lumânare?”* |
| `chant.mp3` | Început conversie (Wololo) | *„Wololo! Stai liniștit că te trecem pe pomelnicul nostru!”* |
| `convert.mp3` | Conversie reușită | *„Bine ai venit la mănăstirea bună, frate!”* |
| `heal.mp3` | Vindecare / Sfeștanie | *„Gata cu pălinca, un strop de agheasmă și-ți trece mahmureala!”* |
| `blessing.mp3` | Slujbă de protecție / Vedenie | *„Vedenie din clopotniță! Se vede și cine fură prune!”* |
| `die.mp3` | Moarte Preot | *„Pomeniți-mă măcar fără taxă de timbru…”* |

### B. Dobrogea (`public/voices/dobrogea/`) — **Prioritate mare**
*(Momentan are doar 2 clipuri specifice și împrumută `common/`)*

- `select.mp3`: *„Zi, căpitane! Bate briza bine azi.”*
- `wood.mp3` / `plums.mp3`: *„Prune? Eu-s cu chefalul și plasa de pește!”*
- `build.mp3`: *„O fac ca pe-o cherhana — să țină la valuri!”*
- `plaja.mp3` *(Abilitate „Hai la mare”)*: *„Lăsați armele, băieți! Șezlongul e 5 pești ora!”*
- `win.mp3`: *„Au plecat turiștii acasă. A rămas marea, și noi cu ea!”*
- `lose.mp3`: *„Ne-au luat curtea, da’ șezlongurile tot ale noastre rămân.”*

### C. Oltenia (`public/voices/oltenia/`) — **Prioritate medie**
*(Are `toata-lumea.mp3` și `patru-ore.mp3`; restul împrumută `tara/`)*

- `select.mp3`: *„Ce fuse, vere? Gata de harță?”*
- `plums.mp3`: *„Praz și zaibăr, vere, asta ne ține pe cai!”*
- `iures.mp3` *(Abilitate „Iureș”)*: *„Iureș oltenesc, vere! Nu stăm la discuții!”*
- `die.mp3`: *„Aoleu, mânca-ți-aș, mă dovediră pe la spate!”*
- `win.mp3`: *„Băturăm pe toată lumea, de la Craiova până la Constanța!”*

### D. Lipsuri punctuale pe cele 3 facțiuni clasice + epocile 2–4
- **`ardeal/`:** `die.mp3` (*„No, apăi am fost…”*), `lose.mp3` (*„Ne-or luat curtea… om face alta, mai încet.”*), `era.mp3` (*„No, amu’ am ajuns și-n lumea modernă… tot fără grabă.”*)
- **`moldova/`:** `era.mp3` (*„Uăi, avem și cetăți acuma!”*), `bribe.mp3` (*„Pune două perje sub masă și s-o rezolvat, bre.”*), `lose.mp3` (*„Of, wăi, de la Ștefan n-am mai pățit așa rușine!”*), `cursorul-la-cap.mp3` (*„Hai wăi, atâta mă fuți cu cursorul la cap!”* — deblocare țăran încăpățânat din `#4d`, momentan folosește fallback `moldova/italia.mp3`)
- **`tara/`:** `die.mp3` (*„M-au rezolvat, bă…”*), `win.mp3` (*„Ați văzut, bă? S-a rezolvat toată țara!”*), `lose.mp3` (*„Nu s-a mai rezolvat, șefu’… ne-au luat curtea.”*)
- **Unități & quirk-uri Epoca 2–4 (`common/`):**
  - `tun-fire.mp3` / `misfire.mp3`: *„S-a blocat prafu’ de pușcă, șefu’!”*
  - `avarii.mp3` *(Bemveu pe avarii în București)*: *„Stau doar două minute pe avarii, boss!”*
  - `smoke.mp3` *(Golf 4 TDI din Moldova)*: *„Las’ să fumege, wăi, trage ca locomotiva!”*

---

## 4. Script de înregistrat pentru Campania de 7 Misiuni (`public/voices/campaign/`)

Structură recomandată: `public/voices/campaign/m1-intro.mp3`, `m1-win.mp3`, etc. *(Când sunt gata, le legăm direct la `CampaignEvent`-urile din `GameSession.ts`!)*

### M1 · „Hai la mare” *(Dobrogea — Ep. 0)*
- `m1-intro.mp3`: *„Ovidiu scrie poezii pe șezlong la Tomis, iar Mircea cel Bătrân păzește vadul! Ridică cherhanaua, poligonul și-un pod înainte să vină turcii după taxa de stațiune!”*
- `m1-pod.mp3`: *„Pod să fie peste Dunăre, că restul e bălăceală strategică!”*
- `m1-win.mp3`: *„Tomisul e salvat! Ienicerii au rămas datori cu șezlongul!”*

### M2 · „Fără metal, wăi!” *(Moldova — Ep. 0 → 1)*
- `m2-intro.mp3`: *„La Iași bat tobele Poartei! Ștefan zice să intri în Epoca Cetăților, să ridici Bojdeuca lui Creangă și să nu-l scapi pe Stegarul Auraș din ochi!”*
- `m2-metal.mp3`: *„Ștefan! Ăștia au METAL! Au adus bombarda și noi n-avem nici cască!”* *(opțional — există deja varianta Costel în `moldova/metal-stefan.mp3`)*
- `m2-win.mp3`: *„Bojdeuca e plină de cireșe, iar Pașa scrie recenzii proaste despre Moldova!”*

### M3 · „Încet, dar trainic” *(Ardeal — Ep. 1)*
- `m3-intro.mp3`: *„No, ascultă la Badea Cârțan: cine se grăbește ajunge obosit! Pune două turnuri, o biserică fortificată și șase ziduri — că pălinca îi adoarme pe otomani.”*
- `m3-zid.mp3`: *„Meșterul Manole zice că zidul stă drept — n-am zidit pe nimeni, am pus bolțari sfințiți!”*
- `m3-win.mp3`: *„Otomanii au adormit lângă cazan, iar Ardealul a rămas tot drept!”*

### M4 · „Cu toată lumea!” *(Oltenia — Ep. 1)*
- `m4-intro.mp3`: *„Calul lui Făt-Frumos mănâncă jăratic, al nostru mănâncă praz! Caută-i prin ceață pe Țara Românească și Dobrogea — Oltenii cu toată lumea!”*
- `m4-raid.mp3`: *„Când intră călărașii din Oltenia, și Dobrogea își strânge prosoapele de pe plajă!”*
- `m4-win.mp3`: *„Am rezolvat tot înainte de cina mare! Nici Mihai Viteazul n-o făcut-o așa din scurt!”*

### M5 · „Lasă că se rezolvă” *(Țara Românească — Ep. 1 → 2)*
- `m5-intro.mp3`: *„Curat constituțional! Poarta vrea haraci, Moldova bate din pinteni — aruncă Vedenia din biserică și trimite-le un dosar cu șină!”*
- `m5-haraci.mp3`: *„Sultanul cere haraci! Trimite-i un dosar cu șină să le pierdem urma!”*
- `m5-win.mp3`: *„Cațavencu ține discursuri în gol, iar Sultanul încă mai caută ștampila pe dosar!”*
- `m5-faith-lose.mp3`: *„Te-a bătut Moldova la acatiste! Clopotele de la Putna au sunat mai tare decât tot salonul lui Caragiale.”*

### M6 · „Marea Unire (1918)” *(Ardeal — Ep. 2)*
- `m6-intro.mp3`: *„Anul 1918 la Alba Iulia! Avram Iancu și Regina Maria ne privesc — adunăm toate provinciile sub un singur steag. Pe aici nu se trece!”*
- `m6-battle.mp3`: *„Înainte, băieți, sunteți cu mine! Tunurile noastre bat până dincolo de Carpați!”* *(Ecaterina Teodoroiu)*
- `m6-win.mp3`: *„1 Decembrie pe toată harta! Nimeni nu mai cere pașaport la Turnu Roșu!”*

### M7 · „Fonduri & Scandal (2024)” *(București — Ep. 4)*
- `m7-intro.mp3`: *„2024, capitala e blocată la Pasajul Basarab! Dacii liberi sapă tuneluri fără autorizație, Burebista a confiscat pălinca — ridică Mall-ul și închide coaliția!”*
- `m7-pasaj.mp3`: *„Pasajul Basarab e gata, cu excepția benzii trei! Decebal claxonează victorios spre Victoriei!”*
- `m7-win.mp3`: *„Avem Mall, avem Pasaj, Păcală e CEO la PNRR, iar strigoii s-au angajat la Uber!”*
