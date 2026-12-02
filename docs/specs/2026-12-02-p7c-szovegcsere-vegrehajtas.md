# Végrehajtás: P7C — lektor-tényhibák determinisztikus szövegcseréje

Terv: docs/specs/2026-12-02-p7c-szovegcsere.md

Ág: `feat/p7c-szovegcsere`, munkafa `.claude/worktrees/p7c-szovegcsere` (origin/main 2650d48b). Tételek: P7C-BA65A525,
P7C-AF8EF8C4, P7C-C0580AE4, P7C-2511D97C, P7C-C6B4656C, P7C-5D402A59, P7C-CC2748DE.

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `tests/content-text-fix.test.ts` — a még nem létező `scripts/content-fix/text-fix.ts` függvényeire.
3. Kód: `scripts/content-fix/text-fix.ts`, `scripts/content-fix/apply-text-fix.mts`, `scripts/content-fix/fixes/p7c-2026-12-02.json`.
4. Ellenőrzés: célzott teszt, tsc, check:test, eslint; `--dry` futás az élő leckéken (írás nélkül, kapukkal).
5. Élő alkalmazás (tulajdonosi döntés: a PR-tól függetlenül mehet, mert a fő ágon létező `applyStructuredImprovement`-et
   hívja), visszaolvasás + publikus API ellenőrzés; utána csak-bank javítás újrafuttatása költségplafonnal.
6. Preflight, lánc (`LANC_NO_MERGE=1`).
