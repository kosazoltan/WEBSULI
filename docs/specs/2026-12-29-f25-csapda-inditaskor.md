# F25 — Csapdakeresés a feladat indításakor

> Dátum: 2026-12-29 · Állapot: JÓVÁHAGYVA (tulajdonos: „az ilyen hibák már alapvetően ki legyenek szűrve a feladatok indításakor”; a `.claude/settings.json` bővítése külön igennel)
> Előfeltétel: docs/specs/2026-12-28-auto-csapdakereses.md

## Cél
Az ismert hiba a terv előtt látszódjon, ne utólag kelljen javítani; a be nem írt hiba ne maradhasson szó nélkül.

## Döntések
1. Feladat indításakor a kérés szövegével és a benne említett fájlokkal keres, legfeljebb öt találattal. Rövid kérésnél („folytasd”) a git-ág, az utolsó három commit és a módosított fájlok adják a témát.
2. Szerkesztés előtt a fájlt név szerint említő csapdák jönnek, munkamenetenként és fájlonként egyszer. Csapdafájlnál nincs jelzés.
3. Befejezéskor a munkamenet be nem írt hibái egyszer visszaküldik az ügynököt; ugyanazért a hibáért kétszer nem, és végtelen kör nem lehet.
4. Parancsot és fájlírást nem tilt. A kereső saját hibája nem állít meg semmit.
5. Hook nélküli ügynöknek: `node scripts/qa/hooks/trap-search.mjs --feladat "…"`.

## NEM cél
A csapda szövegét és a gyökérokot nem a program írja, hanem az ügynök.

## Elfogadás
F25-1…F25-5 a `trap-search.test.mjs` fájlban; a bekötés a `settings-hooks.test.mjs` fájlban, valódi héjparancsként.
