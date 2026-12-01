# GYARTAS-GLOSSZARIUM-100 — hosszú nyelvlecke szójegyzéke ne állítsa meg a gyártást

Feladat-DB: `GYARTAS-GLOSSZARIUM-100` (prio 1). Forrás: tulajdonosi képernyőkép 2026-12-01 18:51 (telefon).

## Mért gyökérok (élő DB, csak olvasás)

- Futás `98f6fe19` (16:57–17:31Z): „Ábrák és gyakorlóbankok” (animator) 841 s után `error`; futás `0118bf2f` (17:49Z, a
  tulajdonos folytatása): ugyanaz a lépés 1,7 s alatt ugyanígy megállt — ez látszik a képernyőn.
- Lecke: „Félévi nyelvtan, gyakorlás és próbafelmérő – Angol nyelv, 4. osztály”, 12 fejezet, a bank-checkpointban 15 csomag
  (fejezetegység), csomagonként 5–12 szójegyzék-elem (mind ≤ 30, a csomagséma szerint helyes).
- Összevonva 126 elem; a mostani pontos (`word`+`translation`) duplikátumszűrés után 109, normalizált szóra 105 — mindkettő
  > 100 (`shared/lesson-experience.ts` `glossary: max(100)`), így az `experienceSchema.parse` determinisztikusan `ZodError`-t dob.
- A 2. futás 1,7 s: minden kifizetett csomag a checkpointból jött (modellhívás nincs), az összevonás ugyanott bukott. A javító
  kör nem indult, mert a `ZodError` nem kapu-/validátorhiba, hanem a lépés kivétele — modellhívással nem is javítható.
- A felület (`WorkflowGraph.tsx`) a `visit.error` / `run.error` szöveget nyersen írja ki → nyers Zod-JSON a fehér és a sárga
  kártyán.

## Terv

1. `mergeLessonGlossary(packets)` (shared): normalizált kifejezés szerinti duplikátumszűrés (kisbetű, NFC, szóközök,
   záró írásjel), majd determinisztikus korlát `LESSON_GLOSSARY_MAX = 100`: fejezetenként körbenjáró kiválasztás (minden
   fejezet 1., 2., … eleme), a megtartott elemek az eredeti (fejezet → előfordulás) sorrendben. Eredmény: `{ glossary,
   duplicates, dropped }`. A bank-összevonás ezt hívja a séma ELŐTT; levágásnál `logger.warn` a levágott elemszámmal.
2. `describeWorkflowError(text)` (shared): Zod-issue-JSON → magyar összefoglaló (pl. „A szójegyzék túl hosszú: legfeljebb
   100 elem lehet.”), a nyers szöveg `details`-ként. A `WorkflowGraph` lépéskártya, a sárga hibakártya és a korábbi
   végrehajtások listája ezt mutatja, a részletek összecsukva (`<details>`, `whitespace-pre-wrap`, `[overflow-wrap:anywhere]`,
   max. magasság görgetéssel) — 390 px-en sem lóg ki.
3. Javító kör: a viselkedés helyes (determinisztikus kivételre nincs modellhívás) — kódváltozás nincs, a gyökérok javítása
   után a folytatás a checkpointból modellhívás nélkül átmegy az összevonáson.
4. Folytatás: már létezik (a `0118bf2f` futás ezt használta, 15/15 csomag checkpointból). A deploy után ugyanez a gomb
   továbbviszi a megállt leckét — új kód nem kell.

## Elfogadás

- 5 fejezetes nyelvlecke 30-30 szójegyzék-elemmel (köztük kis-/nagybetűs duplikátumokkal) → a bank elkészül, ≤ 100 elem,
  normalizált duplikátum nincs, minden fejezet képviselve.
- `describeWorkflowError` a képernyőkép nyers JSON-jára magyar mondatot ad; nem Zod-szövegre változatlan.
- A `WorkflowGraph` statikus renderelése nem tartalmazza a nyers `"code":"too_big"` szöveget a látható részben.
