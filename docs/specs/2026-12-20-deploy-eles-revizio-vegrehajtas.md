# Végrehajtás – az éles változat hiteles ellenőrzése

A [jóváhagyási és elfogadási feltételeket tartalmazó terv](../../docs/specs/2026-12-20-deploy-eles-revizio.md) E1–E5 pontjai alapján. A [D5 eredeti döntése](2026-12-07-elo-proba-deploy.md) továbbra is az élesítés utánra helyezi a próbát. A külső végrehajtót és az automatikus visszaállítást az új kérés felülírja.

## 1. Kiinduló állapot

- A változásokat a WebSuli ütemezőágán, az aktuális főággal összevetve dolgozd fel. Az állapotfájl, a ténylegesen futó ütemező és a szolgáltatói beállítások módosítása nem része a fejlesztői tesztnek.
- Olvasd össze a `scripts/ops/deploy-utemezo.mjs`, `scripts/ops/deploy-utemezo.test.mjs`, `scripts/qa/gates/gates.config.json`, `scripts/qa/active-runs-guard.sh`, `source/server/routes.ts`, `source/server/studio/lesson-routes.ts` és `scripts/kovetelmeny/feladat.py` szerződéseit. Az éles verzió a nyilvános válasz `revision` mezője. A feladatoknál a már létező `pr-elo` műveletet használd.
- A különböző korábbi állapotokhoz készíts mesterséges bemenetet. A teszt ideiglenes állapotfájlt, hamis Git-, Render-, HTTP-, órakezelő-, futásőr- és feladatíró függőséget kapjon. Az indításokat a hívások pontos sorrendjével és darabszámával ellenőrizd. Az éles szolgáltatások elérése teszt közben legyen tiltva.

## 2. Először a hibát kimutató tesztek

A meglévő #750 és S8 esetek elvárásait tartsd meg ott, ahol a szerződés változatlan. Az üres Render-listára eddig telepítést váró tesztet az új tulajdonosi követelmény szerint fordítsd meg. A rövid helykitöltő SHA-k helyett használj eltérő, teljes hosszúságú mesterséges azonosítókat. A forráskód szövegének ellenőrzését egészítsd ki egy valódi döntési kör futtatásával, helyettesített külső függőségekkel.

| Eset | Vizsgálandó eredmény |
| --- | --- |
| Render és főág egyezik, a publikus cím régebbi verziót ad | Nincs naprakész jelzés és POST. A nyilvános eltérés nem takarható el sikeres tartalékcímmel. |
| Ismételt lekérés ugyanabban az időpillanatban, függő próba, száraz futás | Minden körben friss, egyedi URL és gyorsítótárat kizáró fejléc. Az egészségvégpont válasza sem tárolható. |
| HTTP 503 vagy 204, hibás JSON, hiányzó vagy hibás status, üres, nulla, rövid vagy eltérő revision, átirányítás, időtúllépés | Nincs siker. A válasz és a várt érték egyidejű hiánya sem egyezés. |
| Hibás, több soros vagy üres ls-remote, első vagy második Git-hívás hibája | Nincs POST. A helyi HEAD soha nem lép a távoli főág helyébe. |
| Render-hiba, üres lista, ismeretlen állapot, hiányos commit vagy telepítési azonosító | Nincs POST. Függő telepítésnél a követési kulcs megmarad. |
| A futásőr közben A-ról B-re változik a főág vagy másik Render-telepítés indul | Az adott körben sem A, sem B nem települ. Következő körben B csak új ellenőrzések után telepíthető. |
| Az őr aktív vagy hibás, a meccsadat hiányos, szöveges nulla, logikai hamis, pozitív vagy időtúllépés | Nincs POST. Az ismert kikapcsolt módot és a tényleges számtípusú nulla esetét külön mérd. |
| Igazolt lemaradás, azonos első és második főág, szabad őrök, változatlan Render | Pontosan egy POST a helyes szolgáltatásra és a teljes ellenőrzött commitra. Hiányos indítási válasznál nincs vak ismétlés. |
| Korábbi főág hibája után új javítás, saját régebbi függő telepítés, deactivated állapot | Külön követés telepítési azonosító alapján. A későbbi javítás csak igazoltan szabad és ismert szolgáltatói állapot mellett indulhat. |
| Három sikertelen health mérés vagy három infrastruktúra-hiba | Riasztás. Nincs sikerjelölés, újratelepítés, visszaállítás vagy előreléptetett lastLiveSha. |
| Élő PID, megszakadt próba, hibás előző SHA, hiányzó Git-objektum, időközben változó publikus verzió | Nem indul párhuzamos próba, nem könyvelhető téves siker. |
| Több PR, változott és törölt próbafájl, hibás próbautasítás, tiltott URL, idegen átirányítás | Minden érintett PR és a telepített fán meglévő próbája számít. Az olvasási hibát különböztesd meg az igazolt törléstől. Idegen célra nem indul kérés. |
| OK, FAIL, GYANUS, INFRA, sikertelen feladat-DB írás | Csak OK léptet állapotot. Az adminisztrációs hiba újrapróbálható, semmilyen próba nem indít visszaállítást. |
| Száraz futás függő próbával, korábbi hibával, naprakész és telepíthető állapottal | Nulla módosító hálózati hívás, nulla fájlírás, nulla adatbázis-módosítás. |

