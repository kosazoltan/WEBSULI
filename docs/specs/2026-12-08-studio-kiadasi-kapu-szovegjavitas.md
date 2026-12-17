# STUDIO-KIADASI-KAPU-SZOVEG — „a forrás szerint” a tanulói szövegben ne állítsa meg véglegesen a gyártást

Forrás: Studio-gyártás megállásainak élő mérése (2026-12-08, `D:/tmp/studio-gyartas/meres.md`, D osztály) és a
STUDIO-GYARTAS-MEGALL spec (`docs/specs/2026-12-08-studio-gyartas-megall.md`, „a `source-file` … külön PR”).

## Probléma — mérés (élő DB, csak olvasás: `BEGIN READ ONLY … ROLLBACK`)

- Job `92988dd6` (Magyar irodalom 5, „Mesék, mondák, mítoszok”, `claude-opus-5-5`, `single-run-1`): `studio_jobs.status = error`,
  `error` = „kiadási kapu: tiltott minta (source-file) itt: lesson.misconceptions[4].text — „monda eredetmonda – a forrás
  szerint a települések””; `output.gateStop = { gate: "release", … }`.
- A teljes szöveg (`output.lesson.misconceptions[4].text`): „Egy vár keletkezéséről szóló monda eredetmonda – a forrás szerint
  a települések, várak keletkezése a történeti mondák témája.”
- Ugyanez a szöveg betűre megvan a terv (`output.outline.misconceptions[4]`) és a jóváhagyott terv
  (`output.approvedOutline.misconceptions[4]`) tévhitlistájában — a szöveg a **tervkészítő (pedagógus)** lépésben keletkezett,
  a szerző változatlanul átvette.
- 3 futás (`one_step_runs` `0a98ca47`, `13302833`, `c66aecc9`, 2026-12-04) — mindhárom ugyanezzel a hibával áll meg; a
  mentett lecke többi része a kapun átment (egyetlen lelet).

## Gyökérok (kódhely + mért eset)

1. **A program oldali forrás-hivatkozás-törlés elveszett.** A régi lépésgépben `server/studio/source-reference.ts`
   (spec 2026-09-30-nem-elakado-kozzetetel D4, `stripSourceReferences`) törölte a biztonságos, bevezető „a forrás szerint”
   fordulatot. Az S4b-ben (`d9e9c8e9`, a régi lépésgép kivezetése) a modul a régi géppel együtt törlődött; az egyfutásos motor
   (`server/studio/single-run/engine.ts`) ezt a lépést soha nem kapta meg. A szerzői szerződés (`step-io.ts` `TEACHING_CONTRACT`
   4. pont) ma is azt állítja: „A program a maradékot a bank ELŐTT törli vagy átíratja” — ez hamis.
2. **A forrás a tervkészítő prompt, és a szöveg onnan változatlanul jön.** `buildPedagoguePrompt` (`step-io.ts`): „A
   misconceptions … csak a forrás tartalmából levezethető tévhit legyen” — a forrás-hivatkozás tilalma nincs mellette, így a
   modell a helyesbítést „a forrás szerint …”-tel vezeti be. A szerző a tévhitlistát „változatlanul” veszi át (`step-io.ts`
   657. sor), a szerzői tilalom (TEACHING_CONTRACT 4.) ezért nem hat rá; a lektor-skill nem jelzi.
3. **A kiadási kapunak nincs javító útja, és a folytatás nem éri el a szöveget.** `single-run/engine.ts` (SK4, kb. 1515–1543):
   bukásnál `gateStop: release` + `SingleRunError`, „javító forduló sincs”. A folytatás (`resumePointOf` → `lektor`) a lektori
   körtől indul; a lektor nem jelzi a hivatkozást, a tévhitlista változatlan → minden folytatás ugyanott áll meg.

## Megoldás

