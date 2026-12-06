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

## Mérés / ellenőrzés (2026-12-06)

- RED: `node --import tsx --test tests/touch-target.test.ts` → 0 pass, 4 fail (nincs CSS-szabály, nincs osztály).
- GREEN: ugyanez + `pdf-view-header.test.ts` + `animate-try-kinds.test.ts` → 11 pass, 0 fail.
- A `LikeButton` node-ban nem renderelhető (`queryClient.ts` `import.meta.env`-et olvas) → forrásőr a két állapotra.
- preflight (`--body-file D:/tmp/mobilerintes-body.tpl`) → ZÖLD (benne `npm run check` és `npm run check:test` PASS).
- eslint a 7 új/változott fájlra → tiszta; `git diff --check` → tiszta.
- A meglévő e2e-k boundingBox-állításai (home-views, home-layout, gimi-track-home, preview-navigation, websuli) nem
  korlátozzák a mobil méretet; képernyőkép-összevetéses spec nincs.
- E2E (`mobile-touch-targets.spec.ts`) helyben nem futott (ebben a körben a helyi E2E tilos) — a lánc kapuja futtatja.
