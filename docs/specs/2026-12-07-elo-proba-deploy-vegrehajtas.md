# ELO-PROBA-DEPLOY — végrehajtás

Terv: `docs/specs/2026-12-07-elo-proba-deploy.md`.

1. RED: `scripts/ops/deploy-utemezo.test.mjs` — `prsFromLog`, `collectProbe` (hamis git), `liveProbeAfterDeploy` (hamis
   próba + hamis feladat-DB hívás: OK / FAIL / infra), `probeBlocksDeploy` (függő próba, bukott sha); `main` forrás-sorrend
   (ÉLES → probe). `scripts/kovetelmeny/test_feladat.py` — `pr-elo` (OK → `elo_ellenorizve`, lezárt tétel érintetlen,
   FAIL → csak esemény, ismeretlen PR → üres lista).
2. Kód: `scripts/ops/deploy-utemezo.mjs`, `scripts/kovetelmeny/feladat.py` (`pr-elo` alparancs).
3. Hibainjektálás a javítás után (OK-ág állapotírás kivétele; a bukott-sha őr kivétele) → a teszt bukik.
4. Ellenőrzés: `node --test scripts/ops/deploy-utemezo.test.mjs`, `python -m unittest scripts/kovetelmeny/test_feladat.py`,
   `git diff --check`, preflight `D:/tmp/elopdeploy-body.tpl`.