1. **Determinisztikus, jelentést nem változtató törlés a végellenőrzés előtt** (`server/studio/source-attribution.ts`,
   `stripSourceAttributions`): a gyereknek megjelenő szövegekben (ugyanaz a bejárás, mint a kiadási kapué — a gépi mezők
   kihagyva) CSAK a bevezető forrás-tulajdonítás törlődik: „a forrás szerint”, „a feltöltött (anyag|forrás|dokumentum|fájl|
   tananyag) szerint”, „a PDF szerint”:
   - mondatkezdő vagy gondolatjel/kettőspont utáni bevezető: „A forrás szerint X …” → „X …” (mondatkezdőnél nagybetűsítve);
   - mondat közbeni betoldás: „…, a forrás szerint, …” → „…, …”; „…, a forrás szerint.” → „….”.
   Indoklás: a „szerint” tulajdonító határozó elhagyása után az állítás (alany + állítmány) változatlan; ugyanezt a szabályt a
   régi D4 éles évekig használta. A bankfeladatnál a változás csak akkor marad, ha a saját mintamegoldás utána is teljes
   pontot kap (különben a feladat érintetlen, a kapu dönt).
   Bekötés: `single-run/engine.ts` 7. lépés (végellenőrzés) elején, MINDEN determinisztikus végkapu előtt; a törlés naplózott
   és figyelmeztetésként a futás eredményébe kerül.
2. **Korai szűrés a forrásnál:** a tervkészítő prompt tévhit-szabálya kimondja: a tévhit szövege a gyereknek szól, nem
   hivatkozik a forrásra („a forrás szerint”); a helyes állítást közvetlenül mondja ki. A `TEACHING_CONTRACT` 4. pontja a
   valós működést írja le.
3. **A kiadási kapu változatlan** (minta, mód, sorrend): a tisztított leckén fut; minden nem biztonságosan törölhető
   hivatkozás (pl. „szerepel a feltöltött anyagban”, „PDF 3. oldal”) továbbra is megállít.

## Nem-célok

- A kiadási kapu tiltott mintái, módja (`enforce`) és a „nincs javító forduló” döntés nem változik; a kapu nem lazul.
- Modellalapú szövegátírás (régi `kid-text-fixer`) nem kerül vissza — fizetős hívás, a mért esetet a determinisztikus törlés lefedi.
- A lektor-skill és a befagyasztott utasításcsomagok nem változnak.
- A bank javítókör (`fix/studio-gyartas-megall`, `experience-builder.ts`) nem érintett.

## Szélső esetek

- „a Duna forrása szerint” / „forrásaink”: nem illeszkedik (szóhatár + pontos alak) — változatlan.
- Állítmányi hivatkozás („X szerepel a feltöltött anyagban”): nem törlődik → a kapu megállít (emberi döntés).
- Gépi mezők (`id`, `conceptId`, `kind`, …): nem bejártak (a kapu `MACHINE_KEYS`-e).
- Bankfeladat mintája / rubrikája: változás csak teljes pontos mintánál marad.
- Már megállt job (`92988dd6`): a folytatás a mentett leckét a lektori körtől viszi; a 7. lépés eleji törlés után a kiadási
  kapu a mért leckén átmegy (kódszinten ellenőrizve a mentett kimeneten, írás nélkül).

## Elfogadás (EARS)

- E1: AMIKOR a mentett, kiadási kapunál (`source-file`) megállt job leckéjének tévhit-szövege „– a forrás szerint …”
  bevezetőt tartalmaz, és a job folytatódik, a rendszer a bevezetőt törli, a kiadási kapu átmegy, és a lecke közzétételre kerül.
- E2: AMIKOR a bevezető mondatkezdő („A forrás szerint X”), a rendszer törli és a következő szót nagybetűsíti; mondat közbeni
  betoldásnál a vesszőket összevonja.
- E3: HA a forrás-hivatkozás nem biztonságosan törölhető (állítmányi / PDF-hivatkozás), AKKOR a szöveg változatlan és a
  kiadási kapu `enforce` módban megállít (`gateStop: release`).
- E4: AMIKOR a törlés egy bankfeladat mintáját vagy rubrikáját érintené és a minta utána nem kapna teljes pontot, a rendszer
  az eredeti feladatot hagyja meg.
- E5: A tervkészítő prompt a tévhitekre kimondja a forrás-hivatkozás tilalmát.
- E6: A meglévő kiadási kapu-, egyfutásos motor- és SK4-tesztek változatlanul zöldek.
