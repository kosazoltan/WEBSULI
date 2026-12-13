# Félkész anyagok — Stúdió-útmutató a tulajdonosnak (2026-12-05)

Forrás: a main kódja (`client/src/components/studio/DraftLessons.tsx`, `LessonStudioPanel.tsx`, `lib/admin-tabs.ts`,
`server/studio/lesson-pipeline-routes.ts`, `server/studio/routes.ts`) és az éles DB csak-olvasó lekérdezése (2026-12-05 ~15:10).

## 0. Fontos előre — mit NEM látsz a „Tananyag draftok” listában
A „Tananyag draftok” kártya (Admin → **Tananyagok → Fájlok**, a fájllista fölött:
https://websuli-api-eu.onrender.com/admin?tab=files) csak azt a megállt jobot mutatja, amelyiknek **van mentett leckéje**
(`output.lesson`), nem publikált, nem `ok`, és **a te fiókodé vagy gazdátlan** (`lesson-pipeline-routes.ts` `ownerDrafts`).
Élőben mérve a lista tartalma fiókonként:
- „A” admin-fiók (a tulajdonosé): **1 tétel** — Magyar irodalom · 5. (job 8b20e337)
- „B” admin-fiók: **1 tétel** — Magyar irodalom · 5. (job 92988dd6)
- „C” fiók: 1 tétel — Informatika 9. (job 0fb4afeb)
(A fiókok azonosítóit szándékosan nem tároljuk a repóban; a megfeleltetés a tulajdonosnál van.)
- A kötegelt gomb („Kész tananyaggal rendelkező piszkozatok törlése (N)”) **jelenleg nem jelenik meg**: N = 0 minden fióknál.

**A1, A2 és B NINCS a listában** (mentett lecke nélkül álltak meg) → nincs rájuk gomb a draft-listában. Két út van:
(1) a Stúdió „Haladó” blokkja (gomb, de A2-nél elvész a tulajdonosi utasítás), vagy (2) egy rövid parancs a böngésző
konzoljában az admin oldalon (ugyanaz a végpont, amit a gomb hívna; a te bejelentkezéseddel, CSRF-tokennel, naplózva).

### Konzol-parancs (egyszer kell bemásolni)
1. Nyisd meg: https://websuli-api-eu.onrender.com/admin?tab=files (bejelentkezve, az „A” admin-fiókkal — A1, A2 és b5aa3e21 csak
   ennek a fióknak a nevén kezelhető, más fióknál 409 „másik készítőhöz tartozik”; a gazdátlan B jobok bármely admin fiókkal elvethetők).
2. F12 → **Console** fül → másold be és Enter:
```js
window.ws = async (path) => { const t = (await (await fetch('/api/csrf-token', {credentials:'include'})).json()).csrfToken;
  const r = await fetch(path, {method:'POST', credentials:'include', headers:{'X-CSRF-Token': t, 'Content-Type':'application/json'}, body:'{}'});
  console.log(r.status, await r.text()); };
```
3. Utána a lenti sorokat egyenként (a válasz: `202 {"runId":…}` újragyártásnál, `200 {"discarded":true}` elvetésnél; 409 = nem kezelhető, ok a szövegben).

## (a) A1 és A2 — Újragyártás

| Tétel | Job (teljes azonosító) | Térkép (forrásjegyzék) címe a Stúdióban | Mentett tulajdonosi utasítás |
|---|---|---|---|
| A1 Biológia 9. | `3f5a213f-810c-4a21-9a07-bb8512c79dbb` | „A növények országa – a növényvilág főbb csoportjai és evolúciós újításaik · biológia · 9. o.” (térkép 517e3d19, jóváhagyott) | nincs |
| A2 Magyar 6. | `c1f48138-10cf-4a95-95da-2db871dab952` | „Verselemzés: rímek és költői eszközök · Magyar nyelv és irodalom · 6. o.” (térkép a252d6a0, jóváhagyott) | „Készíts hatosztályos gimnáziumi felvételi tananyagot a mellékelt anyagból.” |

