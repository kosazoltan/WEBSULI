# GH-COST-GUARD v2 — G3 / G4 / R7 eszközök

Terv: `docs/specs/2026-12-02-gh-cost-guard-g3g4.md`. Teszt: `node --test scripts/ops/gh-cost-guard.test.mjs`.

| Eszköz | Mit csinál | Kilépési kód |
|---|---|---|
| `npm run gate:pr -- --body-file <f>` | G3.6 (≤6 nyitott ügynök-PR — tulajdonos 2026-12-06; `GH_COST_GUARD_MAX_OPEN_PRS`, a drága lépések ELŐTT) + G3.1 (E1 == HEAD) + zöldnél a „## Helyi kapu eredmény” szakasz és az ügynök-lábléc a `<f>`-be | 1 = BLOCK (`PR-NYITAS-VAR` sorral, ha G3.6) |
| `npm run gate:merge -- <PR>` | R7 HALT, G4.5 jóváhagyás-címke (`JOVAHAGYAS-KELL #N: <ok>`), G4.1–G4.3 merge-szimuláció + teljes kapu a merge-eredményen | 1 = BLOCK |
| `pre-pr.mjs --open --head <ág> --title <t> --body-file <f> [--wait]` | draft PR + `agent` címke → ellenőrzés → `gh pr ready` | 75 = PR-NYITAS-VAR (a sor újrapróbálja), 21 = nincs érvényes E1 (szigorú) |
| `pre-pr.mjs --check` | G3.6 + G3.1 csak olvasva | 0 / 1 |
| `pre-merge.mjs --pr <N> [--dry-run]` | a `gate:merge` GH-COST-GUARD lépései önállóan (száraz: a nehéz futás nélkül) | 0 / 1 |
| `push-szamlalo.mjs check\|record [--kind push\|dispatch] [--agent A]` | push ≤30/nap (tulajdonos 2026-12-04, #328; korábban 20, 12-03 előtt 10) a KÖZÖS `websuli` ügynökre (tulajdonos 12-02), felette csak írásos engedéllyel: `D:/tmp/gh-push-engedely/<nap>.txt` `engedély: +N push, tulajdonos űrlap <idő>` (csak a fő session írja) → keret 30+ΣN; dispatch/rerun ≤5/nap/repó; napló `D:/tmp/gh-push-szamlalo/<nap>.log` | 76 push (`PUSH-ENGEDELY-KELL`), 77 dispatch-keret tele |
| `push-szamlalo.mjs ci-hiba record\|ok\|status --pr <N> [--sig S]` | azonos CI-hiba 3× egymás után ⇒ HALT + `TRAP-jelolt.md` sor | 78 = CI-HALT |

Mód: SZIGORÚ, ha a `package.json`-ban van `gate:evidence` szkript; addig ÁTMENET (G3.1 / G4.3 WARN). Felülírás:
`GH_COST_GUARD_MODE=strict|transition`. G4-nél a `gate:evidence` env-je: `GH_COST_GUARD_GATE=G4`,
`GH_COST_GUARD_MERGE_RESULT_SHA=<sha>`, `GH_COST_GUARD_PR_HEAD_SHA=<PR-fej>`; a `gate:evidence` (`g4Fields`) ebből írja az E1
`gate: "G4"`, `merge_result_sha` és `head_sha` mezőjét (eltérésnél BLOCK). A G4.3 a merge-eredményre detach-olt, tiszta
munkafán fut (`gate:full -- --no-fix --no-status`). A G3.4 szakasz érvényes E1-nél = `.gate/pr-section.md` (`prSection`,
`- result:` sorral — ezt olvassa a CI `verify-evidence.mjs`-e).

Lánc-bekötés (fő session, Hermes-agent `scripts/websuli-lanc/`): `gh pr create` → `pre-pr.mjs --open --wait`; minden
`git push` előtt `push-szamlalo.mjs check` és utána `record`; `gh run rerun` / `gh workflow run` előtt `--kind dispatch`;
`merge-one` CI-bukásnál `ci-hiba record --sig "<bukó checkek>"`, merge után `ci-hiba ok`; a G4.5-öt a `gate:merge` már adja.
