# PROC-TREE-VEZERLOKARAKTER — a folyamattábla nem olvashatatlan egy idegen parancssor vezérlőkaraktere miatt

## Probléma (mérve 2026-12-08 00:30)
A `scripts/qa/proc-tree.mjs` `processTable()` a PowerShell `Get-CimInstance Win32_Process | ConvertTo-Json -Compress`
kimenetét `JSON.parse`-szal olvassa. Egy másik eszköz (Claude Code shell) parancssorában nyers U+001A vezérlőkarakter volt
(kódolásvesztett „→”), amit a `ConvertTo-Json` nem escape-elt → `Bad control character in string literal` → 3 próba után
`null` („the process table could not be read”) → a ci-local minden nehéz jobot „not run”-nal FAIL-ra tett:
- a main-egészség hamis MAIN-PIROS-t jelzett és a lánc-sor szünetelt (00:08);
- a halmazábra gate:full typecheck-je és az illkontraszt beengedése hamisan bukott.

## Megoldás
`parse()` win32 ágon `JSON.parse` előtt levágja a sorvégi CRLF-et, és minden további U+0000–U+001F vezérlőkaraktert a saját
`\u00XX` escape-jére cserél. A `-Compress` kimenet egysoros, így ezek csak sztringen belül lehetnek; a `ConvertTo-Json` a
backslasht escape-eli, ezért magányos escape-backslash után nem állhatnak. A beolvasott parancssor karakterre pontosan az
eredeti marad (nincs új elválasztó, ami egy idegen folyamatot `nehez.sh`-tartónak mutatna).

## Nem cél
- A PowerShell-lekérdezés vagy a kimeneti formátum cseréje (pl. CSV, WMI-szűrés).
- Az idegen folyamat parancssorának „javítása” vagy a folyamat leállítása.
- A `ps` (nem-Windows) ág módosítása.

## Szélső esetek
- `CommandLine: null` → üres sztring (változatlan viselkedés).
- Csak sorvégi CRLF, vezérlőkarakter nélkül → azonos eredmény, mint a javítás előtt.
- `bash<U+001A>nehez.sh` ős-parancssor → NEM számít nehez.sh-tartónak (szóközös csere esetén hamisan annak számítana).
- Egyetlen folyamat (a JSON nem tömb) → `[].concat` kezeli, változatlan.

## Elfogadás (EARS)
- HA a folyamattábla JSON-ja nyers vezérlőkaraktert tartalmaz egy parancssorban, AKKOR a `processTable()` a teljes táblát adja
  vissza (nem `null`-t), és az érintett parancssor karakterre pontosan egyezik az eredetivel.
- HA egy ős-parancssor csak vezérlőkarakterrel elválasztva tartalmazza a `bash` és `nehez.sh` szavakat, AKKOR a
  `runsInsideNehez()` hamisat ad.
- AMIKOR nincs vezérlőkarakter a kimenetben, a rendszer eredménye változatlan a javítás előttihez képest.

## Teszt
`scripts/qa/ci-local.test.mjs` két „PROC-TREE-VEZERLOKARAKTER” teszt: (1) U+001A + TAB a parancssorban, `null`
CommandLine → a tábla olvasható, a pid-ek és a parancssor pontosak; (2) `bash<U+001A>nehez.sh` ős → nem nehez.sh-tartó.
