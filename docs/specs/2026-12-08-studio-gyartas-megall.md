# STUDIO-GYARTAS-MEGALL — a bank javítólistájának kis sémahibája ne állítsa meg a gyártást

Feladat-DB: tulajdonosi kérés #350 (2026-12-08). Forrás: tulajdonosi képernyőkép 2026-12-08 12:17 (Studio „Tananyag
készítése”, 6. osztályos témazáró, `lesson-flow-2`): „A 5. fejezet bankcsomagja a javító kör után sem megfelelő:
[{"expected":"'written' | 'oral'","received":"undefined","code":"invalid_type","path":["tasks",2,"mode"],…}]”, 7. lépés
„Ábrák és gyakorlóbankok” 606,5 mp után megállt; mentett piszkozat: 12 fejezet, 9 kész gyakorlócsomag.

## Probléma — mérés (élő DB, csak olvasás; részletek a végrehajtási jegyzetben)

- Utolsó 7 nap: 34 gyártási futás (`one_step_runs`), ebből 26 hiba, 8 kész. Hét hibaosztály; ebből három a main-en már
  javítva (szójegyzék > 100: #751; kis/nagybetűs egyválasztós opció: #800; `___` kiadási kapu: #808), egy szándékos kapu
  (irodalmi idézet-kapu: hiteles műszöveg kell, 8 futás egy jobon), egy infra (szerver-újraindulás, 1), egy nyitott
  kiadási-kapu eset (`source-file`, 3 futás egy jobon — külön PR), és **a mai megállás (G)**.
- G, job `045bb22c` (5. fejezet): a 0. kísérlet tartalmi leletet adott (hibás referencia + gyakorlati arány) → célzott
  JAVÍTÁSI MÓD. Az 1. és a 3. (utolsó, mentő) kísérlet javítólistájában egy feladatból hiányzott a `mode` mező; a
  `packetPatchSchema.parse` mindkétszer ZodError-t dobott, a kísérlet kiértékelés nélkül elveszett, a ciklus csomag nélkül ért
  véget, a futás meghalt — 9 kész csomag és ~24 perc bankmunka után.

## Gyökérok (kódhely + mért eset)

1. **A javítólista tétele TELJES tételként validálódik, mielőtt az eredetivel összefésülődne.**
   `server/studio/experience-builder.ts` `applyBankPacketRepair`: első sora `packetPatchSchema.parse(response)` — a
   `openTaskSchema` `mode`-ja kötelező (`shared/lesson-experience.ts` 48. sor). A javítás szemantikája viszont „csere meglévő
   ID-n”: a jogosultságon kívüli mezőt a függvény úgyis visszaállítja az eredetire (review #247). A modell által kihagyott,
   ugyanazon ID-jú eredeti tételben megvolt szerkezeti mező tehát egyértelműen leszármaztatható — mégis az egész kísérlet bukik.
2. **A szolgáltató nem kényszeríti ki a sémát ezen az úton.** A szigorú JSON-séma (`bankResponseFormat`, U2/C8) csak az
   OpenAI-útra készült; az egyfutásos motor bankhívása (`single-run/engine.ts` `freshBankCall`) Claude-ot hív, és a
   `responseFormat`-ot nem adja tovább (minden mért futás `claude-opus-5-5`). A helyi sémának kell elviselnie a modell
   kihagyásait — a prompt ugyan kéri a „minden mezőjükkel” visszaadást, de ez nem garancia.
3. **A javítólista sémahibája megkerüli a kiértékelést és a mentő szelepeket.** A `catch` ága `continue`-val lép tovább: nem
   fut a csomagszintű kiértékelés, az elakadás-felismerés és az utolsó kísérlet mentő kivétele (`salvagePacket`) sem — pedig a
   javítási alap (`repairBase`) egy sémahelyes csomag, amelyből a megnevezett hibás tételek kivehetők lennének.
4. **A javító kör nem kap pontos hibát.** A modell a nyers ZodError-JSON-t kapja („tasks.2.mode Required”), ahol a `2` a
   saját javítólistájának indexe, tétel-azonosító nélkül; a tulajdonos ugyanezt a nyers JSON-t látja.

## Megoldás

1. `applyBankPacketRepair` — séma ELŐTTI determinisztikus kiegészítés (`fillRepairItemsFromOriginal`): a javítólista minden
   ismert (az eredeti csomagban létező, a meglévő utótag-feloldással azonosított) tételénél:
   - a **szerkezeti mezők** (feladat: `sectionIndex`, `coversConceptIds`, `mode`, `minWords`, `needsSentence`; kvíz:
     `sectionIndex`, `coversConceptIds`, `intent`, `format`; módszer: `sectionIndex`, `coversConceptIds`, `kind`) hiányzás
     esetén MINDIG az eredetiből öröklődnek (a `format` a tétel típusa; az új kérdéssel ütköző típust a séma jelzi, nem néma);
   - ha a tétel kérdésszövege (`q` / `question` / `prompt`) hiányzik vagy változatlan (= ugyanaz a kérdés), a séma minden
     hiányzó KÖTELEZŐ mezője öröklődik, és a feladat `bonus`-a is (alapértéke `[]`, ezért a séma nem jelezné a hiányát — a
     bónuszpontozás némán elveszne); átírt kérdésnél a `bonus` a rubrika része, nem öröklődik;
   - **opció-kötött kulcs**: ha a javítólista új vagy átrendezett `options`-t ad, a `correctIndex` és a `feedbackPerOption` NEM
     öröklődik (a régi opciósorrendhez tartozik — a fixture háromszögterület-kérdésében az első két opció cseréje után az örökölt
     `correctIndex: 0` az „Oldalak összege” választ jelölné helyesnek); öröklés csak változatlan vagy hiányzó `options` mellett;
     különben a hiány pontos sémahiba marad (`quiz[i] (<id>) — mező: correctIndex: hiányzik`);
   - átírt kérdésnél a tartalmi mező (minta, rubrika, opciók, helyes index, magyarázat) SOHA nem öröklődik — a régi minta a
     régi kérdéshez tartozik; ott a hiány hiba marad.
   - Az öröklés naplózott (`bank-repair-scope`: „<id>: hiányzó mező(k) az eredeti tételből: …”).
2. Olvasható, pontos javítólista-hiba: a ZodError helyett „A javítólista nem illeszthető: tasks[2] (s4-t3) — hiányzó vagy
   hibás mező: sample (…)” (tétel-azonosítóval), ez megy a következő javító kör promptjába és a végső hibaüzenetbe.
3. Utolsó kísérlet: ha a javítólista ekkor sem illeszthető, a meglévő mentő kivétel (`salvagePacket` a teljes újraellenőrzéssel)
   a javítási alapon fut — a megnevezett hibás tétel kikerül, ha a csomag így érvényes; különben a hiba változatlan.
   A megmentett csomagon a **válaszkulcs-tesztek** (`deps.answerKeys`, a rendes út blokkoló „a hibás … teljes pontot kap”
   feltételével, ugyanazzal a gyorsítótárral) is lefutnak: a javítási alap validációja bukott, ezért a feladatai a rendes úton
   nem kaptak válaszkulcs-ellenőrzést. Blokkoló válaszkulcs-hiba esetén a mentés NEM fogad el csomagot (a hiba a végső
   üzenetbe kerül) — túl megengedő rubrikájú feladat a mentő úton sem juthat a tanulóhoz.
4. A modell adta tétel-azonosító a hibaüzenetben és a naplóban csak ártalmatlanított alakban jelenik meg: a vezérlőkarakterek
   (sortörés, kocsivissza, U+2028/2029 …) `\uXXXX` alakra escape-elve, a hossz korlátozva — egy sortöréses ID nem hamisíthat
   naplósort (a `describeRepairPatchError` és a „csak egyedi, már létező tételazonosító” hiba).

## Nem-célok

- A tartalmi minőségkapuk (rubrika, válaszkulcs-teszt, kvóta, lektor, végellenőrzés) nem lazulnak; a mentő kivétel feltételei
  (megnevezett tétel, 20%-os keret, teljes újraellenőrzés) változatlanok.
- A prompt és a role-skill szövege nem változik (a modellkérés bájtra azonos — nincs költség- és viselkedésváltozás).
- A szigorú JSON-séma Claude-útra kötése nem része (szolgáltatói képesség, külön döntés).
- A `source-file` kiadási-kapu megállás (D osztály) külön PR.

## Szélső esetek

- Ismeretlen ID-jú tétel: nincs öröklés; a meglévő „csak egyedi, már létező tételazonosító” hiba marad (olvasható formában).
- Lektori kör (`reviewedIds`): ugyanaz a szabály; átírt kérdésnél tartalmi mező nem öröklődik. A mentő kivétel a lektori
  körben a sémahelyes, validátor szerint tiszta alapon nem fut (`salvagePacket` tiszta csomagra `null`) → nincs gyengítés.
- Választható mezők (`typedAnswers`, `requiredOrder`, …): a meglévő öröklési szabály (review #346) változatlan.
- Nem objektum / tömb nélküli válasz: nincs kiegészítés, a séma dönt (olvasható hibával).
- Kvíz átrendezett / új opciókkal, kihagyott `correctIndex`/`feedbackPerOption` mellett: nincs öröklés, pontos sémahiba
  (javítókör); változatlan opcióknál az öröklés marad.
- A módszerek fajtánként feltételesen kötelező mezői (`options`/`correctIndex`/`steps`) nem öröklődnek (a sémában választhatók) —
  utókövetés: STUDIO-BANKJAVITO-METHOD-MEZOK.
- Utolsó kísérlet, csak aritmetikai lelet a javítási alapon: a mentés a megnevezett hibás számolású tételt kiveszi (tervezett: hibás
  számolású feladat ne jusson a tanulóhoz; naplózott, legfeljebb 20%).
- `deps.answerKeys` hiányában (tesztek, régi út) a válaszkulcs-kapu a mentésnél sem fut — a rendes úttal azonos.
- A tulajdonos mentett piszkozata (12 fejezet, 9 csomag): a „Folytatás a megszakadt ponttól” a `bank` pontról indul
  (`resumePointOf` → `experienceCheckpoint`), a 9 kész csomag a checkpointból jön, a hiányzók a javított banképítőn mennek át.

## Elfogadás (EARS)

- E1: AMIKOR a javítólista egy ismert ID-jú feladata `mode` nélkül érkezik, a rendszer a `mode`-ot az azonos ID-jú eredeti
  tételből veszi, és a csomag egy javító körrel elkészül (a mért `045bb22c` eset).
- E2: AMIKOR a javítólista tétele változatlan kérdéssel, hiányzó kötelező mezőkkel érkezik, a rendszer minden hiányzó kötelező
  mezőt az eredetiből tölt ki, és ezt naplózza.
- E3: AMIKOR a javítólista átírt kérdésű tétele tartalmi mező (pl. `sample`) nélkül érkezik, a rendszer azt NEM örökli, és a
  hibaüzenet a tétel helyét és azonosítóját (`tasks[i] (<id>)`) és a mezőt nevezi meg — nem nyers Zod-JSON-t.
- E4: HA az utolsó kísérlet javítólistája sem illeszthető, AKKOR a rendszer a javítási alapon a meglévő mentő kivételt futtatja;
  a megnevezett hibás tétel kikerül, a gyártás nem áll meg, ha a csomag így érvényes.
- E6: HA a javítólista változatlan kérdésű kvíztétele új / átrendezett `options`-t ad `correctIndex` és `feedbackPerOption`
  nélkül, AKKOR a rendszer ezeket NEM örökli, és a hibaüzenet a tételt és a `correctIndex` mezőt nevezi meg; változatlan
  opcióknál ezek öröklődnek.
- E7: HA a mentő kivétel az utolsó kísérletnél a javítási alapon csomagot mentene, AKKOR a megmentett csomag feladatain a
  válaszkulcs-tesztek lefutnak; blokkoló bukásnál nincs elfogadott csomag, zöldnél a mentés érvényes.
- E8: AMIKOR a javítólista változatlan kérdésű feladata `bonus` nélkül, illetve kvíztétele `format` nélkül érkezik, a rendszer
  az eredeti `bonus`-t és `format`-ot megtartja.
- E9: A javítólista sortörést / vezérlőkaraktert tartalmazó azonosítója a hibaüzenetben escape-elve (`\u000a`) jelenik meg;
  az üzenet nem tartalmaz nyers sortörést.
- E5: A meglévő bank-, javítás-, mentés- és elakadás-tesztek változatlanul zöldek (`bank-repair`, `bank-salvage`,
  `elakadas-r3`, `practice-bank-repair`, `bank-cross-repair`, `s6-fogalom-sorrend`, `lesson-experience`).
