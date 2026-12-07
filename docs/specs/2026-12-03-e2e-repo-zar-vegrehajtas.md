# E2E-REPO-ZAR — végrehajtás

Terv: `docs/specs/2026-12-03-e2e-repo-zar.md`.

1. RED: `scripts/qa/repo-lock.test.mjs` (két slug egyszerre, azonos slug vár, életjel-elévülés, slug a közös git-könyvtárból,
   worker-képlet, RESOURCE_LIMITED ág, élő zárak számlálása) + `gate-e2e.test.mjs` / `ci-local.test.mjs` (nincs nehez.sh /
   e2e-host.lock; learning-db a repózár-csomagolóval).
2. Kód: `scripts/qa/repo-lock.mjs` (új: `repoSlug`, `lockPath`, `lockState`, `acquireRepoLock` + életjel, `liveLocks`,
   `budgetWorkers`, `cpuBusy`, CLI `run -- <parancs>`); `gate-e2e.mjs` (repózár + keret, `holdNehez` / `--hold` törölve);
   `ci-local.mjs` (`learning-db` a repózár-csomagolóval, `heavyExclusive` törölve).
3. Ellenőrzés: célzott tesztek, `node --test scripts/qa/*.test.mjs`, `npm run gate:full` a fejen (repózár alatt), `gate:evidence`.

## Eltérés a tervtől

- A `gate-e2e.test.mjs` forrás-őre a `budgetWorkers(` helyett a `currentBudget(` hívást keresi: a futó a `repo-lock.mjs`
  `currentBudget()`-jét hívja (élő zárak + mag + szabad RAM + CPU-minta → `budgetWorkers`); a képletet a `repo-lock.test.mjs` méri.
- Az átmenetben a régi (main) futók `e2e-host.lock`-ja is `e2e-*.lock` → élő futásként számít a keretbe (mért: 12-03 egy
  párhuzamos régi futó zárja `active: 1`-et adott).

## Kiegészítés 2026-12-04 — `test:e2e` repózár

Terv: `docs/specs/2026-12-03-e2e-repo-zar.md` („Kiegészítés 2026-12-04”).

1. Main beolvasztva (#848 `releaseGpu`: a zár megszerzése után, a mi repózárunkkal együtt; ütközés feloldva, mindkettő marad).
   A `fix/e2e-gyors-bukas` NEM olvadt be a mainbe (12-04 07:05) → nem része ennek az ágnak.
2. RED: `scripts/qa/repo-lock.test.mjs` — `lockInheritance` (egyező élő tartó → öröklés; hiányzó / hibás / más pid / halott /
   szabad → kérés), `waitLogDue` (első azonnal, 5 percen belül nem, 5 perc után igen), `acquireOrInheritRepoLock` (örökléskor nem
   ír zárfájlt; idegen élő tartó mellett vár); forrás-őr: a `run-e2e-tests.ts` a konténer előtt kér zárat és felszabadítja, a
   `gate-e2e.mjs` / `repo-lock.mjs run` átadja a `GATE_E2E_LOCK_HELD`-et.
3. Kód: `repo-lock.mjs` (`lockInheritance`, `waitLogDue`, `acquireOrInheritRepoLock`, a `run` gyereke env-et kap),
   `gate-e2e.mjs` (gyerek-env), `source/scripts/run-e2e-tests.ts` (zár a futás körül).
4. Ellenőrzés: `node --test scripts/qa/*.test.mjs`, `npm run check:test`, eslint, `git diff --check`; valós próba: két
   párhuzamos rövid `test:e2e` — a második bevárja az elsőt.

## Kiegészítés 2026-12-06 — #858 review-szálak

Terv: `docs/specs/2026-12-03-e2e-repo-zar.md` („Kiegészítés 2026-12-06”).

1. RED: `repo-lock.test.mjs` (átvétel-verseny, atomikus életjel, elárvult üres zár, `waitMinutes`, `child_pid` a csomagoló
   kemény megölése után, `runUnderLock` jelzésre a fát állítja le az elengedés előtt, keret csak E2E-zárakkal, napló munkafa
   nélkül, `nehez` mező az öröklésben); `gate-e2e.test.mjs` (gate:e2e nehez.sh-ban azonnal áll, nehez csak `nehez: true`
   tartótól öröklődik, napló-ürítés a zárak után, POSIX-tartó saját csoportban, bekötés-őrök); `ci-local.test.mjs` (élő
   flag-jelölő, olvashatatlan folyamattábla → bukás, idézett szóközös út, a hely a job végéig tart);
   `e2e-harness-lock.test.mjs` (harness: öröklés, nehez külső / repó belső, csomagolt futás, `--workers` keret, `stopTree`).
2. Kód: `repo-lock.mjs`, új `proc-tree.mjs` (folyamattábla + nehez.sh-ős felismerés, a ci-local és a gate közös),
   új `e2e-harness-lock.mjs`, `gate-e2e.mjs`, `ci-local.mjs`, `source/scripts/run-e2e-tests.ts`.
3. Ellenőrzés: `node --test scripts/qa/*.test.mjs`, `npm run check && npm run check:test` (nehez.sh), `git diff --check`,
   `git merge-tree --write-tree HEAD origin/main`, preflight.

## Kiegészítés 2026-12-06 (2) — valódi nehez-tesztek izolációja

Terv: `docs/specs/2026-12-03-e2e-repo-zar.md` („Kiegészítés 2026-12-06 (2)”).

1. RED (mért, a régi teszten): `GATE_E2E_NO_NEHEZ=1 node --test --test-name-pattern="real nehez" ci-local + gate-e2e` →
   2 bukás 3 s alatt; 48 pörgő ciklus mellett 2/2 `waitUntil timeout`, az első futás lógott (rc=124); a bukás injektálása a
   várakozó tartó mellett → rc=124 (150 s).
2. Javítás: `ci-local.test.mjs`, `gate-e2e.test.mjs` (izolált env, tartó-nyilvántartás + fa-leállítás `finally`-ban és
   `t.signal`-ra, esemény-alapú élőség, gát az átfedésre, új env-izolációs teszt); `gate-e2e.mjs`: `defaultSpawnHolder` export.
3. Ellenőrzés: a három környezet (gate:push-szerű, párhuzamos valódi tartó, sima) `scripts/qa/*.test.mjs`, 48 pörgő ciklusos
   stresszfutás, bukás-injektálás (kilép, árva nélkül), `npm run check && npm run check:test` (nehez.sh), `git diff --check`,
   preflight.
