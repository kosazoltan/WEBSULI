# Kérdésbank S2 — a lapok az évfolyam-változatot kérik (P-009, kanban #71 / #149)

Forrás: `docs/specs/2026-11-17-kerdesbank-karcsusitas.md` (JÓVÁHAGYVA) és a végrehajtás „S2 — lapok” pontja
(`docs/specs/2026-11-17-kerdesbank-karcsusitas-vegrehajtas.md` 90. sor); T-4 a pótlások végrehajtásában. Feladat-DB: P-009 →
P009-S2. Az S1 (szerver: ETag/304, `?classroom=` változat, könnyű `id:xmin` lenyomat, `isPlayableQuestion` gyorsítótár) a mainen.

## Állapot (mért, `origin/main` 1447b45b)
- A szerver kész: `GET /api/games/quiz-bank/:gameId?classroom=N` (0–12) a kupon-játékoknak évfolyam-változatot ad
  (`gameQuizBankService.ts` `buildVariant`), a lenyomat-lekérdezés (`quizBankFingerprint`) az S1 óta a könnyű `id:xmin` md5 —
  304-nél sem épít (S1 DB-teszt). Az „olcsó lenyomat-lekérdezés” így a szerveren MEGVAN; ez a szelet a kliensoldal.
- A lapok még a TELJES bankot kérik: `BlockCraftQuiz.tsx` (`/api/games/quiz-bank/block-craft-quiz`, `staleTime` nélkül → minden
  fókuszváltáskor újrakér), `TsunamiEscapeEnglish.tsx` (`/api/games/quiz-bank/tsunami-english`); a Kockavadász a teljes bankot a
  kliensen még egyszer `isPlayableQuestion`-nel szűri egy memóban, amely a tananyag megérkezésekor is újrafut.

## Követelmények
- R1 Közös URL-képző `quizBankUrl(gameId, grade)` (`client/src/lib/quizBankUrl.ts`): érvényes egész évfolyamnál (0–12)
  `?classroom=<N>`, különben (null, NaN, tört, tartományon kívül) a paraméter nélküli teljes bank — a szerver 400-at adna.
- R2 `BlockCraftQuiz.tsx`: a bank-lekérdezés a `quizBankUrl("block-craft-quiz", userGrade)`-et kéri, `staleTime: 10 perc`; a
  `remote` ág külön memo `[bankData]`-ra, kliensoldali `isPlayableQuestion` NÉLKÜL (a szerver a `quizBankApiItem` előtt szűr); a
  tananyag-ág külön memo.
- R3 `TsunamiEscapeEnglish.tsx`: ugyanaz az URL-képző; a `splitBankItemsByTier` külön memo `[quizBankResponse]`-re (a tananyag
  megérkezése nem bontja újra a bankot).
- R4 A query-kulcs az URL (évfolyam-váltáskor új lekérdezés, a régi változat gyorsítótárban marad).

## Mérés (elfogadás)
- `source/scripts/perf/measure-game-frames.mjs --net slow4g` ELŐTTE / UTÁNA (helyi build, Kockavadász): a bank-válasz bájtja és a
  játszható állapotig eltelt idő; a mért számok a végrehajtási jegyzetbe.

## Elfogadás
- [ ] `tests/quiz-bank-url.test.ts`: R1 határesetek; őr: a két lap az URL-képzőt használja, a Kockavadász `remote` ága nem szűr újra,
  a Szökőár bank-bontása külön memo.
- [ ] A Kockavadász / Szökőár meglévő tesztjei zöldek; helyi e2e a két játék célzott specjére.
- [ ] Slow 4G mérés ELŐTTE / UTÁNA rögzítve.

## Nem cél
S3 (lusta letöltés) — csak az S2 mérése után, külön terv. A szerver változatlan.
