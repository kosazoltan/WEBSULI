# G4-TAKARITAS-SZUK — végrehajtás

Terv: docs/specs/2026-12-10-g4-takaritas-szuk.md

1. RED: `scripts/ops/gh-cost-guard.test.mjs` — dobó takarítás mellett megmaradó eredmény + WARN; `keepGateReports`.
2. Kód: `scripts/ops/gh-cost-guard/pre-merge.mjs` — `simulateMerge` `fsx` injektálás, védett `finally`, `keepGateReports`.
3. Ellenőrzés: `node --test scripts/ops/gh-cost-guard.test.mjs`.
