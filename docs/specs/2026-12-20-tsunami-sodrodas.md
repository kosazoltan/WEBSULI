# Tsunami – a sodródó figura láthatósága

390×844-es álló nézetben a hosszú kérdés megjelenésekor a játékos még középen van. Jobbra sodródva a figura jobb széle eléri a tárcsát. A válaszok és a tárcsa közötti hely kisebb lehet a teljes testnél. Ilyenkor a kamera a kérdés túloldalára indul, a figura közben eltűnik. A #916 teljes kapujában és húsz ismétlés egyikében láttuk, hosszabb mintavétellel 12/12 menetben.

A kérdés elhelyezésénél álló nézetben is vizsgáljuk meg a vezérlők felé sodródást. A normál elrendezés maradjon meg, ahol elfér. Ha szükséges, a meglévő kompakt változat adjon helyet a játékosnak. A pontozás, kézválasztás, kérdésidő és a 600 ms-os beállási követelmény változatlan.

## További mobilos hibák a teljes futásból

360×640-es nézetben az induló test és a kérdés már eleve metszheti egymást. A kezelőszervekre lógó válaszgombot ekkor is zárjuk ki a választható elrendezésekből.

A Brainrot teszt a [D5 módosítás](2026-11-17-brainrot-valaszido.md) és az [általános válaszidő](2026-12-15-jatek-valaszido.md) mellett nem feltételezheti, hogy a menetóra nyitott kérdésnél végig jár. A 120 másodperces eredményvárás mindkét próbán lejárt, miközben a játékos új kérdéseket hagyott válasz nélkül. A menetet valódi érintésekkel fejezzük be, az összes korábbi elvárás és a határidő megtartásával.

A következő teljes körben az érintéses mérés a játékoldalon 16 és 9 renderből időarányosan 8 többletet jelzett, a tárcsán nullát. Ismétléskor a különbség −2 volt. A kijelző 100 ms-os mintavételét tartsuk meg, változatlan adatnál ne küldjünk React állapotfrissítést. Az érintésmérő 6-os határa és kódja változatlan.

A következő mobilos regresszióban az aszteroida-kérdés négy gombja már a DOM-ban volt, de a helyes kristály még rejtve maradt az első képkockáig. A teszt üres választ hasonlított a „camp” magyarázatához. Külön követelmény, hogy a helyes felirat látható és nem üres legyen az ellenőrzés előtt.
