# MD-HIGIENIA — végrehajtás

1. `docs/agent-csapdak.md` → index + mutató; `docs/archiv/agent-csapdak-reszletek.md` = C-01…C-xx változatlanul.
2. `.hermes/projekt/TRAP.md` tömörítése (`trap compact`: 162 sor → archívum; 118 KB → 28 KB).
3. `scripts/qa/gates/gates.config.json` sharedFiles + `scripts/kovetelmeny/gyujt.py` forráslista bővítése.
4. Ellenőrzés: `node --test scripts/qa/gates/pre-push-gate.test.mjs` zöld; a csapda-egyesítő 88 C-bejegyzést gyűjt (mint előtte).
Eszközoldal (Hermes-agent): `zaro-hurok.mjs trap compact`, `csapda-egyesito.mjs` archív-olvasás.
