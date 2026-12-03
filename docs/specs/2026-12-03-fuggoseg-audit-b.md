# FUGGOSEG-AUDIT-FRISSITES — npm-audit high/critical tételek felszámolása (B szelet: nem főverziós frissítések)

Feladat: FUGGOSEG-AUDIT-FRISSITES (szülő: GH-SPEC-AUDIT); kapcsolódó: SEC-04b-3 (#813), SEC-04b-4 (#797), SEC-04b-5.
Tulajdonosi döntés (2026-12-02/03, űrlap): „Igen” — induljon a függőség-frissítés; a #846 `scripts/qa/audit-exceptions.json`
kivételei (2026-12-31-ig) törölhetők legyenek.

## Mérés (2026-12-03, `origin/main` 4467afbb, `source/package-lock.json`, `npm audit --package-lock-only`)

- Teljes fa: 42 high/critical csomag (40 high + 2 critical), ebből 16 a `@react-pdf-viewer/*` család.
- `--omit=dev` (a #846 G2.6 audit-kapuja ezt nézi): 37 high/critical csomag — a #846 kivétellistája 18 nevet sorol (a
  `@react-pdf-viewer/*` és a `zod-validation-error` a #813 / #797 utáni lockra számolva hiányzik onnan).
- Egyetlen lock van (`source/package-lock.json`); a gyökér `package.json` nem telepít semmit.

### Audit-tábla (a 16 `@react-pdf-viewer/*` alcsomagból csak a két közvetlen látszik; mind a pdfjs-dist-en át érintett)

| Csomag | Advisory | Súlyosság | Javító verzió | Közvetlen/tranzitív | Főverzió-váltás | Szelet |
|---|---|---|---|---|---|---|
| @mapbox/node-pre-gyp | via tar | high | — (az A-ban eltűnik: canvas/pdfjs 3 lánc) | tranzitív (prod) | nem | A (#813) |
| @react-pdf-viewer/core | via pdfjs-dist | high | nincs (gazdátlan) → csere | közvetlen (prod) | csere | A (#813) |
| @react-pdf-viewer/default-layout | via @react-pdf-viewer/attachment, @react-pdf-viewer/bookmark, @react-pdf-viewer/core | high | nincs (gazdátlan) → csere | közvetlen (prod) | csere | A (#813) |
| body-parser | GHSA-27r3-jxmh-p828, GHSA-v422-hmwv-36x6 | high | 1.20.9 | tranzitív (prod) | nem | B |
| brace-expansion | GHSA-3jxr-9vmj-r5cp, GHSA-6j4f-fj2g-mc7p, GHSA-f886-m6hf-6m8v +4 | high | 1.1.22, 2.1.8, 5.1.2 | tranzitív (prod) | nem | B |
| browserslist | GHSA-73wf-gq98-2v4g, GHSA-c83g-rgw3-j3cx | high | 4.29.6 | tranzitív (dev) | nem | B |
| compression | GHSA-vc2v-76pw-4v95 | high | 1.8.2 | közvetlen (prod) | nem | B |
| cross-spawn | GHSA-ghv9-86vm-4v8m | critical | 7.1.2 | tranzitív (prod) | nem | B |
| engine.io | GHSA-v775-f652-7rv6 | high | 6.6.13 | tranzitív (prod) | nem | B |
| flatted | GHSA-rf6f-7fwh-wjgh | high | 3.5.1 | tranzitív (dev) | nem | B |
| follow-redirects | GHSA-8r9p-f939-6h3c, GHSA-mrwp-f3q8-3g9p, GHSA-q3jh-wrc6-jgq8 | high | 1.16.3 | tranzitív (prod) | nem | B |
| lodash | GHSA-f23m-r3pf-42rh, GHSA-r5fr-rjxr-66jc | high | 4.18.1 | tranzitív (prod) | nem | B |
| minimatch | GHSA-23c5-xmqv-rm74, GHSA-3ppc-4f35-3m26, GHSA-7r86-cg39-jmmj +2 | high | 3.1.5, 5.1.9, 9.0.9, 11.0.10 (az `npm audit` archiver@8-at javasolt, mérve nem kell) | tranzitív (prod) | nem | B |
| nanoid | GHSA-28wg-ghj8-5hjv, GHSA-2v37-7h3g-55p8, GHSA-mwcw-c2x4-8c55 +1 | high | hunspell-asm@0.0.8 | tranzitív (prod) | IGEN | C4 / SEC-04b-5 |
| path-to-regexp | GHSA-37ch-88jc-xwx2 | high | 0.1.13 | tranzitív (prod) | nem | B |
| pdfjs-dist | GHSA-wgrm-67xf-hhpq | high | 6.5.438 (a megjelenítő cseréjével) | közvetlen (prod) | IGEN | A (#813) |
| picomatch | GHSA-3v7f-55p6-f55p, GHSA-c2c7-rcm5-vvqj | high | 2.3.2, 4.0.4, 4.0.7 | tranzitív (dev) | nem | B |
| proxy-addr | GHSA-jqcg-44mw-7w3h | critical | 2.0.8 | tranzitív (prod) | nem | B |
| rollup | GHSA-mw96-cpmx-2vgc | high | 4.69.3 | tranzitív (dev) | nem | B |
| socket.io-adapter | via ws | high | 2.5.9 | tranzitív (prod) | nem | B |
| source-map-js | GHSA-68fv-2mgg-jv7q | high | 1.3.0 | tranzitív (prod) | nem | B |
| tar | GHSA-25mm-r35j-6hgm, GHSA-3wwj-8j6r-q339, GHSA-4pf9-5fpx-xmr6 +17 | high | 8.0.2 (főverzió) — az A-ban eltűnik (csak a pdfjs 3 opcionális canvas → node-pre-gyp láncán jön) | tranzitív (prod) | IGEN / eltűnik | A (#813) |
| vite | GHSA-4w7w-66w2-5vf9, GHSA-587h-7wmj-h5pm, GHSA-698v-4r3x-3vcv +5 | high | vite@8.4.1 | közvetlen (dev) | IGEN | C3 (vite 8, dev) |
| ws | GHSA-37g9-w4hg-h9qr | high | 8.23.1 | tranzitív (prod) | nem | B |
| zod | GHSA-mrhx-c7xc-m3w5 | high | zod@4.6.7 | közvetlen (prod) | IGEN | C1 (#797) |
| zod-validation-error | via zod | high | zod-validation-error@5.0.0 | közvetlen (prod) | IGEN | C1 (#797) |


## Szeletelés (kockázat szerint, feladatonként 1 PR)

| Szelet | PR | Tartalom | Megszüntetett high/critical (teljes fa) |
|---|---|---|---|
| A | #813 (SEC-04b-3, nyitva) | `@react-pdf-viewer` → saját vékony pdf.js-megjelenítő, pdfjs-dist 3.11 → 6.5.438 | 22 (16 react-pdf-viewer + pdfjs-dist + node-pre-gyp + tar + …) |
| B | ez a PR | `npm audit fix` a lockon, `package.json` változás nélkül (minden emelés a deklarált tartományon belül) | 18 csomag saját advisoryja; a teljes számláló 42 → 6 (az npm a frissített lockon a `@react-pdf-viewer/*` származtatott tételeit nem listázza külön — a valódi pdfjs-dist lelet marad, azt az A szünteti meg) |
| C1 | #797 (SEC-04b-4, nyitva, ütközik a mainnel) | zod 3 → 4.6.7 (+ zod-validation-error 5, drizzle-zod, @hookform/resolvers) | zod, zod-validation-error |
| C3 | tervezve | vite 6 → 8 (csak dev; a `--omit=dev` kapu nem látja) | vite (+ esbuild) |
| C4 | tervezve (SEC-04b-5) | nanoid 2 a hunspell-asm 4.0.2 alatt — az audit „javítása” visszalépés (0.0.8) | nanoid |

Mérés módja: `npm audit --json --package-lock-only` a szelet-ág `source/` lockján (a PR-leírásban számokkal).
Az archiver főverzió-váltás NEM kell: a minimatch összes példánya a tartományon belül javul (3.1.5 / 5.1.9 / 9.0.9 / 11.0.10).

## B szelet terve

1. `cd source && npm audit fix` (a repó `.npmrc` `legacy-peer-deps=true` kell — nélküle ERESOLVE az eslint-plugin-react-hooks
   peer-tartománya miatt). Csak a lock változik; a `package.json` érintetlen, override nem kell.
2. Lock-padló teszt (`tests/fuggoseg-audit-b-lock.test.ts`): a 17 tranzitív/közvetlen csomag MINDEN lockbeli példánya a
   javított verzió felett (az advisory-tartományokból); RED a main lockján, GREEN a frissítés után.
3. Kapuk: `npm ci` saját munkafában, teljes `npm test`, `tsc` (`-p .` és `check:test`), `npm run lint`, `npm run build`,
   preflight, és a szerverfüggő felületek helyi E2E-je (express / body-parser / compression / socket.io: bejelentkezés,
   lecke, párbaj-socket).
4. A #846 audit-kivételei: a #846 még nincs a mainen → a B PR nem törölheti őket; a PR-leírás jelzi a függést. A #846
   beolvadása után (vagy ha a B olvad be előbb, a #846-ban) a B által megszüntetett 13 prod-kivétel törlendő.

## Elfogadás

- `npm audit --package-lock-only` a B-ágon: high/critical ≤ 6 (teljes) és ≤ 5 (`--omit=dev`), mind A/C szelethez rendelve.
- Teljes unit, tsc, lint, build, check:test, preflight zöld; érintett E2E zöld (helyben, `nehez.sh` alatt).
