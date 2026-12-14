# GH-COST-GUARD v2 — G3 (pre-PR), G4 (pre-merge) és R7 ügynök-korlátok a WEBSULI repóban

Feladat-DB: GH-COST-GUARD (prio 1). Forrás: tulajdonosi spec `GITHUB_KOLTSEGVEDELEM_AGENT_SPEC.md` v2.0.0 (G3, G4, G2.8, R7, R9).
Tulajdonosi utasítás (2026-12-02): „Kizárólag a WEBSULI repóban dolgozhatsz” — a megvalósítás a WEBSULI repóban él
(`scripts/ops/gh-cost-guard/`), a `npm run gate:pr` / `gate:merge` kapukba kötve; a Hermes-agent lánc-szkriptjeit és a
`D:/tmp` démonokat a fő session köti be (ez a szelet csak a bekötési felületet adja).

## Cél

1. **G3.1 / G3.4** — a `gate:pr` ellenőrzi a munkafa `.gate/evidence.json`-ját (E1): `head_sha == HEAD`, `result == "PASS"`,
   kora ≤ 24 óra; a `--body-file` PR-leírásba beírja a „## Helyi kapu eredmény” szakaszt (head_sha, lépésnevek, PASS/FAIL,
   idők, e2e passed/total) és az ügynök-PR láblécet (`<!-- gh-cost-guard:agent-pr -->`).
2. **Átmenet** — amíg a repó `package.json`-jában nincs `gate:evidence` szkript (egy másik szelet hozza), a G3.1 és a G4.3
   csak WARN („ÁTMENET”); a szkript megjelenésekor a mód magától SZIGORÚ. Felülírás: `GH_COST_GUARD_MODE=strict|transition`.
   Átmenetben a szakasz a `gate:push` / `gate:pr` saját bizonyíték-rekordjából (`pre-push-<fej>`, `pre-pr-<fej>`) készül.
3. **G3.5** — `pre-pr.mjs --open` a PR-t draftként nyitja (`--label agent` + lábléc), majd a G3.1–G3.4 után `gh pr ready`.
4. **G3.6** — legfeljebb 2 nyitott ügynök-PR (címke `agent` VAGY a lábléc). Új PR-nyitásnál (az ágra még nincs nyitott PR)
   a 3. esetén a `gate:pr` BLOCK (`PR-NYITAS-VAR` jelzéssel, a drága lépések ELŐTT); a `pre-pr.mjs --open --wait` pollozva vár
   (alapértelmezés 6 óra), utána 75-ös kóddal lép ki (a lánc-sor újrapróbálja). A meglévő, jelöletlen PR-ok nem számítanak.
5. **G2.8 / R7** — `push-szamlalo.mjs`: push ≤ 30/nap/repó/ügynök (2026-12-04 óta; eredetileg 10), workflow-dispatch / rerun ≤ 5/nap/repó, azonos CI-hiba
   egy PR-on 3× egymás után ⇒ HALT (zárfájl + TRAP-jelölt sor + 78-as kód); a `gate:merge` HALT-olt PR-on FAIL.
   Napló: `D:/tmp/gh-push-szamlalo/<nap>.log` (env: `GH_COST_GUARD_DIR`).
   **Tulajdonosi döntés (2026-12-02, űrlap): „10 push felett írásos engedéllyel futtathatja csak.”** A push-keret az EGÉSZ
   WEBSULI-rendszerre közös: alapértelmezett ügynök `websuli` (felülírás: `--agent` / `GH_COST_GUARD_AGENT`; más repóban az ág).
   Napi 30 push felett (2026-12-04 óta; eredetileg 10) 76 + `PUSH-ENGEDELY-KELL` sor; a keret csak írásos tulajdonosi engedéllyel nő: `D:/tmp/gh-push-engedely/
   <YYYY-MM-DD>.txt` (env: `GH_COST_GUARD_PERMIT_DIR`), soronként `engedély: +N push, tulajdonos űrlap <időpont>` — a keret
   30 + ΣN. A fájlt KIZÁRÓLAG a fő session írja a tulajdonos űrlapos válasza után; a dispatch-keretet nem érinti.
