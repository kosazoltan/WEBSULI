# Terv: FELADAT#270 — doc-drift ellenőrző (docs/ alatt), 1. szelet: hivatkozások

Feladat: `FELADAT#270` ([BL] doc-drift). Méret: M → bontás: **1. szelet (ez)** — relatív Markdown-hivatkozások szigorúan, repó-
útvonalak (`` `source/…` ``) jelentésként; **2. szelet** (`FELADAT#270-B`) — parancsok / szimbólumok (npm-szkript, exportált
függvény) létezése és a jelentésmód szigorítása a mért hamis riasztások után.

## Mért állapot (2026-12-02, `git ls-files docs`)

- Élő dokumentumok (a `docs/specs`, `docs/archiv`, `docs/archive`, `docs/handoffs` történeti mappák nélkül): 23 relatív
  Markdown-hivatkozásból 2 törött — `docs/agent-szabalyok.md` a `docs/`-ból `docs/agent-csapdak.md`-re és `docs/minosegkapuk.md`-re
  mutat (a böngészőben `docs/docs/…` → 404).
- Backtickelt repó-útvonal az élő dokumentumokban: 420-ból 9 nem követett — mind magyarázható (gitignore-olt `.env`, külső skill
  `scripts/kanban.mjs`, történeti commitleírás törölt fájlja, ág neve) → csak jelentés, nem bukás.
- A történeti mappák (specs 133 / 183 törött hivatkozás) a régi állapotot rögzítik — nem ellenőrzött (jelentésben darabszám).

## Cél

1. `scripts/qa/gates/doc-drift.mjs`: az élő `docs/**/*.md` relatív Markdown-hivatkozásai (`[x](út)`, horgony nélkül) a
   fájlhoz képest feloldva létező követett fájlra / könyvtárra mutatnak — különben HIBA (kilépési kód 1). `--paths`: a backtickelt
   repó-útvonalak listája (nem követett, nem gitignore-olt) — csak jelentés. Kizárt (történeti): `docs/specs/`, `docs/archiv/`,
   `docs/archive/`, `docs/handoffs/`.
2. `scripts/qa/gates/doc-drift.test.mjs`: hamis repón törött / jó / horgonyos / külső hivatkozás; a valódi repón 0 törött.
3. A két törött hivatkozás javítása (`agent-csapdak.md`, `minosegkapuk.md` — a fájlhoz relatív út).

## Elfogadás

- [ ] Törött relatív hivatkozás az élő dokumentumban → kilépési kód 1, fájl:sor + cél a kimenetben.
- [ ] Külső (`https:`), horgony (`#…`), `mailto:` hivatkozás nem hiba; a történeti mappák kimaradnak.
- [ ] A valódi repón 0 törött hivatkozás (a CI a `scripts/qa/gates/*.test.mjs`-sel futtatja).
