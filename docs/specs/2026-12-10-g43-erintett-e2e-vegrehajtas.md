# G43-ERINTETT-E2E — végrehajtás

Terv: docs/specs/2026-12-10-g43-erintett-e2e.md

1. RED: `scripts/ops/gh-cost-guard.test.mjs` — `runFullGate` argumentumai (alap: `--e2e-erintett`; `GH_COST_GUARD_G43_E2E=teljes`: nincs).
2. Kód: `scripts/ops/gh-cost-guard/pre-merge.mjs` `runFullGate`.
3. Ellenőrzés: `node --test scripts/ops/gh-cost-guard.test.mjs`, lánc.
