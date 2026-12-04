# E2E-PR-ERINTETT-SPECEK — végrehajtás (1. szelet)

Terv: docs/specs/2026-12-04-e2e-pr-erintett-specek.md

1. RED: `scripts/qa/e2e-erintett.test.mjs` (kiválasztó: docs-only → 0, kliens-komponens → specek + smoke, globális → teljes,
   változott spec → önmaga + smoke, helper import-gráf, üres → teljes, lefedetlen → smoke + uncovered), `gate-evidence.test.mjs`
   (`e2eScope` + PR-szakasz), `ci-local.test.mjs` (`--e2e-erintett`). A modul hiányában / régi viselkedésnél bukik.
2. Kód: `scripts/qa/e2e-erintett.mjs` + `scripts/qa/e2e-terkep.json`; `gate-e2e.mjs --erintett`; `gate-evidence.mjs` e2eScope;
   `ci-local.mjs --e2e-erintett`.
3. Ellenőrzés: `node --test scripts/qa/*.test.mjs` és `cd source && npm run check:test` (nehez.sh), `git diff --check`, preflight.
4. Mérés: a kiválasztó 5 meglévő ágon (E2E futtatás nélkül), becslés a push20 teljes PASS riportjából.

## Mérés

(a kód-commit után kitöltve)
