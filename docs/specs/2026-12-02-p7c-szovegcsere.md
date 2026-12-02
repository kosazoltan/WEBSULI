# P7C — lektor-tényhibák determinisztikus szövegcseréje az admin javítási úton

Feladat-DB: P7C-BA65A525, P7C-AF8EF8C4, P7C-C0580AE4, P7C-2511D97C, P7C-C6B4656C, P7C-5D402A59, P7C-CC2748DE.
Javaslat: `D:/tmp/p7c-javaslatok.md`. Tulajdonosi döntés (2026-12-02, űrlap): „Igen, mind a 7 szövegcsere mehet az admin
javítási úton (0 USD), utána a bankjavítás újrafuttatása is (~11,3 USD)” és „A forrást helyesbítjük: relatív sebességgel kb.
21 busz, a tapadási súrlódásnál pedig a tapadási együtthatós képlet”.

## Probléma (mérve)
A P7C-MARADEK-115 bankjavítása 7 leckén a lektoron bukott: a lektor a TANÍTÁSBAN talált tényhibát (nem banktételt), ezért az
eredeti érintetlen maradt, és a csak-bank javítás nem élesedhetett. A tanítás javítására eddig csak modellhívásos út volt
(szerzői javítás) — egy pontosan megadott, tulajdonos által jóváhagyott szövegcseréhez ez fölösleges költség és kockázat.

## Megoldás
- `source/scripts/content-fix/text-fix.ts` (tiszta függvények):
  - `applyTextFixes(lesson, fixes)`: útvonal szerinti csere két alakban — teljes érték (`from` → `to`, mély egyenlőséggel) vagy
    részszöveg (`find` → `replace`, a `find` PONTOSAN egyszer fordul elő). Feltételes: ha a jelenlegi érték nem a várt régi,
    hibát dob (semmi nem íródik). Idempotens: ha minden csere már az új értéket mutatja, `already` állapot (nincs írás);
    vegyes (részben alkalmazott) állapot hiba.
  - `textFixMismatches(lesson, fixes)`: visszaolvasás — mely útvonalon nem az új érték áll.
  - `buildTextFixRepair(...)`: a `lesson-repair-fusion-1` javítás-artefaktum (ugyanaz a séma, mint az admin előnézeté).
- `source/scripts/content-fix/apply-text-fix.mts` (CLI): leckénként mentés (régi lecke-JSON a mentési mappába), jelölt →
  `improved_html_files` `pending` rekord → `applyStructuredImprovement` (az admin „Javítás alkalmazása” szerverfüggvénye a fő
  ágon: teljes mentés `material_improvement_backups`-ba, verzió +1, kvízexport, séma- és teljességi kapu, egy tranzakcióban),
  majd visszaolvasás. `--dry` csak tervez és a kapukat futtatja írás nélkül.
- `source/scripts/content-fix/fixes/p7c-2026-12-02.json`: a 7 lecke cseréi (régi szöveg betűhűen az élő leckéből).

## Tartalmi döntések
- Fizika (c0580ae4): a tapadási maximum képlete `Fso,max = μ₀ · Fny` (μ₀ a tapadási súrlódási együttható) — a lecke saját
  jelölésével (Fso, Fny), a tulajdonos „tapadási együtthatós képlet” döntése szerint.
- Buszok (c6b4656c): forrás-helyesbítés — buszköz 16,25 km; szemből 80 km/h → 12,2 percenként ≈ 13; hátulról 50 km/h → 19,5
  percenként ≈ 8; összesen ≈ 21. A tanító blokk jelzi, hogy a forrás 13-14-et ír, de a relatív sebességet nem használja.
  A térkép fogalmai (rel-szembe, rel-elozes) nem tartalmazzák a hibás darabszámot, ezért fogalom-helyesbítés nem kell.
- Minden lecke: a tanító blokk ÉS az ugyanazt a hamis állítást számon kérő banktételek együtt változnak.

## Elfogadás
- RED → GREEN egységteszt a csere-logikára (feltételes, egyszeri előfordulás, idempotencia, vegyes állapot, visszaolvasás,
  artefaktum-séma).
- Élőben: a 7 lecke publikus API-ja (`/api/lessons/by-file/<id>`) az új szöveget mutatja, verzió +1.
- Utána a csak-bank javítás újrafuttatása (fizetős, keret ≤ 15 USD), mért költséggel.
