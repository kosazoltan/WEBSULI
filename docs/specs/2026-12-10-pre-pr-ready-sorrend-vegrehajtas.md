# PRE-PR-READY-SORREND — végrehajtás

Terv: docs/specs/2026-12-10-pre-pr-ready-sorrend.md

1. RED: `scripts/ops/gh-cost-guard.test.mjs` — a `pr ready` a draft CI-futás megjelenése után.
2. Kód: `scripts/ops/gh-cost-guard/pre-pr.mjs` `openPr`: közvetlen ready nyitás, eltérésnél `gh pr ready --undo` (review #874).
3. Ellenőrzés: `node --test scripts/ops/gh-cost-guard.test.mjs`.
