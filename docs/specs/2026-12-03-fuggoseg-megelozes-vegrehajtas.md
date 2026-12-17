# FUGGOSEG-MEGELOZES — végrehajtási jegyzet

Terv: docs/specs/2026-12-03-fuggoseg-megelozes.md

## Lépések
1. docs: terv + ez + `docs/security/` (útmutató-másolat, README, felülírás-leltár).
2. RED: `scripts/security/security.test.mjs` (a szkriptek még nincsenek) + `scripts/qa/ci-local.test.mjs` job-lista
   (`overrides`, `trivy` új jobok).
3. Kód: `scripts/security/{lib,trivy-gate,overrides-audit,daily-scan,sbom}.mjs`; bekötés: `ci-local.mjs` (2 job),
   `pre-pr-gate.mjs` (trivy lépés a drága lépések előtt), `pre-push-gate.mjs` (a `scripts/security` tesztjei),
   gyökér `package.json` `security:*`; `audit-gate.mjs` `--package-lock-only` (mért: elavult `node_modules` 3 fantom tételt
   adott); `.gitleaksignore` (11 ellenőrzött hamis);
   `.github/dependabot.yml`.

## Eltérés a tervtől
- Az ág a #847-re épül (P1): a trivy-kapu a main lockján (20 találat) bukna.
- Az árva `tar` override törlése a P1-be került (a G1.7 kapu lock-változás nélkül nem enged `package.json`-változást).

## Újramérés (2026-12-17)

A 806-os főágnál a WebSuli már Zod 4.6.7-et és Archiver 8.0.0-t használ. Az egyedi munkafában régi Archiver maradt, emiatt a ZIP-export ellenőrzése elbukott. A saját zárolási fájlból végzett tiszta telepítés után mind az 560 tesztfájl és a 40 külön ellenőrző fájl sikerült. A forráshűségi teszt egyszeri hibája külön 20 próbán és a teljes 6237 tesztes kapuban sem ismétlődött. Az első napló nem őrizte meg az állítás részleteit.

A mezősorrendtől függő kivételvizsgálat hibáját a célzott teszt igazolta. A YAML-olvasó a fejlesztői függőségek közé került. Az új exportot a 3dbd9802f főágon is futtattuk. A leltár 501 összetevőt tartalmazott, az ideiglenes munkapéldány eltűnt. A 44 célzott teszt sikerült. A Trivy nem jelzett javítható magas vagy kritikus tételt. A hat verziófelülírás hat figyelmeztetését a leltárral kell együtt kezelni.
