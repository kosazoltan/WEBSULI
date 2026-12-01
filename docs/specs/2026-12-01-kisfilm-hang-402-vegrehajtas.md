# KISFILM-HANG-402 — végrehajtás

Terv: docs/specs/2026-12-01-kisfilm-hang-402.md

## Lépések

1. RED: `source/tests/lesson-clip-hang-402.test.ts` — csonkolt fetch: Gemini 402 → `billingAbort` mellett `ClipAbortError` és
   nincs OpenAI-hívás; nélküle egyszeri `logger.error` + Nova; a pótló szkript `billingAbort: true`-val hívja a láncot.
2. Kód: `server/lesson-clips-providers.ts` (402-felismerés a hangláncban), `scripts/kisfilm-kod-potlas.mts` (billingAbort,
   megállási ok).
3. Ellenőrzés: egyfájlos teszt + a meglévő `lesson-clip-gemini-hang.test.ts`, `tsc`, `check:test`, eslint; lánc.

## Eltérés a tervtől

Nincs.
