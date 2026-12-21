# Kódolt törtábra – végrehajtás

A [terv](../../docs/specs/2026-12-21-kodolt-tortabra.md) megvalósítása a meglévő, késleltetve betöltött lejátszóban történik.

1. Az eredeti felvétel jóváhagyott rendezését a lejátszó code könyvtárában tárold. A színpad időfüggvényét és a használhatósági feltételeket futtasd önálló TypeScript teszttel. Őrizd meg a kétharmados határt a vágás alatt és a végén.
2. A CodeClipPlayer hangórája vezesse a rajzolást és a rövid feliratot. A friss képarány, a szünet és a léptetés se hagyhasson hátra régi képet. A régi megjelenítéshez a meglévő WebGL-lejátszó maradjon elérhető.
3. Ellenőrizd a rajzolást Playwright alatt a WebSuli saját próbaoldalán. Próbáld ki az eredeti felvétellel is. A felirat nem takarhatja a rajzot. Ellenőrizd a különböző korosztályokat, valamint a régi jelenethez visszatérést.
4. A source könyvtárban futtasd a node --import tsx --test tests/clip-fraction-stage.test.ts tests/code-clip-player.test.ts parancsot és a lejátszó célzott böngészős próbáit. A kiadás az összes helyi és távoli ellenőrzés után következhet. A nyilvános mintát olvasással ellenőrizd, gyártás nélkül.
