# GROUNDING-RETRO-AUDIT — végrehajtás

Terv: `docs/specs/2026-12-05-grounding-retro-audit.md`.

1. Spec + végrehajtási doksi commit.
2. RED: `tests/grounding-retro-audit.test.ts` (mock lekérdező, Kristóf-típusú fixture) — a modul hiányában bukik.
3. Modul: `server/studio/grounding-retro-audit.ts` (`loadPublishedLessons`, `auditLesson`, `summarizeAudit`, `renderSummaryMd`).
4. CLI: `scripts/grounding-retro-audit.mts`. Futtatás:
   `bash D:/tmp/withlivedb.sh bash D:/repo/Hermes-agent/scripts/websuli-lanc/nehez.sh npx tsx scripts/grounding-retro-audit.mts --out D:/tmp/grounding-audit`
5. Ellenőrzés: célzott teszt, `npm run check`, `npm run check:test` (nehez.sh alatt), eslint a változott fájlokra, preflight.
6. Heti futtatásra alkalmas: csak olvas, 0 USD, determinisztikus.
