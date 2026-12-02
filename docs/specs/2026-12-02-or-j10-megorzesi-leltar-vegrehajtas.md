# Végrehajtás: P-054 J10 (1. lépés) — megőrzési leltár

Terv: docs/specs/2026-12-02-or-j10-megorzesi-leltar.md

Ág: `feat/or-j10-megorzesi-leltar`, munkafa `.claude/worktrees/orj10` (origin/main).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/retention-lib.test.ts` — a még nem létező `scripts/measure/retention-lib.ts`-re.
3. Kód: `retention-lib.ts`, `db-retention-inventory.mts`.
4. Ellenőrzés: célzott teszt, tsc, check:test, eslint; élő futás CSAK OLVASVA (`withReadOnlyDb`, a DATABASE_URL csak erre a
   folyamatra: `D:/tmp/withlivedb.sh`), a kimenet `docs/measurements/2026-12-02-db-retention.json`.
5. Preflight, lánc (`LANC_NO_MERGE=1`).

## Következő lépés (új tétel)
J10 2. lépés: éjszakai invariáns-söprés + a leltár „nő-szabály-nélkül” tábláira megőrzési döntés (tulajdonosi űrlap).

## Review #792 javítás (2026-12-02)
- `lesson_result_pending`: a szabály mezőürítés (`graded` / `learner` a söprőben), nem sortörlés — új `kind` mező (`sortörlés` / `mezőürítés`); növekvő, csak mezőürítő tábla: `nő-csak-mezőürítés`.
- Ismeretlen növekedés (nincs beszúrási időoszlop): külön `növekedés-ismeretlen` állapot (a `?? 0` megszűnt); a mérés az első beszúrási időoszlopon fut (`created_at`, `viewed_at`, `started_at`, … — `INSERT_TIME_COLUMNS`), így a `material_views` és a `one_step_runs` már `nő-szabály-nélkül`.
- Három hiányzó, kódban igazolt sortörlő szabály: `learner_activity` (365 nap, napi cron, csak production), `advent_announcements` (korábbi évadok, advent-söprő), `player_ban_fingerprints` (12 hónap, élesben / `PLAYER_BAN_MAINTENANCE=on`).
- Élő újramérés (csak olvasás): `{"nő-szabály-nélkül":18,"nő-csak-mezőürítés":1,"nagy-szabály-nélkül":0,"növekedés-ismeretlen":12,"szabály":8,"tartalom":8,"álló":20}` → `docs/measurements/2026-12-02-db-retention.json`.
