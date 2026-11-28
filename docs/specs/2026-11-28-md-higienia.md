# MD-HIGIENIA — csapda-MD-k rövid indexe (2026-11-28)

Tulajdonosi döntés (űrlap 2026-11-26): az SQL az egyetlen forrás; a vezérlő MD-k rövidek, a régi szöveg archívumba kerül, törlés nincs.

## Követelmények

- WHEN egy ügynök a csapdakatalógust olvassa THEN a `docs/agent-csapdak.md` csak a tematikus indexet tartalmazza (≤ 12 KB),
  a C-xx részletek változatlan szöveggel a `docs/archiv/agent-csapdak-reszletek.md`-ben vannak.
- WHEN a `.hermes/projekt/TRAP.md` 40 KB fölé nő THEN a `zaro-hurok.mjs trap compact` (a `check` és a `push` automatikusan hívja)
  a legrégebbi sorokat a `.hermes/projekt/archiv/TRAP-archiv.md` végére mozgatja, a legutóbbi 40 sor marad.
- WHEN a csapda-egyesítő vagy a `trap search` fut THEN az archív fájlokat is olvassa (nincs visszatöltés, nincs találatvesztés).
- A `gates.config.json` sharedFiles és a `gyujt.py` forráslistája a részletfájlt is tartalmazza.
