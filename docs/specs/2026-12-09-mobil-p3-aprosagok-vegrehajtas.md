# MOBIL-P3-APROSAGOK — végrehajtás

Terv: docs/specs/2026-12-09-mobil-p3-aprosagok.md

## Lépések

1. RED: `source/tests/mobil-p3-aprosagok.test.ts` (R1: a két UI-szöveg); `source/tests/mobile-p3-aprosagok.spec.ts`
   (R2: kereső számított betűmérete 390×844 és 360×640); `source/tests/lesson-fusion.spec.ts` review #360 teszt átírva
   (R3/R4: egysoros, ≤56 px fülsor, ≥44 px fülek, minden fül elérhető, kiválasztott fül a sávban látható) — a régi teszt
   a kétsoros rácsot írta elő, ez dokumentált UI-változás.
2. Kód: `LessonExperienceView.tsx`, `HtmlLessonTasks.tsx` (szöveg + fülsáv görgetése fülváltáskor), `index.css`
   (`.home-toolbar-search input` <640 px: 16 px), `lesson-experience.css` és `lesson-design.css` (`[data-tabs="6"]` ≤480 px), a böngészős
   döntőbíró-teszt (`lesson-arbiter.browser.ts`) elvárt szövege.
3. Ellenőrzés: egyfájlos unit teszt, célzott mobil E2E (`NEHEZ_KIZAR=1` nehez.sh), `npm run check`, `npm run check:test`,
   eslint a változott fájlokra, hibabeültetés, preflight, lánc-szkript (sorba a fő session teszi).

## Eltérés a tervtől

- A kereső betűmérete először `text-base sm:text-xs` volt a `UserFileList.tsx`-ben; a `git merge-tree` a nyitott
  `fix/mobil-erintesi-cel` ággal ütközést mutatott (ugyanaz a className-sor), ezért a szabály az `index.css`-be került.
- A fülsáv-segéd (`revealTab`) a `LessonExperienceView.tsx` végére került: a `Result` elé téve a
  `fix/mobil-kiertekeles-latoter` ággal ütközött.

- Az első GREEN E2E-n (2792a8de) 390 és 320 px-en a `scrollIntoViewIfNeeded` után egy-egy fül félig kilógott: a
  `scroll-snap-type: x proximity` a programozott görgetést is fülkezdetre igazította → a snap kikerült. Ugyanott az asztali
  kereső 14 px (a közös Input `md:text-sm`-je), nem 12: az asztali teszt a változatlanságot `< 16 px`-ként ellenőrzi.

## Tartalmi lelet (N4) — nem ebben a PR-ban

Élő DB (csak olvasás, 2026-12-09): az egyetlen találat (`json::text ~ 'rendhagy. ig.k p.rja'`, `html_files` és
`improved_html_files` 0 találat) a lecke `c97b1d45-6236-4a41-8540-9e4721ff92f9` (v2, közzétett), tananyag
`a26c14c0-e9e8-42a9-9cc5-c9e2294e9169`, mező `sections[5].blocks[2].caption`:
„A három rendhagyó igék párja: build → built, come → came, eat → ate; …” → „A három rendhagyó ige párja: …”.
