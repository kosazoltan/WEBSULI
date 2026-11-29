# Végrehajtás: kisfilm — a kezdőkép-kapu üres válasza

Terv: docs/specs/2026-11-28-kisfilm-qa-ures-valasz.md

1. `server/lesson-clips-providers.ts`: `frameQaVerdict(ask)` (legfeljebb 2 kérdés, csak olvashatatlan válasznál), a `check` ezt hívja, keret 900.
2. Teszt: `tests/lesson-clip-qa-verdict.test.ts`.
3. Ellenőrzés: kapcsolódó kisfilm-tesztek 54/0, tsc 0.
