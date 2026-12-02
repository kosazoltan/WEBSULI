# P-054 J10B — megőrzési javaslat a szabály nélkül növő táblákra (csak javaslat, törlés NINCS)

Feladat-DB: P-054-J10B (szülő P-054). Előzmény: J10 1. lépés (#792, `docs/measurements/2026-12-02-db-retention.json`,
`source/scripts/measure/retention-lib.ts`). Tulajdonosi döntés (2026-12-02, űrlap): „Adattípusonként javasolj megőrzési időt, és
az űrlapon jóváhagyom, mielőtt bármit törölnél”. Ez a dokumentum a JAVASLAT; a végrehajtó söprés kódja kikapcsolva érkezik
(alapérték `off`, `dry-run` csak számol), és egyetlen szabály sincs jóváhagyva — éles törlés ebben a PR-ban NEM lehetséges.

## Mérés (élő DB, csak olvasva, `livedb.sh` `default_transaction_read_only=on`, 2026-12-02 13:15 CET)
`pg_stat_user_tables` + táblánkénti kor-eloszlás (`created_at` / `updated_at` / `viewed_at` / `last_seen_at`) és mezőméret
(`pg_column_size`). A jsonb-részkulcsok mérete NYERS (tömörítetlen) érték; a `studio_jobs` befejezett, 30 napnál régebbi
jobjainál a tárolt `output` 63 MB, a nyers 133 MB (arány ≈ 0,47) — a tárolt felszabadulást ezzel becsüljük.

| tábla | teljes méret | sor | ≤30 nap | 30–90 nap | >90 nap |
|---|---|---|---|---|---|
| studio_jobs | 141 MB | 286 | 70 | 216 | 0 |
| lesson_workflow_runs | 30 MB | 377 | 96 | 281 | 0 |
| material_improvement_backups | 18 MB | 358 | 180 | 178 | 0 |
| material_views | 2,1 MB | 5112 | 6 | 2934 | 2172 |
| ai_generation_requests | 1,1 MB | 37 | 13 | 24 | 0 |
| lesson_skill_audits | 0,5 MB | 391 | 97 | 294 | 0 |
| one_step_runs | 0,4 MB | 378 | 82 | 296 | 0 |
| error_logs (last_seen_at) | 0,36 MB | 132 | 111 | 21 | 0 |
| lesson_attempts | 0,35 MB | 9 | 9 | 7 | 0 |
| email_logs | 0,3 MB | 1087 | 556 | 249 | 282 |
| scheduled_jobs | 0,26 MB | 463 | 285 | 178 | 0 |
| learner_newsletters | 0,25 MB | 176 | 120 | 56 | 0 |
| lesson_result_emails | 0,14 MB | 136 | 129 | 7 | 0 |
| task_results | 0,14 MB | 106 | 104 | 2 | 0 |
| concept_results | 0,08 MB | 11 | 11 | 13 | 0 |
| arbiter_verdicts | 0,07 MB | 61 | 57 | 4 | 0 |
| review_events | 0,06 MB | 1 | 1 | 0 | 0 |
| games_catalog | 0,03 MB | 1 | 1 | 0 | 0 |

Részletek: `studio_jobs.output` kulcsonként (nyers): `singleRun` 112 MB (ebből `conversation` 112 MB), `lesson` 44 MB,
`experienceCheckpoint` 38 MB, `answerKeyArchive` 11 MB, `catalog` 11 MB. Befejezett job (`output ? 'htmlFileId'`) 270, ebből
30 napnál régebbi 210 — ezek `conversation`-je 57 MB nyers ≈ 27 MB tárolt. `lesson_workflow_runs`: a `checkpoints` 15 MB, de
96 % a 30 napon belüli `done` futásoké; a 30 MB és a ~16 MB adat különbsége holt hely (TOAST-csere) — az autovacuum
újrahasznosítja. `material_improvement_backups`: 223 eredeti fájl, fájlonként legfeljebb 3 mentés.

## Javaslat (jóváhagyásra)
Elv: tanulói eredmény és audit SOHA nem törlődik (fióktörléskor csak anonimizálható); a gyártás költségmérése (`model`,
`tokens_in/out`, `telemetry`) megmarad; javítás-visszaállításhoz az utolsó verziók megmaradnak; csak a folytatáshoz szükséges,
de befejezés után használhatatlan nagy mezők és az átmeneti / személyes naplók kapnak határidőt.

