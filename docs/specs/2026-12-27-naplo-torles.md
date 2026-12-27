# Spec: régi naplósorok törlése 90 nap után (P-054-J10B / J10C, R14)

> Dátum: 2026-12-27 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA kikapcsolva (tulajdonos: „Régi naplók törlése”, 2026-12-27). A bekapcsolás külön jóváhagyás.

## Cél
A levélnapló e-mail-címeket, a hibanapló és a megtekintések böngészőadatot tárolnak, és ma semmi nem törli a régi sorokat. 90 nap után mindhárom törlődjön.

## Döntések
1. Három tábla: `email_logs` (létrehozás), `error_logs` (utolsó előfordulás), `material_views` (megtekintés ideje). Más táblát ez a munka nem érint.
2. `LOG_RETENTION=on` nélkül a napi futás **csak megszámolja** és naplózza, mennyi sor törlődne. Elgépelt érték is csak számlálás.
3. Naponta 04:10-kor, csak éles szerveren; 5000 soros adagokban, hogy ne tartson hosszú zárat. Egyik tábla hibája a másikat nem állítja meg.
4. Miért 90 nap: az admin felület leghosszabb áttekintése 90 napos, a többi olvasó a legfrissebb sorokat nézi.
5. Az adatkezelési tájékoztató a 90 napot csak a bekapcsolás után mondja ki (`LOG_RETENTION_PROMISED`, `shared/legal.ts`). Addig a mai szöveg él.
6. A kód a számláló módban a fő csomaggal megy élesbe (tulajdonos, 2026-12-27 este); a törlés bekapcsolása külön jóváhagyás.

## Bekapcsolás
1. Friss teljes mentés. 2. A számláló naplósorának („próba”) ellenőrzése. 3. `LOG_RETENTION=on` a Renderen. 4. Másnap a naplóban a törölt sorok száma. 5. `LOG_RETENTION_PROMISED = true`.
A törlés mentésből állítható vissza. A biztonsági mentések a saját megőrzési idejük szerint tovább tartalmazhatják a régi sorokat.

## Elfogadás
- N1: kikapcsolva, elgépelt értéknél is: helyes darabszám, egyetlen sor sem törlődik.
- N2: bekapcsolva csak a 90 napnál régebbi sorok törlődnek, több adagban is; a határ napján lévő és a friss sor marad; ismételt futás nem töröl többet.
- N3: a hibanaplónál az utolsó előfordulás számít, nem az első.
- N4: egy tábla hibája mellett a többi lefut, a naplóban cím nincs.
