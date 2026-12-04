# JM7c-2a — felmérés — végrehajtás

Terv: docs/specs/2026-12-02-jm7c2a-felmeres.md

Ág: `docs/jm7c2a-felmeres`, munkafa `.claude/worktrees/jm7c2a`. Feladat-DB: P-019 → P019-JM7C2A. Csak dokumentáció
(kódváltozás nincs).

## Lépések
1. `git grep` a `req.user` / `isAuthenticated` használatára a `server/` alatt (80 találat, `origin/main` 1447b45b).
2. Minden találathoz a legközelebbi útvonal-deklaráció + a router felcsatolása (admin-őr alatt / nyilvános).
3. A nem admin függőségek táblázata (F1–F10) + a JM7c-2b / 2c szeletek pontosítása; a P-019 al-tételei a feladat-DB-ben.

## Eltérés a tervtől
A forrásterv a JM7c-2-t egy szeletnek írja; itt a „(1) felmérés” lépése önálló, csak-docs szelet (a P-019 L méretű, a JM7c-2
biztonsági review-köteles).
