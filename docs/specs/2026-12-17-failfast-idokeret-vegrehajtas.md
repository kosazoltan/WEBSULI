# Gyors leállás és időkeret integrációja

1. A scripts/qa/gate-e2e.test.mjs mindkét tesztcsoportját és a TUDAS.md mindkét megjegyzését őrizd meg. A scripts/qa/ci-local.test.mjs új közös próbája előtt ellenőrizd a korábbi tesztek elvárásait.
2. Futtasd a node --test --test-name-pattern=IDOKERET-KOZOS scripts/qa/ci-local.test.mjs parancsot. A régi ütemező a 70-es időtúllépést sikernek venné, ezért a próba hibát jelez.
3. Vedd át a fa54526a9 hang-guard, repo-lock, gate-e2e és ci-local módosításait és tesztjeit a scripts/qa alatt. Az ütemezőt és a kilépési kódokat egyesítsd, a gate-evidence és verify-evidence eredményvédelmét tartsd meg.
4. Ismételd meg a második pont próbáját, majd a gyors, elkülönített egységteszteket és a git diff --cached --check ellenőrzést. Elvárt eredmény nulla hiba. A valódi folyamatfák, zárak és a teljes kapu újramérése külön futás.
