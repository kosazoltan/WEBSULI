# Kisfilm — a kezdőkép-kapu és a bukott fejezetek gyökerokai (KISFILM-KEPKAPU-GYOKEROK)

Tulajdonosi utasítás (2026-11-29): „A kezdőkép és az elbukott fejezetek bukásának gyökerokát javítsd meg, hogy a továbbiakban
ilyen ne fordulhasson elő.”

## Mérés (2026-11-29)

Források: élő DB `lesson_clips` (263 kész, **23 `failed`** sor — a sor okot nem tárol), Render-napló az elmúlt 7 napról
(`[lesson-clips] nem készült el` — 78 sor, és 155 `kész:` sor), helyi pótló naplók (`D:/tmp/klip-potlas/*.log`,
`D:/tmp/klip-16950*.log`, `D:/tmp/trial10/*.log` — 22 `failed:` sor), valamint egy kalibrációs futás: 8 bukott fejezetre új
forgatókönyv + jelenetenként egy kép (24 kép), a régi és az új képkapu-utasítás ítélete ugyanarra a képre, és saját képi ellenőrzés.

| Kategória | Db (100 bukásból) | Példa (a képkapu megjegyzése) | Gyökerok |
|---|---|---|---|
| Szöveg a képen (`text:true`) | 44 (+3 szöveg+fegyver) | „Open notebook with numbers”, „Greek flags are visible”, „Red cross sign on medical bag”, „Orange plus-sign and blue minus spheres”, „Desk with alphabet cards” | (1) a jelenetleírás írást hordozó tárgyat kér (füzet, kártya, tekercs, viasztábla, zászló, csomagolás, ±-jeles gömb); a v3 (#684) a forgatókönyvben szűri az írásfelületet, de a jelet / zászlót / címert nem; (2) **az újrapróba UGYANAZT az utasítást küldi** — ami a tárgy miatt bukott, ugyanúgy bukik; (3) nincs átírás és nincs tartalék, a második bukás a teljes fejezetet buktatja |
| Nem a tervezett jelenet (`matches:false`) | 32 | „Blocks are blank, not letters”, „Shows seven small stacks, not six piles of eight”, „Chalkboard is blank; the pl…” | a képkapu „clearly shows the planned scene” mércéje betű szerinti: darabszámot, apró kelléket követel, és **a tiltott írás hiányát is eltérésnek veszi** (a terv betűs kockát kér, a képmodell a tiltás miatt üreset rajzol → bukás); a kalibráción 24 képből 2 hamis `matches:false` |
| Nem biztonságos (`unsafe:true`) | 10 (+3) | „Spears and shields visible on a background weapons rack”, „Legionaries carry spears” | **a képutasítás nem tiltja a fegyvert, a képkapu igen**: történelmi jelenetnél (spártai nevelés, Róma) a képmodell magától lándzsát / pajzsot rajzol a háttérbe; a kalibráción 4 történelmi képből 2 |
| Elmondott szöveg > 480 karakter | 8 | „legfeljebb 480 karakter lehet (most 509)” | egyetlen javító kör, a hibaüzenet nem mondja meg, mennyit és hol kell rövidíteni — a modell rosszul számol |
| Új szám a szövegben | 1 | „Ezek a számok nem szerepelnek … 8, 4, 5” | ugyanaz: egyetlen javító kör |
| Képmodell HTTP 400 | 1 | „kép: HTTP 400” | a képhívás hibája (a szolgáltató tartalomszűrője) nem újrapróba, hanem azonnal a fejezet bukása |
| Képkapu: nincs válasz | 1 | „"nincs válasz"” | a két üres kapuválasz után az újrakép ugyanazt kapja |
| ffmpeg | 0 fejezetbukás | 17× „memóriaőr: a folyamat memóriája 322–331 MB, az átkódolás kimarad” | NEM bukás: a mozgókép kimarad, a jelenet állóképes. Gyökerok: a 320 MB-os memóriaőr — #685 (512 MB) már javította |

Kalibrációs futásban (8 fejezet) további forgatókönyv-bukások: „A szövegekben nem lehet HTML-jel.” — **a `<`/`>` relációjelet
(matek: összehasonlítás) HTML-nek veszi a tartalmi kapu**; „a sorszámot szavakkal írd” — dátum („i. e. 44. március”), egy javító kör
után is.

A kalibráció (24 kép, saját képi ellenőrzéssel, a vitás képeket nagyítva): `text` 24/24, `unsafe` 24/24 egyezik a régi kapuval
(a háttérben álló lándzsatartót nagyítva is megtaláltam — a kapu jól látott); `matches` a régi utasítással 22/24, a kalibrált
utasítással 24/24. A szövegtilalom és a biztonsági szabály NEM lazul.

## Javítás

1. **Képlétra jelenetenként (legfeljebb `CLIP_IMAGE_ATTEMPTS = 4` kép, explicit költségplafon)** — `sceneFirstFrame`:
   1. eredeti leírás;
   2. ugyanaz + a bukás okára célzott kiegészítés (`clipImageFix`: szövegnél minden írható / jelet hordozó tárgy elhagyása,
      fegyvernél „semmilyen fegyver, hétköznapi tárgyak”, eltérésnél „a fő tárgy nagy, középen, egyszerű háttér”);
   3. a szövegmodell **átírja a jelenet képleírását** a kapu megjegyzésével (írásfelület, jel, fegyver nélkül; a forgatókönyv
      írásfelület-szűrője az átírtra is lefut — rossz átírásnál ez a lépés kimarad);
   4. **tartalék**: írásfelület nélküli, nyugodt, szabadtéri kompozíció (a sáv szereplőivel), ahol a `matches` nem számít, csak
      `text:false` és `unsafe:false`.
   A képhívás hibája (HTTP 400) és az üres kapuválasz egy próbálkozásnak számít, nem buktatja azonnal a fejezetet. A leállítás
   (`ClipAbortError`) és a testvérjelenet hibája továbbra is azonnal megszakít.
2. **Képutasítás**: a közös tiltás kiegészül: semmilyen fegyver (lándzsa, kard, íj — tartón, falon sem), zászló, címer, embléma.
3. **Képkapu kalibrálása** (`QA_SYSTEM.matches`): a fő tárgy és a helyszín felismerhető → `true`; a (tiltott) írás / szám / jel
   hiánya, darabszám, póz, szín, apró kellék eltérése NEM eltérés. A `text` és az `unsafe` szabálya változatlan. A kapu ítélete
   a jelzőket is visszaadja (`text`, `unsafe`, `matches`), hogy a létra célzottan javítson.
4. **Forgatókönyv**: legfeljebb 3 kör (1 + 2 javító); a javító üzenet jelenetenként megadja a `say` hosszát és a szükséges
   rövidítést; a relációjel (`<`, `>`) az ábrán megengedett, a HTML-tilalom csak valódi címkére (`<b>`, `&amp;`) vonatkozik; a
   `say`-ben a relációjel szavakkal álljon; a képleírásban fegyver nem szerepelhet (forgatókönyv-kapu, a képhívás ELŐTT).
5. **Fejezetenkénti költségnapló**: a `kész:` / `nem készült el` sor a hívásszámokat (szöveg, kép, kapu, hang, mozgókép) és a
   mért egységárakból becsült USD-t mutatja (`clipChapterCostUsd`).
6. `CLIP_PROMPT_VERSION = 4`: a v3-mal kimerült fejezetek új esélyt kapnak; kész kisfilm nem gyártódik újra.

## Elfogadás

- Egységtesztek befecskendezett függőségekkel minden új ágra (célzott javítás, átírás, tartalék, képhiba, kimerülés, plafon,
  forgatókönyv 3 köre, relációjel, fegyver, költségsor).
- A 23 bukott fejezet újragyártása az új kóddal: **legalább 95% kész**; költség naplózva (keret: 15 USD).
