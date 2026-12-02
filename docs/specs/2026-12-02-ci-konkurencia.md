# CI-konkurencia: elavult CI-futások törlése ágonként

Feladat: `CI-KONKURENCIA` (2026-12-02, fő session).

## Mért hiba
- 2026-12-02 13:25: a GitHub Actions sorában 16 futás `queued` volt, a legrégebbi 09:23Z óta (3 óra). Ágonként több futás várt
  ugyanarra a PR-re (pl. `fix/email-felbeszakadt-deploy`: 4, `feat/p028-s3b2-szerzo-lektor`: 3, `main`: 8).
- Ok: a `ci.yml`-ben nincs `concurrency` blokk, így minden push (review-javítás, main-szinkron, beolvasztás) új teljes CI-kört
  indít (6 E2E-szelet + unit + learning-db), a régi kör is lefut. A párhuzamos futók száma korlátos, ezért az elavult
  körök foglalják a futókat, a központi merge-sor pedig órákig vár (#763 10:31 óta).

## Megoldás
- `concurrency.group`: `ci-<workflow>-<PR-szám vagy ref>`.
- `cancel-in-progress`: csak `pull_request` eseménynél igaz — egy PR újabb pusha leállítja az ugyanarra a PR-re futó régebbi
  kört. A `main` push-futásai nem szakadnak meg (a deploy-ütemező és a teljes-kör ellenőrzés a main fejére épül), de a
  GitHub a csoporton belül csak a legújabb várakozó kört tartja meg.
- Őr-teszt: `scripts/qa/ci-concurrency.test.mjs`.

## Kockázat
- Egy PR futó körét az új push megszakítja: ez szándékos (az elavult fej eredménye úgysem dönt a merge-ről).
