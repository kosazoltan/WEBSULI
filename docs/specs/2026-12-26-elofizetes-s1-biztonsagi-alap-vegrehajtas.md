# Végrehajtás: Előfizetés S1 – biztonsági alap

Terv: `docs/specs/2026-12-26-elofizetes-s1-biztonsagi-alap.md`. Minden parancs a `source/` mappából fut.
Az integrációs teszt csak eldobható, loopback adatbázishoz kapcsolódhat.

## 1. feladat – Mentésfájl formátuma

Fájl: `server/lib/db-backup/format.ts`. Teszt: `tests/db-backup-format.test.ts`.

- `parseBackupKey(raw: string | undefined): Buffer` – pontosan 64 hexa karakter, különben hiba.
- `databaseFingerprint(url: string): string` – sha256(host + adatbázisnév), a Neon `-pooler` utótagja nélkül.
- `class RowDigest { add(line: string): void; value(): string }` – sorrendfüggetlen összeg (sha256, mod 2^256).
- `createBackupWriter(path, key)` → `{ line(text): Promise<void>; finish(): Promise<void>; abort(): Promise<void> }`
- `readBackupLines(path, key): AsyncGenerator<string>` – a végén ellenőrzi a GCM-címkét.
- Fájl: `WSBK1\n` | 12 bájt IV | titkosított gzip | 16 bájt címke. Sorok: `H` fejléc, `T` tábla, `R` sor, `E` táblavég, `F` fájlvég.

Tesztparancs: `node --import tsx --test tests/db-backup-format.test.ts` → minden teszt PASS.

## 2. feladat – Mentés és visszaállítás

Fájlok: `server/lib/db-backup/catalog.ts`, `dump.ts`, `restore.ts`.

- `listBackupTables(client): Promise<BackupTable[]>`; `BackupTable = { name; columns; generated; dependsOn }`
- `sortByDependency(tables): BackupTable[]` – körkörös hivatkozásnál hiba.
- `dumpDatabase(client, writer, { fingerprint, now }): Promise<BackupSummary>`
- `verifyBackup(path, key): Promise<BackupSummary>` – adatbázis nélkül, minden sort és lenyomatot átszámol.
- `restoreDatabase(client, path, key, { fingerprint }): Promise<BackupSummary>`

A visszaállítás sorrendje: teljes fájlellenőrzés → ujjlenyomat, táblák és oszlopok egyezése, üresség → BEGIN → TRUNCATE a mentett
táblákra → betöltés függőségi sorrendben → sorozatok beállítása → lenyomatok a célon → COMMIT.

Teszt: `tests/db-backup-db.integration.ts`, felvéve az `INTEGRATION_FILES` listába (30 → 31).

## 3. feladat – Parancsok

Fájl: `scripts/db-backup.ts`; `package.json`: `db:backup`, `db:backup:verify`, `db:backup:restore`, `db:backup:key`.

- `db:backup -- --out <mappa>` → `websuli_ÉÉÉÉ-HH-NN_ÓÓPPMM.wsbk`, utána automatikus ellenőrzés.
- `db:backup:restore -- <fájl>` → a cél kizárólag `RESTORE_DATABASE_URL`.
- Kapcsolati cím, kulcs és sortartalom nem kerül a kimenetre.

## 4. feladat – Admin mentés veszélytelenné tétele

- `storage.restoreMaterials(files: readonly HtmlFile[]): Promise<number>` – `INSERT … ON CONFLICT (id) DO UPDATE`, törlés nélkül.
- `storage.getAllHtmlFilesWithContent(): Promise<HtmlFile[]>` – teljes sorok.
- `restoreBackup` és `POST /backups/import` ezt hívja; `GET /backups/export` a teljes sorokat adja.
- `BackupManager.tsx`: a „TÖRLI” szövegek helyett a tényleges működés és a teljes mentésre mutató figyelmeztetés.

## 5. feladat – Helyi indítás őre

Fájl: `server/lib/dev-database-guard.ts`: `assertSafeDevDatabase(env): void`. Hívás: `server/index.ts`, a `load-env` után.

Teszt: `tests/dev-database-guard.test.ts`.

## 6. feladat – Licenc és függőségek

- `README.md`: az MIT helyett „Minden jog fenntartva”. `source/package.json`: `"license": "UNLICENSED"`, `"private": true`.
- `overrides.axios`: `1.20.0` → `1.23.0`; `semver` javítása a lockban; a felülírás-leltár frissítése.
- Ellenőrzés: `npm audit --omit=dev` → `found 0 vulnerabilities`.

## 7. feladat – Lezárás

`npm run check && npm run lint && npm run check:test && npm test && npm run build`, valamint az új integrációs teszt és a
`node ../scripts/qa/three-phase-check.mjs`. Nem futtatott kapu: NOT RUN + ok.
