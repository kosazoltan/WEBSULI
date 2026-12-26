# Szülői heti összegző levél (SZULOI-HETI-OSSZEGZO) — kapcsoló mögött, alapból KI

Tulajdonosi döntés (2026-12-05, űrlap): „Igen, készüljön heti összegző levél a szülőnek: ki hány leckét és kvízt csinált, milyen
eredménnyel, mit érdemes ismételni.” A WEBSULI-t a tulajdonos gyerekei (Kristóf, Marcell) használják; ma minden kvíz után egyedi
eredménylevél megy, összesítés nincs (a meglévő S4-es „Heti tanulói összefoglaló” csak a legutolsó 10 eredményt listázza, ismétlési
javaslat és ismétlésvédelem nélkül).

## Cél

Hetente egyszer, tanulónként egy blokkban: hány leckét nyitott meg és fejezett be, hány kvíz- és feladatkört küldött be, milyen
eredménnyel (átlag %, leckénként a legjobb %), és mely leckéket érdemes ismételni (linkkel). Üres héten rövid jelzés.

## Adatforrások (a sémából kiolvasva — `shared/schema.ts`, `migrations/`)

| Adat | Tábla / mező | Megjegyzés |
|---|---|---|
| Tanuló | `learners` (id, name, grade; 0032) | Csak a címmel rendelkező tanuló (`extra_email_addresses.learner_id`), mint a meglévő S4 összefoglalóban. |
| Lecke-megnyitás | `learner_activity` kind=`view` (material_id, summary = anyagcím, created_at) | `routes.ts` a párosított tanuló megnyitásakor írja (ismétlésszűrővel). |
| Beküldött kör + pontszám | `learner_activity` kind=`result` (percent, summary = `„<lecke> — Kvíz”` / `„<lecke> — Feladatok”` / régi anyagnál a cím) | `lesson-result-email.ts` a kör ELSŐ beküldésekor írja (újrapróba nem duplikál), `routes.ts` a régi anyagoknál. |
| Lecke-link | `material_id` = `html_files.id` → `getMaterialPreviewUrl()` (`/preview/<id>`) | Ugyanaz a link, mint az eredménylevélben. |
| Ismétlésvédelem | `weekly_email_reports` (0000; report_type, period_start/end, metrics jsonb, sent_at) | A kódban eddig nem írt, meglévő tábla — séma- és migrációváltozás nélkül. |

**Ami NINCS rögzítve (kimondva, nem találgatva):**

- **Lecke „befejezése”** önálló eseményként nincs. Definíció: *elvégzett lecke* = a héten legalább egy beküldött kör (result) érkezett
  hozzá; *megnyitott lecke* = view esemény. A levél mindkettőt külön számolja.
- **Kérdésszintű hibás válasz tanulónként nincs tartósan tárolva:** a pontozott tartalom (`lesson_result_pending.graded`) csak a
  kézbesítésig él (utána NULL), a `task_results` álnevesített (HMAC közreműködő-kulcs, tanulóhoz nem köthető, csak feladatoknál), a
  `concept_results` és a `lesson_attempts` a `users` táblára (nem a tanulói profilra) mutat. Ezért az 1. szelet a „mit érdemes
  ismételni” részt **leckeszinten** adja (a hét leggyengébb eredményű leckéi), migráció nélkül.
- **Javasolt, adatvédelmileg arányos bővítés (külön szelet, migráció → G4.5 tulajdonosi jóváhagyás):** `learner_activity.weak_items
  text[]` (legfeljebb 3 elem/kör: a hibázott kérdések *témacímkéje* vagy a kérdés első 80 karaktere — a tanuló szabad szöveges
  válasza NEM), ugyanazzal a 365 napos megőrzéssel. `DÖNTÉS-KELL:` kell-e kérdésszintű bontás; e szelet nem tartalmazza.

## Levél tartalma

- **Címzett:** ugyanaz, aki ma az eredményleveleket kapja — `resolveAdminRecipients(ADMIN_EMAILS | ADMIN_EMAIL)`.
- **Tárgy:** `[WebSuli] Heti összegző — <kezdőnap> – <zárónap>`.
- **Tanulónként:** név + évfolyam; „Megnyitott leckék: N · Elvégzett leckék: M”; „Kvízkörök: K (átlag X%) · Feladatkörök: F
  (átlag Y%)”; elvégzett leckék listája (cím, kör-szám, legjobb %); „Mit érdemes ismételni”: a héten elvégzett leckék közül azok,
  amelyek legjobb eredménye 75% alatt van, növekvő sorrendben, legfeljebb 3, mindegyik linkkel a leckére; ha nincs ilyen, de volt
  kör: „Minden lecke 75% fölött sikerült — ügyes hét!”.
- **Üres hét (tanulónként):** „Ezen a héten nem érkezett tevékenység <név> profiljához.” + a párosítási megjegyzés (a nem
  párosított eszközön végzett munka „Vendég tanuló”-ként érkezik — ugyanaz a magyarázat, mint az inaktivitás-riasztásban).
- **Minden szöveg escape-elve** (a cím és a név a levélbe, a naplóba nem kerül).

## Időzítés, kapcsoló, idempotencia

- **Hét:** a budapesti idő szerinti *vasárnap 18:00-tól a következő vasárnap 18:00-ig* (félig nyitott `[start, vég)`), így két egymást
  követő levél között nincs rés és átfedés; a nyári/téli időszámítás váltását a naptári számítás kezeli (nem 7×24 óra).
- **Küldés:** `node-cron` vasárnap 18:00–23:00 óránként (`0 18-23 * * 0`, `Europe/Budapest`) — a 18:00-s futás küld, a későbbiek csak
  az elmaradt (deploy/újraindítás miatt kimaradt vagy bukott) címzettet pótolják.
