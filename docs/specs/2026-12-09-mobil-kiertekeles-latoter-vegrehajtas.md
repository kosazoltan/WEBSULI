# MOBIL-KIERTEKELES-LATOTER — végrehajtási jegyzet

Terv: docs/specs/2026-12-09-mobil-kiertekeles-latoter.md

Ág: `fix/mobil-kiertekeles-latoter`, munkafa: `.claude/worktrees/kiertekeles` (origin/main 70814248-ről).

## Lépések

1. Spec + ez a jegyzet (docs-commit).
2. RED: `tests/reveal-in-viewport.test.ts` (jsdom: segéd, `FinishPracticeButton`, horog, `HtmlLessonQuiz`, `HtmlLessonTasks`,
   bekötés) + `tests/lesson-finish-viewport.spec.ts` (mobil E2E, `touchscreen.tap`) — mért bukással.
3. GREEN: `client/src/lesson-runtime/revealInViewport.ts` + az öt hely bekötése.
4. Hibabeültetés a GREEN commit után, tiszta fán (visszaállítva).
5. Ellenőrzés: célzott unit, célzott mobil E2E (`NEHEZ_KIZAR=1 … nehez.sh npm.cmd run test:e2e -- …`), `npm run check`,
   `npm run check:test`, eslint a változott fájlokra, preflight.

## Napló

- 84e7a5e4 docs: spec + jegyzet.
- 0d17a797 RED: `node --import tsx --test tests/reveal-in-viewport.test.ts` → 1 pass, 8 fail (`ERR_MODULE_NOT_FOUND`
  revealInViewport; „confirm group scrolled into view (scrolled: nothing)”; a bekötés-regex nem talál). A restored-kör őr
  javítás előtt is zöld (szándékosan: R5 a javítás regresszió-őre).
- 9b195c16 GREEN: ugyanaz → 9 pass, 0 fail; a 6 érintett unit-fájl (hibavadaszat-a, hu-number, lesson-streak, practice-sampling,
  result-report-complete, reveal-in-viewport) → 42 pass, 0 fail.
- Hibabeültetés a GREEN után, tiszta fán (mind visszaállítva, `git status` tiszta): M1 megerősítés-görgetés ki → 3 fail;
  M2 kérés nélküli reveal → 2 fail; M3 reduced-motion figyelmen kívül → 1 fail; M4 láthatóság-ellenőrzés ki → 1 fail;
  M5 fókusz `preventScroll` nélkül → 1 fail; M6 Feladatok `request()` nélkül → 1 fail; M7 eredmény `nearest` → 3 fail.
- `nehez.sh npm run check` → 0; `nehez.sh npm run check:test` → 0; eslint a 8 változott fájlra → tiszta.
- Mobil E2E (`tests/lesson-finish-viewport.spec.ts`, 4 teszt; `NEHEZ_KIZAR=1 env -u DATABASE_URL -u PLAYWRIGHT_BROWSERS_PATH
  bash nehez.sh npm.cmd run test:e2e -- tests/lesson-finish-viewport.spec.ts --project=chromium --retries=0`):
  - 1. RED-futás a 0d17a797-en (külön munkafa `kiertekeles-red`): 4 fail — 1 a várt okból (megerősítő gomb ratio 0), 3 egy
    lépéssel korábban: a kiértékelő gomb `block: "end"` után szubpixelesen levágva (ratio 0.99). Javítás: 60043a49 (+24 px).
  - 2. RED-futás 0d17a797 + 60043a49 spec: 4 fail, mind a megerősítő gomb `toBeInViewport`-ján („viewport ratio 0”) — a mért hiba.
  - GREEN 60043a49-en: 4 passed (21.6 s). A `source/` fa a végső HEAD-en azonos (`git diff 60043a49 HEAD -- source` üres).
