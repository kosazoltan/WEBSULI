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
5. **G2.8 / R7** — `push-szamlalo.mjs`: push ≤ 10/nap/repó/ügynök, workflow-dispatch / rerun ≤ 5/nap/repó, azonos CI-hiba
   egy PR-on 3× egymás után ⇒ HALT (zárfájl + TRAP-jelölt sor + 78-as kód); a `gate:merge` HALT-olt PR-on FAIL.
   Napló: `D:/tmp/gh-push-szamlalo/<nap>.log` (env: `GH_COST_GUARD_DIR`).
   **Tulajdonosi döntés (2026-12-02, űrlap): „10 push felett írásos engedéllyel futtathatja csak.”** A push-keret az EGÉSZ
   WEBSULI-rendszerre közös: alapértelmezett ügynök `websuli` (felülírás: `--agent` / `GH_COST_GUARD_AGENT`; más repóban az ág).
   Napi 10 push felett 76 + `PUSH-ENGEDELY-KELL` sor; a keret csak írásos tulajdonosi engedéllyel nő: `D:/tmp/gh-push-engedely/
   <YYYY-MM-DD>.txt` (env: `GH_COST_GUARD_PERMIT_DIR`), soronként `engedély: +N push, tulajdonos űrlap <időpont>` — a keret
   10 + ΣN. A fájlt KIZÁRÓLAG a fő session írja a tulajdonos űrlapos válasza után; a dispatch-keretet nem érinti.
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
- AMIKOR a mai push-szám elérte a 10-et, a `push-szamlalo.mjs check` 76-tal lép ki.
- AMIKOR a mai közös (`websuli`) push-szám elérte a 10-et és nincs engedély-fájl, a `check` 76-tal és `PUSH-ENGEDELY-KELL` sorral lép ki.
- AMIKOR a napi engedély-fájlban `engedély: +N push` sorok vannak, a push-keret 10 + ΣN; a dispatch-keret változatlan 5.
- AMIKOR ugyanaz a CI-hiba 3× egymás után rögzül egy PR-ra, a `ci-hiba` 78-cal lép ki és HALT-fájlt ír.
- AMIKOR a PR workflow-, migráció-, auth-, pénz- vagy deploy-fájlt érint és nincs `tulajdonos-jovahagyta` címke, a `gate:merge`
  G4.5 lépése FAIL `JOVAHAGYAS-KELL #N:` sorral.
- AMIKOR a merge-szimuláció ütközik, a G4.2 FAIL.
