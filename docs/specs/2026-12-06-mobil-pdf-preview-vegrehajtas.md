# MOBIL-PDF-PREVIEW — végrehajtás

Terv: docs/specs/2026-12-06-mobil-pdf-preview.md

## Lépések

1. RED: `source/tests/preview-redirect.test.ts` (a modul még nincs → bukik) és `source/tests/pdf-preview-redirect.spec.ts`
   (mobil E2E: `/preview/<pdf-id>` sandboxolt iframe-et ad, nincs megjelenítő → bukik).
2. Kód: `source/client/src/lib/preview-redirect.ts` + `source/client/src/pages/Preview.tsx`.
3. Ellenőrzés: célzott unit, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra,
   `git diff --check`, preflight. Az E2E-t a lánc kapuja futtatja (helyi E2E-készlet tilos ebben a körben).

## Jegyzet

- Élő mérés (0 USD, csak olvasás): `D:/tmp/mobil-ut/leletek.md` K5.

## Mérés / ellenőrzés (2026-12-06)

- RED: `node --import tsx --test tests/preview-redirect.test.ts` → ERR_MODULE_NOT_FOUND, fail 1 (a modul még nincs).
- GREEN: ugyanez → 5 pass, 0 fail.
- preflight (`--body-file D:/tmp/mobilpdf-body.tpl`) → ZÖLD (benne `npm run check` és `npm run check:test` PASS).
- eslint a 4 új/változott fájlra → tiszta; `git diff --check` → tiszta.
- E2E (`pdf-preview-redirect.spec.ts`) helyben nem futott (ebben a körben a helyi E2E tilos) — a lánc kapuja futtatja.
