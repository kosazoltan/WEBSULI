# FLAKE-REDACT-ARANY — a kitakaró elővágás-arány tesztje terhelés alatt ingadozik

## Tünet

> Az időadatok a CI-futás jelentéséből és helyi `D:/tmp` mérésekből származnak; a repóban nem ellenőrizhetők (UNVERIFIED).

12-13 14:13 a bcspawn lánc `gate:full` three-phase jobja bukott a `scripts/qa/gates/lib.test.mjs` „elővágás … legalább 8×
olcsóbb” tesztjén: korlátos 56 ms, főági 32 KB 411 ms (7,3×). Az ág a kitakaróhoz nem nyúl. Üresjáratban ugyanez 16–27×.

## Gyökérok

A korlátos (8 KB-os) mérés rövid (~20 ms); a 3 mérés legjobbja terhelt gépen egyetlen ütemezési kihagyással is
többszörösére nő, míg a 32 KB-os (~400 ms) oldal relatív zaja kicsi. Az arány így a terheléstől függ, nem a kódtól.

## Javítás

A korlátos oldal 15 mérés minimumát veszi (~0,3 s többlet), a 32 KB-os marad 3; a mintavétel felváltva történik (minden 5. korlátos minta után egy főági), így a két minimum összemérhető terhelésből jön; a 8× küszöb változatlan (nem gyengítés:
a minimum a belső költség becslője, több minta csak a zajt szűri).

## Nem-cél

- A `redact` kódja, a `REDACT_CAP` értéke és a 8× küszöb módosítása; más tesztek érintése.

## Elfogadás (EARS)

- WHEN az elővágás-arány teszt terhelt gépen fut, THE teszt SHALL a korlátos és a főági mintákat felváltva mérni, és a 8× küszöböt a minimumokra alkalmazni.
- IF a korlátos út valódi költsége a főági 1/8-át meghaladja, THEN a teszt SHALL bukni.

- Mérés 24 szálas CPU-terhelés alatt, 30 próba: best-of-3 vs best-of-15 bukásszáma (`D:/tmp/redact-arany-meres.mjs`).
- `node --test scripts/qa/gates/lib.test.mjs` zöld.