## 3. Megvalósítási sorrend

1. Válaszd le a hálózati és Git-olvasást a tiszta döntési függvényektől. Az ütemező egy körét paraméterezhető függvényből hívd. A CLI csak a tényleges függőségeket és az argumentumokat adja át. A `healthOk` önmagában is védje a várt azonosító és a válasz érvényességét.
2. A nyilvános állapotot a korai visszatérések előtt is mérd. A `followPending` állapotváltását pontosan egyszer könyveld. Saját követett telepítés hibája után ne fusson le az ugyanarra a commitra vonatkozó naprakész ág. Az ismeretlen szolgáltatói választ kezeld külön a futó és a befejezett állapottól.
3. A telepítési ág végén az őrök után ismételd meg a változó bemenetek ellenőrzését. A főág utolsó összehasonlítása és a POST közé már ne tegyél hosszú műveletet. Tartsd meg az ismétlődő várakozási értesítések korlátját. A tényleges állapotváltás és a sürgős hiba azonnal legyen látható.
4. A jelenlegi `runEloProba` külső shellhívását cseréld a WebSuli saját, importálható próbamoduljára. Az `ELO_PROBA_SH` ne állíthassa vissza a külső végrehajtót. A `collectProbe` a telepített tartományból, memóriában adja át a próbákat. A `--dry` út ne hívja a jelenlegi fájlírót vagy mesterséges OK-t előállító próbát. Az új kód ne olvasson más repót és ne végezzen új kulcskezelést.
5. A `scripts/ops/elo-proba.mjs` modulban ellenőrizd a nyilvános JSON-válaszok szerkezetét, a média típusát, a PDF-munkást és a próbasorokat. Használj idő- és méretkorlátot. A szolgáltatói naplókhoz ne kérj hozzáférést. A `LOG` és más nem támogatott sorokra a próba adjon `GYANUS` eredményt, és ilyenkor az ütemező ne könyvelje igazoltnak a kiadást.
6. Az utolsó igazolt verziót és az aktuális mérési eredményt külön tárold. A próba után a feladatkezelő sikerét is ellenőrizd. A régi állapotfájlra és félbemaradt írásra legyen visszaolvasási teszt. A diagnosztika csak a szükséges verziót, időt, állapotot és összesített okot tartalmazza.

## 4. Visszaellenőrzés és kiadás

- A célzott parancsok a repó gyökeréből `node --test scripts/ops/deploy-utemezo.test.mjs`, `node --test scripts/ops/elo-proba.test.mjs`, `python -m unittest scripts/kovetelmeny/test_feladat.py` és `git diff --check`. Elvárt kilépési kód mindegyiknél 0. Az adatbázis-próba csak a teszt saját eldobható állományára írhat.
- Igazold a hamis pozitív elleni védelmet. Szimuláltan változzon meg a főág az őrben, legyen másik publikus verzió az élőnek jelölt Render mögött, és bukjon el a próba utolsó ellenőrzése. A teszt akkor is bukjon, ha csak a végső státuszt írná felül a hibás ág.
- A repó G1–G4 kapuit az aktuális commitra futtasd, az eredményeket a PR-ban add meg. A PR idézze a D5 jóváhagyást, és külön írja le az új kérés szerinti változást. A G4.5-öt a tényleges fájllista szerint értékeld. A történeti D5 döntés önmagában nem jogosít más PR címkézésére.
- A zöld kapuk és az engedélyezett kiadás után először száraz döntést ellenőrizz. A tényleges telepítés csak az ütemezőn keresztül, üres futás- és meccsállapotban indulhat. A kiadás bizonyítéka a frissen olvasott távoli főág, a Render telepítési azonosítója és commitja, a nyilvános egészségválasz, a próbaeredmény és az érintett PR-ok naplózott állapota. A következő száraz körnek azonos változat mellett új indítás nélkül kell lezárulnia.
