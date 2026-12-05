# CI-LOCAL-NEHEZ-HELY — a qa:ci-local nehéz jobjai nehez.sh-helyet tartanak

Tulajdonosi döntés (2026-12-05, űrlap, E2E-UNIT-NEM-FED): „amíg E2E fut, a nehéz CPU-lépések (unit, típusellenőrzés, build)
várnak, és fordítva”. Az E2E-oldal kész (`gate-e2e.mjs`: nehez.sh KIZÁRÓLAGOS zár + repózár, futás-egyedi flag). Nyitott: a
`scripts/qa/ci-local.mjs` (`gate:full`, gyors-előkapu `--only …`) unit-tests / typecheck / build jobja nehez.sh nélkül fut, így
egy másik lánc kapujának unit-készlete egy futó E2E mellett indulhat (mért 12-05: 1,5–13× tesztidő, 3 flaky).

## Döntés

1. A ci-local CPU-nehéz jobjai (`heavy: true` a tervben) a job TELJES futására egy NORMÁL nehez.sh-helyet tartanak (nem
   kizárólagost: 2 helyből 2 nehéz job mehet egymás mellett; egy E2E kizárólagos zára alatt várnak, és a futó nehéz job alatt
   az E2E vár). Megvalósítás: a `gate-e2e.mjs` tartó-gyereke (`--hold`, futás-egyedi flag, percenkénti `start`-frissítés)
   `exclusive: false`-szal (`NEHEZ_KIZAR=0`); flag: `.gate/nehez-held.<pid>-<job>.flag`.
2. Nehéz jobok (mért, lásd végrehajtás): `typecheck`, `unit-tests`, `build` (tulajdonosi lista); a `learning-db` mérve NEM
   nehéz (0,44 CPU-mag, I/O-kötött; a repózár már elválasztja a saját E2E-től).
3. Holtpont nélkül — nem kér új helyet (örökölt hely), ha:
   - `WEBSULI_NEHEZ_HELD` be van állítva (egy hely-tartó szülő; a ci-local a saját nehéz lépéseinek ezt adja tovább),
   - `GATE_E2E_LOCK_HELD` élő, egyező E2E-zártartóra mutat (az a nehez.sh minden helyét tartja),
   - a ci-local maga nehez.sh-helyen fut: egy ŐS-folyamat `<bash> …/nehez.sh …` (folyamatfa, nem a hely `pid`-fájlja —
     a nehez.sh MSYS-pidet ír, és a Git for Windows / a Hermes saját bash-e egymás pidjeit nem látja, mért 12-05),
   - `CI_LOCAL_NO_NEHEZ=1`, vagy nincs nehez.sh a gépen.
4. `gate:full` saját E2E-je és unitja nem fedik egymást és nem várnak egymásra: az `e2e` job `needs: build`, `after:
   learning-db, unit-tests` — minden nehéz job a saját E2E előtt befejeződik, így a saját E2E kizárólagos zára sosem a saját
   unit-job helyére vár (teszt őrzi).
5. Zársorrend: nehez-hely (külső) → repózár (belső), mint a gate:e2e-ben.
