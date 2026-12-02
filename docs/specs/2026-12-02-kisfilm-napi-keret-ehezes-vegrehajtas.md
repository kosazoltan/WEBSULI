# KISFILM-NAPI-KERET-EHEZES végrehajtás

Terv: `docs/specs/2026-12-02-kisfilm-napi-keret-ehezes.md`. Ág: `fix/kisfilm-napi-keret`. Egy PR.

1. RED: `tests/lesson-clip-worker.test.ts` — a szerver köre `producer: "server"`-rel ír; az 5 napos kisfilm nélküli lecke
   gyártást kap; `tests/lesson-clips-db.integration.ts` — `lessonsToday()` csak a szerver sorát számolja, migráció = séma.
2. Kód: migráció `0051_lesson_clip_producer.sql`, `shared/schema.ts`, `server/lesson-clips.ts` (`ClipProducer`,
   `CLIP_CATCHUP_DAYS`, `runClipRound`, `makeAndStoreCodeClip`), `server/lesson-clips-db.ts` (`upsert`, `lessonsToday`,
   `freshLessons` korlát), `scripts/kisfilm-kod-potlas.mts` (`backfill`), `scripts/kisfilm-ujrahang.mts` (`revoice`).

| Parancs | Várt kimenet |
|---|---|
| `node --import tsx --test tests/lesson-clip-worker.test.ts tests/lesson-clips-code.test.ts tests/lesson-clip-shutdown.test.ts` | `fail 0` |
| `nehez.sh npm.cmd run test:learning-db` (eldobható Postgres, a kisfilm-integráció is) | `fail 0` |
| `npx tsc --noEmit -p .` + `npm run check:test` | hiba nélkül |
| eslint a változott fájlokra | tiszta |
| `node scripts/qa/gates/preflight.mjs --body-file D:/tmp/knk-body.tpl` | zöld |

Élő érvényesítés (fő session, merge + deploy után): `SELECT producer, count(*) FROM lesson_clips WHERE updated_at > now() -
interval '1 day' GROUP BY 1` — a szerver sorai `server`-ek; a jelentésben listázott friss lecke(k) kisfilm-sort kap(nak).
