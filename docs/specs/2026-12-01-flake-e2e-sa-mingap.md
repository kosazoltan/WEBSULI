# FLAKE-E2E-SA-BC715 — a tesztkampóval kért kérdést a min-rés elnyelte (Űrhajós, M2 e2e)

**Feladat:** FLAKE-E2E-SA-BC715
**Dátum:** 2026-12-01
**Állapot:** terv

## Mért hiba

A main CI „E2E rész (2)” ismétlődően bukik (16030d14, b6d8789c; #733): `space-asteroid-play.spec.ts:428` — a második
`forceState({ question: true })` után a `sa-crystals` 5 s alatt sem látszik. Helyi reprodukció: CPU-lassítással (CDP
`Emulation.setCPUThrottlingRate` 6) 4/4 bukás; a próba szerint a második kényszerítéskor `simTime` ≈ 1450–1483 ms és
`questionOpen: 0`.

## Gyökérok

A kérdésrendező `request("trigger")` tartja a `minGapMs`-t (≥ 1500 ms szimulációs idő az előző kérdés kezdete óta), és a rés
alatt NÉMÁN `null`-t ad. A teszt az első kérdés megválaszolása után csak a kristályok eltűnését várja; terhelés alatt a
szimulációs idő lassabban halad (a képkocka-lépés korlátos), így a kényszerített kérés a résbe esik és elvész. Gyors gépen
a rés épp letelik — ezért ingadozó.

## Cél

A tesztkampó (`forceState({ question: true })`) determinisztikusan nyisson kérdést: a kérdésrendező meglévő, rést nem tartó
útján (`request("rescue")`), amelyet a menetstatisztika a rés-mérésből kihagy (runStats: a `rescue` nem számít a
`minGapMs` mérésébe) — így a játék valódi ütemezése és mért rése változatlan.

## Nem-cél

- A `blockcraft-play.spec.ts:715` (ugyanabban a futásban „flaky”, ismétlésre zöld) — külön tétel.
- A többi játék tesztkampója (nem bukik; azonos minta esetén külön szelet).

## EARS-elfogadás

- WHEN a teszt egy kérdés megválaszolása után AZONNAL újabb kérdést kényszerít, THEN a kristályok megjelennek.
- WHEN a játék magától kér kérdést, THEN a `minGapMs` továbbra is érvényes (a valódi útvonal változatlan).