6. **G4.1–G4.3** — a `gate:merge` ideiglenes, leválasztott munkafában a PR-fejen (`HEAD == PR head`) `git merge --no-commit
   --no-ff origin/main`; ütközés ⇒ FAIL. SZIGORÚ módban ugyanott `npm run gate:full` + `npm run gate:evidence`
   (`GH_COST_GUARD_GATE=G4`, `GH_COST_GUARD_MERGE_RESULT_SHA=<sha>`), és az evidence `gate == "G4"`, `merge_result_sha` egyezik,
   PASS. Átmenetben WARN. A merge-eredmény SHA-ja egy nem hivatkozott commit-objektum (`write-tree` + `commit-tree`), az ág nem mozdul.
7. **G4.5** — emberi jóváhagyás kell, ha a PR érinti: `.github/workflows/**`, `source/migrations/**`, szerveroldali auth-kódot
   (`source/server/**/*auth*`, `*oauth*`), pénz / költségplafon logikát (`source/shared/run-budget.ts`,
   `source/server/studio/gates/run-budget*`, a `source/server|shared` nem-teszt fájlok `USD` / `costCeiling` / `budget` sorai),
   deploy-konfigot (`render.yaml`, `vercel.json`). Hiányzó `tulajdonos-jovahagyta` címke ⇒ FAIL, a kimenetben
   `JOVAHAGYAS-KELL #N: <ok>`.
8. **G4.6** — a nyitott szálakat a `decideMerge` már ma FAIL-lel jelzi (változatlan; teszt őrzi).
9. **R9** — a WEBSULI lánc-szkriptjeiben nincs `--no-verify` / `HUSKY=0` / `LEFTHOOK=0` / `SKIP=` (`rg`-mérés a végrehajtásban).

## Nem cél

- A `gate:evidence` / `gate:full` szkript megírása (másik szelet). Szerződés a két szelet között: `.gate/evidence.json` (E1),
  G4-nél a fenti két env-változó.
- A Hermes-agent lánc (`lanc-general.sh`, `merge-one.sh`) és a `D:/tmp` démonok módosítása — a fő session köti be.
- Workflow-fájl módosítása (R8: jóváhagyás kellene).
- A ~50 meglévő nyitott PR lezárása.

## Edge case-ek

- Már nyitott PR az ágra (frissítés) → a G3.6 SKIP (nem új nyitás).
- Evidence hiányzik / hibás JSON / jövőbeli időbélyeg → SZIGORÚ: FAIL a pontos okkal; ÁTMENET: WARN.
- `gh` nem elérhető → G3.6 és G4.5 FAIL (fail-closed), nem csendes PASS.
- A szakasz már benne van a leírásban → csere (idempotens), a lábléc egyszer.
- Napváltás: a számláló a helyi dátum (`YYYY-MM-DD`) fájlja.
- G4 szimulációban a PR-fej már tartalmazza a main-t („Already up to date”) → merge_result_sha = PR-fej.

## Elfogadás (EARS)

- AMIKOR a mód SZIGORÚ és az evidence `head_sha` ≠ HEAD, a `gate:pr` G3.1 lépése FAIL.
- AMIKOR a mód ÁTMENET, a G3.1 WARN „ÁTMENET” megjegyzéssel, és a kapu nem bukik emiatt.
- AMIKOR az ágra nincs nyitott PR és 2 ügynök-PR nyitva van, a `gate:pr` G3.6 FAIL `PR-NYITAS-VAR` szöveggel.
- AMIKOR a `--body-file` adott és a kapu zöld, a fájl tartalmazza a „## Helyi kapu eredmény” szakaszt pontosan egyszer.
- AMIKOR a mai push-szám elérte a 30-at, a `push-szamlalo.mjs check` 76-tal lép ki.
- AMIKOR a mai közös (`websuli`) push-szám elérte a 30-at és nincs engedély-fájl, a `check` 76-tal és `PUSH-ENGEDELY-KELL` sorral lép ki.
- AMIKOR a napi engedély-fájlban `engedély: +N push` sorok vannak, a push-keret 30 + ΣN; a dispatch-keret változatlan 5.
- AMIKOR ugyanaz a CI-hiba 3× egymás után rögzül egy PR-ra, a `ci-hiba` 78-cal lép ki és HALT-fájlt ír.
- AMIKOR a PR workflow-, migráció-, auth-, pénz- vagy deploy-fájlt érint és nincs `tulajdonos-jovahagyta` címke, a `gate:merge`
  G4.5 lépése FAIL `JOVAHAGYAS-KELL #N:` sorral.
- AMIKOR a merge-szimuláció ütközik, a G4.2 FAIL.

