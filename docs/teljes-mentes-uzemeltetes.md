# Teljes adatbázis-mentés és visszaállítás

Az admin felület JSON-másolata csak a régi típusú tananyagokat tartalmazza. A leckék, a tanulók, a fiókok és az eredmények mentésére ez
a leírás szolgál. Terv: `docs/specs/2026-12-26-elofizetes-s1-biztonsagi-alap.md`.

Minden parancs a `source` mappából fut.

## Első beállítás (egyszer)

1. `npm run db:backup:key` – kiír egy új `BACKUP_ENCRYPTION_KEY=…` sort.
2. Másold a sort a `source/.env` fájlba.
3. **Mentsd el a jelszókezelődbe is.** A kulcs nélkül a mentést senki, te sem tudod megnyitni.

## Mentés

```powershell
cd D:\repo\WEBSULI\source
npm run db:backup -- --out D:\websuli-mentesek
```

A parancs a `DATABASE_URL` adatbázisát csak olvassa. A kész fájlt azonnal vissza is ellenőrzi; csak a „KÉSZ, ellenőrizve” sor jelent
sikeres mentést. A fájl gyermekek adatait tartalmazza, titkosítva. A program régi mentést nem töröl.

Javasolt rend: naponta egy mentés a Windows Feladatütemezővel, hetente egy példány másik gépre vagy külső meghajtóra.

## Mentésfájl ellenőrzése

```powershell
npm run db:backup:verify -- D:\websuli-mentesek\websuli_2026-12-26_080000.wsbk
```

## Visszaállítás

Visszaállítani csak új, üres adatbázisba lehet. Az éles adatbázist a program nem írja felül.

1. A Neonban hozz létre új projektet vagy adatbázist. (A Neon-ág nem jó: az a szülő adatait is tartalmazza.)
2. PowerShellben add meg a címét, és futtasd le rajta a migrációkat:

```powershell
$env:RESTORE_DATABASE_URL = "postgresql://…"
$regi = $env:DATABASE_URL
$env:DATABASE_URL = $env:RESTORE_DATABASE_URL
npm run db:migrate
$env:DATABASE_URL = $regi
```

3. Állítsd vissza a mentést:

```powershell
npm run db:backup:restore -- D:\websuli-mentesek\websuli_2026-12-26_080000.wsbk
```

4. Csak a „KÉSZ: a visszaállított adat minden táblában megegyezik a mentéssel” sor után állítsd át a Renderen a `DATABASE_URL`-t.

Eltérésnél a program mindent visszavon. „Eltérő szerkezet” hibánál a mentéssel azonos programváltozat migrációit futtasd.

## Amit a mentés szándékosan nem tartalmaz

| Tábla | Következmény visszaállítás után |
|---|---|
| `session` | Mindenkinek újra be kell lépnie. |
| `player_auth_codes` | A függő belépőkódok érvénytelenek, újat kell kérni. |
| `_drizzle_migrations` | A célon futtatott migráció tölti ki. |

A környezeti változók (API-kulcsok, `SESSION_SECRET`) sincsenek benne, azokat a jelszókezelőben tárold.

## Próba-visszaállítás

Negyedévente egyszer végezd el egy ideiglenes adatbázissal. Egy mentés annyit ér, amennyit vissza lehet belőle állítani.
