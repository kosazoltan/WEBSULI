# Végrehajtás — FDB-SPEC-SZINKRON

Terv: docs/specs/2026-12-01-feladat-spec-szinkron.md

1. RED: `scripts/kovetelmeny/test_feladat.py` `Szinkron` osztály — nyitott PR ágán lévő terv (R1), régi ág nélküli sor
   pótlása (R2), főági terv `(#N)` hivatkozása (R3), kódos merge → `kesz` (R4), csak-docs merge → `beolvadt` (R5), idempotencia (R7).
2. Kód: `scripts/kovetelmeny/feladat.py`
   - `sync_specs` a nyitott PR-ok `ref → PR` térképét kapja; létrehozáskor `branch` + `pr` hivatkozás.
   - új `sync_spec_tasks(c, repo, base, prs, rep)` a `sync_specs` után: ág / PR pótlása, majd PR-állapot szerinti léptetés
     (OPEN → review, MERGED + kódfájl → kesz, MERGED csak docs → beolvadt + következő lépés).
3. Ellenőrzés: a teljes `test_feladat.py`, `python scripts/kovetelmeny/feladat.py szinkron` a helyi DB másolatán (KOVETELMENY_DB),
   a változásszám a második futásra 0.
