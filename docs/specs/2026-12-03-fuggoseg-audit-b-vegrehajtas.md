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
