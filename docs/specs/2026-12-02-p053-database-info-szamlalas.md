# Terv: P-053 havi perf-audit — bontás + 1. szelet: `/api/admin/database/info` számlálás teljes beolvasás helyett

Feladat: `P-053` (Havi perf-audit), pótlási terv I-3 / I-4 (`docs/specs/2026-11-19-websuli-potlasok-terv.md`, kanban #69, #72).
Méret: L → bontás.

## Mérés (2026-12-02, origin/main b3ae28dd)

- `GET /sitemap.xml`: a `storage.getAllHtmlFiles()` már NEM olvassa a `content` oszlopot (`storage.ts` 408–415: üres `content`) —
  a #72 sitemap-része kész.
- `source/vercel.json`: a `/assets/(.*)`, `/advent/(.*)`, `/design-thumbs/(.*)` útvonalak `public, max-age=31536000, immutable`
  fejlécet kapnak; az `/api/*` `no-store` — az I-3 „no-store felülírja a design-assets gyorsítótárát” állítás a mostani fájlon
  nem igazolható, élő fejléc-mérés kell (al-tétel).
- `GET /api/admin/database/info` (`routes.ts` 3811–3816): a két számhoz a TELJES `users` táblát (`db.select().from(users)` — minden
  oszlop, a jelszó-hash-sel együtt) és a teljes leckelistát olvassa be, csak a `.length` kell. Ez a #72 „mindent beolvas” mintája.
- Havi ismétlés: nincs ütemezett perf-audit (sem cron, sem mérőszkript).

## Bontás (al-tételek a feladat-DB-ben)

- `P-053-A` (ez a PR): `database/info` → `count(*)` lekérdezések.
- `P-053-B`: route-onkénti hívás/válaszméret mérő szintetikus mintán (`scripts/measure`), alapvonal.
- `P-053-C`: élő gyorsítótár-fejléc mérés (design-assets, előnézet-API célzás) — csak olvasva.
- `P-053-D`: havi ütemezés (no_agent cron a B mérőre) + jelentés a feladat-DB-be.

## Megoldás (P-053-A)

- Új modul `source/server/admin-db-info.ts`: `buildDatabaseInfo({ countMaterials, countUsers, databaseUrl })` — a válasz alakja
  változatlan (`materials`, `users`, `tables`, `databaseType`, `databaseUrl`).
- `routes.ts`: `count(*)::int` a `html_files` és a `users` táblán (Drizzle `sql`).
- Teszt: `source/tests/admin-db-info.test.ts` — a válasz alakja + a modul csak számlálót kér (nincs lista-függőség).
