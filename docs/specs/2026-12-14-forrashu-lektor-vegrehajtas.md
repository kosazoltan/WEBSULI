# Lektorálás és kiadás végrehajtása

Kapcsolódó terv a `docs/specs/2026-12-14-forrashu-lektor.md` fájlban.

1. A source/scripts/measure könyvtárban a read-only-db pillanatképén ellenőrizd a nyilvános anyagokat. A releaseGate, finalPracticeReport, eligibleSections, servableClips, releaseTtsCheck a mérvadó. A teszt ellenőrizze a hiány és a hibás adat kezelését, az ismétlődő hangok egyszeri számolását.
2. A docs/lesson-improvement.md 3–4. pontja szerint előbb csak olvasó próbát végezz. A source/scripts/content-review/proofread.mts mintájára a lektorálás jelöltjét a forrás, a lecke és az anyag lenyomatához kösd. A konkrét szövegeket, adatokat és mentéseket csak privát, verziókezelésből kizárt helyen kezeld. A jelöltön ellenőrizd a sémát, a kiadási és javítási kaput, az eredeti kvízexportot és a nézeteket.
3. Csak az összes feltétel teljesülésekor alkalmazd a javítást a meglévő követett munkafolyamatban. Ellenőrizd a mentést, a teljes visszaolvasást, az új verziót és az éles URL-t. Hibánál állítsd meg a sorozatot és az ismert utóállapot egyezése esetén használd a mentés visszaállítását. Ismételd meg a leltárt.
4. A kód kiadása a G1–G4 kapuk, az élesítés előtti őr, majd a telepítés és a friss alkalmazás ellenőrzése után kész. Kapuhibánál a hibát kell javítani, a kapu kritériumai megmaradnak.

5. A source/package.json és lock frissítése után a source/server/routes.ts két ZIP-útvonalán az új ZipArchive osztályt használd. A source/server/studio/experience-builder.ts Zod 4 objektumain a shape mezőből olvass. A javítólista hibáját a bemenet hibaútvonalán ellenőrizd. A megváltozott validációs hibaüzenetek mellett az eredeti lecke lenyomata változatlan maradjon. A source/tests alatt ZIP-visszaolvasással és a Stúdió regressziós csomagjával tesztelj. npm.cmd --prefix source audit --omit=dev és npm.cmd run gate:stage, elvárt 0.
