# Spec: A hibák rögzítése, és a kapu ne fusson feleslegesen

> Dátum: 2026-12-28 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonosi utasítás, 2026-12-28: minden hiba a csapdákba, ismétlés nélkül)

## 1. Cél

A 2026-12-26 és 28. közötti munka hibái kerüljenek a csapdatáblába, a tapasztalat-kártyákra és a szabályok közé. A legdrágábbat a kapu maga előzze meg.

## 2. NEM cél

- Kapu gyengítése: piszkos munkafánál továbbra is piros.
- Az SQL-, vektor- és qmd-réteg közvetlen írása: azt a gépen a `zaro-hurok.mjs` tölti ezekből a fájlokból.

## 3. Érintett területek

- `scripts/qa/gates/pre-push-gate.mjs` és tesztje
- `.hermes/projekt/TRAP.md`, `docs/agent-csapdak.md`, `docs/archiv/agent-csapdak-reszletek.md`, `docs/agent-szabalyok.md`, `kanban/experience.d/`

## 4. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| T1 | Nem követett vagy commitolatlan fájlnál a hosszú egységteszt nem indul el, a kapu piros |
| T2 | Tiszta munkafánál a kapu viselkedése változatlan |
| T3 | Minden hiba mindhárom helyen szerepel: tünet, gyökérok, megelőzés |
| T4 | A csapdaindex a 12 KB-os korlát alatt marad |
