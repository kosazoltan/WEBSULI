# Gépi kliens (saját Playwright-QA, robot) eredménybeküldése ne indítson admin-levelet (EMAIL-FELBESZAKADT, 2. PR)

Előzmény: `docs/specs/2026-11-29-eredmeny-email-felbeszakadt.md` (PR #700) — ott csak a „félbehagyva” PILLANATKÉP gépi kliensről
nem ütemeződik. Tulajdonosi kiegészítés (2026-11-29): a saját QA-alügynök Playwrighttal az ÉLŐ oldalon vendégként kvízt is
kiértékelt; ha a tesztforgalom valódi admin-levelet indíthat, a javítás ezt is zárja (gépi user-agent vagy QA-jelölő fejléc).

## Mérés (élő DB + Render request-napló)

- 2026-11-29 12:43–12:56 (budapesti idő), „Kémiai képletek” (`d257e273`): 6 `POST …/results`, mind
  `HeadlessChrome/143.0.7499.4` — 2 pillanatkép (→ 2 „félbehagyva” levél, 6 e-mail) és 4 végleges kvízkör (eltérő vendég-
  ujjlenyomatok: `guest:a9ce45b6…`, `guest:ab9d060f…`, új böngészőkörnyezetenként).
- A kétrészes lecke véglegesei a `lesson_result_pending`-ben parkolnak (2 nyitott sor); a söprő 7 nap után (12-06) jelölt
  részleges levélként KIKÜLDENÉ őket a 3 adminnak → további 2 levél (6 e-mail) tesztforgalomból.
- A Render a kliens IP-jét a Vercel-proxy címével látja (AWS-tartomány), a Hermes-gép IP-je így nem azonosító; a UA az.

## Javítás

1. A `POST /api/lessons/:id/results` a séma- és lecke-ellenőrzés után, MINDEN egyéb mellékhatás előtt (pontozás, feladatszintű
   mérés, párosítás, tanulói napló, levél) megáll gépi kliensnél: 202 `{ queued: false, automated: true }` (pillanatképnél
   `partial: true` is). Gépi kliens: `isAutomatedClient(user-agent)` (HeadlessChrome, Playwright, botok, előnézetek) VAGY a
   `X-Websuli-QA` fejléc bármely nem üres értéke (látható böngészős / egyedi UA-jú QA-futásra).
2. A CI E2E-specek a `/results` hívást helyettesítik (`route.fulfill`), a szerver útját nem érinti.
3. Szabály a QA-eljárásba (skill): élő QA-futás `extraHTTPHeaders: { "X-Websuli-QA": "1" }`-gyel fusson.

## Nem cél
- A már parkoló 2 QA-sor törlése élő DB-írás — tulajdonosi döntés (javaslat a jelentésben).

## Elfogadás
- DB-integrációs teszt: HeadlessChrome végleges beküldése → `automated: true`, 0 levél, 0 parkoló sor; `X-Websuli-QA`
  fejléces pillanatkép és végleges → `automated: true`, 0 levél; valódi böngésző UA változatlanul küld.
