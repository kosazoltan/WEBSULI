# PROC-TREE-VEZERLOKARAKTER — a folyamattábla nem olvashatatlan egy idegen parancssor vezérlőkaraktere miatt

## Probléma (mérve 2026-12-08 00:30)
A `scripts/qa/proc-tree.mjs` `processTable()` a PowerShell `Get-CimInstance Win32_Process | ConvertTo-Json -Compress`
kimenetét `JSON.parse`-szal olvassa. Egy másik eszköz (Claude Code shell) parancssorában nyers U+001A vezérlőkarakter volt
(kódolásvesztett „→”), amit a `ConvertTo-Json` nem escape-elt → `Bad control character in string literal` → 3 próba után
`null` („the process table could not be read”) → a ci-local minden nehéz jobot „not run”-nal FAIL-ra tett:
- a main-egészség hamis MAIN-PIROS-t jelzett és a lánc-sor szünetelt (00:08);
- a halmazábra gate:full typecheck-je és az illkontraszt beengedése hamisan bukott.

## Megoldás
`parse()` win32 ágon `JSON.parse` előtt a U+0000–U+001F vezérlőkaraktereket szóközre cseréli. A `-Compress` kimenet egysoros,
a JSON szerkezetben csak a sorvégi `\r\n` lehet ilyen karakter (szóközként érvényes JSON-whitespace), a sztringekben pedig a
vezérlőkarakter JSON-ban amúgy is tilos nyersen — a parancssor szövege csak a vezérlőkarakter helyén változik (szóköz).

## Teszt
`scripts/qa/ci-local.test.mjs` „PROC-TREE-VEZERLOKARAKTER”: U+001A + TAB a parancssorban, `null` CommandLine → a tábla
olvasható, a pid-ek és a megtisztított parancssor helyes.
