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

- MEK: nincs gépi címkereső → az első szeletben nem forrás (a `TextProvider` felület kész); DIA/PIM: nem forrás (ToS / védett művek).
- Mérés után két kiegészítés (külön RED-del): szigorú tulajdonítás a csak említett művekre (`quoteGate({ attribution: "strict" })`)
  és a szándékosan hibás szerző–cím párok kezelése (`count`, domináns szerző, már ismert cím) — nélkülük a két draft hamis
  „nem hiteles idézet”-tel, ill. a 12-es kereten kiszorult valódi művel állt volna.
- A Wikimedia UA-szabály mért: névtelen UA → HTTP 429; azonosító UA (repó-URL) → 200.

## Ellenőrzések (2026-12-06)

- `tests/authentic-fetch.test.ts` 22/22, `tests/quote-gate.test.ts` 19/19, `tests/single-run-engine.test.ts` 86/86 (nehez.sh),
  a kapcsolódó 42 tesztfájl 506/506 (nehez.sh).
- Hibainjektálás (javítás-commit után, tiszta fán): 10/10 mutáció megölve (teljes határidő, védett szerző, szerző-egyezés, két forrás egyezése,
  nem megbízható egyetlen forrás, hibás pár keresése, dobó beszerző, szigorú tulajdonítás a motorban és a kapuban, tárolás a jobon).
- `npm run check`, `npm run check:test` (nehez.sh) 0; eslint a változott fájlokra tiszta.
- Valódi hálózati próba a két draft műveire: lásd a terv „Mért eredmény” szakaszát.

## Review #862 (16 nyitott szál, 2026-12-08)

Terv: docs/specs/2026-12-06-irodalom-szoveg-auto.md (10. pont). Sorrend: docs → RED (`tests/quote-gate.test.ts`,
`tests/authentic-fetch.test.ts`, `tests/single-run-engine.test.ts` — mért bukással) → javítás (`quote-gate.ts`,
`authentic-fetch.ts`, `engine.ts`) → célzott tesztek + `npm run check` + `npm run check:test` (nehez.sh) → preflight.
Szálankénti ítélet és válasz: `D:/tmp/irodalomszoveg-szalak.md`.
