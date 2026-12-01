# SESSION-RELAY — Hermes-specifikus relé a WEBSULI-ben (2026-12-01)

Forrás: `session-relay-blueprint.2026-11-30-0403.md` §6.1, §6.11 (teljesen beolvasva, 661 sor). Feladat: SESSION-RELAY.

## Probléma (mért)
- A régi `session-valtas.sh` az új sessiont cron-jobként indította: a Desktop nem mutatja (tulajdonos 2026-12-01), tehát
  a blueprint §6.11/2 („start_session … in the repo's group”) nem teljesült.
- Az archiválás cím + `--older-than 10m` alapján futott: a régi Desktop-sessiont (cwd = otthoni mappa) nem fogta meg
  („No sessions match”), így §6.11/4 („only one live session per repo”) sem teljesült.

## Megoldás
- `scripts/hermes/uj-session.mjs`: Hermes-ben nincs `start_session` eszköz, de a Desktop a közös gateway WebSocketjén hoz
  létre sessiont (`hermes gateway attach --json --start` → `hermes-gateway-v1` → `session.create` source `gui`, `cwd` = repó
  → `prompt.submit`). Bizonyíték: a session sora a `state.db`-ben ≥1 tárolt üzenettel. Mérve: a tulajdonos látta a
  próbasessiont a Desktopban.
- `scripts/hermes/session-archive.sh --before <új session indulása>`: `hermes sessions archive` cwd + cím (kis/nagybetű
  független) szerint, `--include-open`; az új session később indult, így megmarad; a régi (átadó) session is archiválódik.
- `scripts/hermes/session-relay.sh <jegyzet>`: lánc-őr → higiénia → handoff + `--check` → egyíró-zár → új látható session
  → archiválás. `scripts/hermes/session-start.md`: az új session 0. lépése (archiválás + `desktop_project switch websuli`),
  majd handoff beolvasása, tervezés, megvalósítás.
- Cron (`bf4cf6a35288`) a reléhez TILOS; a job eltávolítandó.

## Elfogadás
- `source/tests/hermes-session-relay.test.ts` zöld (használati hiba exit 2; gateway-metódusok; nincs cron; archiválás az új
  session igazolása után; az indító prompt kötelező elemei).
- Élő próba: egy relé-futás után a Desktopban egy új WEBSULI-session fut, a korábbiak archiválva.
