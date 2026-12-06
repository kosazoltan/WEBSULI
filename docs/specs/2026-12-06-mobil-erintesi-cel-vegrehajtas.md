# MOBIL-ERINTESI-CEL — végrehajtás

Terv: docs/specs/2026-12-06-mobil-erintesi-cel.md

## Lépések

1. RED: `source/tests/touch-target.test.ts` (a CSS-szabály és az osztály még nincs → bukik) és
   `source/tests/mobile-touch-targets.spec.ts` (mobil E2E: a chipek 33×24, a megosztás-gomb név nélküli → bukik).
2. Kód: `index.css` `.touch-target` (mobil média-lekérdezés) + a vezérlők osztálya, megosztás-gomb `aria-label`.
3. Ellenőrzés: célzott unit, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra,
   `git diff --check`, preflight. Az E2E-t a lánc kapuja futtatja.

## Jegyzet

- Élő mérés (0 USD, csak olvasás): `D:/tmp/mobil-ut/leletek.md` K2, `D:/tmp/mobil-ut/2026-12-06/g*-360.json`.
