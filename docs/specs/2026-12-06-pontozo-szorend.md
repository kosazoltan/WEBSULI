# Pontozó: szórend- és ragozástűrő illesztés (PONTOZO-SZOREND-MERES)

Dátum: 2026-12-06 · Feladat-DB: `PONTOZO-SZOREND-MERES` · Ág: `fix/pontozo-szorend`

## Probléma (mért)

A nyílt válaszú pontozó (`shared/lesson-experience-score.ts`, `shared/answer-value.ts`) a helyes, de más szórendű vagy
ragozott választ részpontra (0,5) teszi. Eredet: P7C Buszok-mérés (12-02, 9/10 helyes válasz csak 0,5 a `requiredPhrases`
szórendje miatt) és a 12-05-i grounding-audit bankjavítás (`360 napot`, `150 ezer évvel`, `Gízához` ↔ `Gíza`).

Mérés 0 USD-vel, az élő adatbázis közzétett leckéinek csak-olvasó exportján (272 lecke, 16 159 feladat, 1 474
kifejezéses feladat), a mintaválasz determinisztikus változataival (`source/scripts/measure/pontozo-szorend-meres.mts`;
eredmény a végrehajtási jegyzetben):

| Család | Változat | Részpontot kap (előtte) |
| --- | --- | --- |
| F1 | magyar kifejezés szavai fordított sorrendben | 217 / 238 változat (154 / 166 feladat) |
| F2 | rövid tulajdonnév véghangzó-nyúlással + raggal (Gíza → Gízát) | 46 / 95 (46 / 91 feladat) |
| F3 | ragozott mértékegység a végeredmény után (360 nap → 360 napot) | 63 / 73 (58 / 65 feladat) |

## Hol számít a szórend? (döntés bizonyítékkal)

1. **Idegen nyelvű (angol, francia, német…) kifejezés: szigorú marad.** Az élő `requiredPhrases` csoportjainak többsége
   angol nyelvtani alak („he is my friend”, „there are two rulers”, „she sometimes plays tennis”) — itt a szórend maga a
   tananyag (kérdő ↔ állító mondat, határozószó helye), és az angolban a mondatszerepet a szórend hordozza
   („the dog bit the postman” ↔ „the postman bit the dog”). A fordított angol kifejezés HIBÁS válasz.
2. **Magyar kifejezés: a RAGOS darab szabadon mozog, a szóalak pontos.** A magyarban az esetragos (vagy névutós) bővítmény
   szerepét a rag jelöli, nem a helye: „a kutya megharapta a postást” = „a postást a kutya megharapta”; a fordított jelentés
   („a postás megharapta a kutyát”) MÁS szóalakokkal áll — a pontos alak-illesztés ezt továbbra is elválasztja. Ezért a
   szóalak tűrés nélküli marad (a kalibrátor a pontos alakot `requiredPhrases`-szel kényszeríti ki:
   `shared/answer-key-calibrate.ts`, „pontos alakjaival VAGY-csoportban”), csak a ragos darabok helye szabadul fel.
3. **A ragtalan darabok sorrendje kötött.** Az alanyeset, a birtokos jelzője, az állítmány, az ige és a ragtalan határozószó
   szerepét a sorrend adja: „a búza a kenyér alapanyaga” ≠ „a kenyér a búza alapanyaga”, „összege páratlan” ≠ „páratlan szám
   összege” (élő mérésből). Ragosnak számít a darab, ha esetragra (-ban/-ben, -ból/-ből, -ról, -tól, -nak/-nek, -val/-vel,
   -hoz/-hez, -ért, -kor, -ra/-re, -ba/-be, -ig, -ul, -on/-en, -t) végződik, vagy névutót tartalmaz.
4. **Kötött darabok:** a betűjel, a névelő (a, az) és a tagadószó (nem, ne, sem, se) a következő szóhoz kötődik
   („A pontból B pontba” — a „B pontból A pontba” hibás irány), a műveleti jel (`+ - · :`) mindkét szomszédjához
   („jel + jel + rag”, „érszűkítés : érelmeszesedés”), a névutó és a záró betűjel az előzőhöz („főige elé”). A válaszban
   tagadott darab („nem a kapát”) nem a kifejezés darabja. **Számot tartalmazó kifejezés szigorú marad** („nevező 12”,
   „NO3 nitrátion”: a szám mindkét irányba kötődik).
5. **Szigorú marad, ha a kérdés** sorrendet („sorrend”, „sorba”, „sort”, „szórend”, „egymás után”), idegen nyelvet (angol,
   francia, német, spanyol, olasz, latin, orosz), kiejtést vagy átírást kér.
6. **Egy tagmondaton belül:** a darabok ugyanabban a tagmondatban (írásjel `. ! ? ; ,` vagy sortörés határolja), legfeljebb
   kifejezéshossz + 3 token széles ablakban, amelyben nincs saját kötőszó (és, hanem, de, vagy, illetve, valamint) vagy
   tagadás (nem, ne, sem, se, nincs, soha), ha a kifejezés maga nem tartalmazza. Így a felcserélt párosítás („Az érszűkítés
   magas vérnyomáshoz vezet, a gyorsuló szívverés érelmeszesedéshez”) nem teljesül.