- **Kapcsoló:** `PARENT_WEEKLY_DIGEST=on` (Render env); minden más érték vagy hiány = KI. Futásonként frissen olvasva. KI állapotban
  a futás semmit nem olvas és nem küld. BE állapotban a régi S4 „Heti tanulói összefoglaló” cron-futása kimarad (ne kapjon a szülő
  ugyanakkor két heti levelet); az admin kézi végpontja változatlan.
- **Idempotencia (egy hét = egy levél címzettenként):** a `weekly_email_reports` sorában (`report_type='parent-weekly'`,
  `metrics.weekKey` = a hét záró vasárnapjának dátuma) a kézbesített címzettek *SHA-256 kivonata* (`metrics.delivered`) — cím nem.
  Küldés csak a még nem kézbesített címzettnek; sikeres küldés után azonnal rögzítve. Párhuzamos példány ellen tranzakciós tanácsadó
  zár (mint az S4-ben). A Resend-hívás idempotencia-kulcsa `parent-weekly/<sha256(weekKey|cím)>` (a meglévő eredménylevél-minta).
  A levél tartalma a lezárt ablakból determinisztikus, így az újrapróba bájtra azonos.
- **Küldési út:** a meglévő `sendAdminNotification(…, { quiet: true, idempotencyKey })` (Resend). A B7-es „kimenő sor” a böngésző
  oldali beküldési sor (`shared/result-outbox.ts`, localStorage) — a szerveroldali heti levélre nem alkalmazható; a szerveroldali
  megfelelője itt a tartós címzettenkénti kézbesítési jelölés (mint a `lesson_result_emails.delivered`).

## Nem-célok

- Kérdésszintű „gyenge kérdések” (külön szelet, migrációval — lásd fent).
- Szülőnként külön címzett / tanulónként külön levél; leiratkozás-kezelés (a címzett az admin-lista).
- Admin felületi kapcsoló, kézi küldés gomb, előnézet-végpont.
- A régi S4 összefoglaló törlése (csak BE állapotban marad ki a cron-futása).
- Valódi levélküldés tesztben, fizetős API-hívás.

## Határesetek

1. Nincs címzett → nincs küldés, nincs DB-írás (figyelmeztetés a naplóban, cím nélkül).
2. Nincs címmel rendelkező tanuló → nincs levél.
3. Minden tanuló üres hete → a levél megy, tanulónként az „üres hét” blokkal.
4. Ugyanazon lecke több köre → a lecke egyszer szerepel, kör-számmal és a legjobb %-kal; ismétlési javaslat a legjobb % alapján.
5. `percent = NULL` (régi anyag) → a kör számít, az átlagba és a gyenge listába nem.
6. Tevékenység vasárnap 17:59:59 (Budapest) → az aktuális hét; 18:00:00 → a következő hét.
7. Időszámítás-váltás hete (pl. 2026-10-25) → a kezdet és vég helyi 18:00, a hossz 169 óra.
8. Újraindítás / második futás ugyanarra a hétre → a már kézbesített címzett nem kap újat; a bukott pótlódik.
9. Egy címzett küldése bukik → a többi megy; a bukott a következő órás futáskor; ha minden bukik, a futás hibát dob (cron-napló).
10. `material_id = NULL` → a lecke link nélkül szerepel (javaslatban is).

## Elfogadás (EARS)

- **E1** Ha `PARENT_WEEKLY_DIGEST` nem `on`, a rendszer nem olvas tevékenységet és nem küld levelet.
- **E2** Amikor a heti futás BE állapotban lefut, a rendszer minden címzettnek egy levelet küld, amely tanulónként tartalmazza a
  megnyitott és elvégzett leckék számát, a kvíz- és feladatkörök számát és átlagát, és az elvégzett leckék listáját.
- **E3** Ha egy elvégzett lecke legjobb eredménye 75% alatt van, a rendszer felveszi a „Mit érdemes ismételni” listába (legfeljebb 3,
  növekvő %), linkkel a lecke előnézetére.
- **E4** Ha egy tanulónak a héten nincs tevékenysége, a rendszer az „üres hét” szöveget írja a blokkjába.
- **E5** Amíg egy címzett az adott hétre kézbesítettként van jelölve, a rendszer annak a hétnek a levelét nem küldi neki újra (újraindítás
  után sem).
- **E6** A rendszer a hét határát Europe/Budapest szerinti vasárnap 18:00-nál húzza, időszámítás-váltáskor is.
- **E7** Ha a kapcsoló BE, a régi S4 heti összefoglaló ütemezett futása nem küld.

## Végrehajtási terv

1. Docs: e spec + `2026-12-05-szuloi-heti-osszegzo-vegrehajtas.md`.
2. RED: `source/tests/parent-weekly-digest.test.ts` — tiszta függvények (hét-ablak, összesítés, gyenge leckék, üres hét, escape) és a
   futtató memóriabeli tárolóval + álküldővel (kapcsoló KI, idempotencia, részleges bukás, időzóna-határ, régi összefoglaló kihagyása).
3. GREEN: `source/shared/parent-weekly-digest.ts` (tiszta), `source/server/parent-weekly-digest.ts` (DB-tároló, futtató, cron),
   `source/server/learner-reports.ts` (cron-bekötés + a régi kihagyása BE állapotban).
4. Migráció: **nincs** (a `weekly_email_reports` meglévő tábla).
5. Élesítés: Render env `PARENT_WEEKLY_DIGEST=on` (tulajdonos), első levél a következő vasárnap 18:00-kor.
