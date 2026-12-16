# A válaszidő bevezetése

A terv a `docs/specs/2026-12-15-jatek-valaszido.md` fájlban olvasható. A játék órája szüneteltethető. A szerver által mért kuponlejárat és az online ellenfél közös határideje továbbra is érvényes.

1. A jelenlegi határidőket és idő előtti lezárásokat játékonként felmérjük. A változás előtt és után azonos feltételekkel ellenőrizzük a ténylegesen nyitott kérdést.
2. A közös időminimum a shared/game-answer-time.ts fájlban szerepel. A kliens és a párbajszerver is ebből számol. A korábbi olvasásiidő-becslés és a hosszabb tempók megmaradnak. Az egyedi időzítők és a játékvég ugyanazt a nyitott állapotot tiszteljék.
3. Ellenőrizzük a 14 999 ms-os határt, az azonnali választ, az ismétlést, a szünetet és a hosszabb kereteket. A változás élesítése előtt egységteszt, böngészős mérés, teljes helyi kapu és PR szükséges. A visszaállási pont az előző éles main.
4. A 906-os PR észrevételei alapján a végleges időkeret ellenőrzése a kérdés kiválasztása és nyilvántartásba vétele közé kerül. Teszteljük a hosszú kérdést, az előjelzést, az időbónuszt, a rúnazárat és az utolsó pajzs elvesztését mindkét főellenfélnél. A teljes ellenőrzést a javított ágon megismételjük.
