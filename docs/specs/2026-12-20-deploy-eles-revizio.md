# WebSuli – az éles változat hiteles ellenőrzése és az ütemezett kiadás

## Cél és korábbi döntések

A kezelő minden körben lássa, melyik a távoli főág, mit jelez a Render, mit szolgál ki a nyilvános cím, és melyik változat ment át az élő próbán. Ezeket a teljes Git-azonosító kapcsolja össze. A felületre szánt rövidítés csak megjelenítésre használható.

- A [#275 tulajdonosi döntés](2026-12-01-deploy-utemezo.md) szerint ötpercenként az ütemező dönt a telepítésről. Aktív gyártás, javítás vagy mérkőzés alatt nem telepít. A merge és a deploy külön lépés marad.
- A [D5 jóváhagyás](2026-12-07-elo-proba-deploy.md) 2026. december 7-én így szólt. „Igen, az élő próba a deploy-ütemező része legyen, az élesítés után.”
- Az új tulajdonosi kérés szerint az ellenőrzés kizárólag a WebSuli része. Ez felülírja a korábbi külső próbafuttatást és az automatikus visszaállítást. A [novemberi próba](2026-11-29-elo-proba.md) nyilvános működési próbái és a D5 feladatnaplózása megmaradnak. Más projektet, külső automatizmust, Render-beállítást és hitelesítő adatot ez a változtatás nem módosít.

## Igazolt hiányok a bfa2e992d ágon

A `decideDeploy` a legutóbbi telepítés `live` állapotából és a commitból következtet a naprakészségre. A `main` csak saját, függő telepítésnél olvas egészségjelzést. Üres Render-listánál a korábbi teszt telepítést vár. A főágat a futásőr előtt egyszer olvassa ki. Az őr akár 90 másodpercig is dolgozhat. A próba feladása és a `GYANUS` eredmény is előreléptetheti a `lastLiveSha` mezőt. Az ütemező a külső próba hibáját megtörtént visszaállításként jelenti.

## Elfogadási feltételek

### E1. Hiteles pillanatkép

Minden körben, a `--dry` módban, a függő és az azonos commitú ágakon is friss GET kérés olvassa a `scripts/qa/gates/gates.config.json` fájlban rögzített nyilvános WebSuli-eredet `/api/health` végpontját. A kérés használjon egyedi lekérdezési paramétert, `cache: "no-store"` módot, újraérvényesítést kérő HTTP-fejléceket, korlátos várakozást és tiltott átirányítást. A szerver válaszán is legyen `Cache-Control: no-store`. Korábbi válasz, állapotfájl vagy a közvetlen Render-cím sikere nem igazolja a nyilvános címet. A diagnosztikai tartalékcímet külön kell jelölni.

A várt válasz HTTP 200, értelmezhető JSON-objektum, `status === "ok"` és valós, 40 hexadecimális számjegyből álló `revision`. Üres, rövid, csupa nulla vagy nem szöveges azonosító érvénytelen. A hiányzó várt és kapott mező egyezése sem siker. A teljes azonosítókat a validálás után egységes kisbetűvel hasonlítsuk össze. A friss főág forrása a távoli `origin` pontosan egy `refs/heads/main` sora. A Git hibája, üres, többértelmű vagy másik refet jelölő kimenete tiltja a telepítést. Az aktuális munkafa HEAD-je nem helyettesíti a főágat.

### E2. Döntési sorrend

| Megfigyelés | Elvárt viselkedés |
| --- | --- |
| A főág, a Render vagy a nyilvános egészségjelzés nem értelmezhető | Várakozás vagy hiba indokkal. Sem siker, sem telepítési POST. |
| Hiányzó, üres, hibás Render-lista, hiányos azonosítók, ismeretlen vagy kizárólag inaktív állapot | Ismeretlen állapot. Leállás telepítés nélkül, függő azonosító megőrzése. |
| Ismert futó telepítés bármelyik commitra | Várakozás. A saját telepítést mindig a saját azonosítóján kövessük. |
| A főágra indított telepítés megbukott vagy a próba hibát igazolt | Riasztás. Ugyanerre a változatra ne induljon automatikus ismétlés vagy visszaállítás. |
| A Render élő változata és a nyilvános változat eltér | Eltérés jelzése mindkét azonosítóval. Az ütemező vár és ismét mér. |
| A Render élő változata és a nyilvános változat egyezik, a főág másik, újabb commiton áll | Az E3 feltételeivel telepíthető a főág. |
| Mindhárom azonosító egyezik | Az élő változat azonos a főággal. Naprakésznek csak sikeres, ehhez a kiadáshoz tartozó próba után minősülhet. |

Az előző, másik commitra megbukott telepítés önmagában nem tiltja egy új javítás kiadását. Ilyenkor előbb külön azonosítsuk a ténylegesen élő Render-példányt, és vessük össze a nyilvános válasszal. A legutóbbi sikertelen rekordot ne írjuk ki élő verzióként. A `deactivated` állapot lezárhat egy korábban követett azonosítót, sikeres próbát nem igazol.

### E3. Változás a döntés közben

Kiadás előtt a `scripts/qa/active-runs-guard.sh` sikeres kilépése és az élő meccsek hiánya egyaránt szükséges. A meccskapu a dokumentált kikapcsolt módot vagy tényleges számtípusú nulla aktív meccset fogadja el. Hibás válasz, időtúllépés vagy aktív futás esetén várni kell. Az őrök után újra olvassuk a Render állapotát és a nyilvános verziót, végül közvetlenül a POST előtt ismét a távoli főágat. Új telepítési azonosító, állapotváltozás, új főág vagy olvasási hiba esetén a teljes korábbi döntés érvényét veszti. Az új változatot a következő kör ellenőrizze újra a saját kiadási bizonyítékaival.

A POST kizárólag a kétszer ellenőrzött teljes `commitId` értéket küldheti. A visszaadott telepítési azonosító nélkül az indítás bizonytalan. A következő kör előbb egyeztesse a szolgáltatói állapotot. Az ellenőrzés és a külső POST közötti időrés két külön szolgáltatásnál nem tehető atomivá. Az indított azonosító követése és a következő kör újraolvasása ezért kötelező.

### E4. Követés és élő próba

Az ütemező saját függő telepítése az azonosítója és a várt commit alapján követendő, akkor is, ha közben újabb főág érkezik. A Render `live` jelzését követő három sikertelen egészségmérés után maradjon látható a hiba. Ugyanabban a körben későbbi döntés ne írja felül. A korábbi ellenőrzött változatot csak igazolt siker léptetheti előre.

A WebSuli saját, csak olvasó próbája minden újonnan igazolt élő kiadás után fusson, akkor is, ha a korábbi folyamat állapotmentés előtt megszakadt. Az elvárt eredményt a vizsgált telepítéshez kössük. A próba elején és végén is igazolni kell a kiszolgált verziót. Másik éles verzió felbukkanásakor a korábbihoz nem könyvelhető siker. Függő próba alatt nincs új indítás. Élő folyamat próbáját a következő kör ne indítsa még egyszer.

1. Olvassuk a nyilvános egészségállapotot, a meccsállapotot, a publikált leckék listáját, egy publikált lecke fejezeteit és elérhető kisfilmjeit. Egy már létező médiaelemnél korlátozott tartománykéréssel ellenőrizzük a 200/206 választ és a médiatípust. A legújabb lecke még készülő kisfilmje esetén másik publikált, kész mintát keressünk. A hiányt nyíltan jelezzük. A próba soha nem indít gyártást, újragyártást, tanulói mentést vagy levelet.
2. A PDF-megjelenítőnél a jelenlegi `/pdfjs/pdf.worker.min.mjs` fájl ellenőrzendő. A korábbi `.js` útvonal csak történeti adat. A frontend működése külön mérendő, a szerver azonosítója önmagában nem bizonyítja a frontend állapotát.
3. Az utolsó sikeres próba óta beolvadt PR-okhoz tartozó `docs/specs/*-elo-proba.txt` sorokat a telepített Git-fából olvassuk. A `URL|várt részszöveg` forma rögzített WebSuli-eredetű HTTPS GET. Az engedélyezett utak a `/api/health`, `/api/rt/status`, `/api/lessons` és `/pdfjs/pdf.worker.min.mjs`, relatív vagy teljes `https://websuli.vip` címmel. Idegen cím, felhasználói adatot tartalmazó URL, átirányítás, hibás vagy nem támogatott előírás soha nem eredményezhet sikert. A hívások sem hitelesítő adatot, sem sütit nem küldhetnek.
4. Ez a próba kizárólag a publikus WebSuli-válaszokat igazolja. A [novemberi külső próba](2026-11-29-elo-proba.md) szolgáltatói naplóablakát és eseményeit nem olvassa. A `LOG|regex|N` és minden ismeretlen vagy tiltott próbasor eredménye `GYANUS` (3). A próbafájl tartalmát tilos parancsként vagy reguláris kifejezésként végrehajtani. A bizonyíték csak összesítést tartalmazhat, nyers naplót és személyes adatot nem.
5. A próba az első öt legfrissebb publikált lecke között keressen kész médiát. A meglévő képes és videós jeleneteknél a mozgóképet vagy a hangot, a kóddal rajzolt lépéseknél a hangot ellenőrizze. Ha egyetlen minta sem áll rendelkezésre, az eredmény `GYANUS`. Ismert hibás tartalom `FAIL` (1), megszakadt kérés `INFRA` (2), igazolt nyilvános siker `OK` (0). Kérésenként legfeljebb 12 másodperc a várakozás.

### E5. Állapot és bizonyíték

- A vizsgált tartomány az előző igazolt változattól a telepített commitig terjed, első szülő szerint. Első indulásnál a legutóbbi commit a kezdő minta. A nem elérhető Git-objektum vagy sikertelen tartományolvasás nem tekinthető üres változásnak.
- A meglévő `feladat.py pr-elo` parancs a tartomány összes azonosított PR-jára kapjon eredményt. Kizárólag `OK` esetén léptethető a kapcsolt nyitott tétel `elo_ellenorizve` állapotba. A `FAIL` és a `GYANUS` eseményt rögzít, lezárt tételt nem nyit újra. A bizonytalan állapot és az infrastruktúra-hiba nem módosíthatja az utolsó sikeres próba azonosítóját. Legfeljebb három infrastruktúra-próba után riasztás szükséges. A feladatnaplózási hiba látszódjon, ismétlése ne indítson új telepítést.
- A jelentés tartalmazza a főág, a szolgáltatói és a tényleges éles verzió azonosítóját, a telepítési azonosítót, a mérés időpontját, a próbák eredményét és a döntés indokát. Hiányzó adatot jelöljön ismeretlennek. A régi állapotfájl önmagában nem bizonyítja a jelenlegi sikert.
- A `--dry` ugyanazokat az olvasásokat és döntést végzi, de nem ír állapotot, próbafájlt, feladatot, bizonyítékot vagy külső állapotot. A tervezett próbát nem jelenti sikeresnek.
- A kiadási napló és az új próbakód a WebSuli saját hatókörén belül marad. A meglévő ütemező indítási módját és állapotfájl-szerződését az átállás ne törje meg. Külső repóbeli szkript, másik projektbe irányuló olvasás, automatikus visszaállítás és automatikus újratelepítés hiba után kizárt.
