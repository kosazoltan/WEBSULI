# FDB-SPEC-SZINKRON — a tervből lett SPEC-feladat a PR-jával együtt lépjen

**Állapot:** terv — 2026-12-01, ág `fix/feladat-spec-szinkron`

## Mért hiba (feladat-DB rendezés, 2026-12-01)

- A nyitott 218 sorból 45 `SPEC:<dátum>-<név>` sor `tervezve` állapotban állt, holott a terv PR-ja már beolvadt
  (pl. `SPEC:2026-12-01-deploy-utemezo` → #750, `SPEC:2026-12-01-k5d-advisory-lock` → #733, `SPEC:2026-12-01-kisfilm-hang-402` → #734).
- Gyökérok (`scripts/kovetelmeny/feladat.py`): a `sync_specs` a nyitott PR ágáról (`refs/remotes/origin/<ág>`) vagy a főágról
  hozza létre a `SPEC:` feladatot, de **sem ágat (`branch`), sem PR-hivatkozást nem ír rá**. A `sync_gh` a PR-t csak ág- vagy
  PR-hivatkozás alapján köti feladathoz → a SPEC-sor soha nem kap PR-állapotot, örökre `tervezve` marad.
- A 45 sorból 42 esetben a terv PR-ja a kódot is tartalmazta (a merge-commit `docs/` alatti fájlokon kívül is módosított), 3 esetben
  a PR még nyitott volt, 1 esetben lezárva merge nélkül.

## Követelmények (EARS)

- **R1** — WHEN a szinkron egy nyitott PR ágáról hoz létre `SPEC:` feladatot, THEN a feladat `branch` mezője a PR feje, a PR
  hivatkozásként rögzül, és az állapot `review`.
- **R2** — WHEN egy meglévő, ág nélküli `SPEC:` feladat eredete `spec:refs/remotes/origin/<ág>`, THEN a szinkron pótolja az ágat
  és a PR-hivatkozást (régi sorok visszamenőleges rendezése).
- **R3** — WHEN a főágon talált terv hozzáadó commitjának tárgya `(#N)`-re végződik, THEN a `#N` PR hivatkozásként rögzül.
- **R4** — WHEN a `SPEC:` feladat PR-ja beolvadt ÉS a merge-commit `docs/`, `.hermes/`, `memory/` alatti fájlokon kívül is
  módosított, THEN a feladat `kesz` (bizonyíték: PR-szám + merge-SHA + a kódfájlok száma) — a terv megvalósult.
- **R5** — WHEN a PR beolvadt, de csak dokumentum (terv) volt benne, THEN a feladat `beolvadt` marad, és a következő lépés
  „terv beolvadt, megvalósítás nincs — feladat / PR kell”.
- **R6** — WHEN a PR lezárult merge nélkül, THEN esemény (a meglévő viselkedés), állapotváltás nincs.
- **R7** — A szinkron idempotens: második futás nem változtat; kézzel lezárt / blokkolt SPEC-sort nem ír felül; a
  merge-commit hiánya (nincs fetch) esetén nem zár le, csak `beolvadt`-ig léptet.

## Nem cél

- A `beolvadt → elesitve` automatikus léptetése élő revision alapján (külön tétel: a health-lekérés hálózati függőség).
- A nem `SPEC:` feladatok viselkedése.

## Ellenőrzés

`python -m unittest scripts/kovetelmeny/test_feladat.py` — új esetek a `Szinkron` osztályban (R1–R7).
