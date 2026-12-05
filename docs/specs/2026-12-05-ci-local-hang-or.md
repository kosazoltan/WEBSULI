# CI-LOCAL-JOB-HANG-OR — a `qa:ci-local` jobonkénti kimenet-csend őre

Feladat-DB: `CI-LOCAL-JOB-HANG-OR` (prio 1).

## Mért eset (2026-12-05)

A gqcache-lánc `scripts/qa/ci-local.mjs` `unit-tests` jobja (`node --import tsx --test tests/*.test.ts`, gyerek PID 13044)
07:11-től 17:25-ig (≈10 óra) lógott kimenet nélkül. A lánc a FLAKE-FP-HANG javítás (#852) előtti main-alapon futott. A
ci-local-nak nincs jobonkénti lógás-észlelése, így egy lógó teszt a láncot és a teljes LÁNC-SORT órákra megfogta.

## Cél

Minden ci-local job lépésének (gyerekfolyamatának) kimenetét figyeljük. Ha egy lépés N percig semmit nem ír a
stdout/stderr-re, akkor:

1. a lépés teljes folyamatfája leáll — Windows: `taskkill /PID <pid> /T /F`; POSIX: a lépés saját folyamatcsoportja
   (`detached` indítás) `SIGKILL`-t kap (`process.kill(-pid)`);
2. a job `FAIL`, oka `HANG: no output for N min`; az összesítő külön sort ír: `FAIL <job> HANG: no output for N min`;
   a `.gate/full-run.json` jobbejegyzése `hang: true` + `reason` mezőt kap;
3. a `needs` szerint függő jobok nem indulnak (a meglévő DAG-szabály: bukott függőség → `SKIP`).

## Csend-limit (perc)

| job | alap |
| --- | --- |
| `e2e`, `e2e-kiegeszito` | 45 |
| minden más (unit-tests, typecheck, build, lint, learning-db, …) | 20 |

- Felülírás: `CI_LOCAL_HANG_MIN` (minden jobra), `CI_LOCAL_HANG_MIN_<JOB>` (jobonként, nagybetű, `-` → `_`, pl.
  `CI_LOCAL_HANG_MIN_UNIT_TESTS`); a jobonkénti erősebb. Tört perc megengedett (a teszt 0,02–0,03 percet használ); nem
  pozitív / nem szám érték → alapérték (az őr nem kapcsolható ki env-vel).
- E2E: a `gate:e2e` a zárra várás alatt legfeljebb 5 percenként naplóz (`waiting for the host E2E lock` /
  `repo-lock: waiting …` / `waiting for the … nehez.sh lock`) a stdout-ra — ez életjel, a várakozás így nem csend. A Playwright-
  részek kimenete fájlba megy, de minden rész a saját 30 perces kemény limitje után sort ír, ezért a 45 perces csend-limit a
  valódi futást nem vágja el.
- A `fix/e2e-repo-zar` ág nehez-hely várakozása (`withNehezSlot`) a lépés gyereke ELŐTT, a ci-local folyamatában fut — ott
  nincs figyelt gyerek, a hely-várakozás nem számít csendnek.

## Amit az őr NEM csinál (tesztgyengítés tilos)

Nem ad retry-t, nem skipel, nem emel teszt-timeoutot, nem változtat tesztparancsot: csak a lógó folyamatot állítja le és
bukásnak jelenti.

## Ismert-E2E szűrő (Hermes-agent `sor/ismert-e2e-szuro.mjs`, `lanc-futtat` rc=74)

A szűrő a `.gate/full-run.json`-ból és a `.gate/e2e-results.json`-ból dönt; a `reason`/`hang` mezőt nem olvassa.
- Nem-E2E job HANG-ja: a job `FAIL` → `ISMERT-E2E: NEM — más job is bukott` (helyes).
- `e2e` HANG: a gate-e2e a részek előtt törli az `e2e-results.json`-t, de ha a HANG ezelőtt jön (zárvárás / listázás), egy
  korábbi futás elavult riportja megmaradhat → a szűrő tévesen IGEN-t mondhatna. Ezért a ci-local `e2e`/`e2e-kiegeszito`
  HANG-nál törli a `.gate/e2e-results.json`-t (a félbeszakított futásnak nincs érvényes riportja) → `ISMERT-E2E: NEM — nincs
  .gate/e2e-results.json`. A Hermes-szkript nem módosul (bekötési javaslat a jelentésben: a szűrő `jobs.*.hang`-ra is
  NEM-et mondjon).

## Ütközéskímélés (`fix/e2e-repo-zar` is módosítja a ci-local.mjs-t)

Az őr külön modulban él: `scripts/qa/lib/hang-guard.mjs` (`hangLimitMs`, `killTree`, `watchSilence`). A ci-local.mjs-ben
csak olyan pontok változnak, amelyeket a másik ág nem érint: import (a fájl elején, a többi importtól távol), `runStep`
(figyelő bekötése), a terv utólagos annotálása (`withHangLimits`) az `--only` szűrés után, az `onDone` összesítő-sor és a
`full-run.json` jobbejegyzése. A tesztek a `ci-local.test.mjs` közepére kerülnek, saját dinamikus importtal (a másik ág a fájl
elejét és végét módosítja).
