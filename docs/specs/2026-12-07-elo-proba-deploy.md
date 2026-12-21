# ELO-PROBA-DEPLOY — az élő próba a deploy-ütemező része, az élesítés után (LANC-ELAKADAS-GYOKEROK S8)

**Tulajdonosi jóváhagyás (D5, 2026-12-07, űrlap), szó szerint:** „Igen, az élő próba a deploy-ütemező része legyen, az
élesítés után.” Ez deploy-folyamat-változás (gh-koltsegvedelem G4.5): a merge előtt ezt a jóváhagyást a PR-leírás idézi.

## Hiány (mért)
- K22 élő próba: 21 eset / 9,5 óra. `deployMode=scheduled` (Render autoDeploy=no, `scripts/ops/deploy-utemezo.mjs`
  5 percenként telepít, ha nincs élő gyártás / meccs) mellett a Hermes `merge-one.sh` a merge után MÉG MINDIG
  `elo-proba.sh <merge-sha>`-t hív, ami megvárja, hogy a Render élő deployja ez a commit legyen (alap 40 perc) — az ütemező
  órákig várhat (gyártás), így a merge-one „deploy nem lett élő” bukással (exit 8) áll meg, pedig a merge rendben volt.
- K17 deploy: a deploy-bukás csak riasztó sor, a feladat-DB-ben nem jelenik meg; az élő próba eredménye sem kerül a tételhez
  (`elo_ellenorizve` állapot soha nem áll be gépileg).
- Rollback-hurok-kockázat: az `elo-proba` bukáskor visszaállít az előző deployra, a main HEAD viszont marad → a következő
  ütemező-kör ugyanazt a bukott commitot újra telepítené.

## Döntés
1. `deploy-utemezo.mjs`: a SAJÁT indított deploy `ÉLES` állapota (live + /api/health a deployolt revízióval) után az ütemező
   felveszi a `probe` állapotot (`{ sha, prev, tries }`) és ugyanabban a körben lefuttatja az élő próbát:
   - tartomány: `prev..sha` (prev = az előző sikeresen élő+próbált sha, `lastLiveSha`; először `sha^`), első-szülős
     commitok → PR-számok (`(#N)` squash-tárgy / `Merge pull request #N`);
   - próbasorok: a tartományban változott `docs/specs/*-elo-proba.txt` fájlok tartalma egy ideiglenes próbafájlba
     (`--probe-file`), így minden beolvadt PR saját próbája lefut, nem csak az utolsóé;
   - eszköz: `ELO_PROBA_SH` (alap `D:/repo/Hermes-agent/scripts/websuli-lanc/elo-proba.sh`), `ELO_PROBA_WAIT_MIN=10`
     (a deploy már élő).
2. Eredmény → feladat-DB: `feladat.py pr-elo <PR> <OK|FAIL|GYANUS> --sha <sha> --bizonyitek <jelentés>` minden PR-ra:
   OK → a PR-hoz kapcsolt nyitott tételek `elo_ellenorizve` állapotba (+ esemény); FAIL / GYANUS → esemény (állapot nem
   változik). Infrahiba (2) → nincs DB-írás, a próba a következő körben újrafut (legfeljebb 3×, utána riasztás).
3. Biztonság: amíg `probe` függőben van, új deploy nem indul; egy másik kör futó próbáját (élő pid, < 30 perc) nem indítja
   újra. Ha a próba FAIL (rollback történt), a bukott main-sha-t az ütemező NEM telepíti újra vakon (`proba-bukott`),
   amíg a main HEAD nem változik.
4. A Hermes `merge-one.sh` merge utáni `elo-proba.sh`-hívása ütemezett deploy-módban kikerül (külön Hermes-ág; élesítés
   csak e PR beolvadása és élesítése UTÁN — sorrend: `D:/tmp/elakadas/ELESITES.md`).
5. A hívó cron-burkoló (`%LOCALAPPDATA%/hermes/scripts/websuli-deploy-utemezo.sh`) a rutin `ÉLŐ PRÓBA OK` sort a napi naplóba
   tegye, ne kézbesítse (élesítési lépés, nem e PR része).

## Elfogadás
- Hamis próbával: ÉLES után a próba lefut a tartomány minden PR-jára, OK → a kapcsolt tétel `elo_ellenorizve`.
- FAIL → riasztás + esemény, a bukott sha nem települ újra; infrahiba → újrapróba, 3 után riasztás.
- A meglévő `deploy-utemezo` és `test_feladat` tesztek zöldek.

Kockázat: közepes (deploy-folyamat). Jóváhagyás: IGEN — D5 (fent szó szerint).
