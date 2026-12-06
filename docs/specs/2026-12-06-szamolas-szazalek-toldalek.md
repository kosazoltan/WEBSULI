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

Kerekítés nem része a szeletnek: a „15 / 695 · 100 = 2,16%” (pontosan 2,158…) továbbra is jelez — az „≈” írásmód vagy a
kerekítési tűrés tulajdonosi döntés (DÖNTÉS-KELL a végrehajtási jegyzetben, mért darabszámmal).

## Elfogadás

- RED unit teszt (`source/tests/arithmetic-percent-suffix.test.ts`) a mért alakokkal + negatív esetekkel bukik a javítás
  előtt, a javítás után zöld; a meglévő `arithmetic-false-alarms`, `single-choice-arithmetic-t5`,
  `source-arithmetic-corrections` tesztek zöldek.
- 0 USD-s visszamérés az élő adatokon előtte/utána (eltűnt jelzések száma, a megmaradók mintája átnézve).
- `npm run check`, `npm run check:test`, eslint, `git diff --check`, preflight zöld.
