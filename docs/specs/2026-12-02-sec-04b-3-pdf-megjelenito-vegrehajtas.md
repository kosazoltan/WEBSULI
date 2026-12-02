# SEC-04b-3 végrehajtás

Terv: docs/specs/2026-12-02-sec-04b-3-pdf-megjelenito.md

1. RED: `tests/sec-04b-3-pdf-viewer.test.ts` (nincs `@react-pdf-viewer`, `pdfjs-dist` ≥ 4.2, a szerver a `.mjs` legacy buildet
   tölti, a megjelenítő `isEvalSupported: false`) + `tests/pdf-viewer.spec.ts` e2e.
2. Kód: `package.json` / lock (pdfjs-dist ^6.5.438, `@react-pdf-viewer/*` törölve), `client/src/components/ReactPdfViewer.tsx`
   újraírva a `pdfjs-dist/web/pdf_viewer.mjs` köré, `server/lib/pdfjs-assets.ts` (`pdf.worker.min.mjs`), szerveroldali importok
   (`document-source.ts`, `web-document.ts`, `pdf-page-render.ts`), `vite.config.ts` manualChunks.
3. Ellenőrzés: saját `npm ci` (junction törölve), célzott tesztek, tsc, check:test, eslint, teljes `npm test` (nehez.sh),
   e2e (nehez.sh), `npm audit --omit=dev`, preflight, lánc a központi LÁNC-SORBA.
4. Követő tétel: SEC-04b-3c (keresés, bélyegképek, könyvjelzők visszahozása).
