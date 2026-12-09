# IDEZET-KAPU-TOBB-MU — végrehajtás

Terv: docs/specs/2026-12-09-idezet-kapu-tobb-mu.md

## Lépések

1. RED: `source/tests/quote-gate.test.ts` (be nem szerzett műre tulajdonított idézet blokkoló; fő mű szerkezete második művel is),
   `source/tests/authentic-fetch.test.ts` (egyenlő gyakoriságú azonos című mű keresése mockolt API-val),
   `source/tests/single-run-engine.test.ts` (motor: `network` kihagyás → `enforce`-megállás; fő mű a lecke címéből).
2. Kód: `server/studio/gates/quote-gate.ts` (`unavailable`, `titles`), `server/studio/gates/authentic-fetch.ts`
   (`wikisourceProvider` dominancia), `server/studio/single-run/engine.ts` (`runQuoteGate` átadja a kettőt).
3. Ellenőrzés: egyfájlos tesztek, `check` + `check:test` (nehez.sh), eslint a változott fájlokra, hibabeültetés, preflight, lánc.

## Eltérés a tervtől

- A motor-szintű (2) RED teszt mondata („… Petőfi Sándor: Egy estém otthon is családi témájú.”) a `namedWorkRefs` címkivágása miatt
  „Egy estém otthon is családi témájú” címet kért a beszerzőtől; a szerkezeti állítás bukása (a RED oka) helyes volt, a teszt
  `asked` állítása viszont hamisan bukott. A GREEN commitban a mondat „Hasonló témájú vers: Petőfi Sándor: Egy estém otthon.” lett
  (a cím így pontosan „Egy estém otthon”). A cím-kivágás javítása nem e feladat része.
- A javító forduló kérésében az ellenőrizhetetlen idézet sora külön jelölést kap („a megnevezett mű szövege nem érhető el — töröld
  az idézőjelet”); ez nem a gyártó prompt (a lenyomat-tesztek nem érintettek, 26. pont nem kell).
