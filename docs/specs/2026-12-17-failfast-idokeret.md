# Gyors leállás és időkeret együtt

A 2026-12-09-gate-full-failfast és a 2026-12-07-idokeret-lograsor közös kiegészítése. A ci-local.mjs ütemezőjében csak a kifejezett siker adhat PASS állapotot. Ha a futás elakad, akkor az ENV-HANG (70) eredmény az engedékeny lépésen is blokkol, függője SKIP lesz. Gyors leálláskor a még nem indított független feladat NOT RUN, teljes módban elindulhat. Valódi teszthiba elsőbbséget kap a 70-es kóddal szemben. Egyébként a 70, 2, 75 sorrend érvényes. A hiányos eredmény nem használható fel sikeres bizonyítékként.

Az E2E és repózár várakozása különül el a tényleges futás idejétől. A #797 biztonsági feladatok és a #888 dokumentációs út maradnak. A párhuzamos E2E-helyek és a kapuk tényleges futtatása kívül esnek ezen a változáson.
