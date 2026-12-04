# P-054 J4 — telepítés utáni füstpróba (repón belüli, hitelesítés nélküli, csak olvas)

Feladat-DB: P-054, terv: `docs/specs/2026-11-19-websuli-potlasok-terv.md` I-5. Tulajdonosi döntés (2026-12-02, űrlap): „Indítsd:
a futás előtt száraz próbát csinálsz, és az éles adathoz csak olvasásra nyúlsz, ahol lehet”.

## Probléma (mérve)
A telepítés utáni élő ellenőrzés ma a repón KÍVÜL él (`D:/repo/Hermes-agent/scripts/websuli-lanc/elo-proba.mjs`, Render API-kulccsal,
visszagörgetéssel). A repóban nincs olyan determinisztikus, kulcs nélküli füstpróba, amelyet bárki (CI, kézi deploy, a lánc)
ugyanazzal az eredménnyel futtathat; egy deploy után a „működik-e a tanulói út” kérdésre nincs repó-saját válasz.

## Termék-belépők (mind nyilvános GET, csak olvasás)
1. `GET <api>/api/health` → 200, `status: "ok"`; ha megadott a várt commit (`--sha`), `revision` = sha (várakozással).
2. `GET <api>/api/html-files` → 200, nem üres tömb, legalább egy `contentType: "lesson"` elem.
3. `GET <api>/api/lessons/by-file/<az első lecke id-je>` (`x-websuli-scoring` fejléccel) → 200, `lesson.sections` nem üres.
4. `GET <front>/` → 200, HTML-ben `<div id="root">`.

## Megoldás
- `source/scripts/smoke/postdeploy.ts`: tiszta kiértékelők (`evaluateHealth`, `evaluateList`, `evaluateLesson`, `evaluateFront`)
  és `runPostdeploySmoke({ fetch, api, front, sha, waitMs, pollMs, sleep, now })` — a fetch befecskendezhető (teszt), a revízióra
  legfeljebb `waitMs`-ig vár (alap 0: nem vár). Eredmény: `{ ok, checks: [{ name, ok, note }] }`; a megjegyzés titkot nem tartalmaz.
- `source/scripts/smoke/postdeploy-cli.mts`: CLI (`npm run smoke:postdeploy -- [--api URL] [--front URL] [--sha SHA] [--wait-min N]
  [--json out.json]`), kilépési kód 0 = OK, 1 = bukás. Alapértelmezés: `https://websuli-api-eu.onrender.com`, `https://websuli.vip`.
- Írás, belépés, kulcs NINCS — csak a fenti négy nyilvános GET.

## Szintetikus szerződéses teszt
`source/tests/postdeploy-smoke.test.ts`: hamis fetch-csel — minden zöld; régi revízió → bukás (várakozás nélkül), majd a
várakozás közben megérkező revízió → zöld; üres lista, 409-es lecke, hiányzó `root` → bukás a megfelelő névvel; hálózati hiba
→ bukás, nem kivétel.

## Nem cél
- Visszagörgetés (az a repón kívüli `elo-proba` dolga marad), Render API.
