# MOBIL-TANTARGY-ADAT — fájlkártyák tárgy/évfolyam-adata (2026-12-06)

Feladat-DB: `MOBIL-TANTARGY-ADAT` (szülő: MOBIL-TANULOUT-ELO; lelet K7, `D:/tmp/mobil-ut/leletek.md`).
Tulajdonosi döntés (2026-12-06, űrlap): „Igen, a rendszer saját adminútján, ahol elérhető; ahol nem, kapjak útmutatót (0 USD)”.

## Felmérés (0 USD, élő `/api/html-files` + csak-olvasó élő DB)
- 279 publikált kártya; gépi szabály 33 jelzés; kézi átnézés (fejezetcímek, kulcsfogalmak, NAT-sávok) után 36 tétel:
  A kártya-tárgy hibás 19, B évfolyam hibás 1, C tulajdonosi döntés 6, D kártya helyes / tárolt adat pontatlan 10.
- Lista és útmutató (repón kívül, titok nélkül): `D:/tmp/tantargy-adat/lista.md`, `lista.json`, `utmutato.md`.

## Mért ok
- A kártya tantárgya nincs tárolva: `html_files`-ban nincs tárgy-oszlop; az `/api/html-files` minden listaépítéskor a címből és
  a tartalom címsoraiból számolja (`server/curriculum/index.ts` `withCurriculum` → `server/curriculum/match.ts`
  `subjectOfMaterial`), a lecke tárolt tárgyát (`lessons.json.subject`, `knowledge_maps.subject`) nem nézi. A tanmenet nélküli
  ágon a cím-minta első jelöltje dönt évfolyamsávtól függetlenül (pl. „környezetismeret” a címben → `termeszetismeret`).
- Az admin fájlszerkesztő (`PATCH /api/html-files/:id`) tárgyat nem ír → a tárgy csak kódban javítható:
  gyökérok-tétel `KARTYA-TARGY-FORRAS`; admin tömeges javító javaslat `ADMIN-TARGY-FELULIRAS`.
- Az egy évfolyam-hiba (15d4b54d, 3 vs. lecke 2) a régi anyag 2026-10-21-i Studio-átalakításából maradt; a jelenlegi
  publikálási út (`legacyClassroom`, #352) már a lecke évfolyamát írja — nincs nyitott gyökérok.

## Javítás a rendszer saját útján
- `source/scripts/content-fix/apply-classroom-fix.mts`: az admin évfolyam-írás szerverfüggvénye (`setMaterialClassroom` →
  `setMaterialClassroomTx`: tranzakció, foglaltság-őr, közös forrásjegyzék-őr, lecke-arculat) szkriptből; feltételes
  (`from` ellenőrzés, cím-egyezés, csoportos anyagot elutasít), idempotens, `--dry`, mentés, visszaolvasás.
- Alkalmazva: 15d4b54d „2. osztály - 🎮 Matek Aréna - 10-es Átlépés Mester” 3 → 2; élő DB és élő API visszaolvasva.

## Az évfolyamváltás ellenőrzése

A 0 a fájl kategóriája. Ilyenkor a lecke és a térkép évfolyama megmarad. Pozitív célértéknél a fájl, minden kapcsolt lecke és térkép egyezése kell az „already” és a sikeres visszaolvasás minősítéséhez. Eltérés esetén a jóváhagyott kiinduló évfolyam ellenőrzése továbbra is kötelező.
