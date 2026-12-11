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

## Mérés (2026-12-02, valós Chrome, CDP Slow 4G + 4× CPU, 393×852 telefon-nézet, 3. évfolyam, élő API csak olvasó GET-tel)
Parancs (a `source/`-ból): `node scripts/perf/measure-game-frames.mjs --out D:/tmp/s2-meres --gpu real --view phone --cpu 4
--rep 1 --game block-craft-quiz --net slow4g --grade 3 --label before|after [--local dist/public]`. A `--grade` kapcsoló ebben a
szeletben került a mérőbe (az évfolyam a lap betöltése előtt a localStorage-be).

| | ELŐTTE (élő main) | UTÁNA (ág, helyi build) |
|---|---|---|
| kért URL | `/api/games/quiz-bank/block-craft-quiz` | `/api/games/quiz-bank/block-craft-quiz?classroom=3` |
| a bank-válasz a ~60 s-os mérés alatt | NEM ért be (7,9 MB a 12,8 MB-ból letöltve, nincs `json` bejegyzés) | beért: 7,7 s alatt, 0,98 M karakter, parse 4,9 ms |
| hálózati méret (curl, gzip) | 3 381 580 B (kibontva 12,8 MB) | 252 744 B (kibontva 1,0 MB) — −92,5% |
| Szökőár (curl, gzip) | 3 382 324 B | 252 736 B |

Megjegyzés: a helyi (`--local`) futásban a mérő az /api választ továbbítva, tömörítés nélkül adja át (enc ≈ dec 1,0 MB) — élesben a
gzip-es 253 KB megy át, tehát a valós Slow 4G-s idő ennél rövidebb. A hosszú feladatok összege UTÁNA nagyobb (2748 ms vs
1722 ms), mert ELŐTTE a bank a mérés végéig meg sem érkezett (nem volt mit feldolgozni) — nem romlás.

## Ellenőrzés
- `node --import tsx --test tests/quiz-bank-url.test.ts` → 3 pass (RED: ERR_MODULE_NOT_FOUND).
- `npx tsc --noEmit -p .` → 0; preflight (check:test, eslint) → a PR-leírásban.

## Review-javítás (2026-12-09)
1. docs: terv R5/R6 (HTTP-hiba nem sikeres üres bank; `signal`).
2. RED: `tests/quiz-bank-url.test.ts` R5 (valódi `QueryClient`, 10 perces `staleTime`: 500 után nincs gyorsítótárazott adat, a
   második lekérés a hálózathoz fordul) + R6 forrásőr.
3. Kód: `fetchQuizBank` a `quizBankUrl.ts`-ben, a két lap ezt hívja a query `signal`-jával.
