# Végrehajtási jegyzet — FELADAT#31 Q-1

Terv: docs/specs/2026-12-02-kapunaplo-munkafankent-q1.md

## Lépések

1. Hívási helyek: `grep -rn "writeLog(" scripts/qa` → 10 (lint-gate 1, pre-pr-gate 3, pre-push-gate 3, preflight 1, stage-gate 2).
2. RED: `lib.test.mjs` — két munkafa → két fájl; forgatás.
3. Kód: `scopedLogRoot`, `ctx.logRoot`, a hívási helyek.

## Eltérés a tervtől

- A Q-2 (hook-tételek bizonyítéka) külön szelet marad (FELADAT#31 következő lépése).
