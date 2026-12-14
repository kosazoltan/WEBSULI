# LEARNING-DB-GYORSITAS — a DB-integrációs készlet beférjen a 600 s-os keretbe, bő tartalékkal

Címke: learningdb · Ág: `fix/learning-db-gyorsitas`

## Probléma (mérés)

- A `npm run test:learning-db` (`source/scripts/run-learning-db-tests.ts`, eldobható Postgres 17) a gate:full része,
  600 s-os kerettel (a gyerekfolyamatra), a repó-zár alatt.
- Az utolsó 14 helyi CI-futásból 4 „Database integration tests timed out”-tal bukott (573–577 s), a sikeresek 316–511 s
  (`D:/tmp/ci-local/<sha>/learning-db.log`; pl. bukott: 6e06f24e, 13020321; sikeres: 5eee8345). A termék-PR-ok
  beolvasztását ez blokkolta (g4takaritas, #769, pushkeret30).
- Napló-elemzés (5eee8345, 390 teszt, 426 s): a legfelső szintű tesztek/suite-ok mért ideje összesen 205 s — a futásidő
  ~52%-a NEM teszt, hanem fájlonkénti folyamatindítás (tsx-fordítás + szerver-modulok importja) és `before`-előkészítés.
- A 30 fájl SOROSAN fut (`--test-concurrency=1`, egyetlen közös adatbázison, mert a workflow-reconciler minden sort
  végigolvas — közös adatbázison a fájlok párhuzamosan zavarnák egymást).
- Terhelt gépen minden fájl indítása és lekérdezése lassul, és a 30 soros lépés lassulása összeadódik: a bukott futásokban
  egy-egy suite 2–4× lassabb (pl. JM7a mátrix 16,7 → 32,7 s, árva kisfilm-média 78 s).

Gyökérok: a 30, egymástól független fájl egyetlen soros láncban, egy közös adatbázison fut; a fix keretet a sorban
összeadódó indítási költség és a terhelés miatti lassulás tölti ki. Nem egy-egy lassú teszt (a leglassabb suite 42 s).

## Megoldás

1. **Sablon-adatbázis**: résenként (slot) egy saját eldobható Postgres-konténer; benne a séma és a migrációk EGYSZER
   töltődnek a `websuli_test`-be (ugyanazokkal a lépésekkel, mint eddig), majd ez lesz a `websuli_template`.
2. **Fájlonként friss adatbázis**: minden fájl előtt `DROP DATABASE IF EXISTS websuli_test WITH (FORCE)` +
   `CREATE DATABASE websuli_test TEMPLATE websuli_template` (gyors klón) — minden fájl a saját, tiszta állapotán fut
   (a korábbi soros közös állapotnál erősebb izoláció). A fájlok őre (`/websuli_test` útvonal,
   `websuli-learning-test-<12 hex>` konténernév) változatlanul teljesül.
3. **Korlátozott párhuzamosság**: 4 rés (`INTEGRATION_CONCURRENCY`), a fájlok a mért leghosszabbtól kezdve (LPT) indulnak;
   egy résen egyszerre csak egy fájl fut (`runBounded`), így két fájl soha nem osztozik adatbázison.
4. Fájlonként pufferelt kimenet (egy blokkban, fejléccel és idővel), a végén összesített `ℹ tests/pass/fail…` sorok és
   fájlonkénti időlista (a következő méréshez).
5. A 600 s-os keret és a `Database integration tests timed out` üzenet változatlan; a keret most a teljes párhuzamos futásra
   vonatkozik.

## Nem-célok

- A keret emelése, teszt kihagyása/törlése, retry, lefedettség-csökkentés — TILOS.
- Workflow-fájl, migráció, ci-local ütemezés (repó-zár, `after`) módosítása.
- A két, eddig sem futtatott integrációs fájl (`scheduled-publishing-db`, `web-research-database`) bekötése.

## Szélső esetek

- Egy fájl bukása: a futó fájlok befejeződnek, új nem indul, a kilépési kód 1, a bukott fájlok listája kiíródik.
- Időtúllépés: minden futó gyerek leáll, az üzenet a régi; a `finally` minden konténert leállít.
- Egy konténer nem indul / nem válik készre: a harness bukik, a már elindult konténerek leállnak.
- Összefoglaló nélkül kilépő fájl (összeomlás) bukásnak számít.
- A jelszó soha nem kerül kimenetbe (a gyerekkimenetből is kitakarva).

## EARS-követelmények

- E1: AMIKOR a learning-db készlet fut, a rendszer LEGFELJEBB 4 integrációs fájlt futtat egyszerre, mindegyiket saját
  konténerben.
- E2: MIELŐTT egy integrációs fájl indul, a rendszer a résének `websuli_test` adatbázisát a migrált sablonból újraklónozza.
- E3: A rendszer UGYANAZT a 30 integrációs fájlt futtatja, mindegyiket pontosan egyszer.
- E4: HA bármely fájl nem 0 kóddal vagy összefoglaló nélkül lép ki, a rendszer 1-es kóddal bukik.
- E5: HA a teljes futás meghaladja a 600 s-ot, a rendszer leállítja a futó fájlokat és „Database integration tests timed
  out”-tal bukik.
- E6: A teljes futás medián ideje ≤ 300 s (a keret 50%-a), terhelt gépen ≤ 420 s (70%).
