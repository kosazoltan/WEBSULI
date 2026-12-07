# S9 — Forrás-regex tesztek kiváltása — végrehajtás

Terv: docs/specs/2026-12-07-forras-regex-tesztek.md

1. RED: `scripts/qa/forras-regex-or.test.mjs` (fixture-ek), `source/tests/e2e-mode.test.ts` viselkedés-teszt
   (`installSignalCleanup`).
2. Kód: `source/scripts/e2e-signal-cleanup.ts` + a harness átkötése; `scripts/qa/forras-regex-or.mjs` + alapvonal;
   `source/tests/forras-regex-guard.test.ts`; `home-cards-modern.test.ts` renderelésre; `gates.config.json` preflightTests.
3. Ellenőrzés: célzott tesztek (nehez.sh), `npm run check:test`, eslint a változott fájlokra, hibainjektálás (SIGTERM
   kivétele; kártyaosztály átnevezése), preflight.

## Mért számok (kitöltve a kód után)
- Az őr 761 tesztfájlt néz (`source/tests/**/*.test.ts(x)`, `source/scripts/**/*.test.ts`, `scripts/**/*.test.mjs`).
- Forrás-regex tesztfájl a mai állapotban: 220 = 218 alapvonal (`source/tests` 197, `scripts/qa` 20, `scripts/ops` 1) + 2 indokolt
  (`home-cards-modern.test.ts` CSS/admin része, az őr saját fixture-tesztje).
- Átírva viselkedésre: `e2e-mode.test.ts` (a K20 (g) mért lánc-bukás, kikerült a jelzettek közül), `home-cards-modern.test.ts`
  játékrács-része (statikus renderelés).
- Történeti módosítás-gyakoriság (git log 10-15 óta, a felmérés melléktermékeként: `D:/tmp/forrasregex-felmeres.txt`): a
  leggyakrabban módosuló forrás-regex fájlok a kapu-tesztek (`gate-e2e.test.mjs` 21, `ci-local.test.mjs` 11,
  `design-assets.test.ts` 11) — ezek a következő átírási jelöltek (külön tétel, a forrás-regex őr alapvonalán).
