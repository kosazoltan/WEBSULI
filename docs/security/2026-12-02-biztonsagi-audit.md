# WebSuli biztonsági audit – 2026. december 2.

## Eredeti felmérés

A felmérés 14 területen vizsgálta a kiszolgálót, a böngészős alkalmazást, a valós idejű játékokat, a függőségeket, a kiadási folyamatot és a verziótörténetet. Az éles szolgáltatást csak passzívan ellenőrizték. Az aktív próbák helyi környezetben futottak.

A kilenc leletből egy kritikus, három magas, három közepes és kettő alacsony súlyosságú volt. A besorolások a december 2-i állapotot tükrözik. A részletes bizonyítékokat a zárt archívum őrzi.

## Történeti kiegészítés – 2026. december 17.

Az összevetés alapja a `17f28a3fd` éles kiadás. A hivatkozott javításokat a forráskód és a beolvasztási előzmények alapján ellenőriztük. A függőségeket újramértük. Az eredeti aktív próbákat nem ismételtük meg.

| Lelet | Eredeti súlyosság | Védelmi cél | Főági állapot és hátralévő feladat |
|---|---|---|---|
| SEC-01 | Kritikus | Korábban nyilvánosságra került hitelesítő adatok érvénytelenítése | **Nyitott.** A visszavonás és a szükséges cserék végrehajtását az üzemeltetőnek kell igazolnia. |
| SEC-02 | Magas | Nagy kérések feldolgozásának korlátozása | A #778 a nagyobb méretkeretet ellenőrzött adminisztrátori jogosultsághoz kötötte. |
| SEC-03 | Magas | A fizetős értékelési keret védelme | A #790 napi korlátot vezetett be klienscímenként. |
| SEC-04 | Magas | A függőségek ismert biztonsági hibáinak javítása | **Részben rendezett.** A #885 és #903 csomagfrissítéseket hozott. A december 17-i függőségmérés eredménye alább olvasható. |
| SEC-05 | Közepes | A böngészős alkalmazás védelmi fejlécei | A #773 kiegészítette a fejléceket. |
| SEC-06 | Közepes | A feliratkozók adatainak és a hozzájárulásnak a védelme | A #781 egységesítette a válaszokat. A megerősítő levél bevezetése külön nyitott feladat (SEC-06b). |
| SEC-07 | Alacsony | Egységes bejelentkezési ellenőrzés | A #780 egységesítette a jelszó-ellenőrzés számítási munkáját. |
| SEC-08 | Alacsony | Belső hibaadatok védelme | A #774 bővítette a kiszolgálóhiba esetén visszaadott üzenetek szűrését. |
| SEC-09 | Közepes | Régi tananyagok elkülönítése | A #775 a régi megnyitási útvonalat is elkülönített webes eredetre irányította. |

### Függőségek – SEC-04b

- **SEC-04b-1 és SEC-04b-2.** A #793 frissítette a WebSocket-függőség verziókorlátját, a #794 a levélküldő csomagot. A főágban a Nodemailer verziója 10.6.2.
- **SEC-04b-3.** A #813 lecserélte a PDF-megjelenítőt. A főágban a PDF.js verziója 6.5.438.
- **SEC-04b-4.** A Zod 4.6.7 a #903 részeként bekerült a főágba. Az Archiver verziója 8.0.0.
- **SEC-04b-5.** A Nano ID 2.1.11 a rögzített függőségfában már csak fejlesztői függőségként szerepel. A fejlesztői eszközök ellenőrzése továbbra is szükséges.

A #797 kiadása után az éles változat zárolási fájljából 501 összetevős CycloneDX-leltár készült. A termelési függőségek npm-vizsgálata nulla magas vagy kritikus találatot és nulla név szerinti kivételt jelzett. A Trivy a vizsgált függőségekben nem talált javítható magas vagy kritikus tételt. A hat verziófelülírás felülvizsgálata továbbra is szükséges. A vizsgálat nem terjedt ki az összes lehetséges üzemeltetési kockázatra.

## Lezárási feltételek

1. **SEC-01 elsőbbséget élvez.** Az üzemeltető zárt nyilvántartásban igazolja az érintett hitelesítő adatok visszavonását és szükség szerinti cseréjét. A történet esetleges tisztításáról ezután lehet külön dönteni.
2. **SEC-04 és SEC-06b nyitva marad.** A lezáráshoz a fejlesztői függőségek és a hat verziófelülírás tételes felülvizsgálata, illetve a megerősített feliratkozás ellenőrzött működése szükséges.
3. A főági javítások éles hatását kiadási bizonyítékkal és célzott visszaméréssel kell igazolni. A nyilvános összefoglalóba csak a dátum, a leletazonosító és az eredmény kerüljön.
