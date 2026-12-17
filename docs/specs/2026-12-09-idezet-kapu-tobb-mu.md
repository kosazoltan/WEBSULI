# IDEZET-KAPU-TOBB-MU — az irodalmi idézet-kapu helyes működése több művet említő leckénél

Előzmény: #862 (70814248) — hiteles műszöveg automatikus beszerzése (`source/server/studio/gates/authentic-fetch.ts`) az
idézet-kapuhoz (`source/server/studio/gates/quote-gate.ts`, motor: `source/server/studio/single-run/engine.ts` `runQuoteGate`).
Élesben `STUDIO_QUOTE_GATE=report`; ez a javítás az `enforce`-visszaállítás ELŐFELTÉTELE. Három elhalasztott Codex P2 lelet.

## Probléma (mérve, 2026-12-09, `node --import tsx` próba a 70814248-en, hálózat nélkül)

1. **PRRT_kwDOQlQ6gc7BJsr_ — a sikertelenül beszerzett műre tulajdonított idézet átmegy.** Lecke: „Tanult versek: Arany János:
   Családi kör. Petőfi Sándor: Egy estém otthon: „Borozgatánk anyámmal, ivott a jó öreg”.” — a Családi kör korpuszból megvan, az
   Egy estém otthon beszerzése hálózati hibával elmaradt. Mért: `quoteGate(strict)` → `ok: true`, `unattributed: 1`. Ok: a
   `namedTargets` csak a rendelkezésre álló szövegek nevét ismeri, így a bevezető tagmondat („Petőfi Sándor: Egy estém otthon:”)
   nem nevez meg művet, és szigorú módban a verses jelző nélküli idézet „nem műidézet” lesz.
2. **PRRT_kwDOQlQ6gc7BJssI — egy mellékesen említett második mű kikapcsolja a fő mű szerkezeti ellenőrzését.** Családi kör
   lecke: „A vers 7 versszakból áll.” — csak a korpuszszöveggel `ok: false` (helyes: 14 versszak); ha a leckében említett
   „Petőfi Sándor: Egy estém otthon” is beszerződik: `ok: true`, `structural: 0`. Ok: `verseStructure` csak pontosan egy
   (különböző) hiteles műnél fut.
3. **PRRT_kwDOQlQ6gc7BRbrC — azonos című, más szerzőjű, egyenlő gyakoriságú mű keresése letiltódik.** A `wikisourceProvider` az
   első közvetlen (cím szerinti) találat után a cím minden más szerzős párját „szándékosan rossz párnak” veszi, és nem keresi —
   akkor is, ha a két pár egyformán gyakran szerepel (a `missingWorks` ilyenkor helyesen két külön műnek tekinti őket és mindkettőt
   kéri). Mockolt API: Arany János: Családi kör + Petőfi Sándor: Családi kör, mindkettő `count: 1` → 0 keresés, Petőfi `not_found`.

## Megoldás

1. `quoteGate` új bemenete: `unavailable?: Array<{ title; author? }>` — a leckében megnevezett, de (átmeneti, hálózati hiba miatt)
   be nem szerzett művek. A felismerésben (`namedTargets`, a mű nevét tartalmazó „idézet” = állítás a műről) részt vesznek, szöveg
   nélkül. Ha egy idézet bevezető tagmondata CSAK ilyen művet nevez meg, az idézet nem ellenőrizhető → blokkoló lelet
   (`badQuotes[].unverifiable = true`, `metrics.unverifiable`, saját problémaszöveg: „Ellenőrizhetetlen idézet …”), módtól
   (default / strict) függetlenül. A motor a beszerzés `skipped` listájából a `network` okúakat adja át (a dobó beszerző is
   `network`-öt kap). Folytatáskor a beszerzés újra lefut (a mű ismét hiányzik), így átmeneti hiba után a kapu újra ítél.
2. `quoteGate` új bemenete: `titles?: string[]` (a lecke / térkép címe). A fő mű: egyetlen különböző hiteles mű, vagy több közül
   az, amelyiknek a címe a lecke címében szóhatáron szerepel (pontosan egy ilyen). A szerkezeti ellenőrzés a fő műre fut; több
   ismert mű esetén csak azokon a mondatokon, amelyek nem neveznek meg MÁS művet (vagy a fő művet is megnevezik) — „Az Egy estém
   otthon 2 versszakból áll.” nem a Családi körről szól.
3. `wikisourceProvider`: egy cím más szerzős párja csak akkor nem keresendő, ha a már feloldott pár GYAKRABBAN szerepel
   (`count` nagyobb); egyenlő gyakoriságnál keres (a `fetchAuthenticTexts` `searchable` dominancia-szabálya változatlan).

## Nem-cél

- Védett szerző (`protected`), ismeretlen szerző, `not_found`, `capped`, `mismatch`, `unverified`, `too_long` nem lesz blokkoló:
  ezek nem átmeneti hibák, a mű szövege a következő futásban sem lesz meg (a lecke örökre elakadna); a tulajdonos a meglévő
  „beszerzés elmaradt” jelzést kapja. A szándékosan hibás szerző–cím párok (`not_found`) így sem válnak blokkolóvá.
- Nincs új forrás, nincs prompt- / role-skill-változás (a 26. pont nem érintett), nincs élő hálózat a tesztekben.
- Több, a lecke címében egyszerre szereplő mű esetén (kétértelmű fő mű) a szerkezet nem ítélhető — mint eddig.

## Szélső esetek

- A be nem szerzett mű címe maga az „idézet” (pl. „Petőfi Sándor: „Egy estém otthon””) → állítás a műről, nem blokkoló.
- A tagmondat a szerző teljes nevével több művet nevez meg (elérhetőt és be nem szerzettet) → az elérhető szöveggel ellenőriz.
- Csak egy hiteles mű és nincs be nem szerzett mű → a szerkezeti ellenőrzés a korábbi módon az összes szövegen fut.
- Szigorú (csak említett művek) módban több mű → fő mű nincs, a szerkezet nem ítél (változatlan).

## EARS

- HA egy idézetet bevezető tagmondat csak hálózati hibával be nem szerzett művet nevez meg, AKKOR a kapu az idézetet blokkoló
  „ellenőrizhetetlen idézet” leletnek veszi (`ok: false`), és `enforce` módban a futás megáll.
- HA a lecke címe pontosan egy hiteles művet azonosít, AKKOR a kapu e mű versszerkezetével ellenőrzi a szerkezeti állításokat,
  akárhány további mű szövege van meg.
- HA egy szerkezeti állítás mondata más művet nevez meg és a fő művet nem, AKKOR a kapu azt nem a fő műhöz méri.
- HA két azonos című, más szerzőjű mű egyformán gyakran szerepel, AKKOR a forrás mindkettőt keresi, akkor is, ha az egyik közvetlen
  találattal már megvan; HA a feloldott pár gyakoribb, AKKOR a ritkább pár nem keresendő (szándékosan rossz pár).

## Elfogadás

- RED tesztek a három leletre (`tests/quote-gate.test.ts`, `tests/authentic-fetch.test.ts`, `tests/single-run-engine.test.ts`)
  bukással, a javítás után zöldek; a meglévő tesztek zöldek; hibabeültetéssel igazolva.
