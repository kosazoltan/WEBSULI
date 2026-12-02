# Végrehajtási jegyzet — VEZERLO-REGISZTER-DB, 1. szelet

Terv: docs/specs/2026-12-02-vezerlo-regiszter-db.md

## Lépések

1. Minta: `scripts/kovetelmeny/memoria.py` (saját tábla a `kovetelmenyek.db`-ben, `feladat.connect`, maszkolás, unittest).
2. RED: `scripts/kovetelmeny/test_vezerlo.py`.
3. Kód: `vezerlo.py`.

## Mérések

- RED (`c0b81cb7`): `test_vezerlo.py` → `ModuleNotFoundError: vezerlo`.
- Kód után: `test_vezerlo.py` 4/4; a teljes `scripts/kovetelmeny` unittest-készlet 70/70.
- Valódi repó (eldobható DB-n): 1. futás 167 új (szkript 112, skill 24, leírás-címsor 28, hook 3), 2. futás 0 új / 0 frissült /
  0 törölt / 167 változatlan. Keresés: „kisfilm hang” → a három kisfilm-szkript; „merge kapu” `--fajta skill` → a merge előtti kapu
  skill két példánya elöl.

## Eltérés a tervtől

- Nincs.
