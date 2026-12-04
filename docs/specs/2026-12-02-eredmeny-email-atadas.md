# EMAIL-FELBESZAKADT-DEPLOY — a várakozó „félbehagyva” levél átadása deploykor (DB-s átadás)

> Dátum: 2026-12-02 · Tulajdonosi döntés (űrlap, 2026-12-02), szó szerint: „A) Átadás: leálláskor a levél az adatbázisba kerül,
> az új szerver veszi át, és ha a tanuló közben befejezi a kvízt, nem küldi ki”. · Felülírja: `docs/specs/2026-11-25-eredmeny-email-b6.md`
> 1. döntését (R14: leállításkor a várakozó pillanatkép azonnal kimegy) és 5. pontját (példányon belüli kizárás) a „félbehagyva” levélre.
> Előzmény: `docs/specs/2026-11-29-eredmeny-email-felbeszakadt.md` (tanulói szintű elnyomás, csak memóriában).

## Probléma (mért, Render-napló 2026-12-01, `D:/tmp/nagybetu/log1.txt`, `log2.txt`)
A Render zero-downtime deploynál az új példány már fogadja a forgalmat, mielőtt a régi SIGTERM-et kap. A régi példány B6-ürítése a
várakozó pillanatképet AZONNAL elküldi, a tanulónkénti elnyomás (#700) viszont csak a példány memóriájában él — a tanuló új példányon
befejezett köre a régi példány várakozóját nem látja.
- **6beb5fda:** 36%-os pillanatkép 17:31:05 (régi példány) → új példány élő 17:37:09 → a tanuló 80%-os véglegese 17:37:57 az ÚJ
  példányon → régi példány SIGTERM 17:39:07 → hamis „félbehagyva” levél.
- **c7f6626f:** pillanatkép 18:16:05 (régi) → új példány élő 18:24:44 → régi SIGTERM 18:26:44 → hamis 0%-os levél azonnal; a tanuló
  72%-os véglegese 18:31:28 (új példány), vagyis a 15 perces késleltetés (18:31:05) körül a levél egyébként sem ment volna ki hamisan,
  ha a régi példány nem üríti.

## Döntések
1. **Átadás leálláskor:** a még nem esedékes (időzítőn váró) pillanatkép leálláskor NEM megy ki, hanem tartós sorba kerül
   (`lesson_result_partial_handoff`, `status = 'pending'`, esedékesség = az eredeti `due_at`). Az ürítés közben érkező pillanatkép is
   ide kerül. Ha az írás nem sikerül, a régi viselkedés a tartalék: azonnali küldés (a valódi félbehagyás levele nem veszhet el).
2. **Átvétel:** minden példány induláskor és percenként felveszi a nem a saját memóriájában lévő `pending` sorokat, és a HÁTRALÉVŐ
   késleltetéssel (`due_at - now`, legalább 0) ütemezi — ugyanazon a memóriabeli úton (R7 legtöbb válasz, tanulónkénti felváltás).
3. **Tartós tanulói elnyomás:** a végleges kvízbeküldés (bármely példányon) tartós nyomot hagy (`lesson_result_learner_finals`:
   tanuló-kulcs hash, lecke, kör, kör kezdete), és a tanuló `pending` átadott sorait elveti. Küldés előtt (a kör-zár alatt) a
   „félbehagyva” kísérlet megnézi: van-e a pillanatkép érkezése UTÁN rögzített végleges ugyanattól a tanulótól ugyanabban a leckében, amely
   nem régebbi körhöz tartozik (kezdési idő szerint; ismeretlennél érkezés szerint — mint #700) → nem küld.
4. **Dupla küldés elleni atomi foglalás:** küldés előtt `UPDATE lesson_result_partial_handoff SET status='sent' WHERE lesson_id=… AND
   round_id=… AND status='pending' RETURNING id`; átvett sornál csak az küld, amelyik a saját sorát visszakapta. A kör levélnaplója
   (`lesson_result_emails` egyedi körkulcs + címzett-foglalás) változatlanul a második védővonal.
5. **Adatvédelem / takarítás:** a küldött / elvetett sor tanulói tartalma (`payload`) NULL; az 1 napnál régebbi végleges-nyom és a
   7 napnál régebbi lezárt átadási sor törlődik; a 7 napnál régebben esedékes `pending` sor elvetődik (R5 elavult).
6. A halasztott (már esedékes, bukott) újrapróbák és a küldés alatt álló kísérletek ürítése (B6 R41, R33, határidő) változatlan.
7. Kapcsoló változatlan: csak `RESULT_PARTIAL_EMAIL=on` mellett fut (a poller is).

## Elfogadás (EARS)
- AMIKOR leállítás indul ÉS pillanatkép vár, A RENDSZER nem küld levelet, hanem a pillanatképet az eredeti esedékességgel tartósan átadja.
- AMIKOR egy példány átvett pillanatképet talál, A RENDSZER a hátralévő késleltetéssel ütemezi, és esedékességkor egyszer küld.
- AMIKOR a tanuló a pillanatkép után bármely példányon véglegesít egy (nem régebbi) kört a leckében, A RENDSZER az átadott levelet nem küldi.
- AMIKOR két példány ugyanazt az átadott sort veszi át, A RENDSZER pontosan egy levelet küld.
- AMIKOR az átadás írása hibázik, A RENDSZER a levelet azonnal elküldi (nem vész el).
- RED-bizonyíték: a két mért idővonal két példánnyal (két külön modulpéldány, közös eldobható Postgres).

## Migráció
`migrations/0050_lesson_result_partial_handoff.sql` — additív, idempotens (`IF NOT EXISTS`). Visszaállítás (down):
`DROP TABLE IF EXISTS lesson_result_partial_handoff; DROP TABLE IF EXISTS lesson_result_learner_finals;`

## Visszavonás
Revert; a régi példány-memóriás viselkedés visszaáll (a táblák maradhatnak, nem olvassa senki).
