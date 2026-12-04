# G-15a/3 — Aszteroida: kétujjas érintéses e2e (mozgás + tűz egyszerre)

Forrás: `docs/specs/2026-11-19-websuli-potlasok-terv.md` 428. sor (G-15a = kanban #85 K.4 pontjai: „kétujjas teszt”).
Feladat-DB: P021-G15A-KETUJJ (szülő P-021).

## Követelmény
- R1 Valódi kétujjas érintésnél (CDP `Input.dispatchTouchEvent`, két érintési pont egyszerre, 390 × 844 álló nézet) a bal
  hüvelykujj a joystickot húzza, a jobb a Tűz gombot tartja: a hajó mozog (`probe().shipX` nő) ÉS közben a tűz aktív
  (`probe().firing = 1`).
- R2 A sorrend nem számít: előbb tűz, utána joystick — ugyanaz.
- R3 Az egyik ujj felengedése a másikat nem engedi el: a joystick felengedése után a tűz marad; mindkettő felengedése után
  `firing = 0`.

## Nem cél
Kódváltozás (ha a mostani vezérlés megfelel). Ha a teszt bukik, a hibát külön, mért okkal javítjuk.

## Elfogadás
- [ ] `tests/space-asteroid-play.spec.ts` „G-15a kétujjas” blokk zöld helyben (`nehez.sh`).
