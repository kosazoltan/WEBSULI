# K5d — munkamenet-szintű advisory-zár közös helperrel (pooler nélkül)

**Feladat:** K5D-ADVISORY-LOCK (szülő: KISFILM-KODBOL-POTLAS)
**Dátum:** 2026-12-01
**Állapot:** terv

## Gyökérok (mért, 12-01)

A kisfilm-pótlás 03:43-kor beragadt zár miatt leállt. A `pg_try_advisory_lock` / `pg_advisory_unlock` munkamenet-szintű zár;
a Neon pooler (`…-pooler.…`, tranzakció-módú PgBouncer) mögött a zárás és a feloldás más szerver-folyamatra kerülhet, így a
zár egy megosztott háttér-folyamaton ragad. #729 (K5c) csak a kisfilm-zárat tette közvetlen kapcsolatra. Ugyanez az
OSZTÁLYHIBA még két helyen él: `server/lesson-covers.ts` (borító-zár) és `server/routes.ts` (admin-users zár). A
tranzakciós `pg_advisory_xact_lock` NEM érintett (egy tranzakción belül a PgBouncer ugyanazt a folyamatot tartja).

## Cél

- Egyetlen helper (`server/db-advisory-lock.ts`): a munkamenet-szintű zár MINDIG saját, közvetlen (pooler nélküli) kapcsolaton
  fut; a munka végén feloldás + a kapcsolat lezárása (dobáskor is), így összeomlásnál a zár a kapcsolattal együtt elenged.
- A zárkapcsolat megszakadásakor a munka `AbortSignal`-t kap (K5c review T1 viselkedése megmarad).
- Mindhárom hely (kisfilm, borító, admin-users) a helpert használja.
- Őrteszt: nyers `pg_try_advisory_lock(` / `pg_advisory_lock(` / `pg_advisory_unlock(` a `server/` alatt csak a helperben.

## Nem-cél

- A tranzakciós (`*_xact_lock`) zárak átírása.
- A kisfilm-pótlás 1. kör bukásainak elemzése (külön lépés a KISFILM-KODBOL-POTLAS-on).

## EARS-elfogadás

- WHEN a cím Neon pooler, THEN a zár a `-pooler` nélküli közvetlen címen nyílik (host/hostaddr paraméter törölve).
- WHEN a zár nem szerezhető meg (try mód), THEN `null`, és a kapcsolat le van zárva.
- WHEN a munka dob, THEN feloldás és kapcsolatzárás után a hiba továbbmegy.
- WHEN a zárkapcsolat hibát jelez, THEN a munka jele (`signal.aborted`) igaz.
- WHEN a `server/` bármely más fájlja nyers munkamenet-szintű advisory-zárat hív, THEN az őrteszt bukik.

## Élő bizonyíték

12-01 (#729 után) `pg_locks` advisory sor: 0 — a beragadt zár már nincs; `pg_terminate_backend` nem kellett.
