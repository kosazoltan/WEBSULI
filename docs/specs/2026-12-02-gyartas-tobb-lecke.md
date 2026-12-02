# GYARTAS-TOBB-LECKE — több leckét kérő indító kérés: jóváhagyott bontás, külön gyártások

Feladat-DB: GYARTAS-TOBB-LECKE (szülő: GYARTAS-KEZDO-KERES, #787 a mainen). Dátum: 2026-12-02.

## Tulajdonosi döntés (űrlap, 2026-12-02, szó szerint)
„ha a kérés több leckét kér, külön gyártások induljanak, de előtte a kártyán jóváhagyom a bontást”.

## Mért eset (élő DB, csak olvasás, `studio_jobs.output.ownerInstruction`)
- **55b27786** (2026-11-29): „… Amennyiben két fő téma van (fejszámolás és a tízezres számosztályban történő műveletek), akkor két
  tananyagot készíts külön negyedik osztályos számára. Amennyiben ebben az anyagban csak a tízezres számkörben történő műveletek
  vannak, akkor csak egy tananyagot készíts.” → EGY lecke készült; a kérés több-lecke része elveszett (a motor egy leckét gyárt).
- Negatív minta ugyanonnan (utolsó 60 kéréses futás): „Lecke a magyar népmesékről **két mese** alapján: …” — két forrásmű, egy lecke;
  nem bontás. A többi 58 kérés egy leckét kér.

## Megoldás
1. **Felismerés — determinisztikus, 0 USD** (`shared/lesson-split.ts`, `lessonSplitOf`): a #787 előfeldolgozójához hasonlóan
   mondatokra bont (lookbehind nélkül), és több-lecke szándékot keres:
   - számnév + (külön/önálló/különböző) + lecke-főnév: „két tananyagot”, „három külön leckét”, „2 leckét”;
   - legalább két „külön leckét / külön tananyagot …” fordulat;
   - „leckékre / tananyagokra bontva/bontsd” felsorolt témákkal.
   Csak a lecke-főnév (tananyag, lecke, tanegység) számít — „két mese”, „két feladat” nem. „csak egy tananyagot” nem bont.
   Témák: a szándék-mondat (vagy a szöveg) zárójeles / kettőspont utáni felsorolása („A és B”, „A, B és C”), illetve a
   „külön leckét a(z) X-ről” fordulatok. Ha a témák száma eltér a kért számtól, általános címek („1. lecke”, …) és a forrás
   sorrendjére utaló részkérés. Feltételes kérésnél („Amennyiben…/Ha…”) a kártya jelzi, hogy a tulajdonos dönt. Legfeljebb 4 lecke.
2. **Bontási javaslat** leckénként: cím (a téma) + saját részkérés = az eredeti kérés a darabszám-mondatok nélkül + „EZ A LECKE
   (i/N): kizárólag ezt a témát dolgozd fel: X. A forrás többi témája (…) külön leckében készül — azt itt ne tanítsd.” (≤ 4000 kar.).
3. **Lépéskártya** (`LessonSplitCard`, a „Tananyag készítése” gomb után, gyártás ELŐTT): a javaslat (cím + részkérés), a
   költségbecslés (N × egy lecke: mért átlag 6,58 USD, p95 12,07 USD — `shared/run-budget.ts` alapvonal, 255 futás), és két gomb:
   „Jóváhagyom — N külön gyártás” / „Nem, egy lecke készüljön”. Gyártás CSAK a gomb kattintására indul.
4. **Szerver**: `POST /api/studio/lessons/one-step/split` — a one-step kérés + `lessons: [{ title?, instructions }]` (2–4) →
   N külön `startOneStepRun` ugyanazzal a forrással, a leckénkénti részkéréssel és címmel; válasz `{ runIds }`. Elutasításnál a
   meglévő egy-leckés `POST /lessons/one-step` megy az eredeti kéréssel.
5. A felület az első futást követi; a többi futás a kártyán listázva, kattintásra követhető.

## Elfogadás
- AMIKOR a kérés több leckét kér (55b27786), A RENDSZER gyártás helyett a bontási javaslatot mutatja (2 lecke, a két témával).
- AMIKOR a tulajdonos jóváhagyja, A RENDSZER N külön gyártást indít ugyanazzal a forrással, leckénként a saját részkéréssel.
- AMIKOR elutasítja, A RENDSZER egy leckét gyárt az eredeti kéréssel.
- AMIKOR a kérés egy leckét kér (pl. „két mese alapján”), A RENDSZER nem mutat javaslatot. Mérve (élő DB, csak olvasás, utolsó 200
  kéréses futás = 70 különböző kérés): 1 bontás (55b27786, a két helyes témával), 0 hamis.
- A kártyán a költségbecslés N × egy lecke.

## Kockázat
- N párhuzamos futás a 2 GB-os példányon (felső korlát 4) — memóriaterhelés; a futásőr / kisfilm-őr változatlan.
- A felismerés kulcsszavas: ritka megfogalmazást nem ismer fel → ilyenkor a régi út (egy lecke), kár nélkül.

## Visszavonás
Revert: a kártya eltűnik, a gomb a régi egy-leckés utat hívja.
