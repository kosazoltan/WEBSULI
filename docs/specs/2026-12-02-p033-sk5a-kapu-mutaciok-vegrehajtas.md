# Végrehajtási jegyzet — P-033 SK5a

Terv: docs/specs/2026-12-02-p033-sk5a-kapu-mutaciok.md

## Lépések

1. Leltár (`git grep registerGate origin/main`): `release`, `sourceCoverage`, `variety` regisztrált; a `runBudget` (SK3a) más
   bemenetű tiszta függvény (`budgetAlerts`, `trialBudgetVerdict`) — a `NON_REGISTRY_GATES` listán.
2. RED: `tests/gate-mutations.test.ts` (a tábla-modul még nincs).
3. Kód: `server/studio/gates/mutations.ts` + négy `*.mutations.ts`.

## Eltérés a tervtől

- A szülőterv SK5-jét két PR-ra bontottam (SK5a őr + táblák; SK5b élő alapvonal) — a mérés külön, írásvédett élő DB-futás.
- A kapuk saját tesztfájljai nem lettek átírva a közös táblára (a meglévő tesztek változatlanok; a táblák az új őr-tesztből futnak).
