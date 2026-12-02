# Kérdésbank S2 — végrehajtás

Terv: docs/specs/2026-12-02-kerdesbank-s2.md

Ág: `perf/kerdesbank-s2`, munkafa `.claude/worktrees/kerdesbank-s2`. Feladat-DB: P009-S2.

## Lépések
1. docs (ez + terv).
2. RED: `tests/quiz-bank-url.test.ts` (R1 + forrásőr R2/R3).
3. Kód: `client/src/lib/quizBankUrl.ts`, `BlockCraftQuiz.tsx`, `TsunamiEscapeEnglish.tsx`.
4. Kapuk + Slow 4G mérés (ELŐTTE = origin/main build, UTÁNA = ág build), számok ide.

## Eltérés a tervtől
- Az „olcsó lenyomat-lekérdezés” az S1-ben elkészült (`quizBankFingerprint`, md5 `id:xmin`; 304-nél nincs építés) — itt
  nincs szerverváltozás.
