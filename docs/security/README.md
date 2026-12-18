# Függőség-biztonság a WEBSULI-ban

Szabály: [`FUGGOSEG-BIZTONSAGI-UTMUTATO.md`](FUGGOSEG-BIZTONSAGI-UTMUTATO.md) (tulajdonosi utasítás 2026-12-03). Itt csak a
megvalósítás. Minden szkript helyben fut, CI-percet nem használ (GH-COST-GUARD).

| Mi | Parancs | Hol fut | Kilépés |
|---|---|---|---|
| trivy-kapu (javítható HIGH/CRITICAL) | `npm run security:trivy` | `gate:full` (`trivy` job → pre-push hook), `gate:pr` | 0 tiszta, 1 találat, 2 nincs trivy |
| npm audit kapu (prod, kivétellista) | `node scripts/qa/audit-gate.mjs` | `gate:full` (`audit` job) | 0 / 1 / 2 |
| felülírás-leltár | `npm run security:overrides` | `gate:full` (`overrides` job) | 0 / 1 / 2 |
| napi szkennelés | `npm run security:daily` | cron (fő session állítja be), naponta ≤ 1× | 0 tiszta / már futott ma, 1 találat, 2 környezet |
| SBOM (CycloneDX) | `npm run security:sbom -- --live` | kiadásonként (deploy után) | 0 / 2 |
| titokszkennelés | `gitleaks` | G1 pre-commit (`gate-commit.mjs`), `gate:full` `secrets` job | — |
| Dependabot | `.github/dependabot.yml` | GitHub, csak biztonsági, csoportosítva | — |

## trivy-kapu
`scripts/security/trivy-gate.mjs` = `trivy fs --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1` a repó
saját fáján; kihagyja a `.claude/` (ügynök-munkafák) és a `node_modules` mappákat — a fő checkout gyökerén e nélkül a 80+
munkafa lockja is beleszámít (mérve 2026-12-03: 3492 HIGH / 158 CRITICAL a valós 18 / 2 helyett).
A napi vizsgálat és a kiadási kapu is üres `--ignorefile=` beállítást használ. A javítható találatokat nem lehet kivétellistával elrejteni.
A kapu elutasítja a sima `.trivyignore` fájlt. A javított verzió nélküli tételeket a `--ignore-unfixed` szűri ki.
Ezek dokumentálásához a `.trivyignore.yaml` minden tételénél kötelező az indoklás és az érvényes lejárat.

## npm audit kivétellista
`scripts/qa/audit-exceptions.json`: csak NEVESÍTETT csomag + minden advisory-azonosító, lejárattal. Az útmutató 0.4 pontja
szerint a listán csak javított verzió nélküli tétel maradhat; a javítható tételek a FUGGOSEG-AUDIT szeletekben (#847, zod 4
#797) tűnnek el.

## Napi szkennelés
`scripts/security/daily-scan.mjs`: `origin/main` saját indexszel kiexportálva (munkafa / `node_modules` nélkül) →
trivy + osv-scanner (minden ökoszisztéma) + npm audit (teljes fa és `--omit=dev`) + gitleaks (történet). Kimenet:
`D:/tmp/fuggoseg-biztonsag/<dátum>/napi/` (`summary.json` + a nyers jelentések; `WEBSULI_SECURITY_OUT` felülírja). Ha ma
már futott, nem ismétel (`--force`). Javasolt cron (fő session, script-only, napi 1×, pl. 06:30):
`cd D:/repo/WEBSULI && node scripts/security/daily-scan.mjs` — 1-es kilépésnél a `summary.json` `reasons` mezője a riasztás.

## SBOM
`scripts/security/sbom.mjs --live` a `https://websuli.vip/api/health` `revision` commitjára, `--ref <sha>` tetszőlegesre:
`npm sbom --package-lock-only --omit=dev --sbom-format cyclonedx` (a szerver által telepített produkciós fa) →
`D:/tmp/sbom/websuli-<sha12>.cdx.json` + `index.tsv`. Döntés (olcsó, CI nélkül): a deploy-ütemező „ÉLES <sha>” jelzése után a
fő session futtatja; a repóba nem kerül artefaktum (a lockból bármikor reprodukálható).

## Felülírás-leltár
[`dependency-overrides.md`](dependency-overrides.md) + `scripts/security/overrides-audit.mjs`.

## Dependabot
`.github/dependabot.yml` (tulajdonosi döntés 2026-12-03): CSAK biztonsági frissítés, npm (`/source`) és GitHub Actions,
ökoszisztémánként egy csoportos PR, heti ütem; a verziófrissítések kikapcsolva (`open-pull-requests-limit: 0`), a többi
frissítést helyben az ügynökök végzik. A biztonsági PR-t a GitHub az advisory megjelenésekor nyitja (nem a heti ütemre).
A Dependabot-PR-ok olcsó CI-t indítanak (~4 perc/PR).
