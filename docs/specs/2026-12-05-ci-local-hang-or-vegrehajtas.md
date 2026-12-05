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

- A RED-teszt unokája Windowson `detached` lett: a libuv job-objektuma a szülővel együtt megöli a nem leválasztott unokát,
  így a `/T` nélküli `taskkill` mutáció túlélt (mérve). Leválasztott unokával a mutáció bukik (`grandchild … still alive`).

## Mért eredmény

- RED: 5 új teszt bukott (`ERR_MODULE_NOT_FOUND lib/hang-guard.mjs`, `runStep is not a function`).
- GREEN: `node --test scripts/qa/ci-local.test.mjs` 20/20; `node --test scripts/qa/*.test.mjs` 183/183 (nehez.sh).
- Mutációk: `taskkill` `/T` nélkül → a fa-ölés teszt bukik; a kimenet nem nullázza az időzítőt → a folyamatosan író teszt bukik;
  ölés nélkül a HANG-teszt sosem zárul (a tesztfolyamat a lógó gyerekre vár) — mindhárom mutáció elkapva.
