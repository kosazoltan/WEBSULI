# Végrehajtás: CI-konkurencia

Terv: docs/specs/2026-12-02-ci-konkurencia.md

1. RED: `scripts/qa/ci-concurrency.test.mjs` — a `ci.yml`-ben legyen felső szintű `concurrency` csoport PR-szám/ref kulccsal és
   PR-eseményre korlátozott `cancel-in-progress`.
2. Kód: a `concurrency` blokk a `ci.yml` `permissions` blokkja után.
3. Ellenőrzés: `node --test scripts/qa/ci-concurrency.test.mjs`, `actionlint .github/workflows/ci.yml`.
