# Végrehajtási jegyzet — GH-COST-GUARD G3/G4/R7

Terv: docs/specs/2026-12-02-gh-cost-guard-g3g4.md

## Lépések

1. Minta: `scripts/qa/gates/pre-pr-gate.mjs` / `pre-merge-gate.mjs` (lépésfuttató `createGate`, `makeContext`, bizonyíték-tár),
   `scripts/ops/deploy-utemezo.test.mjs` (a CI a `scripts/ops/*.test.mjs`-t futtatja — a teszt ezért a `scripts/ops/` gyökerében).
2. RED: `scripts/ops/gh-cost-guard.test.mjs` (tiszta függvények + CLI ideiglenes git-repón, hamis `gh`-val).
3. Kód: `scripts/ops/gh-cost-guard/{lib,pre-pr,pre-merge,push-szamlalo}.mjs`; bekötés a `pre-pr-gate.mjs` (G3.6 a drága
   lépések előtt, G3.1 + szakaszírás a végén) és a `pre-merge-gate.mjs` (G4.1–G4.5 + HALT) lépései közé; `.gitignore`: `.gate/`.
4. Száraz futás egy valódi nyitott PR-on (`pre-merge.mjs --pr <N> --dry-run`, `pre-pr.mjs --check`), merge nélkül.

## Mérések

- RED (`10893979`): `node --test scripts/ops/gh-cost-guard.test.mjs` → `ERR_MODULE_NOT_FOUND … gh-cost-guard/lib.mjs`.
- Kód után: `gh-cost-guard.test.mjs` 14/14; a CI-vel azonos készlet (`scripts/qa/gates/*.test.mjs`, `scripts/qa/hooks/*.test.mjs`,
  `scripts/ops/*.test.mjs`) 302/302.
- Száraz futás valódi nyitott PR-okon (`pre-merge.mjs --pr <N> --dry-run`, merge nélkül): #842 → G4.5 FAIL
  `JOVAHAGYAS-KELL #842: workflow-fájl: .github/workflows/ci.yml`, a szimuláció SKIP; #762 / #806 → G4.1 PASS, G4.2 PASS
  (valódi merge-eredmény SHA), G4.3 WARN (ÁTMENET); `GH_COST_GUARD_MODE=strict` mellett #806 G4.3 SKIP „DRY: npm run gate:full …”.
  Ideiglenes munkafa utána: 0. `pre-pr.mjs --check` (saját munkafa): G3.6 PASS 0/2, G3.1 WARN (ÁTMENET).
- G4.5 pénz-minta mérése a nyitott PR-okon: első változat (`budget` szó is) 10/51 jelölt, ebből 3 hamis (szó-/hosszkeret,
  komment: #805, #815, #829 doksi-sor) → szűkítve (USD / costCeiling / billing / runBudget API, komment-sor nélkül): 5/49
  (#837 migráció, #832 run-budget, #826 workflow, #807 runBudget-mérő, #782 budget-alert).
- Átbocsátás (G3.6): a 2026-12-02-n beolvadt 41 PR nyitás→merge mediánja 7,9 óra (p75 9,8) → 2 egyidejű új ügynök-PR mellett
  ~6 új PR / nap, ha a merge-idő nem csökken (ma 41 olvadt be). A meglévő, jelöletlen PR-ok nem számítanak.
- R9: `rg "--no-verify|HUSKY=0|LEFTHOOK=0|SKIP=|core.hooksPath"` a WEBSULI-ban csak a tiltó szabály + tesztjei
  (`scripts/qa/repo-rules.*`, `enforce-repo-rules.mjs`); megkerülés nincs. (A Hermes-agent `docs-elore.sh` 3 `--no-verify`-ja
  FOREIGN — a fő sessionnek jelentve.)

## Push-engedély (tulajdonosi döntés 2026-12-02)

1. RED: `gh-cost-guard.test.mjs` — közös `websuli` ügynök alapértelmezés, 10 felett 76 + `PUSH-ENGEDELY-KELL`, engedély-fájl
   (`engedély: +N push, …` sorok) → keret 10 + ΣN, a dispatch-keret változatlan.
2. Kód: `push-szamlalo.mjs` (`readPermit`, `defaultAgent`, `pushLimitMessage`; `counterCheck` / `counterRecord` `permitDir`-rel).
3. Lánc (Hermes-agent): `GH_COST_GUARD_AGENT=websuli` minden hívásnál; 76-nál a lánc `PUSH-ENGEDELY-KELL` sort ír.

## Eltérés a tervtől

- A tulajdonosi utasítás (2026-12-02) szerint a megvalósítás a WEBSULI-ban él; a lánc (Hermes-agent) bekötése a fő session dolga:
  `gh pr create` helyett `node scripts/ops/gh-cost-guard/pre-pr.mjs --open --wait …`, push előtt/után `push-szamlalo.mjs
  check|record`, `gh run rerun` előtt `--kind dispatch`, CI-bukásnál `ci-hiba record`, sikeres merge után `ci-hiba ok`.
- A G4.3 nehéz futása csak akkor indul, ha a merge-kapu minden más lépése zöld, és a merge-eredményre (determinisztikus SHA)
  gyorsítótárazott — a `merge-one` 2 percenkénti `gate:merge`-ismétlése nem indít újabb teljes futást.

## Igazítás a #846 utáni mainhez (2026-12-03)

1. Merge `origin/main` (207fd687) → ütközés csak `.gitignore`-ban; a main sora (`/.gate/`) maradt.
2. RED: `gh-cost-guard.test.mjs` (2.1.0-s E1 PASS; a G3.4 szakasz == `prSection`; ÁTMENET `- result:`; G4.3 futó tiszta,
   merge-eredményen álló munkafát kap) + `gate-evidence.test.mjs` (G4-mód env-ből, eltérésnél BLOCK).
3. Kód: `lib.mjs` (SPEC import, `prSection`), `pre-pr.mjs` (`bodyComplete`), `pre-merge.mjs` (detach a merge-eredményre,
   `--no-fix --no-status`, PR-fej env), `gate-evidence.mjs` (`g4Fields`).
4. Ellenőrzés: célzott tesztek, `npm run gate:full` a fejen, `npm run gate:evidence`, PR-leírás szakasza a fejre.

## Review-szálak (#843, 2026-12-03)

1. RED: `gh-cost-guard.test.mjs` — RV1 (késő `clock`), RV2 (meglévő draft PR → ready), RV3 (átnevezett workflow-fájl).
2. Kód: `pre-merge.mjs` (`clock`, `previous_filename`), `pre-pr.mjs` (`finishDraft`).
3. Célzott tesztek, `npm run gate:full` + `gate:evidence` az új fejen, szálválasz + resolve.
