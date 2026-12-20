# Végrehajtás

A [terv](../../docs/specs/2026-12-20-tsunami-sodrodas.md) alapján a source/tests/tsunami-play.spec.ts fájlban a 390×844-es álló nézetben hosszú kérdésnél a kezdeti ellenőrzés után is mérjük a teljes kirajzolt figurát. Igazoljuk a hibát. A source/client/src/pages/TsunamiEscapeEnglish.tsx elhelyezési döntésében vegyük figyelembe az oldalsó kezelőszerveket is. A célzott ismétlések, a teljes helyi kapu, az automatikus PR-ellenőrzés és az összevonás előtti ellenőrzés hibamentesen fusson le. Kiadás után ellenőrizzük a ténylegesen kiszolgált verziót.

A második körben a 360×640-es nézetben külön ellenőrizzük a gombok helyét. A source/tests/brainrot-play.spec.ts érintéses tesztjében a magyarázat bezárása után az aktív ketrecre vagy válaszgombra koppintsunk, amíg az eredmény meg nem jelenik. Az ismétlések után ellenőrizzük a teljes tesztsort.

A HUD legutóbb beküldött adatait a menet elején is állítsuk be. Csak eltéréskor frissítsük a kijelzőt, majd ismételjük meg a joystick-response.spec.ts Tsunami-próbáját, és mérjük vissza a teljes játékcsomagot.

A source/tests/remaining-learning.spec.ts kérdésnyitásánál ellenőrizzük a helyes címke láthatóságát és a kirajzolt szöveg meglétét. A korábbi magyarázat-összehasonlítást, billentyűzetes bejárást és határidőket tartsuk meg. Ismételjük meg a próbát és a teljes kaput.
