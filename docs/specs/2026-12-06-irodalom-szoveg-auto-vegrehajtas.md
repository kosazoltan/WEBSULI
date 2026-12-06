# IRODALOM-SZOVEG-AUTO-LETOLTES — végrehajtás

Terv: docs/specs/2026-12-06-irodalom-szoveg-auto.md

## Lépések

1. RED: `source/tests/authentic-fetch.test.ts` — `namedWorkRefs`, `publicDomainStatus`, `wikisourceProvider` (mockolt API a
   rögzített `tests/fixtures/wikisource-hu.json` közkincs-mintákból), `fetchAuthenticTexts` (két forrás egyezése / eltérése,
   védett szerző hálózati hívás nélkül, hálózati hiba), `authenticFetchNote`; `source/tests/single-run-engine.test.ts` — a motor
   a beszerzett szöveggel ítél, forrásmegjelölés, folytatásnál újrahasznosítás, hálózati hibánál érthető `enforce`-megállás.
2. Kód: `server/studio/gates/authentic-fetch.ts` (új), `server/studio/gates/quote-gate.ts` (`origin: "fetched"`),
   `server/studio/single-run/engine.ts` (`authenticFetcher` függőség, `runQuoteGate`), `server/studio/single-run/live.ts`
   (élő beszerző, `STUDIO_AUTHENTIC_AUTOFETCH`).
3. Kézi hálózati próba: `source/scripts/measure/irodalom-szoveg-proba.mts` a két draft műveire (csak olvas).
4. Ellenőrzés: egyfájlos tesztek, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra; preflight; lánc
   (lanc-general.sh, a sorba a fő session teszi).

## Eltérés a tervtől

(kitöltve a végrehajtás végén)
