# LANC-GYOKEROK végrehajtás

Terv: docs/specs/2026-11-29-lanc-gyokerok.md

Ág: `fix/lanc-gyokerok`. Sorrend: docs → RED tesztek → javítás.

1. RED: `scripts/qa/gates/pre-merge-gate.test.mjs` — `fetchRtWithFallback`: az első hoszt hálózati hibája után a második
   válaszol (a jegyzetben a hoszt); HTTP-hibánál nincs tartalék; mindkét hálózati hiba → hiba.
2. RED: `scripts/qa/gates/local-review.test.mjs` — `reviewChunk` injektált hívóval: az első értelmezhetetlen válasz után a
   második kérés MÁS (javító újrakérdezés, eltérő seed); a prompt tartalmazza az ismétlődő hibaosztály-listát.
3. RED: `scripts/qa/gates/lib.test.mjs` — `writeLog` a `WEBSULI_GATE_LOG_DIR` könyvtárba is ír.
4. RED: `scripts/qa/gates/preflight.test.mjs` — a gyors előellenőrzés lépéslistája (lint gyors mód, három-fázis, PR-leírás,
   repó-szintű őr-tesztek a `gates.config.json` `preflightTests` listájából).
5. Javítás: `pre-merge-gate.mjs` (`rtStatusFallbackUrls`), `local-review.mjs` (újrakérdezés, `REVIEW_CHECKLIST`),
   `lib.mjs` (`writeLog`), új `preflight.mjs`, `gates.config.json`.
6. Mérés: ellenőrzőlista nélkül / vele, 3 korábbi PR bot-review-kori fején — a botok leleteinek hány %-át találja.

| Parancs | Várt kimenet |
|---|---|
| `node --test scripts/qa/gates/pre-merge-gate.test.mjs scripts/qa/gates/local-review.test.mjs scripts/qa/gates/lib.test.mjs scripts/qa/gates/preflight.test.mjs` | `fail 0` |
| `node scripts/qa/gates/preflight.mjs --body-file <sablon>` | `preflight: ZÖLD` |

## Eltérés a tervtől

(kitöltendő a mérés után)
