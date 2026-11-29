# Végrehajtás: ADMIN-DIZAJN — admin felület esztétikai modernizálása

Terv: docs/specs/2026-11-29-admin-dizajn.md

## Lépések

1. Előtte-képek: `tests/admin-dizajn.spec.ts` képkészítő része az origin/main kódon (`ADMIN_SHOTS_DIR=D:/tmp/admindizajn-shots/elotte`,
   `playwright.admin-dizajn.config.ts`) — 17 fül × 1366 / 390 px.
2. RED: a V1–V10 feltételek mérése ugyanabban a specben (fejléc, oldalmenü kinyitva / összecsukva, mobil fiók, kártya, chip,
   gombrendszer, kontraszt, érintési méret, kilógás 6 méreten).
3. Kód: `components/admin/AdminShell.tsx` (oldalmenü + fiók + fejléc), `pages/admin.css` (`.ws-admin` tokenek + shadcn-változók +
   gomb- / kártya- / chip- / tábla- / mező-rendszer), `admin.tsx` a héjba csomagolva (a mobil alsó menü megszűnik),
   `AdminFileDashboard.tsx` + `FileCard.tsx` szemantikus osztályokra, chipek `button`-né; `Button` / `Badge` / `Card` jelölő attribútum;
   `AdminTabsProbe` a héjjal; a régi tesztek dokumentált spec-változással (mobil fiók).
4. Utána-képek + `vision_analyze` önellenőrzés a feltételeken, iteráció.

## Eltérés / pontosítás a tervhez (mért okkal)

- A fájlkártya kijelölő négyzete és húzófogantyúja saját sorba került a cím fölé (`FileCard` `toolbar`): eddig a kártya ikonja
  fölött lebegett (`absolute`), a vizuális ellenőrzésen a cím mellett zsúfolt, a HTML-címke a címet 6 karakteres oszlopba szorította.
  A `2026-11-17-tananyag-cim-osztaly` feltétele (a cím eleje nincs a fogantyú alatt) így szerkezetileg teljesül.
- Az okosító (`MaterialImprover`) 70%-os nagyítása 1024 px alatt 100%: mérve a gombjai 31 px magasak voltak (V10.2 bukás) —
  ugyanaz a tulajdonosi szabály, mint a stúdió `CREATOR_PAGE_SCALE`-jénél (5fade8b1). Asztalon változatlan.
- „Tónuskártyák”: az al-panelek színes figyelmeztető kártyái (`bg-orange-50`, `bg-red-50` …) a négy nyugodt Websuli-tónusra
  képződnek le (sárga figyelmeztetés, rózsaszín veszély, zöld rendben, kék info) — különben a fehér kártyán narancs szöveg maradt.
- `p-0` osztályú gombra nincs négyzetes ikonméret: mérve a stúdió „Haladó …” lenyitója 36 px szélesre szorult (betűnként tört).
- A mért kontraszthibák forrásban javítva: e-mail diagnosztika `emerald-600`/`amber-600` → `-700` (3,6–3,8 → ≥ 5:1), mentés
  kártya `orange-600` → `orange-800` (3,56 → 7:1).
- A fájlok keresősora 640 px alatt tördel (a kereső teljes sor): 390 px-en a mező 67 px széles volt.
- Az admin gombok felirata törhet (`white-space: normal`, `overflow-wrap: break-word`, `max-width: 100%`): mérve a piszkozat
  „törlés” gombja 390 px-en 376 px széles volt (23 px kilógás). `anywhere` NEM: az a min-content szélességet egy betűre veszi.
- A fájlrács a tartalomoszlophoz igazodik (`auto-fill, minmax(264px, 1fr)`) a nézetszélességhez kötött oszlopszám helyett: az
  oldalmenü mellett 1280 px-en a 4 oszlopos kártyákból kilógott a „Programozás” címke (classroom-badge.spec). A címkesor a kártya
  teljes szélességét kapja.
- A mobil menüt használó régi tesztek (admin-draft-lessons, workflow, admin-korszerusites 390) a fiókot nyitják (dokumentált
  spec-változás); a `MobileBottomNav.tsx` és az `AdminTabBar.tsx` törölve (egyetlen menükomponens: `AdminShell`).
- Kis kijelzőn a fejléc címe tördel (nem `…`), a név és a „Kilépés” felirat 640 px alatt `display:none` (a studio-ui levágott
  szöveget mér; a gomb `aria-label`-je megmarad).
- A meghajtó fiókban a fókusz a megnyitás utáni első képkockán még nem állítható (Chrome, mérve: `activeElement` a menügombon
  maradt) — egyszeri újrapróba 250 ms múlva.

## Állapot

- [x] előtte-képek: 34 db (`D:/tmp/admindizajn-shots/elotte/`).
- [x] RED: a V1–V10 mérés az origin/main kódon bukik (fejléc, fiók hiányzik).
- [x] kód: `tests/admin-dizajn.spec.ts` 11/11 zöld (`playwright.admin-dizajn.config.ts`); utána-képek 37 db
  (`D:/tmp/admindizajn-shots/utana/`, + összecsukott menü, nyitott fiók 390 / 768).
- [x] érintett e2e-k a `test:e2e` harness-szel (19 spec: admin-*, classroom-badge, material-title, studio-ui, workflow, …): 118/118.
- [x] unit: admin-korszerusites, studio-one-menu, screens-defined, spacing-scale, client-route-wiring, public-perf, improver: 34/0;
  `tsc` 0, `check:test` 0.
- [x] `vision_analyze` önellenőrzés: talált és javított — stúdió „Haladó” lenyitó betűnként tört (`.p-0` négyzet), mentés-oldal
  narancs szöveg fehér kártyán (tónuskártya), fájlkártya-fejléc zsúfolt (fogantyú-sor), osztálycímke narancs (semleges lágy címke).

## Review-javítás (#683)

- Mobil fiókban a fülek kézi aktiválásúak (`activationMode="manual"` 1024 px alatt): a Fel/Le nyíl csak a fókuszt lépteti, a
  fiók nyitva marad; Enter / Szóköz / koppintás választ. Asztalon az automatikus aktiválás (#578) változatlan.
- A nyitott fiók modális: `role="dialog"` + `aria-modal`, a fő oszlop `inert` (layout-effectben, hogy az Escape utáni
  fókusz-visszaadás előtt feloldódjon), Tab / Shift+Tab a fiókon belül körbejár.
- Teszt: `admin-dizajn.spec.ts` V4 (390 / 768) — Le nyíl után nyitva marad és a következő fül fókuszált, 8× Tab / Shift+Tab után
  a fókusz a fiókban, a háttér `inert`; érintett e2e 73/73.
