# P-054 J5 — borító-újrapróba tartós számlálója

Feladat-DB: P-054, terv: `docs/specs/2026-11-19-websuli-potlasok-terv.md` I-5. Tulajdonosi döntés (2026-12-02, űrlap): „Indítsd:
a futás előtt száraz próbát csinálsz, és az éles adathoz csak olvasásra nyúlsz, ahol lehet”.

## Probléma (mérve, kódolvasással)
Az automatikus leckeborító-söprés (`source/server/lesson-covers.ts`, 10 percenként) a sikertelen borítókulcsot csak a folyamat
memóriájában (`WorkerState.failed`) jegyzi, és ezt minden nap ÉS minden újraindításkor (deploy) üríti. Egy tartósan bukó lecke
(pl. a minőségkapu mindig feliratos képet talál) így minden nap / deploy után újra 2 fizetős képhívást kap — korlát nélkül.

## Termék-belépő
`runCoverRound` → `coverRoundLocked` (`source/server/lesson-covers.ts`), a `startLessonCoverWorker` háttérfolyamatból.

## Megoldás
- Új tábla (additív, idempotens migráció `source/migrations/0050_lesson_cover_failures.sql`):
  `lesson_cover_failures(cover_id PK, failures int, last_error text, last_failed_at timestamptz)`.
- `CoverStore` három új (opcionális) művelete: `failureCounts()` (kulcs → bukásszám), `recordFailure(id, error)` (atomikus +1,
  visszaadja az új számot), `clearFailure(id)` (sikeres borító után a sor törlődik).
- `coverRoundLocked`: a kihagyott kulcsok = a napi memóriabeli lista ∪ a tartósan `MAX_COVER_FAILURES` (= 3) bukott kulcsok.
  A kör után minden bukott kulcs `recordFailure`-t kap; a 3. bukásnál egyszer `logger.warn("[lesson-covers] tartósan kihagyva …")`.
  Sikeres borító → `clearFailure`.
- Visszaállítás (kézi): a sor törlése a `lesson_cover_failures`-ból → a következő söprés újra próbálja.

## Szintetikus szerződéses teszt
`source/tests/lesson-cover-failures.test.ts` (memóriabeli tároló, hálózat nélkül): bukás → számláló +1; a napváltás és az új
`WorkerState` (újraindítás) után a 3-szor bukott kulcs NEM kap képhívást; 2 bukás után még kap; siker törli a számlálót;
tároló a művelet nélkül (régi alak) = a régi viselkedés.

## Nem cél
- A minőségkapu vagy a képgenerálás változtatása. Éles adatírás a fejlesztés során nincs; a migráció a központi deploykor fut.
