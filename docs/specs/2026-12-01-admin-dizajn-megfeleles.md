# ADMIN-DIZAJN — megfelelési lista (audit 2026-12-01)

Feladat: `ADMIN-DIZAJN` (feladat-DB, `elesitve`, PR #683), `FELADAT#268` (/admin QA-kör). Terv: `docs/specs/2026-11-29-admin-dizajn.md`.

## Mérés

- Kód: `origin/main` 44764921 (az admin-fájlok utolsó változása #683, azóta érintetlenek).
- Helyi build (Vite, ál-API, admin szerep, bejelentkezés nélkül):
  - `tests/admin-dizajn.spec.ts` (`playwright.admin-dizajn.config.ts`): **11/11 zöld** (4,7 perc).
  - Kiegészítő audit a spec által nem mért pontokra (V1.3 csoportsor, V1.4 keret, V2.1–V2.2 menüpont, V3.1 sávnév, V5.2–V5.4
    kártya, V6.2 nyugvó chip, V7.1/V7.3/V7.4 gombszerep / -magasság / letiltott, V8.1 sor, V8.2 mező + fókuszgyűrű, V9.1 üres
    állapot, V4.4 alsó sáv): ideiglenes `admin-dizajn-megfeleles.spec.ts` (repón kívül megőrizve: `D:/tmp/admin-qa/`), eredmény:
    `D:/tmp/admin-qa/megfeleles-main.json`, `megfeleles-main2.json`.
- Képek (utána-állapot, 37 db, 17 fül × 1366 / 390 + összecsukott menü + nyitott fiók 390 / 768):
  `D:/tmp/admin-qa-shots/main-2026-12-01/` (másolat: `D:/tmp/admindizajn-shots/utana/` — a V10.5 szerinti mappa üres volt);
  áttekintő lapok: `D:/tmp/admin-qa-shots/sheet-main-1366.png`, `sheet-main-390.png`. Előtte-képek: `D:/tmp/admindizajn-shots/elotte/` (34).
- Élő (`https://websuli.vip`, revision 44764921): `/admin` bejelentkezés nélkül „Hozzáférés megtagadva” → főoldal
  (`D:/tmp/admin-qa-shots/elo/elo-admin-belepes-nelkul.png`); az élő `assets/AdminShell-B2Wy7oTq.css` tartalmazza a `.ws-admin`
  tokeneket (`--wa-primary: #226493`, `--wa-bg: #F4F7FA` …) — a dizájn élesben van. Bejelentkezett élő képhez tulajdonosi
  megtekintés kell (jelszót nem találgatunk).

## Megfelelési lista

| # | követelmény | állapot | bizonyíték |
|---|---|---|---|
| V1.1 | fejléc: cím + csoport + felhasználó + kijelentkezés (1024 alatt + menügomb) | teljesül | spec V1 (users); audit: 1366 monogram + név, 390 fejlécben csak `admin-drawer-toggle` + `button-logout` |
| V1.2 | ragadós fejléc | teljesül | spec V1 (görgetés után y = 0) |
| V1.3 | cím ≥ 18 px / ≥ 600 / ink; csoportsor ≤ 13 px muted | teljesül | spec: 20 px / 700 / `rgb(20,59,98)`; audit: csoportsor 12 px `rgb(61,88,115)` |
| V1.4 | fehér fejléc, 1 px `--wa-line`, 56–72 px | teljesül | audit `1px solid rgb(220,230,237)`, fehér; spec: magasság |
| V2.1 | bal oldalmenü 232–288 px, márkajel, 4 csoport, lábléc-műveletek | teljesül | spec V2; audit: „W Websuli Admin”, 4 csoportfelirat |
| V2.2 | menüpont 18 px ikon, ≥ 36 px; aktív lágy háttér + kék bal sáv + sötétkék felirat | teljesül | audit: 17/17 menüpont; sáv `rgb(34,100,147)` 3 px, felirat `rgb(23,60,98)` |
| V2.3 | ragadós, saját görgetés | teljesül | spec V2 |
| V3.1 | ≤ 72 px ikonsáv, név + `title`, tartalom +140 px | teljesül | spec V3; audit: minden fül neve és `title`-je megvan |
| V3.2 | összecsukás megmarad | teljesül | spec V3 (újratöltés) |
| V4.1–V4.3 | mobil fiók, menügomb 44 × 44, aria, Escape / háttér / fülválasztás | teljesül | spec V4 390 + 768; audit: `aria-controls=admin-sidebar` |
| V4.4 | nincs alsó menü, nincs 80 px-es sáv | teljesül | audit: alsó menü nincs, `padding-bottom` 16 px |
| V5.1 | kártya fehér, 12 px, keret, árnyék, ≥ 12 px kitöltés | teljesül | spec V5; audit kitöltés 16 px |
| V5.2 | kártyacím ≥ 14 px / ≥ 600 / ink; dátum muted | teljesül | audit: 14 / 600 / `rgb(20,59,98)`; dátum `rgb(62,89,117)` = `--muted-foreground` (a `#3D5873` HSL-kerekítése, ≤ 2/255) |
| V5.3 | halk címkék | teljesül | audit: HTML-címke `#E6F3FC` / `#173C62` |
| V5.4 | egy elsődleges Megnyitás + azonos méretű, keret nélküli ikon-gombok; törlés danger | **részben** | ikon-gombok 36 × 36 ghost, névvel, törlés `rgb(156,33,58)` — DE a **kedvelés-gomb keretes (outline), 61 × 32 px**, kedvelve **tömör kék** (második elsődleges-hatás) → `ADMIN-DIZAJN-KEDVELES` |
| V6.1–V6.3 | chip `button` + `aria-pressed`, kapszula, kiválasztott kék, 640 alatt görgethető | teljesül | spec V5–V8, V6.3; audit: nyugvó chip fehér / `rgb(201,214,224)` / `rgb(36,67,93)`, 390-en 44 px |
| V7.1 | négy gombszerep | teljesül | audit: 17 fül, minden látható gomb; a 8 „eltérés” nagyítási műtermék (keret 1,25 / 1,43 px = 1 px ÷ 0,8 / 0,7 a stúdió és az okosító nagyításában) |
| V7.2 | nincs színátmenet / ugrás, 8 px | teljesül | spec `buttonProblems` minden fülön 1366 + 390 |
| V7.3 | 36 (sm 32) asztalon, 44 alatta | teljesül (dokumentált kivétel) | CSS-szabály minden admin gombra; a stúdió (`ws-studio`, 0,8 — terv „Nem cél”) és az okosító (0,7 asztali nagyítás, #683 végrehajtási „Eltérés”) gombjai a nagyítás miatt 22–29 px-esnek renderelődnek |
| V7.4 | letiltott gomb tömör, olvasható | teljesül | audit: 7 letiltott gomb, `opacity` 1 |
| V8.1 | táblafej, sorelválasztó, hover | teljesül | spec: `th` `rgb(244,247,250)` / 12 px / nagybetű; audit: `td` `1px solid rgb(220,230,237)`, hover `rgb(248,250,252)` |
| V8.2 | mező fehér / 1 px / 8 px / 36–44 px; kétszínű fókuszgyűrű | teljesül | audit: 36 px (390-en 44), fókusz `3px solid rgb(244,171,55)` + `rgb(16,35,60) 0 0 0 3px` |
| V9.1 | üres állapot középre, muted; csontváz lágy | **részben** | csontváz rendben; a mért 11 üres-lista szövegből **9 balra igazított**, a Futások fülé **`rgb(15,23,42)`** (nem halk); a `.ws-empty` osztály definiált, de **0 helyen** használt → `ADMIN-DIZAJN-URES` |
| V10.1 | kontraszt minden fülön 1366 + 390 | teljesül | spec V10.1 |
| V10.2 | érintési méret 1024 alatt | teljesül | spec V10.2 (390) |
| V10.3 | nincs kilógás 6 szélességen | teljesül | spec V10.3 |
| V10.4 | egyszínű `--wa-bg` háttér | teljesül | spec V1 |
| V10.5 | előtte / utána képek | teljesül (pótolva) | előtte 34 db; az `utana/` mappa üres volt → 37 friss kép a 44764921-ből |

## Hiányok → tételek

- `ADMIN-DIZAJN-URES` (V9.1): üres állapotok a közös `.ws-empty` osztállyal — spec `2026-12-01-admin-dizajn-ures.md`.
- `ADMIN-DIZAJN-KEDVELES` (V5.4): a fájlkártya kedvelés-gombja az ikon-gombrendszerben — spec `2026-12-01-admin-dizajn-kedveles.md`.

## Nyitott (tulajdonosi)

- Élő, bejelentkezett megtekintés (`/admin`, 1366 + telefon) — a `ADMIN-DIZAJN` `next_step`-je; ügynök jelszó nélkül nem végezheti.
- A V7.3 nagyítási kivétel (stúdió 0,8, okosító 0,7 asztalon) a tulajdonosi nagyítási szabályból fakad; ha a 36 px-es
  gombmagasság a nagyított paneleken is cél, az külön döntés.
