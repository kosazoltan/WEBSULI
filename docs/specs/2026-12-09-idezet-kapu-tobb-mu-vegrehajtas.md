# IDEZET-KAPU-TOBB-MU — végrehajtás

Terv: docs/specs/2026-12-09-idezet-kapu-tobb-mu.md

## Lépések

1. RED: `source/tests/quote-gate.test.ts` (be nem szerzett műre tulajdonított idézet blokkoló; fő mű szerkezete második művel is),
   `source/tests/authentic-fetch.test.ts` (egyenlő gyakoriságú azonos című mű keresése mockolt API-val),
   `source/tests/single-run-engine.test.ts` (motor: `network` kihagyás → `enforce`-megállás; fő mű a lecke címéből).
2. Kód: `server/studio/gates/quote-gate.ts` (`unavailable`, `titles`), `server/studio/gates/authentic-fetch.ts`
   (`wikisourceProvider` dominancia), `server/studio/single-run/engine.ts` (`runQuoteGate` átadja a kettőt).
3. Ellenőrzés: egyfájlos tesztek, `check` + `check:test` (nehez.sh), eslint a változott fájlokra, hibabeültetés, preflight, lánc.
