# Végrehajtás: ADMIN-DIZAJN — admin felület esztétikai modernizálása

Terv: docs/specs/2026-11-29-admin-dizajn.md

## Lépések

1. Előtte-képek: `tests/admin-dizajn.spec.ts` képkészítő része az origin/main kódon (`ADMIN_SHOTS_DIR=D:/tmp/admindizajn-shots/elotte`,
   `playwright.admin-dizajn.config.ts`) — 17 fül × 1366 / 390 px.
2. RED: a V1–V10 feltételek mérése ugyanabban a specben (fejléc, oldalmenü kinyitva / összecsukva, mobil fiók, kártya, chip,
   gombrendszer, kontraszt, érintési méret, kilógás 6 méreten).
3. Kód: `components/admin/AdminShell.tsx` (oldalmenü + fiók + fejléc), `pages/admin.css` (`.ws-admin` tokenek + shadcn-változók +
   gomb- / kártya- / chip- / tábla- / mező-rendszer), `admin.tsx` a héjba csomagolva (a mobil alsó menü megszűnik),
   `AdminFileDashboard.tsx` + `FileCard.tsx` szemantikus osztályokra, chipek `button`-né; `Button` / `Badge` / `Card` jelölő attribútum;
   `AdminTabsProbe` a héjjal; a régi tesztek dokumentált spec-változással (mobil fiók).
4. Utána-képek + `vision_analyze` önellenőrzés a feltételeken, iteráció.

## Állapot

- [x] előtte-képek: 34 db (`D:/tmp/admindizajn-shots/elotte/`).
