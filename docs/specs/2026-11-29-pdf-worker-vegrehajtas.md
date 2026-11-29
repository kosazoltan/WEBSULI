# PDF-WORKER — végrehajtás

Terv: docs/specs/2026-11-29-pdf-worker.md

## Lépések

1. RED: `tests/pdfjs-assets.test.ts` (P1–P3) — a modul még nem létezik.
2. `server/lib/pdfjs-assets.ts`: `pdfjsAssetList(pdfjsDistDir)`, `pdfjsAssetsPlugin(pdfjsDistDir)` (build: `emitFile`,
   fejlesztés: middleware), URL-konstansok.
3. `vite.config.ts`: a bővítmény bekötése (`node_modules/pdfjs-dist`).
4. `server/index.ts`: a halott `express.static("public/pdfjs")` kezelő törlése.
5. Ellenőrzés: `npm run build:client` → `dist/public/pdfjs/pdf.worker.min.js`; `tsc`; élő Playwright-mérés beolvadás után.

## Eltérés a tervtől

- Nincs.
