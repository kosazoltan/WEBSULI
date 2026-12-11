# P-028 S3b-2 — a szerző elhelyezi, a lektor összeveti a forráshoz kötött ábrát

Feladat: `P-028-S3B2` (szülő: P-028). Forrás: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` „S3b — Szókeret,
szerző, lektor, bank a forrástételekkel” 2–3. pont. Az S3b négy PR: S3b-1 szókeret (#805), **S3b-2 szerző + lektor (ez)**, S3b-3
bank, S3b-4 a fedettségi kapu élesítése.

## Miért (diák-érték)

A forrás saját táblázata / szabálydoboza / összehasonlító kártyája / képes kártyája / döntési fája (a vizuális leltár tétele) ma
csak az ábrakészítő szabályában szerepel; a szerző szabálya az example / try / check blokkra szól, így a táblázat tartalmát gyakran
bekezdésben oldja fel (hosszabb, nehezebben átlátható lecke, a forrás táblája nem jelenik meg). A lektor csak annyit kap, hogy
„jelezd, ha a lecke a leltár egy tételének ellentmond” — azt nem látja, melyik blokk melyik tételt mutatja, így a hiányzó sort,
felcserélt oszlopot, elveszett ágat nem tudja a tételhez kötni. A diák a forrás saját, hibátlan táblázatát lássa, és ne
ugyanazt kétszer (táblában és prózában).

## Viselkedés (EARS)

- **E1** — WHILE a futásnak van rajzolható leltára, THE szerzői prompt SHALL kimondani: a fejezethez rendelt táblázat / szabálydoboz
  / összehasonlító kártya / képes kártya / döntési fa tételt `animate` blokként helyezheti el a megfelelő `animKind`-dal és a
  blokk `sourceVisualId` mezőjében a tétel `id`-jével.
- **E2** — WHILE leltár van, THE szerzői prompt SHALL kimondani: a forráshoz kötött blokk tartalmát prózában nem ismétli meg
  (legfeljebb egy bevezető mondat), és ez a szöveg a Tananyag lap szókeretébe nem számít bele (S3b-1 mérése).
- **E3** — WHILE leltár van, THE lektor prompt SHALL előírni: a `forrástétel: <id>` jelölésű blokk megjelenített tartalmát
  vesse össze a leltár azonos azonosítójú tételével; hiányzó sor / pont / kártya, felcserélt oszlop vagy cella, elveszett ág,
  megváltozott szám vagy szó → `source_conflict` / `contradicts_source` blokkoló jegyzet a blokk `blockPath`-jával.
- **E4** — THE lektor leckenézete SHALL a `sourceVisualId`-val jelölt blokk sorában `forrástétel: <id>` jelölést mutatni
  (animate / example / check). A program által hiányzónak mért tételek listája (S1b `missingIds`) változatlanul tájékoztató,
  nem blokkoló.
- **E5** — WHILE nincs leltár (kapcsoló KI), THE szerzői és lektor prompt, valamint a jelölés nélküli blokk nézete SHALL bájtra
  változatlan maradni.

## Nem cél

A szókeret mérése (S3b-1), a bank (S3b-3), a kapu élesítése (S3b-4), élő gyártás.

## Elfogadás

- `tests/source-visuals-author-lektor.test.ts` (új): E1–E5 a ténylegesen összeállított promptokon és a leckenézeten.
- `tests/source-visual-coverage.test.ts`, `tests/source-visuals-flag.test.ts` (szándékos promptváltozás: a leltáros forgatókönyvek
  kérés-lenyomatai újraszámolva), `tests/lektor-*.test.ts` zöld; `npx tsc --noEmit -p .`, `npm run check:test`.
