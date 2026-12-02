# G-15a POOL — végrehajtási jegyzet

Terv: docs/specs/2026-12-02-g15a-aszteroida-pool.md

## Lépések
1. docs (ez + terv) → 2. RED: `tests/space-asteroid-pool.test.ts` (slot-allokátor + szabadlista + bekötés-őr) → 3. kód:
   `client/src/lib/spaceAsteroid/instancePool.ts` (tiszta allokátorok), `client/src/lib/spaceAsteroid/rockInstances.ts`
   (InstancedMesh-vödrök), bekötés a `SpaceAsteroidQuiz.tsx`-be; mérő forgatókönyv `scripts/perf/measure-game-frames.mjs`.
4. Mérés előtte/utána (lent), célzott tesztek, tsc, check:test, eslint, preflight.

## Mérés (2026-12-02, helyi gép: 24 mag, Intel GPU / ANGLE D3D11, fejes Chrome, `--cpu 4 --view laptop`)
Parancs (a `source/`-ból): `node scripts/perf/measure-game-frames.mjs --out D:/tmp/g15a/m --game space-asteroid-quiz --cpu 4
--view laptop --gpu real --rep <n> --label before|pool --local <dist/public>`; az előtte-build az origin/main (b3ae28dd)
`vite build`-je, az utána-build ez az ág; a futások váltakozva (before ↔ pool), párhuzamos kapu-láncok terhelése mellett.

| mérőszám (medián) | előtte (n=8) | pool (n=4) |
|---|---|---|
| 1. szikla-spawn hosszú feladata (~0,6 s az indítás után, 155–194 ms) | 9/9 futásban | 0/4 futásban |
| indítás-fázis hosszú feladat össz. (ms) | 748 | 684 |
| játékfázis (40 s) hosszú feladat db / össz. ms | 4 / 460 | 8 / 700 |
| játékfázis leghosszabb feladat (ms) | 197 | 207 |
| rajzhívás / képkocka (medián) | 63 | 62,5 |

Értékelés: a pool a spawnonkénti geometria- + anyag-építést és az első szikla-spawn szinkron shader-fordítását szünteti meg
(a szikla-program az InstancedMesh-anyaggal végig él). A játékfázis hosszú feladatainak száma a terhelés zajában nem
változott érdemben (előtte 2–45 db futásonként, utána 3–18 db); a ~200 ms-os, ~10,6 s-nál jelentkező feladat mindkét buildben
megvan — ez a P021-G15A-CPU szelet tárgya (külön PR: az előmelegítés valódi rajzolása). A rajzhívás-szám nem csökkent, mert
ebben a forgatókönyvben egyszerre kevés szikla él (a pool a sok szikla / hasadás esetén takarít meg rajzhívást).
Nyers JSON: `D:/tmp/g15a/m/*.json` (nem kerül a repóba).
