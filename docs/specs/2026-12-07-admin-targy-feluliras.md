# ADMIN-TARGY-FELULIRAS — a fájlkártya tantárgyának (és évfolyamának) tárolt admin-felülírása

Feladat-DB: `ADMIN-TARGY-FELULIRAS` (szülő: `MOBIL-TANTARGY-ADAT`). Tulajdonosi jóváhagyás (funkció): űrlap 2026-12-07 19:00 —
„Igen, készüljön admin-mező a tantárgy felülírására”. Előzmény: `D:/tmp/tantargy-adat/c-lista/eredmeny.md`.

## Mért ok

- A kártya tantárgyát (`subject`) az `/api/html-files` minden listaépítéskor SZÁMOLJA (`server/curriculum/index.ts`
  `withCurriculum` → `match.ts` `subjectOfMaterial`; a `fix/kartya-targy-forras` ágon előbb a lecke tárolt tárgya,
  `server/curriculum/stored-subject.ts`). A `html_files` táblában nincs tárgy-mező, az admin `PATCH /api/html-files/:id` csak
  címet / leírást / évfolyamot / sorrendet ír. Az „Egyéb” csoport = `subject: null` (`shared/subjects.ts` `OTHER_SUBJECT`).
- Ezért a tulajdonos C-lista-döntései közül a tárgyat érintők (2026-12-07, élő API-val visszaolvasva) NEM alkalmazhatók
  rendszer-úton: c6b4656c (Bolyai) → termeszetismeret; 2b4e9607, 430a770a (5. o. kompetenciamérés) → Egyéb; a417e7b0
  (Dominik útja) → Egyéb. Két korábbi A-lista-tétel a tárolt tárgy alapján sem javul (`D:/tmp/kartyatargy/diff.md`):
  2ae90d2b (Suno AI) → javasolt informatika; d2020bcc (Nagy-Britannia, 4. o.) → javasolt angol.
- Kézi SQL-írás az éles DB-be tilos → kell egy tárolt, admin által írható felülírás.

## Döntés

1. **Tárolás:** új, nullázható oszlopok a `html_files`-on — `subject_override varchar(32)` (tantárgy-kulcs vagy `egyeb`;
   NULL = automatikus), `subject_override_by` (admin felhasználó, `ON DELETE SET NULL`), `subject_override_at` (időbélyeg).
   Meglévő JSON/metaadat mező a `html_files`-on nincs (a `tracks` csoporttagság, a lecke-JSON csak leckénél létezik és a
   publikált lecke tartalma), ezért **migráció kell: `0054_html_files_subject_override.sql`** (0052: kliphang ág, 0053:
   szülői heti kérdéstéma ág foglalja). Additív, idempotens, visszaállítás: `DROP COLUMN IF EXISTS` ×3. Merge előtt
   tulajdonosi migráció-jóváhagyás (G4.5) — a fő session rögzíti.
2. **Érvényes értékek** (`shared/subject-override.ts`): a katalógus kulcsai (`CATALOG_SUBJECTS`), amelyeknek van főoldali
   csoportneve (`shared/subjects.ts` `SUBJECT_LABELS`) — különben a kártya úgyis az „Egyéb” csoportba esne —, valamint az
   `egyeb` (kifejezett „Egyéb”). Minden más 400.
3. **Elsőbbség:** `withCurriculum` a számított tárgy (cím/tartalom-becslés; a kartyatargy ág után a tárolt lecke-tárgy) UTÁN
   utolsó lépésként alkalmazza a felülírást (`server/curriculum/subject-override.ts` `applySubjectOverride`):
   - NULL / hiányzik → változatlan (automatikus);
   - `egyeb` → `subject: null`, `curriculum: null` (az „Egyéb” csoportban nincs tanmenet-pozíció);
   - kulcs → `subject: kulcs`; a tanmenet-címke csak akkor marad, ha ugyanahhoz a tárgyhoz (vagy idényhez) tartozik, különben
     null (idegen tárgy tanmenet-címkéje nem maradhat a kártyán);
   - ismeretlen tárolt érték (pl. később kivett kulcs) → figyelmen kívül marad (automatikus).
