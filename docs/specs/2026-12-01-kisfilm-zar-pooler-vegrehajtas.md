# KISFILM-KODBOL K5c — a kisfilm-zár a Neon-pooler mögött beragad (végrehajtás)

Terv: docs/specs/2026-11-30-kisfilm-kodbol.md

## Mért hiba (2026-12-01)
A pótlás „a kisfilm-zár 10 percig foglalt” okkal állt meg, és 15 percig egyetlen kisfilm sem készült (sem a szkript, sem a szerver).
`pg_locks` (advisory, kulcs 732031110): a zárat egy `pgbouncer` alkalmazásnevű, `idle` háttér-folyamat tartotta, amelynek utolsó
lekérdezése egy egészen más modulé volt. Ok: a `DATABASE_URL` a Neon pooler (`-pooler` host, tranzakció-módú pgbouncer); a
munkamenet-szintű `pg_try_advisory_lock` és a `pg_advisory_unlock` különböző szerver-folyamatra kerülhet, így a zár egy
megosztott háttér-folyamaton ragad, amíg az újra nem indul. A beragadt folyamatot `pg_terminate_backend`-del engedtük el.

## Javítás
- `server/lesson-clips-db.ts` `exclusive`: pooleres címnél (`-pooler.` a hostban) a zár egy KÜLÖN, közvetlen (pooler nélküli)
  kapcsolaton fut (`clipLockUrl`), a munka végéig nyitva; a kapcsolat zárásakor a zár biztosan elenged (összeomlásnál is).
  Pooler nélküli címnél a régi út marad.
- `server/db.ts`: a kapcsolati SSL-beállítás közös függvényből (`dbSslOptions`), hogy a zár-kapcsolat ugyanúgy csatlakozzon.

## Ellenőrzés
- `node --import tsx --test tests/clip-lock-url.test.ts`.
- Élő: a pótlás újraindítása után a `pg_locks` advisory-sora a pótló saját (nem pgbouncer) kapcsolatáé, a munka után eltűnik.
