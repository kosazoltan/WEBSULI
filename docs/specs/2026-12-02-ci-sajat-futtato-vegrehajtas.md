# Végrehajtás: CI saját futtató

Terv: docs/specs/2026-12-02-ci-sajat-futtato.md

1. RED: `scripts/qa/ci-runner.test.mjs` — minden Linux-job futtatója a kapuzott kifejezésből jön (saját repó / push ÉS
   `vars.CI_RUNNER == 'websuli-local'`), fork-ág soha; a `websuli-local` címke máshol nem szerepel; a natív job `windows-latest`.
2. Kód: `ci.yml` `changes.outputs.runner` / `runner_e2e`, a jobok `runs-on`-ja.
3. Ellenőrzés: `node --test scripts/qa/ci-*.test.mjs scripts/qa/e2e-shards.test.mjs`, `actionlint`, egy teljes CI-kör a
   saját futtatón (`CI_RUNNER=websuli-local`) mért idővel.

## Mérés
- 2026-12-02: image `websuli-runner` 2,62 GB (hivatalos actions-runner + DinD + Playwright-deps); 2 ephemeral slot
  regisztrálva (`online`, `self-hosted,Linux,X64,websuli-local`); a futtatón belüli docker `postgres:17`-et
  `127.0.0.1:32768`-ra publikálta (a learning-db harness útja működik). Utána leállítva + regisztráció törölve (tartalék).
- Teljes CI-kör a saját futtatón: NEM futott — a tulajdonosi irány közben a helyi `qa:ci-local` lánc lett.
- Repó Actions: `fork-pr-contributor-approval` `first_time_contributors` → `all_external_contributors` (API).
