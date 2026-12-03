# Végrehajtási jegyzet — P-033 SK5a

Terv: docs/specs/2026-12-02-p033-sk5a-kapu-mutaciok.md

## Lépések

1. Leltár (`git grep registerGate origin/main`): `release`, `sourceCoverage`, `variety` regisztrált; a `runBudget` (SK3a) más
   bemenetű tiszta függvény (`budgetAlerts`, `trialBudgetVerdict`) — a `NON_REGISTRY_GATES` listán.
2. RED: `tests/gate-mutations.test.ts` (a tábla-modul még nincs).
3. Kód: `server/studio/gates/mutations.ts` + négy `*.mutations.ts`.

## Mérések

- RED (`610d56b8`): `tests/gate-mutations.test.ts` → `ERR_MODULE_NOT_FOUND` (nincs tábla-modul).
- Kód után: 6/6 (őr + 4 tábla: release 7, sourceCoverage 4, variety 4, runBudget 3 mutáció + önellenőrzés).
- Őr-próba (K2, eldobható fájl): egy `zz-probe-gate.ts` tábla nélküli `registerGate`-tel → „gate(s) without a mutation table:
  zzProbe”, bukás; a fájl törölve.
- Kapu-mutáció (tiszta fán, a kódcommit után): a `release` kapu `raw-url` mintája kikapcsolva → KILLED; a szabály-lenyomat
  ellenőrzése kikapcsolva → KILLED; visszaállítva, `git status` tiszta.
- `release-gate` 19/19, `source-coverage-gate` 20/20, `variety-gate` 3/3, `run-budget` 5/5 változatlanul zöld; `tsc` 0,
  `check:test` 0, eslint tiszta.

## Eltérés a tervtől

- A szülőterv SK5-jét két PR-ra bontottam (SK5a őr + táblák; SK5b élő alapvonal) — a mérés külön, írásvédett élő DB-futás.
- A kapuk saját tesztfájljai nem lettek átírva a közös táblára (a meglévő tesztek változatlanok; a táblák az új őr-tesztből futnak).
