# MD-HIGIENIA 2 — duplikált vezérlő MD-k (2026-11-29)

Tulajdonosi döntés (űrlap 2026-11-26, MD-HIGIENIA): az SQL az egyetlen forrás; a vezérlő MD-k rövidek, a régi szöveg
archívumba kerül, törlés nincs. Az 1. szelet (#666) a csapda-MD-ket indexre cserélte; ez a 2. szelet a két megmaradt
duplikált vezérlőfájlt rendezi.

## Mért kiinduló állapot (origin/main 0c769cb7)

- `.cursorrules` — 10 513 bájt, 2025-01-15 óta változatlan általános Cursor-szabálygyűjtemény („Claude Sonnet 4.5”,
  `npm run db:push`, `build-server.js`); a hatályos szabályok az `AGENTS.md`-ben és a `.cursor/rules/*.mdc`-ben vannak,
  a Cursor ezt is minden kérésbe betölti (kettős, részben ellentmondó forrás). A 2026-11-17-i vezérlés-diéta terv
  (`docs/specs/2026-11-17-vezerles-dieta.md`) tulajdonosi döntésre hagyta; az MD-HIGIENIA döntés (rövid vezérlő MD,
  régi szöveg archívumba) ezt lefedi.
- `memory/projects/websuli/BACKLOG.md` — kézzel vezetett nyitott-tétel lista („minden feladat után frissítendő”); a nyitott
  tételek a feladat-DB-ben `[BL]` címkével élnek (FELADAT#265/#267/#269/#270, rotáció #262/#263 elvetve, QA #268; a hiányzó
  két tétel 2026-11-29-én pótolva: BL-S3-FORRASSZOVEG, BL-S4-DARABOLT-KINYERES; a /maps/extract #550, a kvóta-átállás #546
  kész), így az MD második, elavuló backlog.

## Követelmények

- WHEN a Cursor betölti a `.cursorrules`-t THEN az legfeljebb 2 KB-os mutató az `AGENTS.md`-re, a `.cursor/rules/*.mdc`-re
  és a háromfázisú munkarendre; a régi szöveg változatlanul a `docs/archive/agent-vezerles-2026-11-29/cursorrules.md`-ben.
- WHEN valaki a `memory/projects/websuli/BACKLOG.md`-t olvassa THEN nem talál benne nyitott (`- [ ]`) tételt, csak a
  feladat-DB parancsát; a régi lista változatlanul a `docs/archive/agent-vezerles-2026-11-29/backlog.md`-ben.
- WHEN a `docs/agent-csapdak.md` index 12 KB fölé nő THEN a kontextus-diéta őr bukik (az 1. szelet határa gépi őrt kap).
- Gépi ellenőrzés: `source/tests/md-higienia-mutatok.test.ts` (szándékosan nem `*-guard`: csak három rögzített fájlt olvas,
  így a main elmozdulása nem kényszerít új CI-kört — C-61).

## Nem-cél

- `AGENTS.md` (védett) és a generált `.hermes.md` érintetlen; a `.agents/skills` → `.claude/skills` tükör szándékos
  (`skills-sync-check.mjs`), nem duplikátum.
- A TRAP.md SQL-ből generálása a Hermes-agent eszközoldala (`zaro-hurok.mjs trap compact`, `csapda-egyesito.mjs`), nem
  WEBSULI-kód.
