# Önműködő csapdakeresés – végrehajtás

Terv: docs/specs/2026-12-28-auto-csapdakereses.md · Ág: `chore/auto-csapdakereses`

1. **`trap-search.test.mjs`, `trap-search.mjs`:** K1–K6. 2. **`.claude/settings.json`:** `PostToolUseFailure`, `PostToolUse` (Bash, PowerShell), `SessionStart`; a meglévő bejegyzések változatlanok.
3. **`settings-hooks.test.mjs`:** a valódi beállítás próbája gyökérből, alkönyvtárból, munkafából. 4. **`docs/agent-szabalyok.md`:** a szabály kiegészítése.
5. **Ellenőrzés:** hook-tesztek, `gate:push`. Próba a gépen: új munkamenetben egy szándékosan hibás parancs után meg kell jelennie a `[csapdák]` sornak.
