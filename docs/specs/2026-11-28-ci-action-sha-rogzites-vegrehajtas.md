# Végrehajtás: CI — Actions SHA-rögzítés és szűk jogosultság

Terv: docs/specs/2026-11-28-ci-action-sha-rogzites.md

## Lépések

1. A címkék SHA-ja: `gh api repos/<action>/commits/<címke> -q .sha` (2026-11-28).
2. Csere minden workflowban: `uses: <action>@<sha> # <címke>`.
3. `ci.yml`: `permissions: contents: read` a `jobs:` elé.
4. Ellenőrzés: `actionlint`; `rg "uses: [^ ]+@v[0-9]"` üres.
