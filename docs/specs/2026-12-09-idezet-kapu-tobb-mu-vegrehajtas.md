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

## Ellenőrzések (2026-12-09)

- RED 6577f322: `tests/quote-gate.test.ts` + `tests/authentic-fetch.test.ts` → 57 pass, 3 fail (a három lelet);
  `tests/single-run-engine.test.ts` (nehez.sh, a javítás nélkül) → a 2 új motor-teszt bukik.
- GREEN a4a5e6c7: unit 60/60; `tests/single-run-engine.test.ts` 90/90 (nehez.sh); `npm run check` 0, `npm run check:test` 0
  (nehez.sh); eslint a 6 változott fájlra tiszta; `git diff --check` tiszta.
- Hibabeültetés (tiszta fán, visszaállítva): 7/7 mutáció megölve (ellenőrizhetetlen-ág törlése, fő mű régi szabálya, más-mű
  mondatszűrő törlése, egyenlő gyakoriság mégis kizár, be nem szerzett mű neve nem állítás, a motor nem adja át a `network`
  kihagyást, a motor nem adja át a címet).
