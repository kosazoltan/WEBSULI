# Végrehajtás — deploy utáni automatikus élő próba (2026-11-29)

Terv: docs/specs/2026-11-29-elo-proba.md

- Kód a Hermes-agent repóban (`scripts/websuli-lanc/elo-proba.sh`, `elo-proba.mjs`, `elo-proba-meres.py`,
  `elo-proba-prompt.txt`, `elo-proba-gemma.json`, `merge-one.sh` hook); ebben a repóban csak a konvenció dokumentációja
  (`docs/agent-szabalyok.md`) és ennek a PR-nek a saját próbafájlja (`docs/specs/2026-11-29-elo-proba-elo-proba.txt`).
- Alkalmazáskód nem változik; a merge-commit nem deployol (rootDir=source), az élő próba az éppen élő változatot és a
  próbafájl sorait ellenőrzi.
- Eltérés a feladatleírástól: a hook nem a deploy-várás UTÁN, hanem a merge után fut, mert a `merge-one.sh`-ban nincs
  deploy-várás (az a `lanc-futtat.sh`-ban van); az `elo-proba.sh` maga várja meg az élő deployt.
