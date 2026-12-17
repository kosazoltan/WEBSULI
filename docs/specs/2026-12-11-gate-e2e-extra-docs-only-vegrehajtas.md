# GATE-E2E-EXTRA-DOCS — végrehajtás

Terv: docs/specs/2026-12-11-gate-e2e-extra-docs-only.md

1. RED: `scripts/qa/gate-e2e.test.mjs` — `extraPlan` (R1–R3).
2. Kód: `scripts/qa/gate-e2e.mjs` — exportált `extraPlan({ gate, head })`; a `--extra` ág ez alapján kihagy / listát készít.
3. Ellenőrzés: `node --test scripts/qa/gate-e2e.test.mjs scripts/qa/ci-local.test.mjs`, lánc.
