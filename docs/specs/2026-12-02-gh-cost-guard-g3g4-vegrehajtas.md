# Végrehajtási jegyzet — GH-COST-GUARD G3/G4/R7

Terv: docs/specs/2026-12-02-gh-cost-guard-g3g4.md

## Lépések

1. Minta: `scripts/qa/gates/pre-pr-gate.mjs` / `pre-merge-gate.mjs` (lépésfuttató `createGate`, `makeContext`, bizonyíték-tár),
   `scripts/ops/deploy-utemezo.test.mjs` (a CI a `scripts/ops/*.test.mjs`-t futtatja — a teszt ezért a `scripts/ops/` gyökerében).
2. RED: `scripts/ops/gh-cost-guard.test.mjs` (tiszta függvények + CLI ideiglenes git-repón, hamis `gh`-val).
3. Kód: `scripts/ops/gh-cost-guard/{lib,pre-pr,pre-merge,push-szamlalo}.mjs`; bekötés a `pre-pr-gate.mjs` (G3.6 a drága
   lépések előtt, G3.1 + szakaszírás a végén) és a `pre-merge-gate.mjs` (G4.1–G4.5 + HALT) lépései közé; `.gitignore`: `.gate/`.
4. Száraz futás egy valódi nyitott PR-on (`pre-merge.mjs --pr <N> --dry-run`, `pre-pr.mjs --check`), merge nélkül.

## Mérések

(a végrehajtás során töltöm ki)

## Eltérés a tervtől

- Nincs.
