# ADVENT-PONT-A végrehajtás — pont, gratulálás, dicsérő nézet, Adventi csillag

Terv: `docs/specs/2026-12-01-advent-pont.md`. Ág: `feat/advent-pont-a`. Egy PR (P1–P5): az alkalmazáskód-diff < 400 sor, ezért
az ajándék (P5) nem kapott külön ADVENT-PONT-B szeletet.

1. RED: `tests/advent-points.test.ts` — `shared/advent/points.ts` (`adventPoints`, `adventGiftEarned`, `ADVENT_POINTS_PER_DOOR`,
   `ADVENT_GIFT_POINTS`) és `buildAdventState(...).points` a tárolt, többkörös sorból; `tests/advent-calendar.spec.ts` új e2e esetek
   (gratulálás + pont, dicsérő újranyitás, 10 megoldásnál ajándék).
2. Szerver: `server/advent/routes.ts` — `buildAdventState` és `answerResult` a `points` mezővel; `shared/advent/contract.ts` típusok.
3. Kliens: `client/src/advent/Rewards.tsx` (pontsáv, gratulálás, dicsérő és ajándék párbeszédablak), `client/src/advent/sync.ts`
   (`applyAnswerResult` átviszi a pontot), `client/src/pages/AdventCalendar.tsx` bekötés, `client/src/advent/advent.css`
   (animáció csak transform / opacity, `prefers-reduced-motion` alatt kikapcsolva, nyomtatási nézet az oklevélhez).
4. A „bankból eltűnt kérdés” e2e második fele a megoldott ablakra már nem kér `/open`-t (P2): a dicsérő nézetet ellenőrzi.

| Parancs | Várt kimenet |
|---|---|
| `node --import tsx --test tests/advent-points.test.ts tests/advent-rules.test.ts` | `fail 0` |
| `npx tsc --noEmit -p .` + `npm run check:test` | hiba nélkül |
| `nehez.sh npm.cmd run test:e2e -- tests/advent-calendar.spec.ts` | minden eset zöld |
