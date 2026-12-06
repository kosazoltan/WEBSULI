# P-029-S4A-SZAZALEK-HAMIS — százalékszámítás („· 100 = N%”) ne legyen hibás egyenlőség

Szülő: P-029 (S4a, számolási ellenőrző). Feladat-DB: `P-029-S4A-SZAZALEK-HAMIS`.

## Probléma (mért)

Render-napló 2026-12-04 09:49: „hibás számítás … 10 / 200 · 100 = 5 (helyesen: 5)” — a gyártás bankellenőrzője
(`arithmeticClaimProblems` → `falseArithmeticClaims`, `source/server/studio/tools/arithmetic-claims.ts`) a helyes
„10 / 200 · 100 = 5%-os” alakot hibásnak vette, és fölösleges FIZETŐS javítókört indított.

Helyi reprodukció (2026-12-06, munkafa `szazalek`): nem a toldalék („-os”) a gyökérok. A „… · 100 = 5%” toldalék NÉLKÜL is
hibás jelzést ad: a százalékjellel záruló utolsó tagot az ellenőrző mindig század-részként olvassa (5% → 0,05; a „1/2 = 0,5
= 50%” alakhoz készült szabály), a százalékszámítás bevett írásmódjában (`rész / egész · 100 = N%`) viszont a bal oldal
értéke maga a százalékszám (5). Toldalékos változatok mérve ugyanígy: „5%-kal”, „5%-a”, „5 %-os”, „2,5%-os”. A magyar
toldalékos egész szám („25 : 5 = 5-tel”, „3 · 4 = 12-es”) MÁR helyesen működik (a 112. sor kötőjel-szabálya) — csak
regressziós tesztet kap.

Élő mérés (0 USD, csak olvasva, 285 lecke + 292 studio_jobs kimenet, a „=” és „N%” együtt szereplő 507 egyedi sor):
73 jelzésből a `· 100 = N%` / `: … · 100 = N%` írásmód adja a hamis jelzések nagyját (részletek a végrehajtási jegyzetben).

## Cél

- A `… · 100 = N%` (és `100 · … = N%`) százalékszámítás, ha N a bal oldal értéke, NE legyen hibás — toldalékkal
  („%-os”, „%-kal”, „%-a”), szóközzel („5 %”) és tizedesvesszővel („2,5%-os”) is.
- A valódi hiba továbbra is jelez (negatív tesztek):
  - `10 / 200 · 100 = 6%-os` (rossz százalékszám),
  - `10 / 200 · 100 = 0,05%` (sem nyers, sem század-olvasat nem egyezik),
  - `0,5 · 2 = 1%` (nincs `· 100` szorzó → a nyers olvasat nem engedélyezett, 1% = 0,01 ≠ 1),
  - `1/4 = 0,14 = 14%` (élő adatban talált valódi hibás példa),
  - `1/2 = 0,5 = 5%` (a század-olvasat hibás, `· 100` nincs),
  - `3 · 4 = 13-as` (toldalékos egész, hibás).
- A meglévő „1/2 = 0,5 = 50%” (század-olvasat) helyes marad.

## Megoldás

`falseArithmeticClaims`: ha a lánc utolsó tagját közvetlenül `%` követi, az utolsó pár összevetésekor két olvasat
érvényes: (a) a meglévő század-olvasat (N/100), (b) a NYERS olvasat (N), de csak akkor, ha az előző tag kifejezetten 100-zal
szoroz (`· 100`, `× 100`, `* 100`, `100 ·`). Bármelyik egyezik → nem hiba. Ha egyik sem, a jelzés marad.

Kerekítés az 1. körben nem volt része a szeletnek (DÖNTÉS-KELL, mért: 22 jelzés / 507 százalékos sor) — a tulajdonosi döntés
után a 2. kör kezeli (lent).

## 2. kör — tulajdonosi döntés (2026-12-06, űrlap): kerekített „=” eredmény + maradékos osztás (ARITM-MODULO-HAMIS)

Döntés: a kerekített „=” eredményt (pl. „15 / 695 · 100 = 2,16%”) az ellenőrző „fogadja el, ha a kiírt tizedesjegyekre
kerekítve egyezik” (a gyerekek is így írják).

Szabály (`falseArithmeticClaims`, szomszédos tagpár):
- Ha a jobb oldali tag puszta tizedes szám **legalább 1 kiírt tizedesjeggyel** (d ≥ 1), a pár igaz, ha |bal − jobb| ≤ ½ · 10^−d
  (a kiírt d jegyre kerekítve egyezik; pontos félnél mindkét kerekítési irány elfogadott). Két kiírt szám között ez csak akkor
  enged, ha a bal a hosszabb tizedes tört („2,158 = 2,16”): azonos pontosságú számok („2,16 = 2,17”) legalább egy egységgel
  térnek el, így pontos összevetés marad — külön őr nem kell.
- Egész szám (0 kiírt tizedesjegy) eredménynél SZIGORÚ marad: „45 : 12 = 3” továbbra is hiba (a 0 tizedes kerekítés túl laza
  — ½ egységnyi eltérést engedne). A közelítő „≈” jelet az ellenőrző eleve nem olvassa egyenlőségnek.
- Százalék (`N%`): a nyers olvasat (`· 100` mellett) N kiírt tizedesjegyeivel, a század-olvasat (N/100) d + 2 jeggyel kerekít;
  egész N (pl. „15 / 695 · 100 = 2%”, „1/3 = 33%”) szigorú.
- Elfogadva: „15 / 695 · 100 = 2,16%”, „… = 2,2%”, „1/3 = 0,33”, „1/3 = 0,3333”; hiba: „… = 2,15%”, „1/3 = 0,34”,
  „15 / 695 · 100 = 2%”.

Maradékos osztás (ARITM-MODULO-HAMIS, mért: 19 hamis jelzés a 44-ből): a programozás-leckék „0 % 2 = 0, 1 % 2 = 1” sorában a `%`
nem műveleti jel a kiértékelőben, ezért a lánc a `%` UTÁNI számtól indult („2 = 0 (helyesen: 2)”). Megoldás: ha a lánc előtt
közvetlenül `%` áll, és előtte egész szám (nem kifejezés vége: előtte nincs műveleti jel, zárójel, betű), a `%` körül
SZIMMETRIKUS a szóköz („7 % 3” vagy kódszerűen „7%3”), és a lánc első tagja pozitív egész, akkor az első tag értéke a MARADÉK
(`a % b`), és a lánc ugyanúgy ellenőrzött — így a valódi hiba („7 % 3 = 2”) továbbra is jelez. Minden más `%`-ot követő
láncindulás (pl. „4% 0,04”, „(i + 1) % 3 = 0”, „x % 2 = 0”) kifejezés közepe: nem ítéljük meg (kihagyás). Indok: a helyes
modulo-számolás a valódi hibát is elkapja, és a kihagyás csak a nem egyértelmű alakokra marad.

## Elfogadás

- RED unit teszt (`source/tests/arithmetic-percent-suffix.test.ts`) a mért alakokkal + negatív esetekkel bukik a javítás
  előtt, a javítás után zöld; a meglévő `arithmetic-false-alarms`, `single-choice-arithmetic-t5`,
  `source-arithmetic-corrections` tesztek zöldek.
- 0 USD-s visszamérés az élő adatokon előtte/utána (eltűnt jelzések száma, a megmaradók mintája átnézve).
- `npm run check`, `npm run check:test`, eslint, `git diff --check`, preflight zöld.
