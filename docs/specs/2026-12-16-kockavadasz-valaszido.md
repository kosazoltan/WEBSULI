# Kockavadász – a megjelenítés idejét ne a játékos fizesse

A tulajdonos minden játékban legalább 15 másodpercet kért. Az éles bc719fbf változaton négy érintéses mérésből kettőnél a rúnagombok aktív jelzése 14 972 és 14 983 ms volt. A képkocka és a HUD késése a 400 ms-os élesítés után fogyasztotta a válaszidőt.

- E1. Amikor a zár élesedik, a kérdésórán az élesítés utáni idő csak az aktív gombok megjelenését követő első képkockától teljen. A 15 600 ms-os ablakból így legalább 15 200 ms marad. A hosszabb ablak megmarad.
- E2. Ha a játék szünetel, a kérdésóra továbbra sem halad. Ha a játékos válaszol vagy kilép, a zár ne tartsa fel a visszajelzést. Új zárnál a korábbi jelzés nem érvényes.
- E3. Kuponnál az indíthatóság egy további másodperc megjelenítési tartalékkal számol. A kupon faliórája változatlan. Az el nem indítható kérdés kimarad.
- E4. A szimulátor, más játékok, a pontozás és a beszéd maradjanak változatlanok.

A végrehajtás első lépése egy későn megjelenő gomb egységtesztje. Utána a zár és a képernyő közötti visszajelzés bekötése, majd a nyitva töltött idő ellenőrzése a meglévő böngészős lejárati próbában. Visszaállítás az előző ellenőrzött mainre.
