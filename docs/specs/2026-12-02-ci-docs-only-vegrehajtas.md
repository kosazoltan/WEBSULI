# Végrehajtás: CI docs-only kihagyás

Terv: docs/specs/2026-12-02-ci-docs-only.md

1. RED: `scripts/qa/ci-changes.test.mjs` — osztályozó (`isDocsOnlyPath`, `classify`, fail-open CLI, `guard-tests` lista) és
   `ci.yml`-őr (`changes` job, `if: needs.changes.outputs.code == 'true'` a nehéz jobokon, számláló `changes.result`-ot néz,
   Unit Tests docs-only ágon a guard-listát futtatja).
2. Kód: `scripts/qa/ci-changes.mjs`; `ci.yml`: `changes` job, feltételek, a three-phase teszt-listájába az új őr.
3. Ellenőrzés: `node --test scripts/qa/ci-changes.test.mjs scripts/qa/ci-concurrency.test.mjs`, `actionlint`, preflight.
