# KISFILM-POTLAS-MARADEK végrehajtás

Terv: `docs/specs/2026-12-02-kisfilm-potlas-maradek.md`. Ág: `fix/kisfilm-potlas-maradek`. Egy PR.

1. RED: `tests/kisfilm-potlas-maradek.test.ts` — `clipTodo` `maxAttempts` paraméter, `clipBackfillMaxAttempts`.
2. Kód: `server/lesson-clips.ts` (`clipTodo` paraméter, `clipBackfillMaxAttempts`), `scripts/kisfilm-kod-potlas.mts`
   (`--max-attempts`).
3. Futtató (repón kívül): `D:/tmp/kisfilm-kodbol-potlas/futtat4.sh` (`--dry` szárazon ellenőrizve).

| Parancs | Várt kimenet |
|---|---|
| `node --import tsx --test tests/kisfilm-potlas-maradek.test.ts tests/lesson-clips-code.test.ts tests/lesson-clip-worker.test.ts` | `fail 0` |
| `npx tsc --noEmit -p .` + `npm run check:test` | hiba nélkül |
| eslint a változott fájlokra | tiszta |
| `node scripts/qa/gates/preflight.mjs --body-file D:/tmp/kpm-body.tpl` | zöld |
| `bash D:/tmp/kisfilm-kodbol-potlas/futtat4.sh --dry` | lista, fizetős hívás nélkül |
