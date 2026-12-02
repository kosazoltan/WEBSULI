# Végrehajtás: CI saját futtató

Terv: docs/specs/2026-12-02-ci-sajat-futtato.md

1. RED: `scripts/qa/ci-runner.test.mjs` — minden Linux-job futtatója a kapuzott kifejezésből jön (saját repó / push ÉS
   `vars.CI_RUNNER == 'websuli-local'`), fork-ág soha; a `websuli-local` címke máshol nem szerepel; a natív job `windows-latest`.
2. Kód: `ci.yml` `changes.outputs.runner` / `runner_e2e`, a jobok `runs-on`-ja.
3. Ellenőrzés: `node --test scripts/qa/ci-*.test.mjs scripts/qa/e2e-shards.test.mjs`, `actionlint`, egy teljes CI-kör a
   saját futtatón (`CI_RUNNER=websuli-local`) mért idővel.

## Mérés
(a futtatás után kitöltve)
