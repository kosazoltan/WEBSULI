# Végrehajtás: EMAIL-FELBESZAKADT — a „félbehagyva” levelek gyökeroka és javítása

Terv: `docs/specs/2026-11-29-eredmeny-email-felbeszakadt.md`

## 1. Diagnózis (mért, 2026-11-29)

Források: élő DB csak olvasva (`lesson_result_emails`, `lesson_result_pending`), Render app- és request-napló
(`POST /api/lessons/:id/results`, user-agent), Render deploy-lista. A „félbehagyva” sor a `lesson_result_emails`-ben egyetlen,
kézbesített (`cardinality(delivered)=3`) sor, amelyhez nem tartozik végleges jelzősor-hármas; mindegyik pontosan 15:00 perccel
egy `partial` POST után keletkezett (a késleltetés = `partialDelayMs`).

Időszak 2026-11-24 – 11-29: 13 „félbehagyva” levél (39 e-mail a 3 adminnak), 17 végleges kvízkör (ebből 1 curl-próba, 4
HeadlessChrome).

| Levél (budapesti idő) | Lecke | Eszköz (UA) | % | Utána / előtte ugyanott | Besorolás |
|---|---|---|---|---|---|
| 11-26 14:53:55 | Szólások és közmondások | iPhone | 0 | 39 s múlva másik lecke, nem tért vissza | valós |
| 11-26 14:54:34 | Betűrend és elválasztás | iPhone | 0 | másik kör véglegese 14:49:07 (84 %) — levél ELŐTT | hamis |
| 11-26 15:15:06 | Törtek szorzása… | iPhone | 50 | nincs folytatás aznap | valós |
| 11-26 15:27:11 | Különös élőlények… | Android | 100 | nincs folytatás | valós |
| 11-26 19:36:57 / 19:37:18 / 19:37:38 | A Kisalföld | Windows Chrome | 25 / 0 / 0 | 3 kör 41 s alatt, majd véglegesített kör 19:29:30 (92 %) — levelek ELŐTT | hamis ×3 |
| 11-29 11:24:30 / 11:24:41 / 11:24:49 | Törtek szorzása… | iPhone | 0 / 0 / 0 | 3 kör 19 s alatt, majd véglegesített kör 11:19:55 (68 %) — levelek ELŐTT | hamis ×3 |
| 11-29 11:42:51 | Törtek szorzása… | iPhone | 57 | másik kör véglegese 12:02:49 (92 %), 35 perc múlva | hamis (tanulói szinten) |
| 11-29 12:58:12 / 13:02:05 | Kémiai képletek | HeadlessChrome/143 | 100 / 0 | saját Playwright QA-futás | QA |

Összesítés: 8 hamis (61,5 %), 2 saját QA (15,4 %), 3 valós (23,1 %). Ellenőrzések:
- Ugyanannak a körnek a későbbi véglegese (a `lesson_result_pending` kvízköreinek `partialRoundKeyOf(round_id)` kulcsa a
  levélsorok között): **0** — a képernyőzár / fülváltás utáni folytatást a meglévő körönkénti elnyomás kezeli.
- Duplikátum ugyanarra a körre: **0** (egyedi index). Leállítási ürítésből (deploy) küldött levél: **0** (mind 15:00 perces).
- Kilét: a hamis esetekben a pillanatkép és a véglegesítés UA-ja azonos, a végleges kör `owner_key`-e ugyanaz a vendég-ujjlenyomat
  (pl. `guest:8c7cbe3a…` három napon át, `guest:86450cb6…`).

Gyökerok: a szerver a „félbehagyva” levelet KÖRÖNKÉNT (lecke + körazonosító) nyomja el, a kliens viszont a lecserélt körről
(„Új gyakorlókör”, R3) is pillanatképet küld. A gyerek rossz kezdés után új kört kér, majd egy újabbat befejez — a lecserélt körök
időzítője ettől nem áll le, 15 perc múlva „félbehagyva” levél megy. A gépi kliensek pillanatképe is ütemeződik.

## 2. Lépések

1. Docs (ez + terv).
2. RED: `tests/lesson-result-email-partial-db.integration.ts` új esetei (másik kör véglegese elnyom; három kör → egy levél; végleges
   utáni új kör levele megy; HeadlessChrome nem ütemez) + `tests/lesson-result-email-automated.test.ts` (`isAutomatedClient`).
3. Kód: `server/lesson-result-email.ts` — `isAutomatedClient`, `schedulePartial` leckénkénti-tanulónkénti egy várakozó
   (kezdési idő szerinti felváltás), `supersedeLearnerPartials` a végleges kvízbeküldésnél, a küldési kísérlet kapuja a
   tanuló véglegesítési idejére.
4. Lánc, merge, deploy, élő mérés (új pillanatképek ↔ levelek).

## 3. Eredmény

- PR #700 beolvadt (`203e4539`), Render-deploy `dep-dc6699gae00c73ffmi7g` élő 2026-11-29 17:47:18Z (revision = `203e45394f7c`),
  élő próba 8/8 OK. Kapulánc: 2 kör (az 1. kör 4 review-szála — régi kör véglegesének ismétlése, aszinkron kapu, elvetett kör
  újraütemezése — javítva, 82/82 eredménylevél-DB-integrációs teszt).
- Deploy előtt, ugyanazon a napon még 5 „félbehagyva” levél ugyanazzal a mintával (`16950f8f`, Android, 15:43–16:05Z: 1 kör a
  15:36-os véglegesítés előtt, 4 egymást váltó kör ~25 perc alatt) — az új szabályokkal ebből legfeljebb 1 maradt volna.
- Élő próba a deploy után: HeadlessChrome UA-jú pillanatkép → `202 {"queued":false,"partial":true,"automated":true}` (nem
  ütemeződött, levél nem ment).
- Élő forgalom a deploy után 18:21Z-ig: 0 valódi kvízbeküldés, 0 „félbehagyva” levél — a tanulói elnyomás valós forgalmon
  mért igazolása a következő tanulói munkamenetnél: `python D:/tmp/ef/elo-meres.py 2026-11-29T17:47:18Z`.
- Folytatás: gépi kliens VÉGLEGES beküldése is levelet / parkoló sort hozott létre → `2026-11-29-eredmeny-email-gepi-kliens.md`.
