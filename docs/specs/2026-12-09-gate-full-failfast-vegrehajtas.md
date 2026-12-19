# FULL-FAILFAST — végrehajtás

Terv: docs/specs/2026-12-09-gate-full-failfast.md

## Lépések
1. Docs-commit: terv + ez a végrehajtási jegyzet.
2. RED-commit: tesztek a meglévő tesztfájlokban (javítás előtt bukniuk kell):
   - `ci-local.test.mjs`: fail-fast (NOT RUN, SKIP-fixpont, futó láb befejeződik és jelzést kap, `--all-legs` = régi
     viselkedés), `gateExitCode` 0/1/2/75, `dagOptions(--all-legs)`, terv-sorrend (olcsó előbb, nehéz növekvő medián
     szerint, learning-db ↔ unit-tests/e2e átfedésmentes), `withNehezSlot` abort / 75 / 2 visszajelzés.
   - `gate-e2e.test.mjs`: `holdNehez` megszakított várakozás → tartó-fa leölve, flag törölve, `aborted` hiba.
   - `gate-evidence.test.mjs`: NOT RUN / SKIP láb → exit ≠ 0, `status`, `result: FAIL`, PR-szakasz `NOT RUN` sor.
   - `verify-evidence.test.mjs`: `- build: NOT RUN` sor `result: PASS` mellett is FAIL.
3. GREEN-commit: `ci-local.mjs` (runDag failFast + AbortSignal, `gateExitCode`, `dagOptions`, terv-rendezés,
   `withNehezSlot` signal/onRefuse, main), `gate-e2e.mjs` (holdNehez `signal`, `lockTimeout` jelölés),
   `gate-evidence.mjs` (`toEvidence`/`prSection`), `verify-evidence.mjs` (NOT RUN sor).
4. Hibabeültetés a GREEN után (tiszta munkafán): (a) runDag fail-fast kikapcsolva → a fail-fast teszt bukik;
   (b) `gateExitCode` 2/75 összevonva → bukik; (c) `toEvidence` NOT RUN → exit 0 → bukik. Visszaállítás után zöld.
5. Ellenőrzés: célzott `node --test` a 4 fájlra, `node scripts/qa/three-phase-check.mjs`, eslint a változott fájlokra,
   preflight.

## Lánc-kompatibilitás (olvasva, nem módosítva)
- `lanc-general.sh`: `gate:full` rc ≠ 0 → bukás-ág; `grep '^FAIL '` → a bukott láb; `job not run —|ancestry unknown` →
  ENV 70. A NOT RUN sor `NOT RUN` előtagú, ENV-mintát nem ír → a lánc változatlanul működik; 2/75 ma is „bukás”.
- `merge-one.sh` `local_full_gate`: `|| return 1` → bármely ≠ 0 bukás (változatlan).
- `pre-merge.mjs` G4.3: `r.code !== 0` → FAIL „kilépési kód N” (az N most informatívabb).
- `ismert-e2e-szuro.mjs`: e2e FAIL esetén minden más láb PASS, e2e-kiegeszito SKIP — a fail-fast ezt nem változtatja (az
  e2e a legutolsó függő láb, előtte minden más véget ért).
