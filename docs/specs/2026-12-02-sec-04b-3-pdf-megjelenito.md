# SEC-04b-3 — a karbantartatlan PDF-megjelenítő cseréje, pdfjs-dist 3.11 → 6.5 (kliens + szerver)

Dátum: 2026-12-02 · Szülő: SEC-04b (BIZTONSAGI-AUDIT, `docs/security/2026-12-02-biztonsagi-audit.md`) · Feladat-DB: SEC-04b-3

## Ok (mért)
- `npm audit --omit=dev`: `pdfjs-dist <=4.1.392` — „PDF.js vulnerable to arbitrary JavaScript execution upon opening a malicious
  PDF” (CVE-2024-4367, GHSA-wgrm-67xf-hhpq), javítás ≥ 4.2.67. A telepített verzió 3.11.174.
- A kliens megjelenítője `@react-pdf-viewer/core` + `default-layout` 3.12 (utolsó kiadás 2023): csak pdfjs-dist 2.x/3.x-szel
  működik, ezért a pdfjs nem frissíthető mellette. Eddigi enyhítés: `isEvalSupported: false` a kliensen.
- A szerver (forrás-kinyerés `server/studio/document-source.ts`, webes dokumentum `server/studio/web-document.ts`,
  oldal-raszterizálás `server/studio/pdf-page-render.ts`) ugyanazt a `pdfjs-dist` csomagot használja (`legacy/build/pdf.js`) —
  közös függőség, ezért a kliens és a szerver EGY PR-ban frissül (a feladat ezt megengedi).

## Tulajdonosi döntés (2026-12-02, űrlap)
„Cseréljük le egy karbantartott megjelenítőre, akkor is, ha a keresés vagy a bélyegképek egy ideig kiesnek.”

## Választás: saját vékony megjelenítő a `pdfjs-dist` 6.x `web/pdf_viewer` komponensére
| Szempont | `react-pdf` (wojtekmaj) | saját, `pdfjs-dist/web/pdf_viewer.mjs` (Mozilla) |
|---|---|---|
| Karbantartottság | aktív (11.1.0, 2026-11) | a pdf.js maga (a Firefox megjelenítője), havi kiadás |
| Kompatibilitás | 11.x **React 19-et kér** (peer); a repó React 18.3 → csak a régebbi 9.x/10.x vonal (régebbi pdfjs-t pinel) | React-független, nincs peer-ütközés |
| pdfjs-verzió | saját, pontosan pinelt `pdfjs-dist` (második példány lehet a szerverével) | egyetlen `pdfjs-dist` a kliensnek és a szervernek |
| Bundle | react-pdf + pdfjs | csak pdfjs (+ a viewer modul); a `@react-pdf-viewer` két csomagja kiesik |
| Worker Vite alatt | `pdfjs.GlobalWorkerOptions.workerSrc` ugyanúgy kell | a meglévő `pdfjsAssetsPlugin` (`/pdfjs/...`, docs/specs/2026-11-29-pdf-worker.md) változatlan elven, `.mjs` workerrel |
| Mobil | oldalanként vászon; görgetés/virtualizálás saját kód | a `PDFViewer` csak a látható oldalakat rajzolja (memória), görgetés natív |

Döntés: saját vékony React-komponens a `PDFViewer` + `EventBus` + `PDFLinkService` köré. Indok: nincs React-19-kényszer, egy
pdfjs-példány (kliens = szerver verzió, a worker és az API egyezik), a megjelenítést a pdf.js karbantartói adják.

## Funkciók
Megmarad: oldalak megjelenítése (szövegréteg-kijelöléssel), folyamatos görgetés, lapozás (előző/következő, oldalszám-mező),
nagyítás (−/+, „oldalszélesség” alapértelmezés — mobilon is olvasható), letöltés (`/api/pdf/:id`, `download`), nyomtatás
(rejtett iframe-ben a PDF, böngésző nyomtatás; ha nem érhető el, új lapon nyílik), teljes képernyő-közeli kitöltés (a lap
fejléce alatti teljes terület), hibaüzenet magyarul, ha a PDF nem tölthető be.

Kiesik (követő tétel **SEC-04b-3c**): szövegkeresés a PDF-ben, bélyegkép-oldalsáv, könyvjelző- és melléklet-oldalsáv,
teljes képernyő gomb, sötét téma-váltó a megjelenítőben.

## Biztonság
- A pdfjs-dist 6.x-ből az `eval`-os betű-útvonal (a CVE nyelője) teljesen kikerült, az `isEvalSupported` opció sem létezik
  többé (mérve: a `build/pdf.worker.mjs`-ben nincs `new Function`). `enableXfa: false` a kliensen és a szerveren; a
  megjelenítő nem kap scripting-managert, és a PDF-be ágyazott JS-t futtató `quickjs` fájlokat nem szolgáljuk ki.
- A worker a saját originről (`/pdfjs/pdf.worker.min.mjs`) jön, nem CDN-ről (e2e P1 ellenőrzi).

## Legacy build a kliensen is (mért eltérés)
Az első e2e-futás 5/5 bukás volt: a pdfjs 6 modern buildje a legújabb JS-beépítetteket használja
(`Map.prototype.getOrInsertComputed` 22×, `Math.sumPrecise`, `Uint8Array.fromBase64`), a Playwright Chromiumja (és a régebbi
iskolai tabletek / telefonok) ezeket nem ismerik → üres megjelenítő. A kliens ezért a `pdfjs-dist/legacy/...` buildet
használja (polyfillekkel), a worker is a `legacy/build/pdf.worker.min.mjs`; utána 5/5 zöld.

## Szerver
- `pdfjs-dist/legacy/build/pdf.js` → `pdfjs-dist/legacy/build/pdf.mjs` (a 4.x óta csak ESM); a dokumentumot a betöltő
  feladat (`task.destroy()`) zárja (a `PDFDocumentProxy.destroy` megszűnt); a betű- és wasm-útvonal `/`-re végződik (a pdfjs 5+
  ezt követeli, Windows-on a `path.sep` hibát adott). Node 24 (`engines`) ≥ a pdfjs 6
  igénye (`>=22.13`). A raszterizálás a meglévő `@napi-rs/canvas`-szal megy.

## Elfogadás
- [ ] `@react-pdf-viewer/*` nincs a `package.json`-ban és a lockban; `pdfjs-dist` ≥ 4.2 (6.5.438), egyetlen példány.
- [ ] `npm audit --omit=dev` nem listázza a `pdfjs-dist`-et.
- [ ] `tests/pdfjs-assets.test.ts`, `tests/document-source.test.ts`, `tests/pdf-page-render.test.ts` (+ új `tests/sec-04b-3-pdf-viewer.test.ts`) zöld.
- [ ] e2e: `tests/pdf-viewer.spec.ts` — a PDF oldala megjelenik, lapozás, nagyítás, letöltési link, mobil nézet.
- [ ] Teljes `npm test` zöld (főverziós frissítés).
