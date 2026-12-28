# Spec: Az érintett tesztek gyors futtatása

> Dátum: 2026-12-28 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-28: „Semmilyen hiba ne forduljon elő kétszer”)
> Előfeltétel: docs/specs/2026-12-28-csapdak-kapu-elore.md

## 1. Cél

A módosított fájlhoz tartozó teszt bukása percek alatt derüljön ki, ne a 20 perces push előtti kapu végén. Ez a C-103, a C-104 és a C-110 közös oka.

## 2. NEM cél

- A kapu helyettesítése vagy rövidítése: az változatlanul a teljes tesztsort futtatja.
- Böngészős és adatbázisos tesztek indítása.

## 3. Érintett területek

- Új: `scripts/qa/touched-tests.mjs` és tesztje; `docs/agent-szabalyok.md`: egy sor

## 4. Rögzített döntések

1. Érintett az a teszt, amelyik módosult, importálja a módosított fájlt, vagy a forrását szövegként olvassa. A puszta említés nem számít.
2. Kézi eszköz; a kapu előtt fut.

## 5. Elfogadási kritériumok

- T1: a négy eset (olvasás, import, módosult teszt, puszta említés) helyesen dől el.
- T2: a C-110 hibája (`automated-agent.test.ts`) a listán szerepel.
