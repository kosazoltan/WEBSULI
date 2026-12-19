# MOBIL-KIERTEKELES-LATOTER — a kiértékelés visszajelzése a látótérbe kerül (mobil)

Feladat-DB: `MOBIL-KIERTEKELES-LATOTER` (P1, a MOBIL-TANULOUT-ELO alá). Végrehajtási jegyzet:
`docs/specs/2026-12-09-mobil-kiertekeles-latoter-vegrehajtas.md`.

## Probléma (élő mérés, 2026-12-08, `D:/tmp/mobil-bejaras/jelentes.md` N1)

Telefonméretben (Chromium, valódi koordinátás koppintás, 360×640 és 390×844) a Kvíz fülön 2 kérdés megválaszolása után a
lap alján lévő „Kvíz kiértékelése” gombra koppintva:

- a megerősítő kérdés gombjai a látótér ALATT jelennek meg: „Folytatom a kitöltést” `top=724`, „Lezárom a kihagyásokkal”
  `top=784` px a 640 px magas látótérben (390×844: `904 / 964` vs 844) — a képernyőn semmi sem változik;
- „Lezárom a kihagyásokkal” után minden kihagyott kérdés alá bekerül a „Nem válaszoltál · 0 pont …” bekezdés, a tartalom
  a látótér fölött nő, és az eredményblokk (`.fusion-result`, „8% · Elégtelen (1)”) **6157 px-rel a látótér alatt** van
  (390×844: 11607 px vs scrollY 8910).

Hatás: a gyerek azt hiszi, hogy a gomb nem működik, vagy nem találja az eredményét. A korábbi Playwright-bejárás ezt nem
láthatta, mert a `locator.click()` kattintás előtt magától görget.

Ok (forrás): `client/src/lesson-runtime/FinishPracticeButton.tsx` a megerősítő csoportot görgetés/fókusz nélkül rendereli;
az eredmény (`LessonExperienceView.tsx` `Result`, `HtmlLessonQuiz.tsx`, `HtmlLessonTasks.tsx` `role="status"` blokk,
`SavedLessonQuiz.tsx` `.fusion-result`) a lezárás után ott jelenik meg, ahol éppen van, `scrollIntoView` nélkül.

## Megoldás

Egy közös, kicsi segéd: `client/src/lesson-runtime/revealInViewport.ts`.

- `revealInViewport(scrollTarget, block, focusTarget = scrollTarget)`: ha a cél nincs TELJESEN a látótérben,
  `scrollIntoView({ block, inline: "nearest", behavior })`, majd `focus({ preventScroll: true })` a fókuszcélra
  (a görgetés UTÁN, hogy a fókusz ne írja felül a sima görgetést). `behavior`: `prefers-reduced-motion: reduce` esetén
  `"auto"`, különben `"smooth"`. Ha a cél már teljesen látszik, nincs görgetés (asztali nézet változatlan), csak fókusz.
- `useRevealWhenShown(shown)`: `{ ref, request }` — a szülő az `onFinish`-ben `request()`-et hív; amikor az eredmény
  megjelenik (`shown` igaz lesz), a `ref`-fel jelölt eredménycím (`tabIndex={-1}`) `block: "center"` igazítással a
  látótérbe kerül és fókuszt kap. Kérés nélkül (pl. lapbetöltéskor visszaállított, már lezárt kör) NEM görget.
- `FinishPracticeButton`: a megerősítő csoport megjelenésekor `revealInViewport(group, "nearest", firstButton)` —
  a két gomb a látótérbe kerül, a fókusz a „Folytatom a kitöltést” gombra (biztonságos alapválasz) kerül.
- Mind az öt helyen ugyanez a segéd: `FinishPracticeButton` (megerősítés), `LessonExperienceView` (Feladatok + Kvíz
  eredmény), `HtmlLessonQuiz`, `HtmlLessonTasks`, `SavedLessonQuiz` (eredmény).

Miért a cím és `center`: a mentett kvíz eredményblokkja magasabb lehet, mint egy 640 px-es látótér; a blokk közepére
igazítva a címe a látótér fölé csúszna, a ragadós fülsor (`.fusion-tabs`, 360 px-en 100 px) pedig `start` igazításnál
eltakarná. A cím középre igazítva mindig látszik, alatta az eredmény eleje.

## Nem-célok

- Az eredmény TARTALMA (MOBIL-EREDMENY-UTJA) és a kihagyott kérdések „Nem válaszoltál” szövege változatlan.
- Nincs új görgetés a „Folytatom a kitöltést” ágon (az már a meglévő kód szerint az első üres kérdéshez görget).
- Nincs CSS-változás, nincs szerver-/API-változás.

## Szélső esetek

- Visszaállított (localStorage / szerver) lezárt kör lapbetöltéskor: nincs görgetés, nincs fókuszlopás.
- Asztali nézet: ha a megerősítés / az eredménycím már teljesen látszik, nincs görgetés.
- `prefers-reduced-motion: reduce`: azonnali (`auto`) görgetés.
- Mentett kvíz sikertelen lezárása (hálózati hiba): eredmény nem jelenik meg → nincs görgetés.
- Minden kérdés megválaszolva: nincs megerősítés, az `onFinish` közvetlenül fut → az eredmény ugyanígy a látótérbe kerül.
- `scrollIntoView` / `matchMedia` hiánya (régi böngésző, jsdom): a segéd nem dob hibát.

## Követelmények (EARS)

- R1: AMIKOR a tanuló megválaszolatlan kérdésekkel a kiértékelés gombra koppint, a rendszer a megerősítő csoportot a
  látótérbe görgeti (`block: "nearest"`), és a fókuszt a „Folytatom a kitöltést” gombra teszi.
- R2: AMIKOR a tanuló lezárja a kört (közvetlenül vagy „Lezárom a kihagyásokkal”), és megjelenik az eredmény, a rendszer
  az eredmény címét a látótér közepére görgeti, és fókuszt ad neki (`tabIndex=-1`).
- R3: HA a felhasználó csökkentett mozgást kér (`prefers-reduced-motion: reduce`), a görgetés `behavior: "auto"`;
  különben `"smooth"`.
- R4: HA a cél már teljesen a látótérben van, a rendszer nem görget (csak fókuszál).
- R5: AMIKOR egy már lezárt kör betöltődik (nem a tanuló lezárása nyomán), a rendszer nem görget és nem mozgatja a fókuszt.
- R6: Mind az öt kiértékelési hely ugyanazt a segédet használja.

## Elfogadás

- Egységteszt (jsdom): a segéd (R3, R4), a `FinishPracticeButton` (R1), a horog (R2, R5), a `HtmlLessonQuiz` és a
  `HtmlLessonTasks` valódi renderelése (R1, R2), a `SavedLessonQuiz` / `LessonExperienceView` bekötése (R6).
- Célzott mobil E2E (`tests/lesson-finish-viewport.spec.ts`, 390×844 és 360×640, `hasTouch`, `page.touchscreen.tap`, a
  `?fusion=1` próbalecke): a két megerősítő gomb és az eredménycím `toBeInViewport({ ratio: 1 })`, a cím fókuszban.
