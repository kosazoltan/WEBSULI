# Tanulási készültség – javítások 2026-12-14

A tulajdonos által kért P0 → P1 → P2 sorrendben, helyi ágon dolgozunk. Cél a megnyitható katalógus, a mobilos tanulás és az ellenőrizhető szülői visszajelzés, majd a minőségi hiányok és a gyártási hibák megszüntetése. Kiindulás 0d9d510e0. Nem cél más ágak felülírása, tesztgyengítés, éles adatok törlése, automatikus kiküldés vagy jóváhagyás nélküli költés.

## Elfogadás
1. P0. Ha egy lecke fájljához nincs publikált változat, akkor a nyilvános katalógus, kereső és újdonságlista hagyja ki. Ha van újabb piszkozat, a legnagyobb publikált verzió nyíljon meg. A HTML, PDF és admin mentés maradjon meg. Régi hivatkozásnál a 404 ne sugalljon hálózati hibát. Érintett a storage, routes, lesson-routes, LessonView és a kapcsolódó DB- és böngészőteszt.
2. P0. Vendégként a kvíz után legyen olvasható összegzés, hibák és továbblépés. Kétértelmű pótlás ne legyen hamis hiba. A mobilos kiértékelés és navigáció elérhető maradjon. A meglévő mobilágak saját terve és végrehajtási utasítása mérvadó.
3. P0. Ismételt beküldéskor a címzett csak egy végleges eredményt kapjon. Az ütemezett részleges állapotot a véglegesítés állítsa le. Izolált PostgreSQL és helyi levélteszt kell. Valós címzettet csak külön felhatalmazás után használunk.
4. P1. Az összes kiadott leckéhez legyen ismételhető, személyes adatot nem közlő javítási lista, a kiadási minták és a két bank értékelése külön történjen. A változtatás csak ellenőrzött forrással, mentéssel, újraméréssel és szükség esetén visszaállítással történhet. A Stúdió válaszkulcs-helyreállítása őrizze meg a pontozási szerződést. A magas kockázatú csomagokat kompatibilitási és auditpróba ellenőrizze.
5. P2. Ha egy évfolyam nem éri el a húsz leckét vagy hiányzik egy célzott tárgy, legyen külön pótlandó tétel. A szószedet, a kisfilm és a hang nyelve külön mérendő. Új tartalomhoz hiteles tanmenet és engedélyezett keret kell. A feladatok és ágak egyeztetésekor a helyi, még nem feltöltött munka nem veszhet el.

## Korlátok
A kiadás és a meglévő ágak törlése nem része a helyi ellenőrzésnek. A régi, visszavont változat újrapublikálása tilos. A helyi ellenőrzés nem igazol valós postafiókba kézbesítést. Az ágankénti visszaállítás alapja az előző ellenőrzött commit.

## Integrációs ellenőrzés

Az összerendezett kiadási ág a 48e4a6b20 helyi állapotból indul. Az első kódcommit előtt a tervhivatkozások a végrehajtási utasításokba is bekerülnek. A független ellenőrzés és a kézi vizsgálat alapján a döntési fa mélységi hibája csak a következő elágazásra vonatkozzon. Más felesleges kulcs maradjon mezőhiba. A leltár holtversenyben is a megnyitó végponttal egyező változatot mérje. A gépi leltár kimenete legyen érvényes JSON.
