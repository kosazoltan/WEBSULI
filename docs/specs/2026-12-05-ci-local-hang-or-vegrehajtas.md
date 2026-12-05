# CI-LOCAL-JOB-HANG-OR — végrehajtás

Terv: docs/specs/2026-12-05-ci-local-hang-or.md

## Lépések

1. Docs (ez a fájl + a terv).
2. RED: `scripts/qa/ci-local.test.mjs` — `hangLimitMs` alapértékek + env-felülírás; `runStep` egy csendben alvó kamu
   gyerekfolyamattal (unokával együtt), 1,5 s-os limittel: HANG-bukás, a gyerek és az unoka pid-je nem él; folyamatosan író
   gyerek nem bukik; a HANG-gal bukott job `needs`-függője nem indul, az összesítő sor `FAIL <job> HANG: no output for …`.
   Várt bukás: hiányzó `scripts/qa/lib/hang-guard.mjs` / `runStep`-export.
3. Kód: `scripts/qa/lib/hang-guard.mjs` + `ci-local.mjs` bekötés (`runStep`, `withHangLimits`, `onDone`, `full-run.json`,
   e2e HANG → elavult `.gate/e2e-results.json` törlése).
4. Ellenőrzés: `node --test scripts/qa/*.test.mjs`, `cd source && npm run check && npm run check:test` (nehez.sh),
   `git diff --check`, preflight.

## Eltérés a tervtől

- nincs
