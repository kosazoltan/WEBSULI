# F21 — Jelenet-film: valódi rajzfilm a fejezetekhez

> Leváltva: F24 (`2026-12-29-f24-videofilm.md`). Az automata eredmény nem érte el a minták színvonalát.

## Tulajdonosi döntések (2026-12-29)
- A kisfilm „ne csak egy PPT-re hasonló felsorolás legyen, hanem valóban film”: informatív, érdekes, figyelemfelkeltő és tanít.
- A két mintafilm („Ki kapott több pitét?”, „Az elveszett ezres”) elfogadva: „teljesen tökéletesek”.
- Minden fejezet ilyen filmet kap (a költség ismeretében: 0,7–1,1 USD fejezetenként).
- Csak az ÚJ tananyagok készülnek így; a régiek kisfilmjeihez nem nyúlunk.

## Mi készül
- A rendező (Opus 5.6 medium, tartalék GPT-6.3 Astra medium) ADATOT ad: szereplőket (SVG-alakok) és mozdulatokat, a kimondott szavakhoz
  kötve. Futtatható kódot soha; a séma útvonalat, #hex színt, véges számot és sima szöveget enged.
- Minden képkocka az időből számolódik (`shared/film-scene.ts`), ezért a szünet, a tekerés és a szerveroldali kép ugyanazt adja.
- Hangeffektek a böngészőben számolva: nincs letöltés, nincs díj.

## Gyártás
1. Történet és szereplők. 2. Mozdulatok mondatonként.
3. Gépi kapuk: létező szereplő és kimondott szó; a fejezet számai; hossz; legalább 3 kameramozgás; a megmozduló felirat látszik, nem lóg a
   szöveg sávjába, és nem áll másikon. Hiba esetén legfeljebb 2 célzott javító kör (csak a hibás mondatok).
4. Hang a közös úton (Bence / Lilla, idegen szó anyanyelvi hangon), szóidők a felismerőből illesztve.
5. Képi átnézés: mondatonként két állókép egy lapon; a modell a csak képen látszó hibát javítja (hamis egyenlőség, levágott szám). A szöveg
   ekkor már nem változhat; a gépi kapun elbukó javítás elvész.
6. Ha a film nem készül el, ugyanabban a körben a korábbi, ábrás kisfilm készül. A rendezésért fejezetenként egyszer fizetünk.

## Korlátok és kapcsoló
- `LESSON_FILM=off`: minden kisfilm a korábbi formában készül.
- Az a lecke, amelynek már van régi kisfilmje, a régi formában marad (`lessonGetsFilms`).
- A képi átnézéshez a szerver saját betűt visz (`server/assets/film-inter-extrabold.otf`, Inter, OFL). Ha nem találja, az átnézés kimarad.

## Mérés (2026-12-29, valódi hívások)
| Fejezet | Rendezés és átnézés | Hang | Hossz | Javító kör |
| --- | --- | --- | --- | --- |
| Történelem, 6.: mohácsi csata | 0,97 USD | 0,03 USD | 69 mp | 0 |
| Magyar nyelv, 5.: igekötők | 0,70 USD | 0,04 USD | 64 mp | 0 |
| Fizika, 9.: tehetetlenség | 1,06 USD | 0,02 USD | 64 mp | 1 |
| Angol, 5.: Present Continuous | 0,95 USD | 0,02 USD | 58 mp | 0 |
