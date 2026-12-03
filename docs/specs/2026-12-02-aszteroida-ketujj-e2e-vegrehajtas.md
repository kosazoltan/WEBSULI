# G-15a/3 — Aszteroida kétujjas e2e — végrehajtás

Terv: docs/specs/2026-12-02-aszteroida-ketujj-e2e.md

Ág: `test/aszteroida-ketujj-e2e`, munkafa `.claude/worktrees/g15a-ketujj`. Feladat-DB: P021-G15A-KETUJJ.

## Lépések
1. docs. 2. teszt (`space-asteroid-play.spec.ts` új blokk). 3. Helyi e2e (`nehez.sh`, sorosan). 4. preflight → lánc a
központi sorba.

## Eredmény (2026-12-02, helyi e2e, nehez.sh)
- 1. futás: 2 bukás — rossz joystick-lokátor (`[role="slider"]`; a VirtualJoystick `role="application"`).
- 2. futás: 2 bukás — `force({ shipX: 120 })`: a shipX VILÁG-egység (±~4,5), a 120 a jobb falra szorul, onnan jobbra nem
  mozdul → 0 (közép) + 0,5 küszöb.
- 3. futás: R1 zöld (mozgás + tűz egyszerre), R3 bukás — a CDP `touchEnd` minden ujjat felenged (pont nélkül kell küldeni);
  egy ujj felemelése = `touchMove` a megmaradó ponttal.
- 4. futás: 2 passed (24,5 s). Alkalmazáskód-változás nem kellett: a kétujjas vezérlés megfelel.
