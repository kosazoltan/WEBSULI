# Végrehajtás: a csak-bank javítás örökli a régi bankterv lazítását

Terv: docs/specs/2026-11-28-p7c-regi-lazitas-orokles.md

## Lépések

1. RED: `tests/practice-bank-repair.test.ts` — `inheritLegacyRelaxation` egységteszt (öröklés `keepLegacy` mellett; nincs öröklés
   nélküle / lazítatlan előzménynél).
2. Kód: `experience-builder.ts` — a tiszta függvény és hívása közvetlenül a `bankPlanSchema.parse(planLessonBank(lesson))` után.
3. Ellenőrzés: célzott tesztek, `npx tsc --noEmit`; élő ellenpróba a `40309069` leckén (egy csak-bank futás, DB-írás nélkül).

## Állapot

- [x] RED (0/1 a függvény nélkül)
- [x] kód: `practice-bank-repair` 8/0, kapcsolódó 97/0, `tsc` 0
- [x] élő ellenpróba: `40309069` csak-bank javítás a javítással SIKERES (41 hívás, 512k be / 206k cache / 117k ki ≈ 3,6 USD;
  a kvíz alkalmazó aránya 50/120 → 72/120); a javítás nélkül ugyanez a lecke a végső sémán bukott (42 hívás, ≈ 3,5 USD).
