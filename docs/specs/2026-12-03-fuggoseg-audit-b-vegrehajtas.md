# FUGGOSEG-AUDIT-FRISSITES B — végrehajtási jegyzet

Terv: docs/specs/2026-12-03-fuggoseg-audit-b.md

## Lépések
1. docs (ez + terv, audit-tábla).
2. RED: `tests/fuggoseg-audit-b-lock.test.ts` — a main lockján bukik (body-parser 1.20.4, compression 1.8.1, …).
3. `npm audit fix` (csak `package-lock.json`): 106 verzió-változás, 16 új, 5 törölt bejegyzés; a lock szerinti „főverzió”
   (file-entry-cache 8→11, flat-cache 4→6, keyv 4→5 az eslint 10.16 alatt, gyökér minimatch 10→11) mind a szülő deklarált
   tartományán belül, dev-only.
4. Kapuk helyben (eredmények a PR-leírásban).

## Eltérés a tervtől
- Override nem kellett: minden B-tétel a deklarált tartományon belül javul.
- A tar / node-pre-gyp a B-ben NEM javul (tar 8 főverzió kellene); a #813 a teljes canvas-láncot eltávolítja.

## #846 beolvadása után (2026-12-03)
- main (207fd687, #846) beolvasztva; a `scripts/qa/audit-exceptions.json`-ból a B által megszüntetett 13 prod-kivétel törölve
  (body-parser, brace-expansion, compression, cross-spawn, engine.io, follow-redirects, lodash, minimatch, path-to-regexp,
  proxy-addr, socket.io-adapter, source-map-js, ws). Marad 5: @mapbox/node-pre-gyp, tar, pdfjs-dist (A #813), zod (C1 #797),
  nanoid (C4 / SEC-04b-5). `node scripts/qa/audit-gate.mjs` → 5 tétel, 5 kivétel alatt, 0 blokkoló.

## #813 beolvadása után + útmutató szerinti kiegészítés (2026-12-03, FUGGOSEG-BIZTONSAG)
Forrás: tulajdonosi utasítás 2026-12-03 + `docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md` (0.4: kivétellistán csak javított
verzió nélküli tétel maradhat).
- main (b415ba47, #813) beolvasztva; ütközés: `audit-exceptions.json` (a #813 a pdfjs-dist / node-pre-gyp / tar kivételt
  már törölte) és a lock (a mainé + újra `npm audit fix --package-lock-only`). Marad 2 kivétel: nanoid, zod.
- Mérés előtte (main b415ba47, `trivy fs --skip-dirs .claude`): 18 HIGH + 2 CRITICAL, mind `source/package-lock.json`.
- C4 (SEC-04b-5) ebbe a szeletbe kerül: a `hunspell-asm` (és a `dictionary-hu`) CSAK a
  `tests/grade-quiz-bank-coverage.test.ts`-ben él → `devDependencies`. A nanoid 2.1.11-et a hunspell-asm 4.0.2 (legújabb)
  és az emscripten-wasm-loader hozza `require("nanoid")` függvényhívással; a nanoid 3+ API-ja más (nevesített export),
  override törné. Dev-only után nem kerül a produkciós fába (`npm audit --omit=dev`, trivy alapértelmezett) → a nanoid kivétel törölve.
- Utána: trivy 0 (exit 0); `audit-gate` 1 tétel (zod, főverzió → P3 #797).
- RED: `tests/fuggoseg-audit-b-lock.test.ts` új tétele: minden 3.3.8 alatti nanoid-példány dev-only a lockban.
