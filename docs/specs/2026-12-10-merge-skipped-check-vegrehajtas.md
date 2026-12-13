# MERGE-SKIPPED-CHECK — végrehajtás

Terv: docs/specs/2026-12-10-merge-skipped-check.md

1. RED: `scripts/qa/gates/pre-merge-gate.test.mjs` — kihagyott + sikeres azonos nevű check-run.
2. Kód: `scripts/qa/gates/pre-merge-gate.mjs` `requiredChecks` (a nem-kihagyott futás előnyben).
3. Ellenőrzés: `node --test scripts/qa/gates/pre-merge-gate.test.mjs`.
