# Terv: TGM S6c-2c — a folyamat és az idővonal új megjelenése csak jelölt leckén; a kisfilm nem vágja le (P-030)

Szülőterv: `docs/specs/2026-11-20-tgm-valtozatossag-abrak.md` 14. szakasz („S6c-2”, döntés 2, V22, L1, L5); bontás:
`docs/specs/2026-11-29-tgm-s6c2a-sav-abrak.md` („S6c-2c”). Előző szeletek: S6c-2a (#701, a négy fajta megjelenítője),
S6c-2b (#708, a négy fajta a promptban). Követelmény: P-030 „A leckék ne legyenek monotonok”. Feladat: P-030-S6C2C.

## Mért tény (2026-12-01, főág 2e5ca358)

- `client/src/lesson-runtime/blocks/animate-blocks.tsx`: a `process` (`ProcessAnim`) és a `timeline` (`TimelineAnim`) egyszerű
  dobozsor / pontsor; a `timeline` kódba írt színnel (`bg-emerald-500`). Mindkettő a jelöletlen és a jelölt (változatossági
  jelölővel mentett, `lesson.variety`) leckén ugyanaz. A két fajta a kiadott ábrák többsége.
- A jelölt lecke ismérve a lejátszóban: `FeedbackVarietyContext` (`LessonRuntime.tsx` 527: `lesson.variety` → érték, különben `null`).
- A fejezet-kisfilm (`clips/clip2-overlays.tsx`, `lessonVisual`) ugyanazt az `ANIMATE_REGISTRY`-t rajzolja egy 16:9-es panelbe:
  `.clip2-visual { max-height: calc(44 * var(--u)); overflow: hidden; }` — egy magasabb (függőleges) idővonal itt levágódna (L5).
- A régi `feat/tgm-s6c-abrafajta` (higienia-backup) ág `ProcessVisual` / `TimelineVisual` megjelenítője nem olvadt be; ez az alap.

## Cél

1. `blocks/variety-visuals.tsx`: `ProcessVisual` (számozott, sávszínű lépéskörök nyíllal; szűk helyen egymás alatt, széles
   tárolóban ≤ 5 lépésnél egy sorban) és `TimelineVisual` (függőleges idősín, „évszám: esemény” alaknál kiemelt időpont).
   Szín KIZÁRÓLAG CSS-osztályból (`.vv-*`, `sv-tone-a|b|c`, a sáv tokenjei). Minden lépés / esemény megjelenik (nincs vágás).
2. `animate-blocks.tsx`: a `process` / `timeline` megjelenítő a `FeedbackVarietyContext` alapján választ — jelölt leckén az új,
   jelöletlen leckén a régi megjelenítő bájtra azonos DOM-mal (V22, L1).
3. L5: a kisfilm `lessonVisual` panelje a jelölt leckén is a régi, tömör (vízszintes) megjelenítőt kapja (a környezet `null`-ra
   állítva a panelben) — a függőleges idővonal nem kerül a fix magasságú panelbe.
4. Mérőlecke: `/__lesson-runtime-probe?flow=1|max` (szokásos: 4 lépés + 4 esemény; szélső: 5 és 8 hosszú lépés, 12 esemény),
   `&variety=1`-gyel jelölt. Böngészős mérés `tests/variety-flow.spec.ts` 360×640, 390×844, 844×390, 1280×800 nézetben.

## Nem cél

- Prompt, séma, kapu, az SK2 `enforce`; a négy S6c-2a fajta; a kisfilm saját (`steps` / `timeline`) overlay-fajtái.

## Edge case-ek

- 2-nél kevesebb lépés / esemény → nincs ábra (mint a régi). Nem szöveg elem kimarad (tűrő olvasás).
- „1848: …” — a kettőspont előtti ≤ 24 karakteres rész időpont; enélkül az egész esemény szöveg.
- Jelölt lecke + kisfilm: régi DOM a panelben; jelöletlen lecke + kisfilm: változatlan.

## Elfogadás (EARS)

- **V22** — WHEN a lecke jelölt, THE `process` / `timeline` SHALL az új megjelenítővel (`data-style="v2"`) rajzolódni; WHEN
  jelöletlen, SHALL a főág DOM-jával bájtra azonosan.
- **L1** — WHEN a lecke jelöletlen, THE hat fajta (a négy S6c-2a fajta a régi tűrő olvasással, a `process` / `timeline` a régi DOM-mal)
  SHALL NOT a jelölt lecke megjelenítőjét kapni (`process` / `timeline`: egységteszt).
- **L5** — WHEN a jelölt lecke fejezet-kisfilmje lecke-ábrát mutat, THE `process` / `timeline` SHALL a régi, tömör megjelenítővel
  rajzolódni (nincs `data-style="v2"` a panelben).
- **V21c** — THE `?flow=1|max&variety=1` mérőleckén a négy nézetben SHALL NOT oldalszintű vízszintes görgetés, blokkból kilógó ábra,
  levágott szöveg vagy egymást fedő lépés / esemény lenni; a színek a sáv tokenjeiből (forrás- és CSS-vizsgálat).
