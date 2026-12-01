# Végrehajtási jegyzet — session-relé autonóm folytatás

Terv: docs/specs/2026-12-01-session-relay-autonom.md

## Lépések

1. Audit (#730 beolvadt, cd89e4f2): §6.11 1–5 és §6.1 a `scripts/hermes/*`-ban; hiányzik az autonóm folytatás, a régi
   session azonosítója tesztmaradványból jön (`_utolso-session.txt` = `teszt-sid`), a `--no-start` éles fájlokat ír.
2. RED teszt: fixture state.db (sessions + messages) + `folytat.mjs --db-only` döntések; relé `--dry-run` és
   `HERMES_SESSION_CHAT_ID`, `aktiv-session.txt`; session-start megállás-jelölők.
3. Kód: `folytat.mjs`, `folytat-cron.sh`, `session-relay.sh`, `session-start.md`.
4. Száraz próba a teljes láncra (a szülő session végzi a valódi váltást).

## Eltérés a tervtől

Nincs.
