# E2E-REPO-ZAR — végrehajtás

Terv: `docs/specs/2026-12-03-e2e-repo-zar.md`.

1. RED: `scripts/qa/repo-lock.test.mjs` (két slug egyszerre, azonos slug vár, életjel-elévülés, slug a közös git-könyvtárból,
   worker-képlet, RESOURCE_LIMITED ág, élő zárak számlálása) + `gate-e2e.test.mjs` / `ci-local.test.mjs` (nincs nehez.sh /
   e2e-host.lock; learning-db a repózár-csomagolóval).
2. Kód: `scripts/qa/repo-lock.mjs` (új: `repoSlug`, `lockPath`, `lockState`, `acquireRepoLock` + életjel, `liveLocks`,
   `budgetWorkers`, `cpuBusy`, CLI `run -- <parancs>`); `gate-e2e.mjs` (repózár + keret, `holdNehez` / `--hold` törölve);
   `ci-local.mjs` (`learning-db` a repózár-csomagolóval, `heavyExclusive` törölve).
3. Ellenőrzés: célzott tesztek, `node --test scripts/qa/*.test.mjs`, `npm run gate:full` a fejen (repózár alatt), `gate:evidence`.
