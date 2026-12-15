# MOBIL-EREDMENY-UTJA — vendég lecke-eredmény: Következő lecke, Hibáim átnézése, olvasható összegző

Szülő: MOBIL-TANULOUT-ELO (élő mobil végigjárás, lelet K4). Feladat-DB: `MOBIL-EREDMENY-UTJA`.
Tulajdonosi döntés: 2026-12-06 (űrlap).

## Probléma (mért, élő websuli.vip, 2026-12-06, 360×640 és 390, vendég)

3. o. lecke → Kvíz → „Kvíz kiértékelése”: az eredménykártyán (`Kvíz · gyakorló eredmény`, `16% · Elégtelen (1)`, `4 / 25 pont`)
egyetlen gomb van: „Eredmény letöltése” → `tanulasi-eredmeny.json`. Gyereknek, szülőnek olvashatatlan; nincs továbblépés
(„Következő lecke”), nincs „Hibáim átnézése”, és nincs szülői út. Bizonyíték: `D:/tmp/mobil-ut/leletek.md` K4,
`D:/tmp/mobil-ut/2026-12-06/g3-360-10-eredmeny.png`.

Ok (kód): `source/client/src/lesson-runtime/LessonExperienceView.tsx` `Result` — a helyi (vendég) kvíz és a feladatok
eredménykártyája csak pontszámot, folyamatjelzőt és a JSON-letöltést adja.

Felmérés:
- A JSON-letöltés (`tanulasi-eredmeny.json`) tisztán kliensoldali export: a repóban semmi nem olvassa vissza (rg), teszt nem
  hivatkozik rá ezen a komponensen (a `lesson-practice.browser.ts` a bejelentkezett `SavedLessonQuiz`-ét, a
  `html-lesson-persistence.browser.ts` a régi HTML-lecke saját gombját nyomja). → Kis, másodlagos „Részletek letöltése” link marad.
- Következő-logika: a `Preview` fejléce már ad előző/következő tananyagot (`lessonNeighbours` + `curriculumSort`, csak évfolyam
  szerint). A „Következő lecke” ugyanezt a sorrendet használja, de évfolyam + tantárgy szerint szűrve.
- Belépett tanuló: a kvíz a szerveres `SavedLessonQuiz` (saját eredménykártya, „A kör válaszainak áttekintése”) — változatlan.
  A FELADATOK eredménykártyája viszont ugyanaz a `Result` a belépett tanulónak is → ott ugyanígy javul (két gomb + összegző),
  a belépési sor nélkül.

## Cél (tulajdonosi döntés)

A helyi eredménykártyán (`Result`: vendég kvíz; vendég és belépett feladatok):
1. **Olvasható összegző** a JSON helyett: pontszám (%, osztályzat, pont), jó / részben jó / rossz darab, fejezetenként röviden
   („1. <fejezetcím> — 3 / 4 jó”).
2. **„Következő lecke”** gomb: ugyanazon évfolyam + tantárgy következő tananyaga a lista sorrendjében (`curriculumSort`, mint a
   főoldal és a fejléc). Ha nincs következő (vagy a lista nem ismert), a gomb a leckelistára (`/`) visz; a választott szűrőt a
   főoldal saját megőrzése adja (MOBIL-SZURO-MEGORZES, külön ág — itt nincs függés).
3. **„Hibáim átnézése”** gomb (csak ha van hibás/hiányos válasz): a listát a hibás válaszokra szűri, az elsőhöz görget;
   kvíznél a helyes választ is kiírja („Helyes válasz: …”), feladatnál a mintaválaszt nyitja (a meglévő „Mintaválasz” blokk).
   „Minden kérdés mutatása” gombbal vissza.
4. **„Lépj be, hogy a szülőd is lássa”** sor belépési linkkel (`/belepes`) — csak vendégnek.
5. **„Részletek letöltése”** kis link (a régi JSON-export, másodlagos).

## Nem cél

- A bejelentkezett szerveres kvíz (`SavedLessonQuiz`) eredménykártyája — változatlan.
- A régi HTML-leckék (`HtmlLessonQuiz`, `HtmlLessonTasks`) saját eredménysora.
- PDF/kép összegző, e-mail-mező a vendég eredményén.
- A játékok ragadós eredménysora (RESULT-RAGADOS-SOR, külön ág; más komponens: `game-engine/mobile/ResultScreen.tsx`).

## Viselkedés (EARS)

- AMIKOR a vendég lezárja a kvízt, a rendszer az eredménykártyán mutatja a pontszámot, a jó/rossz darabszámot, a fejezetenkénti
  bontást, a „Következő lecke” és — hibás válasznál — a „Hibáim átnézése” gombot, és a „Lépj be, hogy a szülőd is lássa” sort.
- AMIKOR a tanuló a „Következő lecke” gombot nyomja, és van ugyanazon évfolyam + tantárgy szerinti következő tananyag, a rendszer
  azt nyitja meg (`/preview/<id>`, PDF-nél `/materials/pdf/<id>`); KÜLÖNBEN a leckelistát (`/`).
- AMIKOR a tanuló a „Hibáim átnézése” gombot nyomja, a rendszer csak a hibás/hiányos válaszokat mutatja, a helyes válasszal
  (kvíz) vagy a mintaválasszal (feladat), és az elsőhöz görget.
- HA a tanuló be van jelentkezve, a belépési sor NEM jelenik meg.
- Mobilon (360×640) minden új vezérlő ≥ 44 px magas, látható és nem takart.

## Elfogadás

- Unit: összegző-generálás (darabszámok, részben jó, fejezetbontás, üres fejezet kihagyása) és következő-lecke választás
  (évfolyam + tantárgy, sorrend, utolsó → null, ismeretlen → null, hiányzó tantárgy = „Egyéb” csoport).
- E2E (`source/tests/lesson-result-next.spec.ts`, vendég, 360×640): kvíz lezárása után a két gomb, az összegző és a belépési sor
  látszik, ≥ 44 px és nem takart; „Hibáim átnézése” csak a rossz választ mutatja a helyes válasszal; „Következő lecke” a
  következő leckére visz; az utolsó leckénél a listára.
- `npm run check`, `npm run check:test` zöld; preflight zöld.
