# P-028 S3b-4 — végrehajtás

Terv: docs/specs/2026-12-02-p028-s3b4-fedettseg-kapcsolo.md

1. docs (ez + a terv, benne a mért alapvonal: `sourceCoverage` 1 / 15).
2. RED: `source/tests/source-coverage-gate-switch.test.ts` — a `SOURCE_COVERAGE_GATE_ENV` még nincs, a `gateMode` nem olvas
   környezetet.
3. Kód: `server/studio/gates/config.ts` (`SOURCE_COVERAGE_GATE_ENV`, `gateMode(name, overrides, env)`: felülírás > env >
   alapérték; csak a `sourceCoverage`-hez tartozik változó); `scripts/kovetelmeny/gyujt.py` kapcsoló-jegyzék bejegyzés.
4. Ellenőrzés: célzott tesztek, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight.

## Eltérés a tervtől

- A 2026-11-18-as terv 7. pontja az alapértéket `enforce`-ra állítaná. A mért 1 / 15 (7%) átmenés miatt (a feladat utasítása
  szerint) az alapérték `report` marad; helyette környezeti kapcsoló készül, és az élesítés `DÖNTÉS-KELL` a tulajdonosnál.
- A `tests/source-coverage-gate.test.ts` „az alapérték `enforce`” állítása így nem íródik át (marad `report`).