**Ajánlott (mindkettőre, A2-nél kötelezően): konzol** — ez a draft-lista „Újragyártás ugyanabból a forrásból” gombjának végpontja
(`POST /api/studio/drafts/:jobId/remake` → `remakeAsSingleRun`): a gondozott térképről egyfutásos gyártás indul, **a mentett
tulajdonosi utasítással** (A2), a régi job `remanufactured` jelölést kap.
```js
ws('/api/studio/drafts/3f5a213f-810c-4a21-9a07-bb8512c79dbb/remake')   // A1
ws('/api/studio/drafts/c1f48138-10cf-4a95-95da-2db871dab952/remake')   // A2
```
Utasítást/tervet NEM kell megadni: az utasítást a szerver a jobról viszi át; a mentett tervet az újragyártás nem veszi át
(a kód nem ad át `approvedOutline`-t — a terv újra készül; ha a futás a terv jóváhagyására megáll, a draft-listában
„A tanulási terv jóváhagyására vár” jelvény és „**Folytatás (a terv jóváhagyásával)**” gomb jelenik meg). Siker esetén a
lecke **automatikusan közzétéve** lesz („A tananyag elkészült és közzétéve.”). A gyakorlatias / változatos / nyelvkapus
szabályokat a mai motor alapból alkalmazza. Költség: ~11–12 USD/lecke (sáv 7–25), a felmérés szerint.
A haladás: a „Tananyag draftok” kártya tetején „Gyártás folyamatban” jelvénnyel látszik (5 mp-enként frissül).

