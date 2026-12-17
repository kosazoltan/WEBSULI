# FUGGOSEG-MEGELOZES — függőség-biztonsági megelőző kapuk (útmutató 5. pont)

Feladat: FUGGOSEG-MEGELOZES (szülő: FUGGOSEG-AUDIT-FRISSITES). Forrás: tulajdonosi utasítás 2026-12-03 („ellenőrizd le, hogy
nincs-e támadható függőségünk … járj el a dokumentum szabályai szerint”), szabály: `docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md`.
Előfeltétel: #847 (P1, a javítható HIGH/CRITICAL tételek eltüntetése) — erre az ágra épül, mert a trivy-kapu a main
mostani lockján (18 HIGH + 2 CRITICAL) bukna.

## Cél
1. Gépi kapu push / PR előtt: `trivy fs --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1` a repó saját fáján
   (`.claude/` munkafák és `node_modules` nélkül) — `gate:full` `trivy` job (pre-push hook) + `gate:pr` lépés. Hiányzó trivy:
   környezeti hiba (exit 2), nem csendes PASS.
2. Felülírás-leltár: `docs/security/dependency-overrides.md` (ok, CVE, megszüntetési feltétel) + `scripts/security/overrides-audit.mjs`
   (`gate:full` `overrides` job): FAIL, ha a rögzítés hiányzik a leltárból, árva, a lockban egy szülő alsó határa alá vagy régebbi
   főverzióra húz; WARN a pontos pinre és a felfelé rögzítésre.
3. Napi helyi szkennelés: `scripts/security/daily-scan.mjs` (trivy + osv-scanner + npm audit + gitleaks, naponta ≤ 1×, kimenet
   `D:/tmp/fuggoseg-biztonsag/<dátum>/napi/`). A cront a fő session állítja be.
4. SBOM kiadásonként: `scripts/security/sbom.mjs` (CycloneDX, `npm sbom --package-lock-only --omit=dev`, `--live` = az éles
   revízió) → `D:/tmp/sbom/`. Repó-artefaktum nincs (a lockból reprodukálható), CI nincs.
5. Dependabot csoportosítva (`.github/dependabot.yml`, havonta, ökoszisztémánként 1 csoportos PR, biztonsági csoport külön,
   főverzió kizárva) — CI-t indító konfiguráció: tulajdonosi jóváhagyás kell (GH-COST-GUARD R8).
6. gitleaks a pre-commitban már fut (G1.4, `gate-commit.mjs`); `.gitleaksignore` csak ellenőrzött hamis találatokkal.
7. Az útmutató a repóban: `docs/security/FUGGOSEG-BIZTONSAGI-UTMUTATO.md` + `docs/security/README.md`. Az AGENTS.md 12 461 B
   (> 12 288 B keret) — hivatkozás nem fér bele, csak a docs.

## Nem cél
- Függőség-verzió emelése (P1 #847, P3 zod 4 #797, P4 vite 8); a `tar` override törlése kivétel: árva rögzítés (a #813 óta
  nincs `tar` a lockban), a lock nem változik.
- A SEC-01 történeti titkainak (Hostinger API-token, SSH-kulcs) elnyomása: a rotálás nincs igazolva, a napi szkennelés jelzi.

## Elfogadás (EARS)
- HA a lockban javítható HIGH/CRITICAL van, AKKOR `node scripts/security/trivy-gate.mjs` 1-gyel lép ki, és a `gate:full` / `gate:pr` bukik.
- HA a trivy nem futtatható, AKKOR a kapu 2-vel lép ki (környezeti hiba).
- HA egy override nincs a leltárban / árva / a szülő alsó határa alá húz / főverziót fog vissza, AKKOR `overrides-audit` 1.
- A napi szkennelés ugyanazon a napon másodszor nem fut (`--force` nélkül), és `summary.json`-t ír.
- Az SBOM CycloneDX, legalább 1 komponenssel, a megadott commitra.

## Mérés (2026-12-03)
- main b415ba47, `trivy fs --skip-dirs .claude`: 18 HIGH + 2 CRITICAL (a `.claude` nélkül 3492 / 158 — hamis kép).
- osv-scanner: 85 sebezhetőség 33 csomagban, 1 ökoszisztéma (npm); más lockfile (Python, Go, Docker) nincs a repóban.
- npm audit: teljes fa 48 (17 high, 2 critical), `--omit=dev` 24 (12 high, 2 critical).
- gitleaks (történet): 23 — 11 ellenőrzött hamis (tárolókulcs-nevek, tesztfixture-ök), 12 SEC-01 (2025-12/2026-01).

## A felülvizsgálat elfogadási feltételei (2026-12-17)

- Az ellenőrző olvassa a teljes YAML-dokumentumot. A hibás szerkezet, a hiányzó azonosító, az üres indok és a hiányzó, érvénytelen vagy lejárt dátum a mezők sorrendjétől függetlenül állítsa meg a kiadást.
- Az SBOM és a napi vizsgálat saját, új ideiglenes könyvtárral és külön Git-indexszel dolgozzon. Hibánál is csak a saját példányát távolítsa el.
- A napi eredmény ismételt lekérése őrizze meg a hibát. A félbemaradt vizsgálat vagy hiányos jelentés környezeti hiba. A kényszerített ismétlés kezdetétől a korábbi siker nem igazolja az új futást.
