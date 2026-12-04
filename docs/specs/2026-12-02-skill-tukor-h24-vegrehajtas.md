# Végrehajtási jegyzet — FELADAT#274 (H-24)

Terv: docs/specs/2026-12-02-skill-tukor-h24.md

## Lépések

1. Leltár: `.agents/skills` 10, `.claude/skills` 8 (ebből 1 forrás nélküli), `.hermes/skills` 5 (ebből 2 `.agents` forrású,
   mindkettő eltér).
2. RED: `scripts/qa/gates/skills-sync-check.test.mjs` új esetei.
3. Kód: `discoverSkillNames`, Hermes-példány + forrás nélküli tükör kezelése; `--fix` a repón.

## Eltérés a tervtől

- Nincs.
