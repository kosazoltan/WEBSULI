# Spec: Előfizetés S1 – biztonsági alap (teljes mentés, veszélytelen visszaállítás, licenc, függőségek)

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26: „Mehet, csináld”)
> Az előfizetéses terv első lépése. A családi fiók, a jogosultság és a fizetés külön szelet.

## 1. Cél

Fizető családok adatai csak akkor kerülhetnek a rendszerbe, ha az adatbázis teljes egészében menthető és bizonyítottan
visszaállítható. A mai mentések erre alkalmatlanok, az admin felület visszaállítása pedig adatot veszít.

Mért kiindulás (`main` @ `4691ac652`):

- `exportBackupSnapshot` és `createBackup` nem menti a `lessons`, `player_accounts`, `learners` táblát.
- `restoreBackup` és `POST /backups/import` törli a teljes `html_files` táblát. A `lessons.html_file_id` idegen kulcs
  `ON DELETE CASCADE`, ezért ez minden leckét, kupont, kisfilmet és tanulói eredményt is töröl.
- `GET /backups/export` a listanézet lekérdezését használja, amelyben a `content` üres, ezért a letöltött fájl nem importálható.
- A napi JSON-mentés a Render ideiglenes lemezére kerül (`startupBackupDisabled` megjegyzése is ezt rögzíti).

## 2. NEM cél

- Családi fiók, fizetőfal, fizetés, jogi oldalak.
- A Vite főverzió-emelése (fejlesztői függőség, külön szelet).
- A repó láthatóságának és a külső kulcsoknak a módosítása: tulajdonosi művelet. A Render build-parancsa mérve (2026-12-26) már leáll migrációs hibánál, ezzel nincs teendő.
- Felhős tárhelyre feltöltés. A mentés a futtató gépre készül, titkosítva.

## 3. Érintett területek

- Új: `source/server/lib/db-backup/{format,catalog,dump,restore}.ts`, `source/scripts/db-backup.ts`
- Módosul: `source/server/storage.ts`, `source/server/routes.ts`, `source/server/index.ts`,
  `source/server/lib/{backup-guard,dev-database-guard}.ts`, `source/client/src/components/BackupManager.tsx`
- Csomag: `source/package.json`, `source/package-lock.json`, `docs/security/dependency-overrides.md`, `README.md`
- Üzemeltetés: `docs/teljes-mentes-uzemeltetes.md`, `source/.env.example`

## 4. Rögzített döntések

1. **Nincs `pg_dump`-függés.** Soronkénti `to_jsonb(t)::text`, a PostgreSQL saját típuskonverziójával. A program a sorokat nem
   értelmezi JavaScriptben, így a `bigint`, `numeric`, `bytea` és `timestamptz` nem veszít pontosságot.
2. **Egységes pillanatkép:** egy `REPEATABLE READ READ ONLY` tranzakció, szerveroldali kurzorral.
3. **Titkosítás kötelező:** AES-256-GCM, kulcs a `BACKUP_ENCRYPTION_KEY` (64 hexa karakter). Titkosítatlan mód nincs.
4. **Kihagyott adat:** `session`, `player_auth_codes` (élő belépési titkok), `_drizzle_migrations` (a célon a migráció tölti).
5. **Visszaállítás csak üres, migrált adatbázisba,** egyetlen tranzakcióban. A forrás-adatbázisba tiltott, kapcsolóval sem engedhető.
6. **Bizonyítás a véglegesítés előtt:** táblánként a sorszám és a tartalmi lenyomat egyezik, különben ROLLBACK.
7. **Az admin visszaállítás nem töröl.** Meglévő anyagot frissít, hiányzót pótol; a leckék és az eredmények érintetlenek.

## 5. Edge case-ek

- Csonka, módosított vagy rossz kulccsal nyitott fájl: hiba, írás nélkül.
- Eltérő szerkezet a forrás és a cél között: hiba a tábla és az oszlopok nevével. Hiányzó, de üres forrástábla kimarad.
- Nem üres cél: hiba. A migrációk saját kezdő sorai (pl. `games_catalog`) nem számítanak annak.
- Generált oszlop (`email_key`, `rate`, `resource_id`): nem íródik, a cél számolja újra.
- Több MB-os sor (PDF, média): bájtkeretes kötegelés.
- Megszakadt mentés: `.part` fájl marad, kész nevű fájl nem keletkezik.
- Neon közvetlen és `-pooler` címe ugyanannak az adatbázisnak számít.

## 6. Elfogadási kritériumok (EARS)

- WHEN a teljes mentés lefut THEN the system SHALL a kihagyottakon kívül minden `public` táblát menteni.
- WHEN a mentés üres, migrált adatbázisba kerül vissza THEN the system SHALL táblánként azonos sorszámot és lenyomatot adni.
- WHEN a fájl egyetlen bájtja módosul THEN the system SHALL az ellenőrzést és a visszaállítást is hibával megállítani.
- WHEN a cél a forrás-adatbázis vagy nem üres THEN the system SHALL írás nélkül leállni.
- WHEN az admin mentésből visszaállít THEN the system SHALL egyetlen `lessons` sort sem törölni.
- WHEN az admin letölti a másolatot THEN the system SHALL a tananyagok valódi tartalmát adni.
- WHEN a szerver `development` módban, `DEV_DATABASE_URL` nélkül, távoli adatbázissal indulna THEN the system SHALL leállni.
- WHEN az éles függőségek npm-vizsgálata lefut THEN the system SHALL nulla ismert hibát jelezni.

## 7. Tesztterv

- `source/tests/db-backup-format.test.ts`: formátum, sérülés, rossz kulcs, sorhatárok, címazonosítás.
- `source/tests/dev-database-guard.test.ts`: a helyi indítás őre.
- `source/tests/db-backup-db.integration.ts`: mentés → visszaállítás valódi PostgreSQL-en, elutasítások, admin visszaállítás.

## 8. Kockázatok / visszavonás

- **Elveszett kulcs = olvashatatlan mentés.** Az üzemeltetési leírás két független tárolást kér.
- A helyi őr megállítja azt a gépet, amely ma az éles adatbázissal indul. Szándékos; tudatos kivétel: `ALLOW_REMOTE_DEV_DATABASE=1`.
- Séma- és adatmigráció nincs, a szelet egyetlen reverttel visszavonható.

## 9. Végrehajtási utasítás

- Végrehajtás: `docs/specs/2026-12-26-elofizetes-s1-biztonsagi-alap-vegrehajtas.md`