## Igazítás a #846 (G1/G2, 207fd687) utáni mainhez (2026-12-03)

Mért eltérések a beolvadt E1-eszközökhöz (`scripts/qa/gate-evidence.mjs`, `npm run gate:full` / `gate:evidence`) képest:

- I1 — spec-verzió: a `lib.mjs` `GH-COST-GUARD/2.0.0`-t várt, a main E1-je `GH-COST-GUARD/2.1.0`-t ír → minden valódi
  evidence G3.1 FAIL lett volna. Javítás: a `SPEC` a `gate-evidence.mjs`-ből jön (egy forrás).
- I2 — G3.4 szakasz: a PR-leírás szakasza érvényes E1-nél pontosan a `gate-evidence.mjs` `prSection()` kimenete (ugyanaz,
  mint a `.gate/pr-section.md`: `- head_sha: <sha>`, `- e2e: p/t (flaky f)`, ellenőrzésenként `- <név>: PASS|FAIL`,
  `- result: PASS|FAIL`) — ezt olvassa a #844 `verify-evidence.mjs`. Az ÁTMENET-szakasz is kap `- result:` sort; a
  `bodyComplete` a backtick nélküli `head_sha:` sort is elfogadja.
- I3 — G4.3: a `gate:full` tiszta fát és HEAD == futtatott commitot követel, a szimuláció viszont `merge --no-commit` állapotban
  hagyta a fát. Javítás: a merge-eredmény commit-objektuma után `merge --abort` + `checkout --detach <merge_result_sha>`, a
  `gate:full` `--no-fix --no-status`-szal fut. A `gate:evidence` G4-módja (env `GH_COST_GUARD_GATE=G4`,
  `GH_COST_GUARD_MERGE_RESULT_SHA` == a futás SHA-ja, `GH_COST_GUARD_PR_HEAD_SHA` == a futás SHA-ja vagy a HEAD egyik szülője):
  `gate: "G4"`, `merge_result_sha` = futás SHA, `head_sha` = PR-fej; eltérő / hiányzó env → E1 BLOCK, nem kézi mező.

### Elfogadás (I1–I3)

- AMIKOR a `.gate/evidence.json` a main `gate:evidence`-ével készült (spec 2.1.0, PASS, HEAD), a G3.1 PASS.
- AMIKOR a G3.4 szakasz érvényes E1-ből íródik, a szöveg egyezik a `prSection(ev)`-vel, és tartalmaz `- result:` sort.
- AMIKOR a G4.3 futó megkapja a munkafát, annak HEAD-je a merge_result_sha és a fa tiszta.
- AMIKOR `GH_COST_GUARD_GATE=G4` és a merge-eredmény SHA ≠ a futás SHA-ja, a `gate:evidence` nem ír evidence-t (kilépés 1).

## Review-szálak (#843, 2026-12-03)

- RV1 (Codex P2, pre-merge.mjs): a G4.3 utáni E1-ellenőrzés a `simulateMerge` belépésekor rögzített időt használta → egy 5 percnél
  hosszabb `gate:full` friss evidence-e „jövőbeli”-ként bukott (a valódi futás ~100 perc). Javítás: az ellenőrzés idejét a
  futás UTÁN kérdezzük (`clock()`).
- RV2 (Codex P2, pre-pr.mjs): ha a draft PR létrejött, de a lekérdezés / `gh pr ready` hibázott, az újrapróbálás a „meglévő PR”
  ágon 0-val kilépett, a PR draft maradt. Javítás: meglévő, draft, ügynök-jelölésű PR-nál a G3.5 (fej + leírás ellenőrzése →
  `gh pr ready`) újrafut; nem-draft meglévő PR → 0 (változatlan).
- RV3 (Vercel, pre-merge.mjs): átnevezésnél a G4.5 csak az új útvonalat nézte (`previous_filename` elveszett) → védett fájl
  átnevezése megkerülte a jóváhagyást. Javítás: a régi útvonal is bekerül a vizsgált listába.
- Elfogadás: AMIKOR a G4.3 futás 30 percig tart, a friss evidence PASS; AMIKOR a meglévő PR draft és a fej / leírás rendben,
  `gh pr ready` fut; AMIKOR `.github/workflows/ci.yml` → `docs/x.yml` átnevezés van a PR-ban, a G4.5 `JOVAHAGYAS-KELL`.
