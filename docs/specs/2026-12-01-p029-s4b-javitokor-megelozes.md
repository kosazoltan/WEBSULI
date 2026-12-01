# Terv: P-029 S4b — idézet-áthelyezés, zárt világ-lista, szókeret-mondat, javítási okok a job kimenetében

Szülőterv: `docs/specs/2026-11-18-tananyag-gyartas-minoseg.md` „S4 — Olcsó, szkriptes javítások” (S4b); végrehajtási lépések:
`docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „S4b” (575. sor). Feladat: P-029-S4B (sorrend S4a #709 → S4b → SK3).
Elfogadás: E23–E26.

## Mért tény (2026-12-01, főág 2e5ca358)

- `server/studio/single-run/engine.ts` (1. állomás, `checkVerbatim` a fogalom idézetére): a szó szerint nem egyező idézet MINDIG
  hibajelzés → javító forduló a teljes forrás-JSON-ra (átirattal együtt). A `relocateQuote` (`server/studio/verbatim.ts`) a régi
  útvonalon (`source-transcript.ts`) már fut, az egyfutásos motorban nem. Mérve a teszt-átiraton: `„A téglalap területe, az oldalak
  szorzata.”` (egy vessző) és `„A teglalap területe az  oldalak szorzata”` (ékezet + dupla szóköz) → `checkVerbatim` = `not_found`,
  `relocateQuote` = a forrás saját mondata; a kitalált `„a terület mindig piros”` → `null`.
- A tervező szerep-skillje (`role-skills.ts` pedagogue, 3. pont) MINDIG kéri a `visual.world` mezőt, a séma (`outlineSchema`)
  zárt listát (`VISUAL_WORLD_IDS`) fogad el — a listán kívüli érték (pl. `számegyenes-kaland`) a teljes tervre javító fordulót kér.
  Az egyfutásos motor a tervezőnek NEM ad javasolt világot (`buildPedagoguePrompt(promptMap, undefined, owner)`), és a terv `visual`
  mezőjét sehol nem olvassa.
- `step-io.ts` szókeret-mondatai („a szókeret túllépését minőségi jelzésként rögzíti”, „túllépésnél jelzést rögzít”) a J5 óta
  pontatlanok: a motor túllépésnél rövidítő fordulót kér (`shortenLesson`), csak a megmaradó túllépés jelzés.
- A job telemetriája (`shared/run-telemetry.ts`) a javító fordulók SZÁMÁT adja állomásonként, az OKÁT nem; az ok csak a naplóban.

## Cél

1. Idézet-áthelyezés az 1. állomáson: nem egyező idézetnél `relocateQuote`; ha a visszaadott szakasz `checkVerbatim`-mel elfogadott,
   a fogalom idézete erre cserélődik, hibajelzés nincs, `telemetry.gates.quotesRelocated` nő (csak az elfogadott válasz számít).
   `null` → a mai hibaüzenet és javító forduló.
2. `visual.world`: `autofixOutlineWorld(raw, suggested?)` (`tools/outline-autofix.ts`) a séma ELŐTT — listán kívüli értéknél a
   javasolt világ, javaslat nélkül (egyfutásos motor) a kéretlen `visual` mező elhagyása; jelzés a `fixes`-ben, javító forduló nincs.
   A tervező kért alakja (`outlineShape`, csak javasolt világ mellett) a zárt listát nevezi meg.
3. Szókeret-mondat: „a szókeret túllépésénél rövidítő fordulót kér”, „túllépésnél a program rövidítő fordulót kér”.
4. Okok a kimenetben: `RunTelemetry.fixReasons?: Array<{ station; section?; attempt?; reason }>` (legfeljebb 60 tétel, ok ≤ 300
   karakter; a túlcsordulás `gates.fixReasonsDropped`), `TelemetryRecorder.addFixReason`; állomás-javítókör előtt és bankkísérlet-
   bukásnál rögzítve; a JobMonitor kapusorában egy-egy sor.

## Nem cél

- SK3 (körszám-plafon, költségjelzés), S3b szókeret-mérés, a szerep-skill szövegének módosítása, élő gyártás (fizetős).

## Edge case-ek

- Több fájl: az áthelyezés a fogalom saját fájljának átiratán fut. 3 szónál rövidebb idézet: `relocateQuote` `null` → mai út.
- Folytatott futás: a korábbi `fixReasons` megmarad (mint a `visuals`), a 60-as plafon a teljes listára érvényes.
- Érvényes `visual.world` és hiányzó `visual` → változatlan, nincs jelzés.

## Elfogadás (EARS)

- **E23** — WHEN az idézet csak írásjelben / szóközben / OCR-zajban tér el, THE 1. állomás SHALL javító forduló nélkül elfogadni a
  forrás saját szövegével, és `quotesRelocated` = 1; WHEN a forrásban nincs ilyen szakasz, SHALL javító fordulót kérni.
- **E24** — WHEN a terv `visual.world` értéke nincs a listában, THE tervező állomás SHALL NOT javító fordulót kérni; érvényes érték
  változatlan.
- **E25** — THE tervező és szerző prompt SHALL a rövidítő fordulót nevezni, NOT „jelzést rögzít”.
- **E26** — WHEN egy állomás javító fordulót kap, THE telemetria `fixReasons` SHALL az állomást és az első okot tartalmazni; 61 oknál
  60 marad és `fixReasonsDropped` = 1.
