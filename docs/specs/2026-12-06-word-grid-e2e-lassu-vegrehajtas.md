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
- Commitok: docs 12726981 → RED 5c0652d9 (`ERR_MODULE_NOT_FOUND tests/support/cell-layout`, rc=1) → javítás 05227a7b →
  mutáció-túlélő lezárása 3f9065f4.
- `node --import tsx --test tests/cell-layout.test.ts` → 5/5 pass.
- Mutáció (tiszta fán, a javítás commitja után, 8 csere a segédben: tűrés, `>=`/`>`, `&&`/`||`, `j = i + 2`, ciklushatár,
  jobb határ): első körben 7/8 KILLED, a függőleges 0,5 px-es határ túlélt → teszt pótolva (3f9065f4) → 8/8 KILLED.
- Mikromérés a Playwright-futtatóban (böngésző nélkül, valós cellaszámok 196 + 60): régi 21 392 `expect` 8 078–8 447 ms
  (trace-szel 9 041 / 8 447 ms), új 4 `expect` 2–4 ms.
- `npm run check` → 0, `npm run check:test` → 0 (nehez.sh), eslint a 3 fájlra → 0, `git diff --check` → tiszta.
- E2E NEM futott (alügynök-szabály); a fő session parancsa:
  `cd source && env -u DATABASE_URL -u PLAYWRIGHT_BROWSERS_PATH bash D:/repo/Hermes-agent/scripts/websuli-lanc/nehez.sh npm.cmd run test:e2e -- lesson-word-grid --repeat-each=5 --retries=0`
  — várt: 15/15 zöld, a 360 px-es teszt ~1–2 s/futás (a régi 10–12 s helyett), a teljes futás < 1 perc + webServer-indulás.