**Gombos alternatíva (csak A1-re egyenértékű):** Admin → **Készítés és javítás → Tananyag készítése**
(https://websuli-api-eu.onrender.com/admin?tab=knowledge-maps — ez a „Haladó” blokkot nyitva adja) →
„**Haladó: forrásjegyzék és ellenőrzés**” → „**Válassz forrásjegyzéket…**” legördülő → a fenti térképcím →
„**Tananyag készítése ebből a forrásból**”. Ez `POST /api/studio/lessons/from-map/:mapId`: utasítás NÉLKÜL indul
(A2-nél a felvételi-utasítás elveszne), és a régi error-job változatlanul marad.

## (b) B — két tétel elvetése (tulajdonosi döntés: ELVETÉS)
Gépi út nem volt: nincs mentett admin-bejelentkezés (vault üres, a helyi Chrome-profil zárolt), a végpont csak passport-sessiont
fogad, session-hamisítás tilos → **a tulajdonos futtatja**. A két job gazdátlan (nincs workflow-tulajdonos), így bármely admin
fiókkal elvethető; elvetés = `recoveryState: discarded` (visszaállítható, nem végleges törlés; `discardedBy` naplózza).
```js
ws('/api/studio/drafts/a3f26576-e43e-44f7-ba8b-53b211846941/discard')  // Modern magyar líra (Kosztolányi, Babits…), 8.
ws('/api/studio/drafts/1ef863ff-b7ac-492e-b4f4-28e1a4db6c2f/discard')  // Ady Endre élete és költészete – A magyar Ugaron, 8.
```
(A draft-listában nem látszanak, ezért ott nincs „Törlés” gombjuk.)

## (c) C/D köteg — törlés
**Kötegelt gomb: nincs, ami ezt a köteget lefedné.** A meglévő „Kész tananyaggal rendelkező piszkozatok törlése (N)” csak a
mentett leckés, error-állapotú, a *saját térképén* publikált párral rendelkező jobokat viszi — élőben N = 0.

### C/D jobok (7 + 1)
| Job | Cím | Teendő |
|---|---|---|
| 41a94054 | Műveleti sorrend tanulása (5.) | **nincs** — már `remanufactured` (rejtett) |
| 4a65f689 | A Nagy-Britannia és az Egyesült Királyság földrajza (4.) | **nincs** — már `remanufactured` |
| 193cea1f | Fogalomjegyzék a feltöltött forrásokból (4.) | **nincs** — már `remanufactured` |
| cda4b74c-73e9-4356-a679-fa670b30e64e | Fehérlófia és Tündérszép Ilona és Árgyélus – népmeseszakasz (5.) | `ok/gate` állapotú → a discard végpont **nem** engedi (409), a listában sem látszik; csak az új kötegelt funkcióval |
| 8b20e337 | Mesék és mondák (5.) | **gomb**: „A” fiókkal Fájlok → Tananyag draftok → a tételnél „**Törlés**” → „**Igen, törlés**” |
| 92988dd6 | Mesék, mondák, mítoszok (5.) | **gomb**: a „B” fiókkal ugyanígy („Törlés” → „Igen, törlés”) |
| b5aa3e21-bf5f-410f-9ab9-77f275bfdd7b | Szöveges feladatok – kilencedik osztályos tananyag (9.) | konzol („A” fiók): `ws('/api/studio/drafts/<b5aa3e21 teljes job-azonosítója>/discard')` |
| 0fb4afeb (D) | Informatika 9. belső teszt-lecke | csak a „C” fiók listájában „Törlés”; más fióknál 409 → új funkció |

### C — 11 publikálatlan lecke-piszkozat: **nincs rájuk admin felület**
f8ef62a3, 3f3c2337, 34f42964 (Félévi nyelvtan, gyakorlás és próbafelmérő – Angol 4.), 016cba27, 868bd45f, f7c9ab95 (Mesék,
mondák, mítoszok 5.), 1b34f4af (Műveleti sorrend tanulása 5.), 5c99fb32 (Fehérlófia… népmeseszakasz 5.), f2266bb7 (5. osztály -
Arany János: Családi kör - Interaktív Tananyag; szándékosan elrejtve), 8ac9794a (Arany János: Családi kör 5.), c8cf25c7 (5. osztály -
Magyar Népmesék: Fehérlófia és Tündérszép Ilona).
**FIGYELEM — a Fájlok fülön a fájl törlése NEM jó út:** a 8ac9794a és a c8cf25c7 HTML-fájlja **ugyanaz, mint egy publikált
leckéé** (fájlonként 2 lecke, 1 publikált) — a fájl törlése (`DELETE /api/html-files/:id`, a lecke kaszkádban törlődik) a
**publikált** leckét is vinné. Ezek nem látszanak a diákoknak; maradjanak az új kötegelt funkcióig.

### D — 9 árva teszttérkép: **nem törölhető** (se gomb, se végpont)
`DELETE /api/studio/maps/:id` csak `draft` állapotú térképet töröl; mind a 9 `approved`:
14eb23be „A víz körforgása (QA próba #176)”, e5487fba „A víz körforgása a természetben”, 9212548d „A víz körforgása a természetben
(4. osztály, környezetismeret)”, abc0bb31 „TESZT – Háromszög területe – teljes folyamatellenőrzés”, 3d10f0b8 „Háromszögek területe
és mértékegységek”, ce6fb679 „Négyszögek kerülete és területe”, fbeff4d8 „Kör, körcikk, körgyűrű és gördülő kerék”, 26f803bb
„Árnyékolt síkidomok: körök és négyzetek”, fe0460f4 „Sokszögek szögei, átlói és háromszögbeli szögek” (mind 0 leckével).

### Javaslat: admin „Takarítási köteg” funkció (csak leírás)
- Hely: Admin → Rendszer és mentések → új „Takarítás” fül (vagy a Tananyag draftok kártya alján „Elavult anyagok” lenyíló).
- Szerver: `GET /api/admin/cleanup/candidates` — egy listában a (1) nem-`done` jobok mentett lecke nélkül is, bármely tulajdonossal,
  `ok/gate`-tel együtt; (2) publikálatlan leckék, a publikált párral (azonos térkép VAGY azonos cím+évf.+tárgy) és a megosztott
  HTML-fájl jelzésével; (3) 0 leckés `approved` térképek. Minden sor mellett az ok („kész pár: …”, „teszt-forrás”).
- `POST /api/admin/cleanup/apply` `{ jobs:[], lessons:[], maps:[], setToken }`: a kérés a pontos azonosítókhoz kötött; a `setToken` a
  `candidates` válaszban kiadott, a jelölthalmaz azonosítóiból képzett szerver-oldali hash/verzió (nem csak darabszám: azonos
  számosságú, de kicserélődött halmazt is elutasít → 409). Egy tranzakció, amelyben minden tétel jogosultsága ÚJRA ellenőrzött.
  Jobnál `recoveryState: discarded` (visszaállítható) — csak LEÁLLT jobra: aktív lízinggel futó (`notBeingDriven` hamis) jobot
  kihagy / 409-cel elutasít, a tranzakción belül újraellenőrizve, hogy nem fut. Leckénél és térképnél **soft-delete**
  (`archivedAt`, `archivedBy`); a publikálatlan lecke csak a HTML-fájljával együtt archiválandó/elrejtendő, ha a fájlt NEM osztja
  publikált lecke (a `/api/html-files` különben tovább listázza a piszkozatot a diákoknak) — publikált leckét és publikált leckét is
  hordozó HTML-fájlt soha nem érint; térképet csak 0 lecke mellett.
- Napló: minden tétel `admin_audit` sor (ki, mikor, mit, előző állapot); „Visszaállítás” gomb 30 napig.
- Felület: jelölőnégyzetes lista + „Kijelöltek archiválása (N)” → megerősítő doboz a darabszámmal, mint a mai kötegelt gombnál.

## E — 2dc12886 gyakorlóbank: BLOKKOLT (0 USD)
Lásd a jelentést: a lecke fogalomcímkéi (C01…C28) egy másik, 7–8. osztályos geometriai fogalomkészletre mutatnak („Háromszög
területe”, „Körcikk…”), a tanítás 4. osztályos számtan → a csak-bank javító útvonal kapuja (54 alá nem támasztott címke + 5 fejezet
1 kérdéssel a Próbához) a modellhívás ELŐTT megállította. DÖNTÉS-KELL: elrejtés (0 USD, 0 megtekintés) vagy teljes újragyártás
helyes forrásból.
