# SESSION-EGY-ELO — végrehajtás

Terv: docs/specs/2026-12-01-session-egy-elo.md

## Lépések

1. RED: `source/tests/hermes-session-relay.test.ts` — modell/szolgáltató/cím öröklése a `session.create`-ben, `hermes://open/`
   megnyitás a bizonyíték után és `--no-open`; `session-atvetel.mjs` `prompt.cancel` + archiválás + `aktiv-session.txt`, és
   `--dry-run`-ban mellékhatás nélkül fut; `session-start.md` hivatkozik az átvételre.
2. Kód: `scripts/hermes/uj-session.mjs`, `scripts/hermes/session-atvetel.mjs`, `scripts/hermes/session-start.md`.
3. Ellenőrzés: egyfájlos teszt, `node --check`, élő `session-atvetel.mjs --dry-run`.

## Eltérés a tervtől

A `session-relay.sh` nem változik (a #732 ugyanazt a fájlt módosítja; az öröklés és a megnyitás az `uj-session.mjs`-ben él).
