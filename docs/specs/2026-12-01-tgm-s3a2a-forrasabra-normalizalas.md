# Terv: TGM S3a-2a — forrásábra-normalizálás a séma előtt (vak J4, tt J5)

Követelmény: P-028 („A lecke tartsa meg a forrás-PDF ábráit”). Feladat: P-028-S3A2 (első fele). Szülőterv:
`docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „S3a” — „vak J4” (444. sor) és „tt J5” (464. sor); előző szelet:
`docs/specs/2026-11-29-tgm-s3a1b-abrafolt-forrasra.md` (#688).

## Bontás (az S3a-2 két PR)

- **S3a-2a (ez a PR):** determinisztikus normalizálás a leltár-érvényesítőben és a blokk-sémánál (J4, J5), számlálva.
- **S3a-2b (P-028-S3A2B, külön PR):** a tesztek ereje (vak J9: F8, P4 / P5, S13 / S14 / S18 / S19, E4 / E5 / E7) és a
  visszakapcsolás BE → KI (tt J8). Indok: együtt jóval 400 sor fölött; a J9 tesztjei a normalizált sémát mérik.

## Mért tény (2026-12-01, főág 2e5ca358)

- A szerző kimenetén a `dropUndrawableSourceVisuals` (`shared/lesson-visual-params.ts`) a `table` / `ruleBox` / `compareCards`
  blokkot a szigorú sémával méri, és apróságért a TELJES blokkot kiveszi. A J4 eseteit a főág sémáján lefuttatva mind kiesik:
  üres `caption` / `heading` / `example`, üres `headerTones`, számcella (`[[2, 3, 6]]`), egy cellával rövidebb sor, 21 soros tábla,
  extra kulcs (a „9 pontos doboz”, „4 kártya”, „121 karakteres cella” tartalomvesztés nélkül nem javítható — ezek maradnak kiesők).
- A leltár (`shared/source-visuals.ts`): az üres sarokfejlécű tábla (`headers: ["", "jelen", "múlt"]`) kiesik (`filled`); a
  számcella az egész tételt kiejti; a csonka sort elfogadja és úgy tárolja — a megjelenítő sémája soha nem fogadja el (tt J5 a / b / d).
  A leltár 40 sort enged, a blokk 20-at (c).

## Cél

1. Új tiszta modul `shared/source-visual-normalize.ts` (a leltár és a blokk közös normalizálása, `SOURCE_TABLE_BLOCK_ROWS` itt):
   - `normalizeTableData`: szám / logikai cella és fejléc → szöveg, `null` cella → üres, a fejlécnél rövidebb sor üres cellákkal
     kitöltve, üres `headerTones` elhagyva;
   - `normalizeSourceVisualParams(kind, params)` (`table` / `ruleBox` / `compareCards`): az előbbi + üres opcionális szöveg
     (`caption`, `heading`, `example`) elhagyva, ismeretlen kulcs elhagyva (külső és kártyaszinten), szám → szöveg;
   - `splitSourceTable(params)`: a `SOURCE_TABLE_BLOCK_ROWS`-nál hosszabb tábla egymást követő, azonos fejlécű (és azonos
     `sourceVisualId`-jú) blokkokra bontva.
2. Blokk: a `dropUndrawableSourceVisuals` a séma-ítélet ELŐTT normalizál és bont; csak a normalizálhatatlan esik ki. A visszatérés
   `normalized` (normalizált blokkok) és `split` (bontásból keletkezett plusz blokkok) számmal bővül; változatlan leckénél ugyanaz az
   objektum (KI állapotban nincs ilyen blokk → bájtra a főág). Számlálás: `telemetry.gates.visualBlocksNormalized`.
3. Leltár: a táblatétel adata ugyanazzal a `normalizeTableData`-val megy a sémára; az üres sarokfejléc (legalább egy nem üres
   fejléc mellett) a leltárban és a blokk-sémában is érvényes. Számlálás: `telemetry.gates.visualsNormalized`.
4. A JobMonitor kapusorában egy-egy sor.

## Nem cél

- J9 tesztek, J8 visszakapcsolás (S3a-2b); tartalomvesztő javítás (cella vágása a blokkban, 9. pont / 4. kártya elhagyása);
  az ábrafolt (`visual-patch.ts`) táblabontása (ott a normalizálás fut, a 20 soron túli tábla oka a `dropped[]`-ben marad).

## Edge case-ek

- A fejlécnél HOSSZABB sor nem vágható (adatvesztés) → kiesik, okkal. Minden cella üres → kiesik.
- Bontás: a darabok sorrendje a forrásé; minden darab érvényes önmagában; a `caption` mindegyiken.
- Nem forrás-fajtájú blokk, illetve nem objektum paraméter: érintetlen.

## Elfogadás (EARS)

- **N1** — WHEN a blokk csak a J4 normalizálható apróságaiban hibás, THE szerzői kimenet SHALL a blokkot normalizálva megtartani
  (eset­enkénti egységteszt), és `visualBlocksNormalized` SHALL nőni.
- **N2** — WHEN a tábla 21–40 soros, THE blokk SHALL ≤ 20 soros, azonos fejlécű és `sourceVisualId`-jú blokkokra bomlani.
- **N3** — WHEN a blokk normalizálhatatlan (hosszabb sor, minden cella üres, 9 pont), THE blokk SHALL kiesni a mai okkal.
- **N4** — THE leltár SHALL az üres sarokfejlécű és a számcellás táblát megtartani, a csonka sort kitöltve tárolni; a teljes lánc
  (leltár → blokk → `sourceVisualProblems` = null) egységteszttel.
- **N5** — WHEN nincs forrás-fajtájú blokk, THE `dropUndrawableSourceVisuals` SHALL ugyanazt az objektumot adni (KI lenyomatok
  változatlanok).
