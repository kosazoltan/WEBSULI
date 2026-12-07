# CELZOTT-FORRASUT — végrehajtás

Terv: docs/specs/2026-12-07-celzott-forrasut.md

## Lépések
1. RED: `scripts/qa/gates/stage-gate.test.mjs` — a pgtakaritas-eset (join-szegmens), `index.ts` szülőmappával, `.mts`
   hivatkozás, és a mobil-szuro regresszió-őr. Mért bukás a javítás előtt.
2. Kód: `scripts/qa/gates/stage-gate.mjs` `mapTests` — idézőjeles alapnév-szegmens, index + szülőmappa, `.mts`/`.cts`.
3. Ellenőrzés: `node --test scripts/qa/gates/stage-gate.test.mjs scripts/qa/gates/pre-push-gate.test.mjs`, a 23 K20-HEAD
   visszajátszása (többletkiválasztás), eslint a változott fájlokra, `git diff --check`, preflight.

## Mérés / ellenőrzés (2026-12-07)
(kitöltve a futások után, lásd alább)
