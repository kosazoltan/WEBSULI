# Végrehajtási jegyzet — session-relé autonóm folytatás

Terv: docs/specs/2026-12-01-session-relay-autonom.md

## Lépések

1. Audit (#730 beolvadt, cd89e4f2): §6.11 1–5 és §6.1 a `scripts/hermes/*`-ban; hiányzik az autonóm folytatás, a régi
   session azonosítója tesztmaradványból jön (`_utolso-session.txt` = `teszt-sid`), a `--no-start` éles fájlokat ír.
2. RED teszt: fixture state.db (sessions + messages) + `folytat.mjs --db-only` döntések; relé `--dry-run` és
   `HERMES_SESSION_CHAT_ID`, `aktiv-session.txt`; session-start megállás-jelölők.
3. Kód: `folytat.mjs`, `folytat-cron.sh`, `session-relay.sh`, `session-start.md`.
4. Száraz próba a teljes láncra (a szülő session végzi a valódi váltást).

5. Száraz próba (2026-12-01 07:55): `session-relay.sh <jegyzet> --dry-run` → `handoff-check: PASS`, az éles LATEST.md és
   egyiro.lock md5 változatlan; `uj-session.mjs --dry-run` → `{"ok":true,"dry":true,"gateway":"ready"}`;
   `session-archive.sh --keep-newest --dry-run` → 2+2 találat (cwd / cím); `folytat.mjs --dry-run --idle-min 1` → a
   legújabb (próba)sessionen `skip: stop marker [MUNKA-KÉSZ]`; `folytat-cron.sh` kihagyásnál néma.

## Eltérés a tervtől

- Új hiba a #730-ban: a `session-relay.sh` a `node "$here/uj-session.mjs"` hívásnak Git Bash-útvonalat (`/d/repo/...`) adott,
  amit a node.exe `D:\d\repo\...`-ként keres (mérve a cron-burokkal: `Cannot find module`) → a valódi relé exit 9-cel állt
  volna meg. Javítás: `here` = `pwd -W` (natív), tartalék `pwd`; teszt rögzíti.
