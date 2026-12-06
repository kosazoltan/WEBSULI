# WORD-GRID-E2E-LASSU — végrehajtás

Terv: docs/specs/2026-12-06-word-grid-e2e-lassu.md

## Lépések
1. Mérés (kész): e2e-heavy-par riport (`.gate/e2e-reports/e2e-report-1.json`) — a 360 px-es teszt 40,6 s / 46,4 s, a vele
   egy időben induló testvértesztek 1,9 s / 1,3 s; mikromérés a Playwright-futtatóban: 21 392 `expect` = 8 078 ms
   (trace-szel 9 041 ms), gyűjtéssel 3–4 ms. Lépésidők: a 12-04-i FLAKE-WORD-GRID-616 műszerezett másolata (terv).
2. RED commit: `source/tests/cell-layout.test.ts` — a még nem létező `tests/support/cell-layout.ts` segédre (modulhiány).
3. Javítás commit: `tests/support/cell-layout.ts` + a spec kindenként 1–1 `expect`-tel.
4. Ellenőrzés: egyfájlos unit-teszt, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra,
   `git diff --check`, preflight.
5. E2E-t az alügynök nem futtat (fő session): `npx playwright test tests/lesson-word-grid.spec.ts --repeat-each=5 --retries=0`.

## Eltérés az előzménytől (FLAKE-WORD-GRID-616)
A 12-04-i ág ugyanezt a gyökérokot mérte, a javítást a specben inline írta meg, RED nélkül. Itt a gyűjtő logika külön
segédbe kerül, és unit-teszt igazolja, hogy a lista-alapú ellenőrzés ugyanazokat a hibákat fogja meg (0,5 px határ) — így
a gyorsítás bizonyíthatóan nem gyengíti az állítást. A `wg616` lánc a `lanc-sor.lst`-ben duplikátum: a fő session vegye ki.

## Eredmények
(a javítás után kitöltve)
