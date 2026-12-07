# Végrehajtás: HTML-SZOVEGCSERE-ESZKOZ

Terv: `docs/specs/2026-12-07-html-szovegcsere-eszkoz.md`

Ág: `feat/html-szovegcsere-eszkoz`, munkafa `.claude/worktrees/html-szovegcsere` (origin/main 3848e896).

## Lépések
1. Docs-commit (terv + ez a fájl).
2. RED: `source/tests/html-text-fix.test.ts` — a még nem létező `server/improve/html-text-fix.ts` és
   `scripts/content-fix/html-text-fix-run.ts` függvényeire (mért bukás).
3. Kód: tiszta őr + `storage.applyHtmlTextFix` + futtató + `apply-html-text-fix.mts` + javításlista (31 csere).
4. Ellenőrzés: célzott teszt, `npm run check`, `npm run check:test`, eslint a változott fájlokra; próbahiba az őrökön.
5. Élő: `--dry` (csak-olvasó) → `D:/tmp/tartalomfix-1207/baf280be-dry.txt`. Éles alkalmazás csak a beolvadás után (fő session).
6. Preflight, lánc (`lanc-general.sh`, sorba nem kerül).