7. **Nyelvfelismerés a kifejezés szövegéből:** magyar, ha van benne magyar ékezetes betű (á é í ó ö ő ú ü ű) vagy magyar
   funkciószó, és nincs benne idegen funkciószó (angol / francia / német / spanyol / olasz lista); kétség esetén szigorú (a mai
   viselkedés). A régi (szigorú) találat mindig érvényes marad: az új út csak bővít.

## Ragozás (rokon lelet)

- **F2 — véghangzó-nyúlás a rövid rubrikaszó ékezet-őrében** (T-2 `accentAgrees`): a < 5 betűs, a/e végű rubrikaszó
  ragozott alakja (Gíza → Gízához, alma → almát) a közös tő utolsó betűjén á/é-t mutat; ez nem más szó. Csak a rubrikaszó
  saját záró a/e-je nyúlhat, és csak ha a token hosszabb (toldalékos). A „kor” ≠ „kór”, „hat” ≠ „hát” változatlan.
  A HTML-lecke párja (`ee_accentOk`, `server/ai/lesson-html-spec.ts`) ugyanígy változik (paritás).
- **F3 — ragozott betűs mértékegység** (`unitPresent`): a magánhangzót tartalmazó, csak betűből álló mértékegység
  (nap, év, óra, perc, méter, forint, ezer év…) után egy magyar eset- vagy melléknévképző rag állhat (t, ot, et, at, ig,
  ra, re, ba, be, ban, ben, bol, rol, tol, hoz, hez, nak, nek, on, en, n, val, vel, ert, os, es, as, s, és a hasonult
  -val/-vel: nappal, évvel). A rövidítés (m, cm, kg, l) változatlan: az „m” nem „mm”, „másodperc”, „m²”, „m/s” (A6).
  A rag után sem jöhet betű/szám („napszak”, „naptár”, „napi” nem nap).

## Nem cél / változatlan

- A pontozó NEM lehet lazább a rossz válaszokra: a negatív mérés (N1 felcserélt párosítás, N2 hiányzó kulcsszó, N3a hibás
  érték ragozott egységgel, N3b egységgel kezdődő más szó, idegen nyelvű fordított kifejezés) száma nem nőhet.
- A kifejezés szavainak töve NEM tűrt (a pontos alak a kifejezés célja); a v1 kulcsszó-illesztés változatlan, kivéve F2.
- A bank-prompt szabályszövege (`OPEN_ANSWER_RULES_HU`, open-answer-2) nem változik ebben a szeletben: a 7. szabály a
  generátornak a szigorúbb (egymás utáni) alakot írja elő, ami továbbra is teljes pontot kap. Követő tétel: a szöveg
  pontosítása verzióemeléssel (open-answer-3), ha a mérés szerint a generátor fölösleges sorrend-alternatívákat ír.
- `scoringVersion`: nem emelkedik — a régi kliens szigorúbb (soha nem ad több pontot), átmeneti eltérés csak a helyes
  válasz javára dől el a szerveren.

## Elfogadás

- Célzott unit-tesztek (`tests/pontozo-szorend.test.ts`): a mért pozitív esetek 1 pontot kapnak; a negatív esetek
  (rossz válasz, hiányzó kulcsszó, felcserélt párosítás, angol / francia / német szórend, „A pontból B pontba” fordított
  iránya, ragtalan darabok cseréje, tagadás az ablakban, kötőszó az ablakban, túl széles ablak, szám a kifejezésben,
  sorrendet kérő kérdés, „kor” ↔ „kór”, „m” ↔ „mm”, „napszak”) nem. Minden őrt külön mutáció buktat.
- Utómérés ugyanazon az exporton: F1/F2/F3 részpont csökken, minden negatív család teljes pontos darabszáma ≤ előtte.
- `npm run check`, `npm run check:test`, a meglévő pontozó-tesztek (s5, s6, open-answer-short, lesson-html-score,
  scorer-corpus, answer-value) zöldek.

## Ismétlődő válaszok feldolgozása

A közös pontozó (`source/shared/lesson-experience-score.ts`) egy tagmondaton belül balról jobbra illessze
a darabokat. A jelöletlenek sorrendjét és a jelöltek darabszámát tartsa nyilván, a három kihagyható szót
menet közben számolja. A pontozási szabályok és a tagadás kezelése változatlanok. A HTML-minta
`ee_phraseHit` függvénye csak fogalmakat ellenőriz, ezt a keresést nem végzi.
Ha a válasz több százszor ismétli ugyanazokat a szavakat, akkor is maradjon gyors az értékelés,
a távoli részekből ne álljon össze találat, és a végén lévő helyes átrendezést ismerje fel.

## Ellentmondó számos eredmény

A friss mérésben a hibás „360 + 5 = 366 napot” után megismételt „365 napos” elfedte a hibát. Egyszerű, egész eredményű műveletnél az adott rész elvárt eredményét adó bal oldal és a kért mértékegység mellett a hibás szám vagy az egységgel kezdődő más szó maradjon hibás. Más részeredményt, másik egységet és helyesen ismételt összeget ne büntessünk.
