# CI-LOCAL-NEHEZ-HELY — végrehajtás

Terv: `docs/specs/2026-12-05-ci-local-nehez-hely.md`.

1. Mérés: melyik ci-local job CPU-nehéz (gyermek node-folyamatok CPU-ideje / falióra, `--jobs 1`, nehez.sh alatt).
2. RED: `scripts/qa/ci-local.test.mjs` — `heavy` jelölés, öröklési szabály (`nehezSlotPolicy`), nehez.sh-ban futó ci-local
   felismerése (`runsInsideNehez`), valós nehez.sh ideiglenes `NEHEZ_LOCK`-kal: a nehéz job vár egy kizárólagos (E2E) tartóra,
   két nehéz job egymás mellett fut; gate:full-ban minden nehéz job az `e2e` előtt.
3. Kód: `scripts/qa/gate-e2e.mjs` `holdNehez({ exclusive })`; `scripts/qa/ci-local.mjs` `withNehezSlot`, `main` a nehéz
   jobokat helyen futtatja, a lépések `WEBSULI_NEHEZ_HELD`-et kapnak.
4. Ellenőrzés: `node --test scripts/qa/*.test.mjs`, `cd source && npm run check && npm run check:test` (nehez.sh alatt),
   `git diff --check`, preflight a PR-leírással; utána merge a `perf/e2e-heavy-parhuzam`, majd a `perf/e2e-gpu-mod` ágba.

## Mérés (2026-12-05, `--jobs 1`, nehez.sh alatt; gyermek node-folyamatok CPU-ideje `process.cpuUsage` előtöltővel)

| job | falióra | CPU | CPU/falióra |
|---|---|---|---|
| learning-db | 391 s | 171 s | 0,44 (+ a docker-postgres, WSL-ben) |
| three-phase | 42 s | 20 s | 0,48 |
| lint | 8 s | 15 s | 1,82 |
| lint-ratchet | 17 s | 29 s | 1,71 |

Döntés: a `learning-db` NEM nehéz (egy magnál kevesebb, I/O-kötött, `--test-concurrency=1`; a repózár már elválasztja a
saját repó E2E-jétől) — nehez-helyet 6+ percre fölöslegesen foglalna. Nehéz: `typecheck`, `unit-tests`, `build` (tulajdonosi
lista; a unit-készlet több magon fut). A lint / lint-ratchet rövid (8–24 s) — nem kerül a körbe (nyitott, ha mérés kéri).

## Valós próba (2026-12-05)

- `ci-local --only typecheck,build` (nem csomagolva): mindkét job `nehez.sh slot held after 1 s`, a nehez-naplóban `kizar=0`
  `--hold` START/VÉGE 49 s / 17 s.
- nehez.sh-ba csomagolt `ci-local --only build`: az első (hely-`pid`-fájl alapú) felismerés NEM vette észre (MSYS-pid más
  bash-futtatókörnyezetből nem látszik) → második helyet kért. Javítás: ős-folyamat `<bash> …/nehez.sh` (folyamatfa); mérve
  Git for Windows bash-sel és a Hermes bash-ével is `inside=true`, csomagolatlanul és `bash -c "… nehez.sh …"` említésnél `false`.
- Csapda: a `ci-local.mjs` ismeretlen kapcsolót (`--x`) nem utasít el → a TELJES gate:full indult (kilőve a learning-db-nél).
