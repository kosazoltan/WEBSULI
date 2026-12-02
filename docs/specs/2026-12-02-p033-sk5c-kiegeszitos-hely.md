# P-033 SK5c — release kapu: a kiegészítős feladat `___`-je nem hamis riasztás

Feladat: `P-033-SK5C` (szülő: P-033). Mért ok: `docs/handoffs/2026-11-18-tananyag-minoseg-kapuk-alapvonal.md` (SK5b, PR-ban):
a kiadott 268 leckéből 23 (8,6%) KIZÁRÓLAG azért bukna a kiadás előtti kapun (SK4, `enforce`), mert a kidolgozott példa
feladatában (`example.problem`, pl. „Egészítsd ki: My sister ___ at 7 o'clock.”) vagy egy válaszlehetőségben (`options[]`, pl.
„___ a computer.”) kitöltendő hely van. Ez a feladat része, nem helykitöltő maradvány. `enforce` módban egy új nyelvi /
kiegészítős lecke közzététele emiatt elmaradna (javító kör nélkül) — a diák nem kapja meg a leckét.

## Viselkedés (EARS)

- **K1** — THE release kapu SHALL a `___`-t megengedni a kidolgozott példa feladatában (`….problem`) és a válaszlehetőségekben
  (`….options[N]`: `check` blokk, a gyakorlóbank kvíze) — a meglévő `question` / `prompt` / `stem` / `sentence` / `q` és `try`
  kivétel mellett.
- **K2** — THE kapu SHALL továbbra is jelezni a `___`-t magyarázó szövegben (`explain.text`), a példa megoldásában / lépéseiben,
  a visszajelzésben (`feedbackPerOption`) és a többi mezőben (mutáció: ugyanaz a minta ezekben → `underscores`).
- **K3** — A többi tiltott minta (`placeholder`, `source-file`, …) a felmentett mezőkben is jelez (a felmentés csak a `___`-re szól).

## Elfogadás

`tests/release-gate-blanks.test.ts` (új): K1 (example.problem, check.options, experience.quiz[].options) → nincs `underscores`;
K2 (explain.text, example.solution, feedbackPerOption, `problemX` kulcs) → van; K3 (`TODO` a `problem`-ben) → `placeholder`.
Az SK5b mérője a javítás után: a csak-`___` miatt bukó 23 lecke átmegy (a mérés a PR-leírásban).
