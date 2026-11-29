# Terv: folytonos működés — tulajdonosi kérés nem veszhet el (FOLYTONOSSAG)

## Mért tény (2026-11-29)

- Az admin-dizájn kérés többszöri tulajdonosi kérés ellenére soha nem került a feladat-DB-be; funkcionális PR-ok lezárták (ADMIN-DIZAJN).
- A tulajdonosi utasítások csak kézi rögzítéssel kerültek a DB-be (`memoria.py utasitas`); 12 nap alatt 237 nem triázsolt üzenet.

## Cél

- Repó-alapszabály (AGENTS.md egy sor + `docs/agent-szabalyok.md` § Folytonos működés): utasítás-inbox → triázs → feladat-DB;
  „kész” csak bizonyítékkal; dizájn-kérés saját feladat vizuális elfogadással; napi őr; session-váltás nagy szakasz után.
- Az eszközök a Hermes-agent repóban élnek (plugin `folytonossag`, `scripts/folytonossag/inbox.py`, cron) — itt csak a szabály.

## Elfogadás

- `source/tests/context-diet-guard.test.ts` zöld (AGENTS.md ≤ 12 KB).
