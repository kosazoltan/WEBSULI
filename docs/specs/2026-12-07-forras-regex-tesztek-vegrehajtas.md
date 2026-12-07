# S9 — Forrás-regex tesztek kiváltása — végrehajtás

Terv: docs/specs/2026-12-07-forras-regex-tesztek.md

1. RED: `scripts/qa/forras-regex-or.test.mjs` (fixture-ek), `source/tests/e2e-mode.test.ts` viselkedés-teszt
   (`installSignalCleanup`).
2. Kód: `source/scripts/e2e-signal-cleanup.ts` + a harness átkötése; `scripts/qa/forras-regex-or.mjs` + alapvonal;
   `source/tests/forras-regex-guard.test.ts`; `home-cards-modern.test.ts` renderelésre; `gates.config.json` preflightTests.
3. Ellenőrzés: célzott tesztek (nehez.sh), `npm run check:test`, eslint a változott fájlokra, hibainjektálás (SIGTERM
   kivétele; kártyaosztály átnevezése), preflight.

## Mért számok (kitöltve a kód után)
- lásd a commit-üzenetet és a PR-leírást (alapvonal mérete = az őr által ma jelzett fájlok száma).
