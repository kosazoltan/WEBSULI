# ADMIN-DIZAJN — az admin felület esztétikai modernizálása (Websuli Design)

Feladat: `ADMIN-DIZAJN` (feladat-DB). Tulajdonosi döntés: űrlap 2026-11-29 (utasítás #7, #8).

## Háttér (mért ok)

A tulajdonos sokszor kérte az admin felület (menük, fejlécek …) esztétikai korszerűsítését. Nem valósult meg, mert a kérés soha nem
került be önálló követelményként: a funkcionális admin-PR-ok (kereső, felhasználók fül, reszponzivitás 2026-10-19, oldalmenü #578
„K-064”) zárták le helyette. Az admin (`client/src/pages/admin.tsx`, `AdminTabBar.tsx`, `AdminFileDashboard.tsx`, `FileCard.tsx`) nyers
shadcn/Tailwind, egyetlen Websuli Design osztály nélkül.

Élő audit (keskeny nézet, 2026-11-29): lapos fejléc hierarchia nélkül; a vissza-nyíl és a cím elszakad a jobb oldali gomboktól;
zsúfolt vízszintes szűrő-chipek; gyenge címsor–segédszöveg kontraszt (`text-orange-700/70` ≈ 3:1); szűk kártyakitöltés;
következetlen gombok (keretes / tömör / csak ikon vegyesen, hatalmas „Megnyitás” mellett 24 px-es ikonok); agresszív piros/narancs
címkék; vegyes ikonkészlet; árnyék nélküli lapos kártyák — 2010-es évekbeli Bootstrap-hatás.

## Tulajdonosi döntések (2026-11-29)

1. **Kinézet:** világos, letisztult irodai (SaaS) dashboard Websuli színekkel. A tokenek forrása a Websuli Design
   (`client/src/lesson-runtime/lesson-design.css`, a stúdió `studio.css` `.ws-studio` mintája, 5fade8b1): Inter betű, 1024 px alatt
   ≥ 44 px-es érintési célpont, AA kontraszt.
2. **Elrendezés:** ragadós, összecsukható BAL oldalsó menü ikonokkal (asztalon mindig látszik, ikonsávvá csukható; mobilon
   hamburger mögötti, oldalról becsúszó fiók). A fejlécben CSAK az oldal címe + a bejelentkezett felhasználó + kijelentkezés.
3. **Funkció nem változik:** minden admin funkció, útvonal (`/admin?tab=…`), `data-testid` és teszt működik tovább.

## Felülírt korábbi döntések (dokumentált spec-változás)

- `2026-10-19-admin-menu-nevek` / `2026-10-18-admin-korszerusites`: a mobil alsó menü (`MobileBottomNav`, 4 kategória-gomb +
  lap) helyett a teljes csoportos menü a hamburger mögötti fiókban (2. döntés). A csoportok, fülek, feliratok, ikonok és
  `tab-<value>` azonosítók változatlanok (`lib/admin-tabs.ts` az egyetlen forrás).
- `2026-11-24-admin-oldalmenu`: az oldalmenü 1024 px alatt nem tördelt csoportsor, hanem fiók; a fülek orientációja mindig
  függőleges (Fel/Le nyíl). Az összecsukás, a ragadósság és a megőrzött állapot (`websuli.admin.nav.collapsed`) megmarad.
- A fejléc „Vissza”, „Forrás” és „Súgó” gombja (`button-back-to-home`, `button-download-source`, `button-help`) az oldalmenü
  aljára kerül — a funkció és az azonosító ugyanaz.

## Design-tokenek (`client/src/pages/admin.css`, gyökér: `.ws-admin`)

A „laboratory” Websuli-sáv kék családja (irodai, semleges), a Websuli borostyán fókuszgyűrűvel és a narancs márkajellel:

| token | érték | használat | mért kontraszt |
|---|---|---|---|
| `--wa-bg` | `#F4F7FA` | oldal háttér | — |
| `--wa-surface` | `#FFFFFF` | kártya, fejléc, oldalmenü | — |
| `--wa-line` | `#DCE6ED` | keret, elválasztó | — |
| `--wa-ink` | `#143B62` | címsor, fő szöveg | 11,5:1 fehéren |
| `--wa-text` | `#24435D` | törzsszöveg | 10,3:1 |
| `--wa-muted` | `#3D5873` | segédszöveg, csoportfelirat | 7,4:1 fehéren, 6,9:1 `--wa-bg`-n |
| `--wa-primary` | `#226493` | elsődleges gomb, aktív jelölés | fehér felirat 6,3:1 |
| `--wa-primary-hover` | `#173C62` | hover | — |
| `--wa-primary-soft` | `#E6F3FC` | aktív menüpont háttér | `#173C62` felirat 10,0:1 |
| `--wa-danger` | `#9C213A` | törlő gomb | fehér felirat 7,8:1 |
| `--wa-brand` | `#A4561D` | márkajel (W) | fehér 5,35:1 |
| fókusz | `3px #F4AB37` + `3px #10233C` | minden fókuszált vezérlő | ≥ 3:1 (`2026-10-17-fokuszgyuru-ketszinu`) |

A shadcn CSS-változók (`--primary`, `--foreground`, `--muted-foreground`, `--border`, `--ring`, `--card`, `--destructive` …) a `.ws-admin`
alatt ezekre a tokenekre állnak — az admin al-paneljei (tanulók, stúdió, mentések …) kódmódosítás nélkül átszíneződnek. Betű:
Inter; alap 14 px asztalon, 15 px 1024 alatt; a segédszöveg ≥ 12 px.

## Vizuális elfogadási feltételek (EARS)

Mérés: `tests/admin-dizajn.spec.ts` (valódi `/admin` render ál-adattal, admin szereppel, bejelentkezés nélkül). Méretek:
360, 390, 768, 1024, 1366, 1920 px.

### V1 — Fejléc
- V1.1 Az admin oldal MINDIG egy `admin-header` fejlécet mutat, amelyben pontosan: az aktív fül címe (`h1`, `admin-page-title`,
  a menü feliratával egyező), a csoport neve felette kisebb, halkabb sorban, a felhasználó (monogram + név ≥ 640 px), és a
  kijelentkezés gomb (`button-logout`). 1024 px alatt ezek mellett csak a menü-gomb (`admin-drawer-toggle`) lehet benne.
- V1.2 HA az oldal görget, AKKOR a fejléc a nézet tetején marad (ragadós; teteje 0 ± 1 px).
- V1.3 A cím ≥ 18 px, félkövér (≥ 600), `--wa-ink`; a csoportsor ≤ 13 px, `--wa-muted` — a kettő AA kontrasztú.
- V1.4 A fejléc fehér, alul 1 px-es `--wa-line` kerettel; magassága 56–72 px.

### V2 — Oldalmenü, kinyitva (≥ 1024 px)
- V2.1 HA a szélesség ≥ 1024 px, AKKOR az oldalmenü (`admin-side-nav`) a tartalomtól balra, a nézet bal szélén, teljes magasságban
  látszik, szélessége 232–288 px; felül a márkajel („W” + „Websuli Admin”), alatta a 4 csoport felirattal, alul a
  „Vissza a főoldalra”, „Forráskód letöltése”, „Súgó” elem.
- V2.2 Minden menüpont: ikon (lucide, 18 px) + felirat, magasság ≥ 36 px; az aktív pont `--wa-primary-soft` hátterű, `--wa-primary`
  bal jelölősávval és sötétkék felirattal (nem tömör narancs).
- V2.3 HA a tartalom görget, AKKOR az oldalmenü a helyén marad (ragadós), és saját magában görgethető, ha nem fér ki.

### V3 — Oldalmenü, összecsukva (≥ 1024 px)
- V3.1 HA a felhasználó az `admin-nav-toggle` gombra kattint, AKKOR a menü ≤ 72 px-es ikonsávvá csukódik, a feliratok vizuálisan
  rejtettek, de minden fül akadálymentes nevén és `title`-jén elérhető; a tartalom ≥ 140 px-szel szélesebb lesz.
- V3.2 Az állapot újratöltés után megmarad (`websuli.admin.nav.collapsed`).

### V4 — Mobil fiók (< 1024 px)
- V4.1 HA a szélesség < 1024 px, AKKOR az oldalmenü nem foglal helyet és nem látszik; a fejlécben a menü-gomb ≥ 44 × 44 px,
  `aria-expanded="false"`, `aria-controls` az oldalmenüre.
- V4.2 HA a felhasználó a menü-gombra koppint, AKKOR a menü balról becsúszik (szélesség ≤ min(320 px, 88 vw)), mögötte
  sötétített háttér (`admin-drawer-backdrop`); a menü-gomb `aria-expanded="true"`, a fókusz a menübe kerül.
- V4.3 HA a felhasználó fület választ, a hátteret koppintja vagy Escape-et nyom, AKKOR a fiók bezárul (Escape-nél a fókusz a
  menü-gombra tér vissza), és a fejléc címe a választott fül.
- V4.4 A mobil alsó menü megszűnik; a tartalom alján nincs 80 px-es üres sáv.

### V5 — Fájllista kártyák (Fájlok fül)
- V5.1 Minden fájlkártya fehér, 12 px-es lekerekítés, 1 px `--wa-line` keret és finom árnyék (box-shadow ≠ none); belső kitöltés
  ≥ 12 px.
- V5.2 A kártya címe ≥ 14 px, ≥ 600, `--wa-ink`; a dátum / leírás `--wa-muted` (AA).
- V5.3 A tartalomtípus- és osztálycímke halk (lágy háttér + sötét felirat, AA), nem telített piros/narancs.
- V5.4 Műveletek: egy elsődleges „Megnyitás” gomb és azonos méretű, keret nélküli ikon-gombok akadálymentes névvel; a törlés
  ikon `--wa-danger` színű. 1024 px alatt minden ikon-gomb ≥ 44 × 44 px.

### V6 — Szűrő-chipek
- V6.1 Az osztályszűrők valódi gombok (`button`, `aria-pressed`), azonos `data-testid`-del (`filter-classroom-all`, `filter-classroom-<n>`).
- V6.2 Kapszula alak (teljes lekerekítés), ≥ 32 px magas asztalon, ≥ 44 px 1024 alatt; a kiválasztott `--wa-primary` hátterű fehér
  felirattal, a többi fehér `--wa-line` kerettel, `--wa-text` felirattal.
- V6.3 640 px alatt a chipsor egy sorban, vízszintesen GÖRGETHETŐ a saját dobozában — az oldal nem lóg ki.

### V7 — Gombrendszer (egy rendszer)
- V7.1 Az admin minden `Button`-ja a négy szerep egyike: elsődleges (`default` → tömör `--wa-primary`), másodlagos
  (`outline`/`secondary` → fehér, `--wa-line` keret, `--wa-ink` felirat), szellem (`ghost` → háttér nélkül), romboló
  (`destructive` → tömör `--wa-danger`).
- V7.2 Egyik admin gomb sem színátmenetes (background-image = none), nem ugrik (transform nincs), lekerekítése 8 px.
- V7.3 Magasság: 36 px (sm: 32 px) asztalon; 1024 px alatt ≥ 44 px és ≥ 44 px széles.
- V7.4 A letiltott gomb tömör, halk és olvasható (nem 50%-os átlátszóság).

### V8 — Táblák és űrlapok
- V8.1 Táblafej: `--wa-bg` háttér, 12 px-es nagybetűs `--wa-muted` felirat; a sorok között 1 px `--wa-line`; a sor hoverre halványan kiemelt.
- V8.2 Beviteli mezők: fehér, 1 px keret, 8 px lekerekítés, ≥ 36 px asztalon, ≥ 44 px 1024 alatt; fókuszban a kétszínű gyűrű.

### V9 — Üres és betöltési állapot
- V9.1 Az üres állapot szövege középre igazított, `--wa-muted`, AA; a vázlat-csontváz (`Skeleton`) `--wa-line`-hoz közeli lágy szín.

### V10 — Általános
- V10.1 Kontraszt: minden látható szöveg az admin gyökérben ≥ 4,5:1 (nagy szöveg ≥ 3:1) a tényleges hátterén, minden fülön 1366 és
  390 px-en (letiltott vezérlő és dekoratív elem kivétel, WCAG 1.4.3).
- V10.2 1024 px alatt minden látható gomb, link, fül és beviteli mező ≥ 44 × 44 px (jelölőnégyzet és kapcsoló a saját
  címkéjével együtt kivétel).
- V10.3 Nincs vízszintes kilógás (scrollWidth − clientWidth ≤ 1) egyik fülön sem 360 / 390 / 768 / 1024 / 1366 / 1920 px-en.
- V10.4 Az admin háttér egyszínű `--wa-bg` (a narancs színátmenet megszűnik).
- V10.5 Előtte/utána képek minden fülről 1366 és 390 px-en: `D:/tmp/admindizajn-shots/{elotte,utana}/` (`ADMIN_SHOTS_DIR`).

## Nem cél

- Új admin funkció, útvonal vagy adatváltozás. A stúdió saját `ws-studio` stílusa (zoom, 1100 px) megmarad.
- A nyilvános oldal (`Button`, `Card` globális kinézete) változatlan: a komponensek csak egy `data-variant` / `data-ws` jelölőt
  kapnak, a stílus a `.ws-admin` alatt hat.

## Szeletek

Egy PR (a héj és a tartalomfelületek együtt mérhetők; a vizuális teszt mindkettőt egyszerre kapuzza).
