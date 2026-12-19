# FULL-FAILFAST — a gate:full az első bukott lábnál megáll (NOT RUN, `--all-legs`, külön kilépési kódok)

Forrás: tulajdonosi utasítás #354 (TESZTFUTTATAS-UTMUTATO), útmutató 2. és 3. szakasz; gap-audit D. 4. csomag (FULL-FAILFAST).

## Probléma (mérve 2026-12-09)
- A `scripts/qa/ci-local.mjs` `runDag` csak a `needs`-függő lábakat SKIP-eli; a független lábak (és a még el nem indult
  nehéz lábak) egy bukás után is tovább indulnak.
- Mérés: `D:/tmp/ci-local/*.json` + `D:/tmp/*-gyors/*.json` (405 futásrekord, Python-összesítés): **78 futásban bukott
  olcsó láb**, mégis **468 perc** nehéz láb futott utána (e2e 231, unit-tests 146, learning-db 41, build 31,
  e2e-kiegeszito 19 perc). Ez a nehez.sh-helyeket foglalta más láncok elől.
- A gate:full összkódja ma csak 0/1 (`return ev.allPass ? 0 : 1`): a „nem kapott nehez-helyet” (láb-exit 2) és a
  környezeti hiba tesztbukásnak látszik.
- Sorrend: a lábak tervbeli sorrendje (= indulási elsőbbség) nem a mért futásidő szerinti: a `secrets` (medián 0,5 s) a
  8. helyen áll, a `native-arch` (1,1 s) a nehéz lábak után; a `unit-tests` (medián 172 s) a `learning-db` (433 s) UTÁN
  indulhat (`after`), holott rövidebb.

Mért mediánok (PASS-futások, s): hygiene 0,1 · g1-full-tree 0,2 · secrets 0,5 · native-arch 1,1 · audit 2,2 · lint 10,7 ·
lint-ratchet 20,7 · three-phase 49,2 · typecheck 54,0 · build 34,6 · unit-tests 171,7 · learning-db 433,4 · e2e 978,7 ·
e2e-kiegeszito 364,7.

## Megoldás
1. **Fail-fast** (`runDag(..., { failFast: true })`, a gate:full alapértéke): az első FAIL után
   - új láb nem indul; a bukott láb (tranzitív) `needs`-függői továbbra is `SKIP` (`needs <id>`), minden más még el nem
     indult láb `NOT RUN` (`fail-fast: <id> FAIL`);
   - a már futó lábak egy `AbortSignal`-t kapnak: a futó lépés (gyerekfolyamat) **befejeződik**, a láb a következő lépését
     már nem indítja (→ `NOT RUN`, ha maradt lépése); a nehez.sh-helyre még **váró** láb várakozása leáll: a váró
     nehez.sh-tartót a meglévő `killTree` (Windows: `taskkill /T /F`, POSIX: folyamatcsoport) állítja le és a saját
     flag-fájl törlődik — ugyanaz az út, mint a várakozási keret lejártakor.
2. **`--all-legs`**: a régi viselkedés (minden láb fut, csak a `needs`-függők SKIP-elnek).
3. **Összkód** (`gateExitCode`): 0 = minden láb PASS; 1 = van tesztbukás (FAIL láb, amelynek exitje nem 2/75);
   2 = csak környezeti FAIL (láb-exit 2: nehez-hely policy ismeretlen / tartó kilépett, repo-lock ENV, gate:e2e ENV);
   75 = csak „nem kapott helyet” FAIL (nehez.sh-hely nem jött meg a várakozási kereten belül). Ha egyik sem, de nem minden
   PASS → 1 (fail-closed). A 3 (eslint --fix módosított) és a kivétel → 2 változatlan.
4. **Sorrend**: a terv a mért medián szerint rendezett: előbb a függőség nélküli (olcsó) lábak növekvő futásidővel, utána a
   függő (nehéz) lábak növekvő futásidővel. A `learning-db` és a `unit-tests` átfedés-tilalma (tulajdonosi döntés
   2026-12-02) marad, csak az irány fordul: `learning-db` `after: ['unit-tests']` (a rövidebb előbb).
5. **Bizonyíték**: a futásrekordban a NOT RUN láb `status: 'NOT RUN'`, `exit: 1`. A `gate-evidence` `toEvidence` a nem-PASS
   státuszú lábat mindig nem nulla exittel és `status` mezővel írja (a hiányzó lábat is `NOT RUN`-nak), a PR-szakasz
   `- <név>: NOT RUN` sort ír. A `verify-evidence` bármely `NOT RUN` ellenőrzés-sort hiányzó bizonyítéknak vesz (FAIL).

