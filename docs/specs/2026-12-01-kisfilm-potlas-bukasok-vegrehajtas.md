# KISFILM-POTLAS-BUKASOK végrehajtás

Terv: `docs/specs/2026-12-01-kisfilm-potlas-bukasok.md`. Ág: `fix/kisfilm-potlas-bukasok`. Egy PR (a diff < 400 sor).

1. RED: `tests/kisfilm-potlas-bukasok.test.ts` — (a) számjegyes, kimondva hosszú forgatókönyvnél a hang ELŐTT egy rövidítő hívás
   megy, a hang a rövidített szövegből készül és a kisfilm elkészül; (b) sémabukott válasz javító promptja tartalmazza a `say`
   lépés-/összhossz-hibát; (c) 3 kör után csak hosszhiba → célzott rövidítő kör, a kisfilm elkészül; (d) a becslés együtthatói.
2. Kód: `server/lesson-clips-code.ts` — `estimateNarrationMs`, `CODE_NARRATION_BUDGET_MS`, `shortenCodeSays` (egy hívás,
   visszaellenőrzés), `writeCodeDraft` hossz-segítség nyers JSON-ból + utolsó célzott kör, `makeChapterCodeClip` hang előtti kapu.

| Parancs | Várt kimenet |
|---|---|
| `node --import tsx --test tests/kisfilm-potlas-bukasok.test.ts tests/lesson-clips-code.test.ts tests/kisfilm-ujrahang.test.ts` | `fail 0` |
| `npx tsc --noEmit -p .` + `npm run check:test` | hiba nélkül |
| `npx eslint server/lesson-clips-code.ts tests/kisfilm-potlas-bukasok.test.ts` | tiszta |
| `node scripts/qa/gates/preflight.mjs --body-file D:/tmp/kpb-body.tpl` | zöld |

Élő érvényesítés (fő session, merge után): a futó pótlás következő köre (`futtat3.sh` friss főágat húz) — a 75 s-os és a
hosszbukások száma a `run-v3-2.log`-ban.
