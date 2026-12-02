# Szökőár figura a szélen (#197) — végrehajtás

Terv: docs/specs/2026-12-02-szokoar-figura-szel.md

1. docs (ez a fájl + a terv).
2. RED: `tests/tsunami-play.spec.ts` „a szélre kormányzott figura teljes teste a képen (#197)” — 3 nézet, bal / jobb szél.
3. Kód: `water.ts` `setXBounds`, `TsunamiScene3D.tsx` `edgeLimitPct`, a lap bekötése (3D és lapos tartalék).
4. Kapuk: célzott e2e, tsunami unit / sim tesztek, tsc, check:test, eslint, preflight → lánc (LANC_NO_MERGE=1).

Függés: a PR a `fix/szokoar-tema-es-sebesseg` ágra épül; annak beolvadása előtt a diff az ő commitjait is mutatja.