## Döntés: futó nehéz láb — befejeződik, nem öljük
A már futó lépést nem lőjük le: a lábak saját takarítása (learning-db: eldobható Postgres-konténer leállítása, gate:e2e:
zár-, port- és folyamatfa-takarítás, repo-lock: zár elengedése) csak normál lefutásnál biztos; egy `taskkill /F` ezt
átugorja, és árva konténert / zárat hagy (TRAP K11b, `docs/agent-csapdak.md`). A mérés szerint a pazarlás zöme az
utólag INDULÓ lábaké (e2e 231 + unit 146 perc a 468-ból); ezek fail-fast mellett nem indulnak. A még csak várakozó
(helyet kérő) láb várakozását viszont leállítjuk (folyamatfa-öléssel), mert ott még nem fut munka.

## Nem cél
- Érintettség-alapú lábválasztás (gap-audit 3.1 — tulajdonosi döntés).
- A lánc (`lanc-general.sh`, `merge-one.sh`, Hermes-agent) módosítása; a 2/75 lánc-szintű VÁR-kezelése DÖNTÉS-KELL.
- A learning-db `heavy`-vé tétele (LEARNINGDB-HELY csomag), ismeretlen kapcsoló elutasítása.
- Workflow-fájl, migráció.

## Szélső esetek
- `--only` (gate:gyors): a fail-fast ott is érvényes; a kihagyott (nem tervezett) láb nem NOT RUN, csak hiányzik.
- A bukott láb függőjének függője (pl. build FAIL → e2e SKIP → e2e-kiegeszito SKIP) determinisztikusan SKIP (fixpont).
- A NOT RUN láb függője NOT RUN (nem SKIP), mert nem bukás okozta.
- Egyszerre két FAIL: az első rögzített indok marad; az összkód mindkettőt figyelembe veszi.
- E2E bukás: a futás végén csak az `e2e-kiegeszito` van hátra, az SKIP (az `ismert-e2e-szuro` feltétele változatlan).
- Indíthatatlan parancs (spawn-hiba, pl. hiányzó `gitleaks`; mérve 2026-12-09 a fail-fast füstpróbán): ma a gyerek késői
  `close` eseménye a már lezárt lábnaplóba ír → `ERR_STREAM_WRITE_AFTER_END` → a gate:full összeomlik (az `--all-legs` futás a
  többi lábat el sem indította). Javítás: a lépés egyszer zárul; a spawn-hiba környezeti FAIL (láb-exit 2 → összkód 2).
- A lánc a `^FAIL ` sorokból veszi a bukott lábat: a NOT RUN sor `NOT RUN` előtaggal íródik, a „job not run —” ENV-minta
  nem jelenik meg NOT RUN miatt.

## Elfogadás (EARS)
- HA egy gate:full láb FAIL-lel végződik ÉS nincs `--all-legs`, AKKOR a még el nem indult, nem-függő lábak `NOT RUN`
  státuszt kapnak és nem indulnak; a függők `SKIP`-et.
- AMIKOR a fail-fast leállást kér, a futó láb lépése befejeződik, a láb új lépést nem indít; a nehez.sh-helyre váró láb
  tartó-folyamatfája leáll, a flag-fájl törlődik.
- HA `--all-legs` meg van adva, AKKOR minden nem-függő láb lefut (régi viselkedés).
- HA nincs tesztbukás, de van környezeti (2) FAIL, AKKOR az összkód 2; HA csak hely-várakozási (75) FAIL van, AKKOR 75;
  tesztbukásnál 1; minden PASS esetén 0.
- A NOT RUN láb az E1 bizonyítékban soha nem PASS (exit ≠ 0, `result: FAIL`), és a verify-evidence a `NOT RUN` sort
  hiányzó bizonyítéknak veszi.
- A terv indulási sorrendje: minden függőség nélküli láb előbb indul, mint bármely függő láb; a függő lábak a mért medián
  szerint növekvően; a learning-db soha nem fut a unit-tests-szel / e2e-vel egy időben.

## Teszt
`scripts/qa/ci-local.test.mjs`, `scripts/qa/gate-evidence.test.mjs`, `scripts/qa/verify-evidence.test.mjs`,
`scripts/qa/gate-e2e.test.mjs` (holdNehez abort) — RED a javítás előtt, GREEN utána, hibabeültetéssel igazolva.
