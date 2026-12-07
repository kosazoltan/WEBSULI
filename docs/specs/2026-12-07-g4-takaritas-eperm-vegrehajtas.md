# G4 temp-munkafa takarítás (EPERM) — végrehajtás

Terv: docs/specs/2026-12-07-g4-takaritas-eperm.md

1. RED: `scripts/ops/gh-cost-guard.test.mjs` — injektált EPERM (exec + fs) a takarításnál; átmeneti zár; maradvány-takarítás;
   árva-folyamat leállítás sorrendje.
2. Kód: `scripts/ops/gh-cost-guard/pre-merge.mjs` — `removeTempWorktree` (lépésenként védett, újrapróbáló), `sweepStaleWorktrees`
   (jelölő + életkor), `reapWorktreeProcesses` (a kapu után), WARN-lépés.
3. Ellenőrzés: célzott teszt (`node --test scripts/ops/gh-cost-guard.test.mjs`), `scripts/qa/gates` tesztjei, eslint a változott
   fájlokra, hibainjektálás (a védelem kivétele → a teszt bukik), preflight.

## Mért számok (kitöltve a kód után)
