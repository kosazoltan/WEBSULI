# P-054 J10 (1. lépés, K-08) — az éles adatbázis megőrzési leltára (csak olvasás)

Feladat-DB: P-054, terv: `docs/specs/2026-11-19-websuli-potlasok-terv.md` I-5 és a végrehajtási jegyzet: „J10 első lépése (K-08):
csak olvasó leltár az éles DB tábláinak növekedéséről és a megőrzési szabályokról — futtatás csak jóváhagyott olvasó hozzáféréssel;
törlés NINCS”. Tulajdonosi döntés (2026-12-02, űrlap): „Indítsd: … az éles adathoz csak olvasásra nyúlsz, ahol lehet”.

## Probléma (mérve, csak olvasva, 2026-12-02)
`pg_stat_user_tables` szerint a legnagyobb táblák: `lesson_clip_media` 10 934 sor / 1465 MB, `studio_jobs` 285 / 136 MB,
`design_assets` 661 / 64 MB, `lesson_workflow_runs` 374 / 30 MB, `material_improvement_backups` 355 / 18 MB. Nincs egy helyen
rögzítve, melyik tábla nő korlát nélkül és melyiknek van megőrzési szabálya (söprés / törlés) — a K-08 („a szemét ne
termelődjön”) és a J10 éjszakai invariáns-söprés ehhez a leltárhoz igazodik.

## Termék-belépő
Csak olvasó mérőszkript: `source/scripts/measure/db-retention-inventory.mts` (`withReadOnlyDb`, `BEGIN READ ONLY`).

## Megoldás
- `source/scripts/measure/retention-lib.ts` (tiszta):
  - `RETENTION_RULES`: a kódban IGAZOLT megőrzési szabályok táblánként, forrás-hivatkozással (pl. `improved_html_files` —
    `server/cleanupImprovedFiles.ts`, 7 napnál régebbi alkalmazott; `advent_progress` — `server/advent/store.ts` eszközsorok
    lejárata; `player_auth_codes` — `server/player/account-store.ts` törlés; `lesson_result_pending` —
    `server/lesson-result-combine.ts`; `lesson_clip_media` — `server/lesson-clips-db.ts` cserélt média; `session` —
    `connect-pg-simple` lejárat).
  - `CONTENT_TABLES`: tananyag / fiók táblák (leckék, térképek, fogalmak, kisfilmek, borítók, felhasználók) — a növekedés maga a
    termék, ezért `tartalom`, nem lelet.
  - `classifyRetention(stats, rules)`: táblánként `szabály` / `tartalom` / `nő-szabály-nélkül` (az utolsó 30 napban nőtt, nincs szabály) /
    `nagy-szabály-nélkül` (≥ 50 MB, nincs szabály) / `álló`; rendezett leletlista.
- `db-retention-inventory.mts`: `pg_stat_user_tables` (sor, méret) + a `created_at` oszlopos táblákra 7 / 30 napos új sorok és a
  legrégebbi sor kora; kimenet: konzol-táblázat + `docs/measurements/<nap>-db-retention.json`. Írás, törlés NINCS.
- Az éjszakai invariáns-söprés (J10 2. lépés) és bármilyen törlési szabály a leltár után, külön tulajdonosi döntéssel (új tétel).

## Szintetikus szerződéses teszt
`source/tests/retention-lib.test.ts`: osztályozás szintetikus statisztikán (szabályos, növő szabály nélkül, nagy szabály nélkül,
álló), rendezés, a szabálytábla minden forrásfájlja létezik a repóban.