4. **Évfolyam:** a kártya évfolyama már tárolt (`html_files.classroom`) és az admin-szerkesztő „Osztály” mezője írja a
   `setMaterialClassroom` úton (lecke-JSON + forrásjegyzék is). A felülírás évfolyam-része EZ az út — nem kerül második,
   eltérhető évfolyam-forrás a rendszerbe.
5. **API:** `PUT /api/html-files/:id/subject` (`server/material-subject-routes.ts`), `isAuthenticatedAdmin` (401/403), a globális
   CSRF-védelem alatt, zod-validáció (`{ subjectOverride: kulcs | "egyeb" | null }`, 400), azonosító-minta (400), nem létező
   anyag 404. Audit: a sor `subject_override_by/_at` mezői + `[admin-subject]` naplósor (anyag, régi → új, admin-azonosító).
   Mentés után a lista-gyorsítótár ürül (`invalidateHtmlFilesCache`, ugyanaz, mint a PATCH-nél). Az útvonal a rögzített
   admin-végpontok közé kerül (`tests/admin-route-guard.test.ts`).
6. **Lista:** `storage.getAllHtmlFiles` a `subjectOverride` mezőt is visszaadja (a `subject_override_by` nem kerül ki).
7. **Admin-felület:** a „Fájl szerkesztése” ablakban (`FileEditDialog`) „Tantárgy” választó: „Automatikus (számított)”,
   „Egyéb”, majd a kulcsok magyar nevükkel; alatta a kártyán most látható tárgy. Mobilon (360 px) is használható, a választók
   és gombok célterülete ≥ 44 px. Mentés: a tárgy külön lépés (`PUT …/subject`), mint a csoporttagság.
8. **Egyszeri alkalmazó szkript** (`source/scripts/content-fix/apply-subject-override.mts`): alapból `--dry` (csak-olvasó
   kapcsolat, előrejelzés a szerver saját `withCurriculum` + `applySubjectOverride` függvényével); `--apply` a szerver
   `setMaterialSubjectOverride` (ugyanaz, mint az admin-útvonal) és — eltérő évfolyamnál — `setMaterialClassroom` függvényét
   hívja, feltételesen (cím-egyezés, idempotens), mentéssel és visszaolvasással. Éles futtatás a merge + deploy UTÁN (fő
   session). A futó szerver gyorsítótára más folyamatban van: a lista ≤ 5 percen belül frissül (TTL), ezt a szkript kiírja.
   Bemenet: `docs/specs/2026-12-07-admin-targy-feluliras-tetelek.json` (6 kártya).

## Kompatibilitás a KARTYA-TARGY-FORRAS ággal (még nincs a mainen)

A felülírás a `withCurriculum` LEGUTOLSÓ lépése, a tárolt-tárgy blokk után — így bármelyik sorrendben olvad be, a
felülírás nyer. Javasolt sorrend: **1. `fix/kartya-targy-forras`, 2. `feat/admin-targy-feluliras`** (a második a main
beolvasztásakor egy kis ütközést old fel `withCurriculum` visszatérési blokkjában: a felülírás a `known`-blokk után marad).
A kartyatargy ág `STORED_SUBJECT_EXCEPTIONS` listájának C-tételei a felülírás után is ártalmatlanok.

## Elfogadás

- [ ] unit: felülírás elsőbbsége, `egyeb` → null, NULL → automatikus, ismeretlen érték → automatikus, tanmenet-címke szabály
- [ ] API: jogosultság nélkül 401 / nem admin 403, érvénytelen kulcs 400, érvényes mentés → gyorsítótár-ürítés + audit
- [ ] E2E (360 px): az admin-szerkesztőben a tárgy-választó ≥ 44 px, mentés után a főoldali „Tantárgyanként” nézetben a kártya
  a választott csoportban
- [ ] dry-run a 6 kártyára (éles DB csak olvasva), éles alkalmazás parancsa leírva
