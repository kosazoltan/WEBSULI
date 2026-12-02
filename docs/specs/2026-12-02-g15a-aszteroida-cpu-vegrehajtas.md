# G-15a CPU — végrehajtási jegyzet

Terv: docs/specs/2026-12-02-g15a-aszteroida-cpu.md

## Lépések
1. docs → 2. RED: `tests/space-asteroid-warmup.test.ts` (forrásőr: az előmelegítés nem `dispose`-ol, a válasz-kristály és a
   lövedék / lökéshullám is a csoportban van, egy valódi rajzolás `postFx.render()`-rel, késleltetve) → 3. kód a
   `SpaceAsteroidQuiz.tsx` előmelegítő blokkjában → 4. mérés előtte/utána, célzott tesztek, tsc, check:test, eslint, preflight.

## Mérés (2026-12-02, 24 mag, Intel GPU / ANGLE D3D11, fejes Chrome, `--cpu 4 --view laptop`)
Parancs (a `source/`-ból, a mérő-forgatókönyv a P021-G15A-POOL ágon): `node scripts/perf/measure-game-frames.mjs --out
D:/tmp/g15a/m --game space-asteroid-quiz --cpu 4 --view laptop --gpu real --rep <n> --label before|cpu --local <dist/public>`;
előtte = origin/main (b3ae28dd) build; a végső változat (v5) futásai váltakozva a before r31–33-mal, párhuzamos kapu-láncok
terhelése mellett.

| mérőszám (medián) | előtte (n=11; egyidejű n=3) | utána v5 (n=3) |
|---|---|---|
| indítás → első HUD (ms) | 836 (839) | 255 |
| indítás-fázis hosszú feladat össz. (ms) | 746 (739) | 114 |
| indítás utáni 443–575 ms + 155–194 ms-os feladat | 11/11 futásban | 0/3 |
| játékfázis leghosszabb feladat (ms) | 205 (229) | 133 |
| játékfázis (40 s) hosszú feladat db / ms | 8 / 725 (18 / 1399) | 13 / 921 |
| indítógomb látható (ms a navigációtól) | 2508 (2610) | 2657 |
| betöltés + menü hosszú feladat össz. (ms) | 2077 | 3104 |

Változatok (mind mérve): v2 = csak a `dispose` elhagyása → nincs változás (a fordított program első rajza drága maradt);
v3 = + egy valódi rajzolás azonnal a fordítás után → indítás 834 → 258 ms, de az indítógomb ~1,2 s-mal később jelent meg;
v4 = `requestIdleCallback` → még mindig ~0,9 s késés; v5 = 1,5 s késleltetés + tétlen idő → az indítógomb ideje változatlan.

Értékelés: az indítás-kori (K.4/8 szerinti „elemépítés”) hosszú feladatok megszűntek, a játék közbeni leghosszabb
~200 → ~130 ms. NEM teljesült (mért maradék): 4× lassításon terhelt gépen a játékfázisban továbbra is 2–28 db 50–130 ms-os
képkocka marad — a profil szerint ezek állandósult rajzolási költségek (three.js `render` + bloom utófeldolgozás, ~63
rajzhívás / képkocka, ANGLE natív idő), nem egyszeri munka; a ~10 s-nál jelentkező ~120 ms-os képkocka oka nem azonosított
(rajzolás-oldali natív idő). A betöltés + menü alatti munka ~1 s-mal nőtt (az előmelegítő rajzolás a menü olvasási idejében
fut, nem az interakció útján). Következő lépés: rajzhívás-csökkentés (a hajó ~20 mesh-e összevonva, a POOL InstancedMesh-ei)
és a bloom felbontásának mérése 4× lassításon.
