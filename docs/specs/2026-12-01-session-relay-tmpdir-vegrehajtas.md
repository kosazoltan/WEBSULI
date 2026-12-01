# Session-relay TMPDIR MSYS-útvonal javítás — végrehajtás

Terv: docs/specs/2026-12-01-session-relay-tmpdir.md

## Lépések

1. RED: `source/tests/hermes-session-relay.test.ts` — a prompt-fájl útját a `node uj-session.mjs` hívás előtt `cygpath -m`
   natívra kell alakítani (fallback: az eredeti érték), és a konverzió MSYS `TMPDIR=/tmp` mellett ténylegesen natív utat ad.
2. Kód: `scripts/hermes/session-relay.sh` — `prompt=$(cygpath -m "$prompt" 2>/dev/null || echo "$prompt")` a prompt
   megírása előtt.
3. Ellenőrzés: egyfájlos teszt, `bash -n`, `shellcheck`, `relay --dry-run`.

## Eltérés a tervtől

Nincs.
