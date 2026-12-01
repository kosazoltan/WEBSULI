# Végrehajtás — KAPU-VARAKOZAS S2 (deploy-ütemező)

1. RED: `scripts/qa/gates/pre-merge-gate.test.mjs` — ütemezett módban a futásőr 1/2 és az aktív meccs WARN;
   `scripts/ops/deploy-utemezo.test.mjs` — `decideDeploy` esetei (naprakész, deploy fut, lemaradás+foglalt,
   lemaradás+szabad, bukott deploy, élővé vált deploy).
2. Kód: `gates.config.json` `deployMode: "scheduled"`; `decideMerge({... deployMode})`; `scripts/ops/deploy-utemezo.mjs`
   (Render API kulcs csak env-ből: `RENDER_API_KEY`; szolgáltatás-azonosító a konfigból; állapot:
   `%LOCALAPPDATA%/hermes/websuli-deploy-utemezo.json`).
3. Ellenőrzés: `node --test scripts/qa/gates/pre-merge-gate.test.mjs scripts/ops/deploy-utemezo.test.mjs`, eslint,
   `npm run check:test`, preflight; élő `--dry` kör.
4. A merge után (fő session): Hermes cron 5 percenként (no-agent), utána Render autoDeploy=no, első ütemezett deploy élő
   ellenőrzése; `lanc-futtat.sh` deploy-wait kihagyása ütemezett módban (Hermes-agent).
5. `docs/agent-szabalyok.md`: „NE vonj össze aktív futásnál” → „a merge mehet; NE telepíts — azt az ütemező dönti el”.