| tábla | javasolt megőrzés | indoklás (mire használja a kód) | felszabaduló hely most |
|---|---|---|---|
| studio_jobs | sor SOHA; `output.singleRun.conversation` ürítése a befejezett (`htmlFileId`) jobokon 30 nap után | a beszélgetés csak a megállt gyártás folytatásához kell (`singleRunResumable`: `htmlFileId` mellett hamis); a `lesson`, `experienceCheckpoint`, `openingForm` (sorozat-változatosság, `loadPreviousSeriesVariety`), `telemetry` és a token-oszlopok (költségmérés) maradnak | 210 job, ≈ 27 MB (57 MB nyers) |
| lesson_workflow_runs | sor SOHA; `checkpoints` ürítése `done`/`error` futáson 30 nap után | a sor a gyártás auditja és a job-kapcsolat; a checkpoint csak futó / várakozó folytatáshoz kell | ≈ 0,2 MB most; a 12 MB friss `done` 30 napon belül éri el |
| material_improvement_backups | fájlonként az utolsó 3 mentés + minden 30 napon belüli MARAD; a többi törölhető | javítás-visszaállítás (`storage.ts`, `pipeline-store.ts`) | 0 (ma max. 3/fájl) — növekedési plafon |
| material_views | sor marad (statisztika); 365 nap után `user_id` + `user_agent` ürítése | nézettség-számláló, megtekintés-dedup (`view-dedup.ts`) | ≈ 0 (235 sor anonimizálás) |
| ai_generation_requests | `done`/`error` sor törlése 30 nap után | webkutatás-job átmeneti tára (`web-research-job-store.ts`) | 24 sor ≈ 0,6 MB |
| lesson_skill_audits | SOHA | lecke-készség audit | 0 |
| one_step_runs | `done`/`error`/`parked` törlése 180 nap után | futásállapot; a piszkozat-választó csak a friss futást nézi | 0 |
| error_logs | törlés 90 nappal a `last_seen_at` után | személyes adat (`user_email`, `request_body`); hibakövetés friss adaton | 0 |
| lesson_attempts | SOHA (tanulói eredmény; csak anonimizálható) | eredmény-statisztika (`refresh-outcomes.mts`) | 0 |
| email_logs | törlés 365 nap után | kézbesítési napló, címzett e-mail (`resend.ts`) | 93 sor ≈ 0,02 MB |
| scheduled_jobs | `done`/`failed`/`cancelled` törlése 90 nap után | ütemezett publikálás; lezárt sor csak napló | 0 |
| learner_newsletters | sor marad; `delivered_to` ürítése 180 nap után | napi dedup + statisztika; a cím személyes adat | 0 |
| lesson_result_emails | SOHA (tanulói eredmény) | eredménylevél-jelölés | 0 |
| task_results | SOHA (tanulói eredmény) | feladat-eredmény statisztika | 0 |
| concept_results | SOHA (tanulói eredmény) | jutalom / kupon (`rewards/*`) | 0 |
| arbiter_verdicts | SOHA | döntőbíró-gyorsítótár: fizetős hívást spórol | 0 |
| review_events | SOHA (tanulói ismétlés) | ismétlési napló | 0 |
| games_catalog | SOHA (tartalom) | játékkatalógus | 0 |
| lesson_result_pending | meglévő szabály (kézbesítés után mezőürítés) | `lesson-result-sweeper.ts` | — |

Összesen azonnal ≈ 28 MB tárolt adat szabadulna fel (a 141 MB `studio_jobs`-ból ≈ 27 MB); a többi szabály a növekedést
korlátozza. A fájlméret VACUUM FULL nélkül nem csökken — a felszabadult helyet az autovacuum újrahasznosítja (VACUUM FULL
zárolna, NEM javasolt).

## Időoszlop nélküli táblák (növekedés nem mérhető)
`subject_memory_events` (1069 sor), `lesson_skill_lessons` (492), `subject_memory_cards` (195), `catalog_item_outcomes` (25),
`arbiter_daily_usage` (6), `_drizzle_migrations` (14) és a többi J10-leltárbeli „növekedés-ismeretlen” tábla: nincs söprési
szabály; javaslat: előbb `created_at` oszlop (alapérték `now()`), 30 nap mérés, utána szabály.

## DÖNTÉS-KELL (tulajdonosi űrlap)
1. Táblánként: elfogadod-e a javasolt megőrzést (a fenti táblázat), vagy hosszabbat (pl. 30 → 90 nap, 365 → soha)?
2. Tanulói eredmény: marad a „SOHA, fióktörléskor anonimizálás”, vagy 2 év inaktivitás után anonimizálás?
3. Söprés indítása: előbb `RETENTION_SWEEP=dry-run` 2 hétig (javasolt), utána a jóváhagyott szabályok élesítése külön PR-ban.

## Végrehajtó kód (ebben a PR-ban, kikapcsolva)
- `source/server/retention-sweep.ts`: `RETENTION_POLICIES` (a fenti nem-SOHA sorok, mind `approved: false`),
  `NEVER_PURGE_TABLES` (a SOHA sorok), `retentionSweepMode(env)` (`RETENTION_SWEEP` = `off` alapérték / `dry-run` / `apply`,
  ismeretlen → `off`), `runRetentionSweep` (befecskendezett lekérdező; `dry-run`: csak `SELECT count / sum(pg_column_size)`,
  READ ONLY tranzakcióban; `apply`: CSAK `approved: true` szabályon, kötegelt `LIMIT`-tel — ma nincs ilyen), és
  `startRetentionSweeper` (induláskor + 24 óránként, E2E-ben nem, `off` módban el sem indul).
- Bekötés: `server/index.ts` éles ágában, a többi söprő mellett.
- Jóváhagyás után: külön PR állítja a jóváhagyott szabályt `approved: true`-ra (a teszt ma rögzíti, hogy egy sincs jóváhagyva),
  és a tulajdonos állítja a Render env-ben a `RETENTION_SWEEP` értékét (`dry-run` → mérés a naplóban → `apply`).

## Szintetikus szerződéses teszt
`source/tests/retention-sweep.test.ts`: mód-feldolgozás (alapérték `off`, ismeretlen → `off`); `off` módban nincs lekérdezés;
`dry-run` csak `SELECT`-et küld; `apply` jóváhagyatlan szabályon nem ír; jóváhagyott szintetikus szabályon kötegelt írás; egyetlen
szabály sem célozza a SOHA-táblákat; ma egy szabály sincs jóváhagyva; a `studio_jobs` szabály csak a befejezett jobokat és a
`conversation` mezőt érinti.
