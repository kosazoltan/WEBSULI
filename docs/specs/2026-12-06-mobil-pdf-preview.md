# MOBIL-PDF-PREVIEW — a `/preview/<pdf-azonosító>` közvetlen link ne legyen üres oldal

Szülő: MOBIL-TANULOUT-ELO (élő mobil végigjárás, lelet K5). Feladat-DB: `MOBIL-PDF-PREVIEW`.

## Probléma (mért, élő websuli.vip, 2026-12-06, 390×844, vendég)

`https://websuli.vip/preview/8eca0ab6-571b-4562-a84d-3fc05dceb1e2` (8. o. Szabó Magda: Abigél, PDF) → fehér oldal, konzol:
„Failed to load '…/api/pdf/8eca…' as a plugin, because the frame into which the plugin is loading is sandboxed.”
(`D:/tmp/mobil-ut/2026-12-06/pdf-8o-390.png`). A főoldali kártya ugyanerre az anyagra helyesen `/materials/pdf/<id>`-re visz,
ott a PDF.js-alapú megjelenítő (SEC-04b-3, `ReactPdfViewer`) működik (`pdf-8o-materials-390.png`). A zsákutca csak a
megosztott / régi `/preview/<id>` linken van — a telefonos böngésző a sandboxolt iframe-ben nem tölti be a PDF-plugint.

Ok: `source/client/src/pages/Preview.tsx` minden nem lecke anyagot (HTML és PDF) ugyanabba a sandboxolt iframe-be tölt
(`renderUrl`), a PDF-et is. A `Home.tsx` és a Preview saját előző/következő navigációja (`openFile`) már PDF-nél a
`/materials/pdf/:id` útra visz — csak a közvetlen megnyitás nem.

## Cél

- HA a `/preview/<id>` anyag típusa PDF (az anyag-metaadatból vagy a főoldali listából ismert), AKKOR az oldal azonnal
  `/materials/pdf/<id>`-re vált (előzmény-cserével, hogy a böngésző-vissza ne hozza vissza az üres oldalt), és ott a
  működő PDF-megjelenítő látszik.
- Közben nem jelenik meg a sandboxolt PDF-iframe (nincs üres, fehér keret).

## Nem cél

- HTML- és lecke-anyag megjelenítése (változatlan: HTML iframe, lecke `LessonView`).
- A PDF-megjelenítő (SEC-04b-3) módosítása.
- Szerveroldali átirányítás (a kliens-útvonal elég; a megosztott link ugyanaz marad).

## Viselkedés (EARS)

1. AMIKOR a `/preview/<id>` megnyílik ÉS az anyag `contentType === "pdf"` (metaadat vagy lista), AKKOR a kliens
   `setLocation("/materials/pdf/<id>", { replace: true })`-val átvált.
2. AMÍG a típus PDF, a Preview nem rendereli a PDF-et iframe-ben (töltőképernyő látszik az átváltásig).
3. HA az anyag nem PDF, AKKOR minden a mai módon működik.

## Megoldás

- Új tiszta függvény `source/client/src/lib/preview-redirect.ts`: `pdfPreviewRedirect(id, materialType, listedType)` →
  `"/materials/pdf/<id>"` vagy `null` (az azonosító URL-kódolva).
- `Preview.tsx`: effekt az átváltásra (`replace: true`), és PDF-nél töltő az iframe helyett.

## Elfogadás

- Unit: `source/tests/preview-redirect.test.ts` (PDF metaadat / PDF lista / HTML / lecke / hiányzó id / kódolás).
- E2E (mobil 390×844): `source/tests/pdf-preview-redirect.spec.ts` — `/preview/<pdf-id>` megnyitása után az URL
  `/materials/pdf/<pdf-id>`, a PDF-megjelenítő látszik a szöveggel, és nincs `iframe-preview`.
