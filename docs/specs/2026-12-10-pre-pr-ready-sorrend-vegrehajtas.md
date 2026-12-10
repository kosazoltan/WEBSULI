# PRE-PR-READY-SORREND — végrehajtás

Terv: docs/specs/2026-12-10-pre-pr-ready-sorrend.md

1. RED: `scripts/ops/gh-cost-guard.test.mjs` — a `pr ready` a draft CI-futás megjelenése után.
2. Kód: `scripts/ops/gh-cost-guard/pre-pr.mjs` `waitDraftCiRun` + hívás az `openPr`-ben a `gh pr ready` előtt.
3. Ellenőrzés: `node --test scripts/ops/gh-cost-guard.test.mjs`.
