# P-054 J7 — éles írásőr a helyi író szkriptekre

Feladat-DB: P-054, terv: `docs/specs/2026-11-19-websuli-potlasok-terv.md` I-5. Tulajdonosi döntés (2026-12-02, űrlap): „Indítsd:
a futás előtt száraz próbát csinálsz, és az éles adathoz csak olvasásra nyúlsz, ahol lehet”.

## Probléma (mérve, kódolvasással)
A helyi író szkriptek (`scripts/catalog/import.mts`, `catalog/refresh-outcomes.mts`, `content-review/proofread.mts`,
`design-assets/backfill-lesson-art.mts`, `design-assets/pin-lesson-covers.mts`, `memory/backfill.mts`) mind a
`scripts/lib/read-only-db.ts` `withWriteTransaction`-jén írnak. Az írást egyedül a szkript saját kapcsolója (`--write` / a
`--dry-run` hiánya) választja el: ha a `DATABASE_URL` (pl. a `source/.env`-ből) az éles Neon-címre mutat, egy elgépelt kapcsoló
vagy egy másik szkriptnek szánt parancs azonnal élesben ír. Nincs szkript- és napszintű, szándékos megerősítés.

## Termék-belépő
`withWriteTransaction` (`source/scripts/lib/read-only-db.ts`) — minden fenti író szkript egyetlen kapuja.

## Megoldás — `source/scripts/lib/prod-write-guard.ts`
- `dbTarget(url)`: `local` (localhost, 127.0.0.1, ::1, host.docker.internal) / `remote` (minden más) — a cím nem kerül kiírásra,
  csak a gazdanév maszkolt alakja (`ep-***.neon.tech`).
- `prodWriteVerdict({ url, env, script, now })`: helyi cél → engedély; távoli cél → csak ha `WEBSULI_PROD_WRITE` pontosan
  `<szkriptnév>@<mai nap, Europe/Budapest, ÉÉÉÉ-HH-NN>` (pl. `pin-lesson-covers@2026-12-02`). Más szkript, más nap, hiányzó
  érték → elutasítás a pontos teendővel.
- `assertProdWriteAllowed(...)`: elutasításnál `ProdWriteRefused` dobás KAPCSOLÓDÁS ELŐTT; engedélyezett távoli írásnál egy
  `[ÉLES-ÍRÁS]` sor a stderr-re (szkript, maszkolt gazdanév).
- Bekötés: `withWriteTransaction` első lépése; a szkriptnév a futó fájl neve (`process.argv[1]`, kiterjesztés nélkül).

## Szintetikus szerződéses teszt
`source/tests/prod-write-guard.test.ts`: célosztályozás; helyes / más szkriptre / tegnapra szóló / hiányzó token; a
Budapest-nap UTC-éjfél körül; a hibaüzenetben nincs jelszó és teljes gazdanév; `withWriteTransaction` távoli címre token nélkül
kapcsolódás ELŐTT dob (nem létező gazdanévvel, hálózat nélkül).

## Nem cél / maradék
- A szerver `db`-jén író egyszeri szkriptek (pl. `content-fix/apply-text-fix.mts`) nem a `withWriteTransaction`-t használják —
  ezekre a bekötés külön szelet (feladat-DB-be felvéve).
