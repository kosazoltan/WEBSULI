# PDF-néző: a pdf.js worker és a standard fontok a buildbe (PDF-WORKER, FELADAT#268)

## Mért hiba (2026-11-29, élő)

- `https://websuli.vip/materials/pdf/<id>`: a PDF-néző nem tölt be; oldalhiba: `Unexpected token '<'`.
- `GET /pdfjs/pdf.worker.min.js` → `text/html` (a Vercel SPA-visszaesése az `index.html`-t adja).
- Ok: a `client/src/components/ReactPdfViewer.tsx` a `/pdfjs/pdf.worker.min.js` workert és a `/pdfjs/standard_fonts/`
  fontokat kéri, de ilyen fájl nincs a buildben: a `client/public`-ban nincs `pdfjs` mappa, a `server/index.ts`
  `express.static("public/pdfjs")` kezelője pedig nem létező mappára mutat (halott kód). A frontendet a Vercel a statikus
  `dist/public`-ból szolgálja ki, ezért a fájloknak a Vite build kimenetébe kell kerülniük.

## Döntés

- Új függőség NINCS: a telepített `pdfjs-dist` (3.11.174 — ugyanaz a verzió, amit a `pdf-vendor` chunk becsomagol, így a
  worker és az API verziója egyezik) fájljait egy kis Vite-bővítmény (`server/lib/pdfjs-assets.ts`) adja:
  - build: `pdfjs/pdf.worker.min.js` és `pdfjs/standard_fonts/*` asset a `dist/public`-ba (`emitFile`);
  - fejlesztés: ugyanezek az URL-ek a Vite middleware-ből (`configureServer`), helyes `Content-Type`-pal.
- A `ReactPdfViewer` URL-jei változatlanok (`/pdfjs/pdf.worker.min.js`, `/pdfjs/standard_fonts/`); a modul ugyanezeket
  exportálja konstansként, a teszt a kettő egyezését őrzi.
- A `server/index.ts` halott `express.static("public/pdfjs")` kezelője törlődik: élesben (Render, `dist/public` megléte esetén)
  a `serveStatic` `express.static(dist/public)`-ja szolgálja ki a buildbe került fájlokat, fejlesztésben a Vite-bővítmény.

## Elfogadás

- P1: a fájllista tartalmazza a `pdfjs/pdf.worker.min.js`-t (JS, nem `<`-rel kezdődik) és minden standard fontot.
- P2: a bővítmény builden mindet kibocsátja (`emitFile` asset), fejlesztésben kiszolgálja (`.js` → JavaScript MIME).
- P3: a `vite.config.ts` bekötötte; a `ReactPdfViewer` URL-jei a modul konstansaival egyeznek; a halott kezelő eltűnt.
- P4: `npm run build:client` után `dist/public/pdfjs/pdf.worker.min.js` létezik és JS.
- P5 (élő): a `/materials/pdf/8eca0ab6-571b-4562-a84d-3fc05dceb1e2` oldalon a worker JavaScriptként jön, nincs oldalhiba.
