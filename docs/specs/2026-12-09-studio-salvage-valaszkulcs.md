# STUDIO-SALVAGE-VALASZKULCS — a rendes mentő úton is fusson a válaszkulcs-ellenőrzés

Feladat-DB: STUDIO-SALVAGE-VALASZKULCS (prio 1, helyesség). Előzmény: PR #868 (`88f6bee4`, review-kör `49f1719a`), amely a
**javító út** mentő kivételére (illeszthetetlen javítólista az utolsó kísérletnél) bekötötte a válaszkulcs-tesztet
(`answerKeyBlockers`). A **rendes** mentő út kimaradt.

## Probléma — mérés

- Kódhely: `source/server/studio/experience-builder.ts`, `buildUnit` ciklusa: a
  `const salvaged = … salvagePacket(parsed.data, quotaAndValidate)` sor (utolsó kísérlet VAGY elakadás — `stuck`, ugyanaz a
  hibalista háromszor). A válaszkulcs-tesztek (`deps.answerKeys` → `answerKeyProblems`) csak akkor futnak, ha a csomag
  determinisztikus hibalistája üres (vagy csak arány-/örökölt eltérés). Ha a csomagban egy MÁSIK tétel determinisztikus hibás
  (pl. minta ↔ rubrika eltérés), a tesztek nem futnak; a mentő kivétel a hibás tételt kiveszi, és a maradék csomag
  **válaszkulcs-teszt nélkül** kerül át.
- Helyi reprodukció (fixture `standardFusionFixture`, 59 feladat): az 1. válasz egy hibás mintájú `bad-task`-ot tartalmaz,
  a javítókörök üres javítólistát adnak → 3 azonos hibalista → `bank-stuck` mentés („1 hibás tétel kivéve (bad-task)”). A
  `deps.answerKeys` hívásainak listája **üres**, a túl megengedő rubrikájú feladat (a saját tévhit-mintája teljes pontot kap)
  bekerül a kész bankba → a gyerek hibás válasza teljes pontot kaphat.
- A strukturális válaszkulcs (kvíz / választós módszer `correctIndex` az opciókon belül, `feedbackPerOption` hossza,
  opció-kötött kulcs) a mentő úton már ellenőrzött: a `quotaAndValidate` a `salvageSchema`-t (`experienceQuizSchema`,
  `methodSchema` finomítások) és a `quizCorrectIndexProblems` / `lessonSingleChoiceProblems` ellenőrzőt is futtatja. A rés
  tehát a nyílt feladatok **válaszkulcs-tesztje** (rubrika ↔ előre megírt helyes/hibás esetek).
- Élő adat (csak olvasás, `BEGIN READ ONLY … ROLLBACK`, 2026-12-09): 275 publikált lecke, 33 921 kulcsos tétel
  (29 571 kvíz, 2 404 `check` blokk, 1 946 módszer) + 7 döntés-`spec` (`best`) — **0** érvénytelen / hiányzó `correctIndex`,
  0 `feedbackPerOption`-hossz eltérés, 0 nem-egy `best`. A nyílt feladatok válaszkulcs-tesztje élőn modellhívást igényelne
  (fizetős) — nem mértük.

## Megoldás

1. A rendes mentő út (`salvaged`) ugyanazt a központi ellenőrzőt kapja, mint a #868 javító-mentése: `answerKeyBlockers`
   (ugyanaz a pool, gyorsítótár és blokkoló szabály: csak a „válaszkulcs-teszt: a hibás …” — túl megengedő rubrika — blokkol).
2. Közös kezelés mindkét mentő úton (`keyCheckedRescue`): a blokkoló leletű feladat **kikerül** (a mentő kivétel
   meglévő szabálya: „a hibás tétel kivehető”, tulajdonosi szabály, spec 2026-09-30-nem-elakado-kozzetetel) — ugyanazon a
   kereten belül (a csomag 20%-a, legalább 2 tétel, a már kivett tételekkel együtt), és a maradék csomag a TELJES
   ellenőrzésen (`quotaAndValidate`) újra átmegy. Így a gyártás nem áll meg egy rossz kulcsú feladat miatt.
3. Ha a kivétel nem fér a keretbe, vagy a maradék csomag nem érvényes (pl. a padló alá csökken): a mentés elmarad (a #868
   viselkedése), a válaszkulcs-lelet a következő kör hibalistájába kerül; az utolsó kísérlet után a hiba a megszokott
   „bankcsomagja a javító kör után sem megfelelő: … válaszkulcs-teszt: a hibás …” szöveggel áll meg — hibás kulcs nem jut át.
4. Miért kivétel és nem „javítandó” jelölés: a bankban nincs tételszintű „javítandó” állapot, amely a gyerektől elrejtené a
   tételt; a mentő kivétel és a T2.1 (`trimAnswerKeyFailures`) is kivétellel kezeli a hibás tételt. A nyitott lelet
   (`openIssues`) csak a számítási gyanúé (a kiadási kapu ott tételt vehet ki) — a rubrika-szivárgásra nincs ilyen kapu.

## Nem-célok

- Nem írunk új válaszkulcs-ellenőrzőt; nem változik a válaszkulcs-tesztek tartalma, a kalibráció, a T2.1 padló-szabály.
- Nem változik a gyártó prompt / TEACHING_CONTRACT (lenyomat-frissítés nem kell).
- Élő adatba nem írunk; a publikált leckék utólagos válaszkulcs-tesztje (modellhívás) nem része.

## Szélső esetek

- `deps.answerKeys` nincs bekötve → nincs blokkoló (változatlan).
- Esetek nélküli feladat (`cases: null`) → nincs lelet (változatlan `answerKeyProblems`).
- Csak „a helyes válasz nem kap teljes pontot” lelet → nem blokkol (a rendes úton is csak jelentés).
- Célzott (régi csomag) javításnál (`previousRepair`) csak a javított tételek kapnak tesztet (a meglévő pool-szabály).
- Kivétel után a maradék csomag nem érvényes → mentés elmarad, a lelet a hibaüzenetben.

## EARS

- AMIKOR a rendes mentő út (`salvagePacket`) csomagot ment, a rendszer a megmentett csomag feladatain lefuttatja a
  válaszkulcs-teszteket (`answerKeyBlockers`).
- HA egy feladat válaszkulcs-tesztje blokkoló (túl megengedő rubrika), AKKOR a rendszer a feladatot kiveszi, feltéve, hogy a
  kivétel a mentő keretbe fér és a maradék csomag minden ellenőrzésen átmegy; ekkor a gyártás folytatódik.
- HA a kivétel nem fér a keretbe vagy a maradék csomag érvénytelen, AKKOR a rendszer a mentett csomagot nem veszi át, és a
  válaszkulcs-leletet a hibalistába írja.
- A rendszer a javító út mentésén (#868) ugyanezt a szabályt alkalmazza.
