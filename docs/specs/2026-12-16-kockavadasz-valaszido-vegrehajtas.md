# A Kockavadász válaszidejének ellenőrzése és kiadása

A terv a `docs/specs/2026-12-16-kockavadasz-valaszido.md` fájlban található.

1. A mag tesztjében késleltesd az élesített gombok megjelenését 1250 ms-ig. A kérdésórának ekkor a 400 ms-os élesítési ponton kell állnia.
2. A BlockCraftQuiz a megjelenített kérdés azonosítóját adja vissza a RuneMine számára. A játék órája közben tovább működik. A kuponos indításkor számolj egy további másodperc tartalékkal.
3. A meglévő böngészős lejárati próbában az aktív gomboktól a kérdés zárásáig mérj. A mérés legalább 15 000 ms legyen. Próbáld ki az azonnali választ és a következő kérdést is.
4. A teljes helyi és távoli ellenőrzés után ellenőrizd az aktív játékok számát, a kiadott verziót, majd ismételd meg a mérést érintőképernyős nézetben. Eltérés esetén az előző ellenőrzött main a visszaállási pont.
