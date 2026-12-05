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
