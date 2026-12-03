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
