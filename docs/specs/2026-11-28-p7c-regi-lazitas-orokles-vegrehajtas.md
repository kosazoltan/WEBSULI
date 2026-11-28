# Végrehajtás: a csak-bank javítás örökli a régi bankterv lazítását

Terv: docs/specs/2026-11-28-p7c-regi-lazitas-orokles.md

## Lépések

1. RED: `tests/practice-bank-repair.test.ts` — `inheritLegacyRelaxation` egységteszt (öröklés `keepLegacy` mellett; nincs öröklés
   nélküle / lazítatlan előzménynél).
2. Kód: `experience-builder.ts` — a tiszta függvény és hívása közvetlenül a `bankPlanSchema.parse(planLessonBank(lesson))` után.
3. Ellenőrzés: célzott tesztek, `npx tsc --noEmit`; élő ellenpróba a `40309069` leckén (egy csak-bank futás, DB-írás nélkül).

## Állapot

- [ ] RED
- [ ] kód
- [ ] élő ellenpróba
