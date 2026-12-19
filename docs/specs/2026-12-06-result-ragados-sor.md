# RESULT-RAGADOS-SOR — eredménykártya gombjai kis telefonon sem takaródnak (2026-12-06)

Feladat: RESULT-RAGADOS-SOR-KIS-KEPERNYO (szülő: E2E-GWP-ASTEROID, #849). Ág: `fix/result-ragados-sor`.

## Probléma (mért, main 126e4dc1, `build:e2e`, a játék napi kihívás-napján, `elementFromPoint` a gomb közepén)
A #849 óta a közös eredménykártya (`client/src/game-engine/mobile/ResultScreen.tsx`) gombsora (`.game-result-actions`,
`client/src/index.css`) `position: sticky; bottom: 0` a görgethető kártya alján. Két játék a saját gombját NEM a gombsorba,
hanem a kártya törzsébe (`extra` slot) teszi — kis telefonon ezt a ragadós sor görgetésig eltakarja:

| játék / viewport | törzsbeli gomb (y–alja) | ragadós sor (y–alja) | a gomb közepén |
|---|---|---|---|
| Space Asteroid 360×640 | „Menü (osztály, pálya)” 525–573 | 461–607 | „Vissza a játékokhoz” gomb |
| Tornado 360×640 | „Tovább: 2. szint” 508–556 | 461–607 | `.game-result-actions` |
| Tornado 390×600 | „Tovább: 2. szint” 428–476 | 421–568 | „Újra” gomb |
| Space Asteroid 390×600 | „Menü” 387–435 | 421–567 | maga a gomb (14 px átfedés) |

375×667-en és 390×844-en ma minden gomb közepe szabad; Block Craft / Speed Math gombjai mind a gombsorban vannak (szabad).
A kártya `scrollHeight`/`clientHeight`: aszteroida 360×640 722/614, tornado 360×640 705/614, 390×600 624/574.
A `focus()` sem görgeti elő a takart gombot (a gomb a görgetési ablakon belül van, csak a ragadós sor alatt).

## Gyökérok
A ragadós sor csak a saját gombjait tartja láthatóan; a törzsbe tett játékspecifikus gomb (aszteroida `backToMenu`, tornado
`next.go`) ugyanabban a görgethető dobozban a sor ALATT fut. A két gomb nem duplikátum (más célpont: osztály/pálya-menü,
következő szint), ezért eltávolítani nem lehet.

## Javítás
1. `ResultScreen` új, opcionális `extraActions?: ReactNode` propja: játékspecifikus gomb(ok) a ragadós gombsor ELEJÉN
   (az „Újra” fölött) — így minden gomb a mindig látható sorban van.
2. Space Asteroid „Menü (osztály, pálya)” és Tornado „Tovább: …” (`tornado-next-level`) az `extra` helyett az
   `extraActions`-be kerül. A vizuális sorrend változatlan (a gomb eddig is közvetlenül a gombsor fölött ült); testid-k,
   feliratok, kezelők változatlanok.
3. A törzs (statisztika, jelvények, hibás válaszok) görgethető marad a sor alatt; a hős rész (cím, csillag, pontszám)
   felül látszik.

## Nem-célok
- Nem változik a ragadós sor viselkedése, a jelvénytömörítés (#849), a fekvő elrendezés, a játékok logikája.
- Nincs új gomb, nincs gombeltávolítás.

## Elfogadás (EARS)
- HA a viewport 360×640, 390×600 vagy 375×667 ÉS a játék győzelmi eredménykártyája nyitva (napi kihívás-nap), AKKOR a
  kártya MINDEN gombja a viewporton belül van, és görgetés nélkül a gomb közepén `elementFromPoint` maga a gomb (vagy
  leszármazottja) — mind a 7 játékra (`tests/game-win-paths.spec.ts`).
- A `ResultScreen` az `extraActions`-t a `.game-result-actions` sorban, az „Újra” gomb ELŐTT rendereli; `extraActions`
  nélkül a kimenet változatlan (unit, `tests/result-screen-actions.test.ts`).
- Az aszteroida és a tornado törzsbeli gombja az `extraActions`-ben van, az `extra`-ban nincs gomb (forrás-őr).
- 390×844-es meglévő mérce (≥ 44 px, alja ≤ viewport + 2, oldal-túlfolyás ≤ 2) változatlanul zöld.

## Szélső esetek
- Tornado vereségnél / 200. szinten nincs `next` → az `extraActions` `null`, a gombsor a régi két gomb.
- Fekvő, alacsony nézet (`max-height: 500px`): a gombsor az oldalsó oszlopban; a gombok száma ugyanannyi, mint eddig
  a kártyán (csak a helyük a soron belül).
