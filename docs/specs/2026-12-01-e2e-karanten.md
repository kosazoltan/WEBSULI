# E2E-KARANTEN — a PR-tól független, mérten instabil e2e-tesztek karanténlistája (terv, 2026-12-01)

Feladat-DB: `E2E-KARANTEN`. Ág: `test/e2e-karanten`.

## Tulajdonosi döntés (2026-12-01, űrlap)

> „A PR-hoz nem kapcsolódó, ismerten instabil e2e-teszteket karanténlistára veszem: nem blokkolják a merge-et, külön tételként
> javítom őket.”

## Mért helyzet (a döntés háttere)

- A kötelező „Playwright E2E” ellenőrzés a hat súlyozott szelet (`E2E rész (1…6)`) + a kiegészítő rész zöldjét és a
  számláló-ellenőrt (`scripts/qa/e2e-shards.mjs check`: a lista MINDEN tesztje átment) kéri. Egyetlen, a PR-tól független
  teszt végleges bukása (3 kísérletből 3 piros, `unexpected`) minden nyitott PR merge-ét megállítja (`merge-one.sh`: bármely
  `fail` ellenőrzés → stop).
- 2026-12-01-én a main 16030d14, b6d8789c és ed7c73a6 futása ugyanazon a teszten bukott (`space-asteroid-play.spec.ts:428`,
  gyökérok a fő session `fix/flake-e2e-sa-bc715` ágán javítva — ez a teszt NEM kerül karanténba).

## Cél

1. Verziózott karanténlista: `source/tests/e2e-karanten.json` — tesztenként fájl, címút, ok, feladat-DB kód, felvétel dátuma,
   lejárat, legalább két CI-futás bizonyítékként.
2. A CI-ben a karanténos teszt NEM buktatja a kötelező jobot, de továbbra is LEFUT és LÁTSZIK:
   - a hat szelet felosztója (`e2e-shards.mjs plan --quarantine`) kihagyja a karanténos teszteket;
   - a számláló-ellenőr (`check --quarantine`) a karanténos teszteket nem várja a szeletekben (de ha egy szeletben mégis
     futna, az hiba — kettős futás ellen);
   - a kiegészítő konfigok (pl. learning-flow → `lesson-fusion.spec.ts`) `--test-list-invert`-tel szintén kihagyják őket;
   - a kiegészítő rész (`E2E rész (kiegeszito)`) egy `continue-on-error` lépésben a karanténos teszteket a fő konfiggal
     lefuttatja (a szokásos 2 újrapróbával), a JSON-jelentésből a `quarantine-report` parancs összesítőt ír a job
     „Summary”-jába (teszt, eredmény, feladat-kód, lejárat), bukásnál / lejárt bejegyzésnél `::warning::` annotációt ad.
     A lépés bukása a jobot nem buktatja (a `merge-one.sh` nem lát `fail`-t), a jelentés artefaktként is feltöltődik
     (`e2e-quarantine-report`, a számláló-ellenőr `e2e-json-*` mintáján kívül).
3. Őr-teszt (`scripts/qa/e2e-quarantine.test.mjs`, a CI „Háromfázisú rend” jobjában és a lánc preflight-jában):
   - séma: kötelező mezők, ISO-dátumok, `felvetel ≤ lejarat ≤ felvetel + 30 nap`, feladat-kód alak, legalább 2 bizonyíték
     különböző futásazonosítóval, nincs ismétlődő bejegyzés;
   - minden bejegyzésnek van feladat-DB tétele: ha a helyi feladat-DB elérhető (fejlesztői gép, preflight), a
     `feladat.py --json tetel <KÓD>` létező, NEM lezárt (`kesz` / `elvetve` / `felulirva`) tételt ad; a CI-ben (DB nélkül) a
     teszt ezt kihagyottként jelzi, a séma-ellenőrzés ott is fut.
4. Szabály a `docs/agent-szabalyok.md`-ben (rövid szakasz).

## Felvételi szabály

- Csak a PR-tól FÜGGETLEN teszt (a PR nem érinti a teszt fájlját / a tesztelt játékot / oldalt).
- „Mérten instabil”: legalább 2 különböző, egymással és a teszttel nem kapcsolatos CI-futásban VÉGLEGESEN bukott
  (`unexpected`: minden újrapróba piros) az utolsó 14 napban. A csak újrapróbával zöld (`flaky`) teszt NEM blokkol merge-et,
  ezért nem karanténjelölt (a javítása ettől még feladat).
- Kötelező feladat-DB tétel (a javításé), és a bejegyzés `lejarat`-a legfeljebb 30 nap.
- Kikerülés: a javítás PR-ja ugyanabban a PR-ban törli a bejegyzést (a teszt visszakerül a kötelező szeletekbe).
- Lejárt bejegyzés: a CI figyelmeztet (nem bukik, nincs időzített bomba a főágon); hosszabbítás csak új bizonyítékkal és
  feladat-DB eseménnyel.

## Nem cél

- A helyi kapu (`gate:pr`) böngészős útja változatlan: ott csak a PR által érintett játék / UI spec-jei futnak — ha egy
  karanténos teszt ott fut, a PR érinti a területét, tehát a teszt a PR-hoz KAPCSOLÓDIK, és joggal blokkol.
- A `space-asteroid-play.spec.ts:428` (fő session javítása) nem kerül a listára.

## Kockázat

- Egy karanténos teszt valódi regressziót takarhat el: a nem kötelező futás összesítője és `::warning::` annotációja látható,
  a lejárat (≤ 30 nap) és a kötelező feladat-DB tétel kényszeríti a javítást.
