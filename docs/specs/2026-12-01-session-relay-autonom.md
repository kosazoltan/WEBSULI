# Session-relé — autonóm folytatás (SESSION-RELAY, 2. szelet)

Előzmény: `docs/specs/2026-12-01-session-relay-hermes.md` (#730: látható Desktop-session a gateway-en át, archiválás).
Forrás: session-relay blueprint §6.1, §6.10, §6.11; tulajdonosi kérés 2026-12-01 (inbox #260): a váltás legyen látható, és az
új session AUTONÓM módon folytassa az előző munkáját.

## Probléma (mért)

1. A Hermes a forduló végén megáll, ha a modell befejezi a választ; semmi nem szólítja meg újra az új sessiont → a relé után
   az első forduló végén a munka áll (nincs autonómia).
2. `session-relay.sh` a régi session azonosítóját a `projekt-tudas/_utolso-session.txt`-ből veszi; mérve 2026-12-01 07:50:
   a fájl tartalma `teszt-sid` (tesztmaradvány, a futó gateway nem frissíti) → az egyíró-zár rossz sessionre kerülne.
3. A `--no-start` ág éles `handoff/LATEST.md`-t és `egyiro.lock`-ot ír → mellékhatás nélküli próbafutás nincs.
4. A folytató cron nem tudja, melyik az aktív relé-session: a „legújabb WEBSULI-session” heurisztika egy közben nyitott
   rövid kérdés-chatet választana.

## Megoldás

- `scripts/hermes/folytat.mjs` (a kipróbált scratch-változatból): célsession = `projekt-tudas/websuli/aktiv-session.txt`
  (a relé írja), ha nincs vagy archivált, a legújabb interaktív WEBSULI-session. Kihagy (`skip`), ha: archivált, az
  egyíró-zár sessionje, `--idle-min`-nél frissebb, az utolsó tárolt üzenet nem asszisztensé, megállás-jelölő van rajta
  (`[VÁR-TULAJDONOSRA]`, `[MUNKA-KÉSZ]`), vagy az utolsó 2 nudge után nem volt eszközhívás (nincs haladás → tulajdonos);
  a gateway-en (`session.resume`): fut, várakozó prompt, nyitott kérés (megválaszolatlan clarify). Különben
  `prompt.submit` egy `[FOLYTAT]` előtagú nudge-dzsal. `--dry-run` (nem küld), `--db-only` (gateway nélkül, teszthez).
- `scripts/hermes/folytat-cron.sh`: script-only cron burok; csak `nudged`/hiba esetén ír kimenetet.
- `session-relay.sh`: régi session = `HERMES_SESSION_CHAT_ID` (a hívó session saját azonosítója), tartalék a régi fájl;
  sikeres indítás után `aktiv-session.txt`; `--dry-run`: a handoff ideiglenes könyvtárba, zár / indítás / archiválás nélkül.
- `session-start.md`: megállás-jelölő szabály (blokkolt forduló vége `[VÁR-TULAJDONOSRA]`, kész handoff `[MUNKA-KÉSZ]`),
  a `[FOLYTAT]` nudge nem tulajdonosi utasítás (inbox: `--nem-feladat folytat-nudge`).

## Elfogadás

- RED teszt előbb (`source/tests/hermes-session-relay.test.ts`): fixture state.db + `--db-only` döntések, relé-szöveg.
- Száraz bizonyíték: relé `--dry-run` → handoff-check PASS; `uj-session.mjs --dry-run` ok; `session-archive.sh --keep-newest
  --dry-run` lista; `folytat.mjs --dry-run` a legújabb sessionen.
- Nem cél: a cron létrehozása (a szülő session `cronjob_manage`-dzsel), a folytonossag plugin módosítása (Hermes-agent repó).
