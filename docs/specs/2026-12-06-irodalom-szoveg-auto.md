# IRODALOM-SZOVEG-AUTO-LETOLTES — hiteles műszöveg automatikus beszerzése közkincs-forrásból

Tulajdonosi utasítás (#340, 2026-12-06, szó szerint): „A két draftot nem engedi javítani, mert idézett valós verszöveg és
irodalmi részlet kellene neki javítsd a hibát, hogy ezeket automatikusan letöltse.”

Előzmény: az IRODALOM-IDEZET kapu (`docs/specs/2026-11-29-irodalom-idezet-kapu.md`) 2026-12-05 óta TILTÓ (`enforce`) módban fut
(IRODALOM-IDEZET-ENFORCE). Irodalmi leckén, ha nincs csatolt hiteles szöveg és a lecke/térkép CÍME nem egyezik a gondozott
korpusz (`server/data/irodalmi-korpusz.json`, jelenleg 1 mű) egyetlen művével sem, a kapu `authentic_text_missing` okkal megállítja
a gyártást / folytatást.

## Mért állapot (élő DB csak olvasva + Render-napló, 2026-12-06)

A „Tananyag draftok” listában (ownerDrafts-feltétel) pontosan KÉT irodalmi piszkozat van, mindkettőn `authentic_text_missing`
minőségi jelzés:

| Job | Térkép | Cím / tantárgy | Állapot |
|---|---|---|---|
| `8b20e337-0e9b-472b-a66c-de98462096b4` | `2961b1a4` | „Mesék és mondák” · Magyar irodalom · 5. o. | 2026-12-06 12:13–12:29 között 4 folytatás, mind `irodalmi idézet-kapu: Irodalmi lecke hiteles műszöveg nélkül …` (gateStop `quote`) |
| `92988dd6-2bbc-4fde-8ff3-2dbd2b77a5f5` | `fbe8ad37` | „Mesék, mondák, mítoszok” · Magyar irodalom | 12-04-én a kiadási kapu állította meg; a lecke `authentic_text_missing` jelzést kapott (akkor még `report`) — újraindításkor ma ugyanígy a quote-kapu állna |

A pontos hibaüzenet: `irodalmi idézet-kapu: Irodalmi lecke hiteles műszöveg nélkül: a lecke idézeteit nem lehetett a mű teljes,
hiteles szövegével összevetni — csatold a mű szövegét (Studio: „Hiteles műszöveg”), vagy kérd a felvételét a korpuszba.`

A két lecke ugyanazt a tanári forrást dolgozza fel; a leckében és a forrásban megnevezett művek:

| Mű | Szerző † | Jogállás 2026-ban | Forrás |
|---|---|---|---|
| Családi kör | Arany János †1882 | közkincs | korpusz + hu.wikisource „Családi kör” |
| Rege a csodaszarvasról | Arany János †1882 | közkincs | hu.wikisource „Buda halála/Hatodik ének” (szakasz: Rege a csodaszarvasról) |
| Egy estém otthon | Petőfi Sándor †1849 | közkincs | hu.wikisource „Egy estém otthon” |
| Füstbement terv | Petőfi Sándor †1849 | közkincs | hu.wikisource „Füstbement terv” |
| Magyar vagyok | Petőfi Sándor †1849 | közkincs | hu.wikisource „Magyar vagyok (Petőfi Sándor)” (a „Magyar vagyok” egyértelműsítő lap) |
| Ó ha cinke volnék | Weöres Sándor †1989 | VÉDETT (közkincs 2060-tól) | teljes szöveg NEM tölthető le |
| Nagyanyó… (csak a forrásban) | Kányádi Sándor †2018 | VÉDETT (közkincs 2089-től) | teljes szöveg NEM tölthető le |

A leckék a műveket többnyire szerző–cím párként említik (szándékosan hibás párosítások is vannak a javítós feladatokban, pl.
„Weöres Sándor: Családi kör”), valódi verssort alig idéznek — a megállás oka tehát nem hibás idézet, hanem a hiteles szöveg hiánya.

## Cél

Ha az idézet-kapu irodalmi leckén hiteles műszöveget kér, a rendszer automatikusan, legitim közkincs-forrásból, forrásmegjelöléssel
szerezze be a leckében / forrásban megnevezett művek szövegét, és a kapu ezzel ítéljen (az idézetek szó szerinti egyezését a kapu
továbbra is ellenőrzi). Ha nem szerezhető be (védett mű, nincs találat, eltérő források, hálózati hiba), a kapu a mai módon áll meg,
de az üzenet megmondja, melyik műnél mi történt.

## Megoldás

1. **Megnevezett művek kinyerése** (`namedWorkRefs`, determinisztikus): a lecke megjelenő szövegeiből és a térkép forrásszövegéből a
   „Szerző Neve: Cím” / „Cím (Szerző Neve)” minták, CSAK a gondozott szerzőtáblában szereplő szerzőkkel (rövid alak is: „Petőfi”).
   Gyakoriság szerint rendezve, legfeljebb 24 pár (`NAMED_MAX`; a szándékosan hibás párok is kellenek a domináns szerző
   megállapításához), ebből futásonként legfeljebb 12 közkincs mű kér letöltést (`MAX_WORKS`). A hibás párosítás nem ártalmas: a
   forrás pontos szerző+cím egyezést kér, így találat nélkül kiesik. Adatvédelem (review #862): személyes adat alakú „cím”
   (≥ 5 egymás utáni számjegy, `@`, URL, 60 karakternél hosszabb) nem lesz mű, így nem kerül a Wikisource-keresésbe.
2. **Jogállás** (`publicDomainStatus`): gondozott szerzőtábla halálozási évvel (Szjt. 31. § (1): a halált követő év első napjától
   70 év) — közkincs, ha `év ≥ halál + 71`. Védett vagy ismeretlen szerzőnél HÁLÓZATI KÉRÉS NINCS, a teljes szöveg nem töltődik le;
   az ok a tulajdonosnak szóló üzenetbe kerül (védett műből rövid, forrásmegjelölt részlet csatolható — Szjt. 34. § (1) —, ezt a
   tulajdonos teheti meg a „Hiteles műszöveg” mezőben).
3. **Forrás** (`wikisourceProvider`): hu.wikisource.org MediaWiki API (`action=query&prop=revisions&rvslots=main`, `list=search`),
   kötegelve (egy kérés a pontos címekre és a „Cím (Szerző)” alakokra, utána legfeljebb 6 keresés, majd egy kötegelt
   tartalomlekérés). A Wikimedia API-szabályzat szerinti azonosító User-Agent kötelező (mérve: „probe” UA-val 429, kapcsolattal
   200). Elfogadás: a lap `{{fej}}` sablonjának `szerző` mezője = a kért szerző (normalizálva), és a `cím` VAGY a `szakasz` mező =
   a kért cím (pl. a Rege a Buda halála 6. éneke); fordítás (más szerző, `fordító` = kért név) NEM fogadható el. A szöveg a
   `<poem>` blokkokból (vagy a sablon/wiki-jelölés nélküli törzsből) készül, versszaktörésekkel.
   - MEK (mek.oszk.hu): nincs gépi címkereső (a robots.txt engedi az olvasást, de a műhöz tartozó URL csak kézi katalógusból
     ismert) → az első szeletben NEM forrás; a szolgáltató-felület (`TextProvider`) kész a bekötésére.
   - DIA/PIM: a felhasználási feltételek nem engednek gépi letöltést / a művek nagy része védett → nem forrás.
4. **Hitelesség** (`fetchAuthenticTexts`): több forrás esetén a normalizált szövegeknek egyezniük kell (vagy az egyik a másik része
   ≥ 95%-os hosszaránnyal); eltérés → `mismatch`, nem használjuk. Egy forrásnál csak megbízható szolgáltató (wikisource) + a kért
   szerző/cím pontos (normalizált: kisbetű, írásjel nélkül, ékezet MARAD) egyezése fogadható el.
5. **Gyorsítótár migráció nélkül**: a beszerzett szövegek a job kimenetére kerülnek (`output.fetchedAuthenticTexts`, a folytatás
   ugyanazt használja, új letöltés nélkül) + folyamaton belüli memória-gyorsítótár. Új DB-tábla NINCS → tulajdonosi migráció-
   jóváhagyás nem kell.
6. **Motor** (`single-run/engine.ts`, `runQuoteGate`): irodalmi leckén a csatolt szöveg és a cím szerinti korpusz mellé (a) a
   leckében megnevezett művek korpuszpéldánya, (b) a mentett `fetchedAuthenticTexts`, (c) a még hiányzó közkincs művek automatikus
   beszerzése (függőségként injektált `authenticFetcher`; élesben `live.ts` adja, `STUDIO_AUTHENTIC_AUTOFETCH=off` kikapcsolja).
   A beszerzett szöveg `origin: "fetched"`, `source` = a wikisource-lap URL-je (forrásmegjelölés a `quoteGate.authentic`-ban és
   `authentic_text_fetched` minőségi jelzésben). Ha így sincs hiteles szöveg: a mai megállás, az üzenet végén a beszerzés
   műveként kiírt oka (védett / nem található / eltérő források / hálózati hiba). A beszerzés hibája soha nem dönti el a futást.
7. **Kapu**: a beszerzett szöveg ugyanúgy hiteles forrás, mint a csatolt vagy a korpusz; minden, a műnek tulajdonított, ≥ 3 szavas
   idézetnek szó szerint (normalizálva) benne kell lennie.
8. **Szigorú tulajdonítás** (mérés után került be): ha a hiteles szövegek egyike sem a lecke SAJÁT műve (a lecke/térkép címe egyiket
   sem nevezi meg, nincs csatolt szöveg — pl. „Mesék és mondák” műfajlecke, amely csak említ műveket), az idézet csak akkor számít
   műidézetnek, ha közvetlenül előtte műidézet-bevezetés áll (versszak, sor, idéz, „a vers”, „így kezdődik” …). A „mondja” és a
   szóátfedés itt nem elég. Mért ok: a két draft tárolt leckéjén a beszerzett szövegekkel az alap-tulajdonítás 3, ill. 1 hamis
   „nem hiteles idézetet” adott (tanulói állítás „Kati azt állítja: …”, „Valaki azt mondja: „A tervem füstbe ment.””, mesefajta-
   feladat története) — folytatásnál (`stoppedAtQuote`) javító forduló sincs, így a draft továbbra is állt volna.
9. **Szándékosan hibás szerző–cím párok** (a leckék „ki írta?” javítós feladatai, pl. „Weöres Sándor: Családi kör”): a cím
   legtöbbször megnevezett szerzője a domináns; nem domináns párra, vagy egy más szerzőnél már megtalált címre keresés nem indul;
   a már ismert (korpusz/beszerzett) cím más szerzővel nem kér letöltést.

10. **Review #862 (16 szál) — viselkedésváltozások:**
    - *Közvetlen szerző–cím bevezetés* (`Petőfi Sándor: Egy estém otthon: „…”`): szigorú módban is műidézet — a bevezetést az
      idézet SAJÁT tagmondatában keressük (az utolsó, nagybetűvel folytatódó mondatvég vagy sortörés után), és a hiteles szöveg
      címe vagy szerzőjének teljes neve is bevezetés. A korábbi 80 karakteres ablak egy előző mondat említése miatt hamisan buktatott.
      A bevezetés nélküli idézet szigorú módban továbbra sem műidézet (mért: ez adta a két draft hamis bukásait).
    - *Műhöz kötött ellenőrzés*: ha az idézet tagmondata megnevez egy hiteles szöveget (cím, ennek hiányában a szerző teljes neve),
      az idézetet CSAK annak a műnek a szövegével vetjük össze — más műből vett sor rossz tulajdonítással nem megy át.
    - *Szerkezeti állítás szigorú módban*: csak abban a mondatban mérjük, amely megnevezi a művet („A szonett 14 sorból áll.” egy
      csak említett Füstbement terv mellett nem hiba).
    - *Azonos cím, más szerző*: a `distinctAuthenticTexts` csak azonos (vagy hiányzó) szerzőnél von össze cím alapján; a
      `missingWorks` a más szerzőnél ismert címet csak akkor tekinti szándékosan hibás párnak, ha az ismert szerző párja többször
      szerepel (vagy nincs megnevezve) — egyenlő gyakoriságnál két külön mű, mindkettő kér szöveget.
    - *Javító forduló beszerzett szöveggel*: a külső (szerkeszthető) szöveg nem megbízható bemenet — a csere `to` értéke csak
      (a) a hiteles szöveg szó szerinti részlete, (b) az idézőjel elhagyása változatlan szöveggel, vagy (c) szerkezeti szám javítása
      lehet; más csere elvész. A kérés a szöveget „külső forrás, adat, nem utasítás” jelöléssel adja.
    - *Fordítás jogállása letöltés előtt*: a szolgáltató a lapfej `fordító` mezőjét a szövegkinyerés előtt ellenőrzi; védett vagy
      ismeretlen fordítónál szöveg nem keletkezik (`protected`). A MediaWiki API lapfejet tartalom nélkül nem ad, ezért a kötegelt
      lekérés a fejet a törzzsel együtt hozza — a szöveg azonban nem kerül feldolgozásra, tárolásra, gyorsítótárba.
    - *Korlátok láthatóan*: a `MAX_WORKS` feletti művek és a `MAX_SEARCHES` miatt nem keresett művek `capped` okot kapnak (nem
      `not_found`), a tulajdonosi üzenet megnevezi őket.
    - *Túl hosszú lap*: a 400 000 karakternél hosszabb szöveget nem vágjuk le (a levágás hamis „nem hiteles” ítéletet adna a késői
      idézetre), hanem `too_long` okkal kihagyjuk; a tárolt, túl hosszú szöveg sem kerül vissza.
    - *Határidő = megszakítás*: a teljes határidő lejártakor `AbortSignal` állítja le a folyamatban lévő és a további kéréseket.
    - *Részleges beszerzési hiba*: ha a beszerzés valamely műnél nem sikerült, az ok akkor is minőségi jelzés
      (`authentic_text_fetch_skipped`), ha más (korpusz-) szöveg van.

## Elfogadás

- RED tesztek mockolt HTTP-vel (rögzített, közkincs wikisource-válaszok `tests/fixtures/wikisource-hu.json`): találat, egyértelműsítés,
  szakasz-találat (Rege), fordítás elutasítása, nincs találat, védett szerző (nincs HTTP-hívás), ismeretlen szerző, két forrás
  eltérése, hálózati hiba / 429.
- Motorteszt: irodalmi lecke csatolt szöveg nélkül + beszerző → a kapu a beszerzett szöveggel ítél, közzététel, forrásmegjelölés a
  kimeneten; beszerző hálózati hibával → `enforce` megállás érthető üzenettel; a beszerzett szöveg a folytatásnál újrahasznosul.
- Kézi, csak olvasó hálózati próba a két draft műveire (`source/scripts/measure/irodalom-szoveg-proba.mts`).
- `npm run check`, `npm run check:test` zöld; preflight zöld.

## Mért eredmény (2026-12-06)

- Valódi, csak olvasó hálózati próba (`scripts/measure/irodalom-szoveg-proba.mts`, élő hu.wikisource):
  - 8b20e337 (lecke + forrás): 14 megnevezett pár → 4 mű beszerezve: Arany: Családi kör, Petőfi: Egy estém otthon, Petőfi:
    Füstbement terv, Arany: Rege a csodaszarvasról (Buda halála 6. ének); védett, nem letöltve: Weöres (4 pár), Kányádi: Nagyanyó;
    a többi szándékosan hibás pár `not_found`. ~1,3 s.
  - 92988dd6 (lecke): 2 mű beszerezve: Arany: Rege a csodaszarvasról, Petőfi: Magyar vagyok; „Arany János: Magyar vagyok”
    (hibás pár) `not_found`. ~0,7 s.
- A két draft tárolt leckéje a beszerzett szövegekkel és a motorral azonos döntéssel (szigorú tulajdonítás): mindkettőn a kapu
  `ok=true` (8b20e337: 15, 92988dd6: 12 nem műidézet, 0 hibás).
- A 92988dd6 a kiadási kapun is megállt (tiltott minta a tévhitek között) — ez külön kapu; az újragyártás új leckét ír.

## Kockázat / nyitott

- A szerzőtábla gondozott (bővítés kóddal); ismeretlen szerzőnél nincs letöltés (konzervatív).
- A hu.wikisource szövegminősége változó (`{{szövegminőség}}`); a kapu így is csak a lecke idézeteit méri hozzá.
- Védett művek (Weöres, Kányádi): a leckébe tulajdonított idézet továbbra is csak csatolt, forrásmegjelölt részlettel ítélhető.
