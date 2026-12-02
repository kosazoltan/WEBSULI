# G-15a-1 — Aszteroida jelvényszöveg — végrehajtás

Terv: docs/specs/2026-12-02-g15a-aszteroida-jelvenyszoveg.md

Ág: `fix/aszteroida-jelvenyszoveg`, munkafa `.claude/worktrees/g15a-jelveny`. Feladat-DB: P021-G15A-JELVENY.

## Lépések
1. docs (ez + terv).
2. RED: `tests/achievements-asteroid-wave.test.ts` — a mostani szöveg („Érj el a 10. hullámig.”) bukik.
3. Javítás: `client/src/lib/achievements.ts` `wave_10` cím + leírás; a lap kommentje (`SpaceAsteroidQuiz.tsx`) frissül.
4. Kapuk: célzott tesztek, tsc, check:test, eslint, preflight → lánc a központi sorba.
