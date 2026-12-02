# J5b-3 — Brain Rot Arany lény — végrehajtás

Terv: docs/specs/2026-12-02-j5b3-brainrot-arany-leny.md

Ág: `feat/jatek-j5b3-arany-leny` (alap: `feat/jatek-j5b2-visszalopas` → #802), munkafa `.claude/worktrees/j5b3`.
Feladat-DB: P015-J5B3.

## Lépések
1. docs. 2. RED `tests/brainrot-golden.test.ts`. 3. Kód: mag (`golden`, ritmus, ×3, `questionBandFor`), sim, lap.
4. Sim-mérés (a J5b-1/2 küszöbök). 5. Kapuk → preflight → lánc a központi sorba.

## Eltérés a tervtől
- „érték ×3” = pont ×3; a darabszám (győzelem) 1 — indoklás a tervben (R2).
- A „provider `fresh({ band })`” helyett a lap saját tétel-választója kapja a megemelt sávot (a lap `fresh`-e eddig is a
  saját adaptív sávját használta, nem a director `band`-jét).

## Mérés (2026-12-02, sim 20 seed, rivális + Arany lény, 400 s keret)

| játékos | győzelem | Arany lény / menet | megemelt sávú kérdéses menet | párbajos menet |
|---|---|---|---|---|
| erős | 20/20 | 3 (mind) | 18/20 | 7 |
| átlagos | 18/20 | 3 (mind) | 14/20 | 5 |
| gyengébb | 3/20 | 3 (mind) | 13/20 | 9 |
| 3–4. évf. | 18/20 | 3 (mind) | 13/20 | 2 |

A kérdés alatti lassítás miatt a 90 s menetben a világidő ~70 s — így menetenként 3 Arany lény (20, 40, 60 s). A J5b-1
küszöbök (erős ≥ 17, átlagos ≥ 10, gyengébb ≥ 3 és nem mind, 3–4. évf. ≥ 12) és a J5b-2 párbaj-küszöbök teljesülnek.
A J5a arany lenyomat változatlan (a `hash()` csak Arany lénynél bővül).

## E2E-lelet: „kampó nélkül … a 90 mp végén eredménylap” (2026-12-02)
- Mért: a J5b-2 alapon (`feat/jatek-j5b2-visszalopas`) 3/3 zöld, ezen az ágon 3/3 bukás (`br-over` nem látszik 120 s-on belül).
  Oldalhiba nincs (pageerror / console error üres). Probe 10 s-onként: a lap nem fagy, a menet-óra jár, de a tétlen játékos
  mellett a rivális párbajai és az Arany lény több kérdést nyitnak (7 kérdés), és kérdés alatt a menet-óra csak a régi
  ablaknyit fogy (D5, tulajdonosi döntés) — 116 s valós időnél még 1,5 s volt hátra.
- Elvetett hipotézis (RED-del mérve): „lejárt órán egymást követő kérdések lánca” — sim-teszt (20 seed, rivális ki/be, tétlen
  bot) a 0 mp után 0 új kérdést mért, tehát nem ez az ok; kódváltozás nem készült rá.
- Javítás: a teszt várakozása a mért valós menethosszhoz igazítva (`br-over` 200 s, teszt-keret 330 s), indoklással a
  tesztben. A J5b-4 fordulói (J9: 2–5 perc) amúgy is hosszabb menetet adnak.
