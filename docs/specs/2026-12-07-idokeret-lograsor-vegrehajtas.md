# IDOKERET-LOGRASOR — végrehajtás

Terv: `docs/specs/2026-12-07-idokeret-lograsor.md`.

1. RED: `scripts/qa/hang-guard.test.mjs` (hamis óra: 31 perc várakozás + `[run-start]` + 1 perc futás → nincs lejárat;
   21 perc csend → `silence`; falióra a futás-kezdettől → `wall`); valódi injektált alvó gyerek + unoka, 300 ms csenddel →
   70, mindkét pid halott. `scripts/qa/ci-local.test.mjs`: `runStep` lógó lépésre 70; `runDag` ENV-HANG állapot, a függő job
   kimarad; `exitCode` (FAIL > ENV-HANG > 0). `scripts/qa/gate-e2e.test.mjs`: lógó rész → `classifyExit` 70.
   `scripts/qa/repo-lock.test.mjs`: a `run` a zár után `[run-start]`-ot ír.
2. Kód: `hang-guard.mjs`; `ci-local.mjs` `runStep` / `runDag` / `main`; `gate-e2e.mjs` `runChild` + `classifyExit` + jelölő;
   `repo-lock.mjs` `runUnderLock` jelölő.
3. Hibainjektálás a javítás commitja után (tiszta munkafán): a jelölő-újraindítás kivétele, a fa-ölés kivétele → a teszt bukik.
4. Ellenőrzés: `node --test scripts/qa/{hang-guard,ci-local,gate-e2e,repo-lock}.test.mjs` (nehez.sh alatt), eslint a változott
   fájlokra, `git diff --check`, preflight `D:/tmp/idokeret-body.tpl`.
