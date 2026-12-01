# Irodalmi idézet-kapu (IRODALOM-IDEZET-KAPU) — terv

Feladat: `IRODALOM-IDEZET-KAPU` (szülő: `P7C-VERSLECKE-KITALALT`). Tulajdonosi jóváhagyás: 2026-11-29 (utasítás #22, inbox #225).

## Háttér és gyökérok

Az irodalmi lecke-audit (2026-11-29, csak olvasás, 267 publikált lecke; bizonyíték: `D:/tmp/irodalom-audit/JELENTES.md`,
`extract.py`, `match.py`) szerint 11 irodalmi leckéből 5-ben kitalált tartalom volt (406 idézőjeles szövegből 45 kitalált), a
legsúlyosabb a régi Családi kör lecke (`f2266bb7`): 31 kitalált „versidézet”, „7 versszak” (helyesen 14), Nagykőrös (helyesen
Nagyszalonta). **Gyökérok:** a feltöltött tanári forrás (`knowledge_maps.source_text`) maga tartalmazta a kitalált verssorokat; a
forráshű generátor hűen tanította őket. Ahol a forrás a mű teljes, hiteles szövege volt (Antigoné, új Családi kör), ott 0 kitalált
idézet. Következmény: a kapu **nem a feltöltött forráshoz**, hanem a mű **hiteles, teljes szövegéhez** mér.

## Döntések

1. **Hiteles szöveg forrása** (futás közben hálózati letöltés NINCS — a gyártási motorban nincs ilyen minta):
   - (a) admin által csatolt szöveg: a Studio feltöltő űrlapjának új, opcionális „Hiteles műszöveg” mezője → `authenticText`
     (a `POST` kérés `oneStepRequestSchema`-jában, legfeljebb 400 000 karakter); a job kimenetén (`output.authenticText`) tárolódik,
     így a megszakadt futás folytatása is ismeri;
   - (b) gondozott helyi korpusz: `source/server/data/irodalmi-korpusz.json` (a `tanmenet-2020.json` mintájára a szerverkóddal
     együtt kötegelve). Elem: `id`, `title`, `author`, `source` (URL), `variants` (elfogadott helyesírási változat), `text`
     (versszakok üres sorral elválasztva). Első elem: Arany János: Családi kör (ELTE szöveggyűjtemény, Wikiforrással összevetve;
     14 versszak, 110 sor). A korpusz-mű akkor tartozik a leckéhez, ha a címe szóhatáron szerepel a lecke vagy a térkép címében.
     Bővítés csak ellenőrzött forrásból (ELTE, MEK, Wikiforrás), URL-lel, külön PR-ban.
   - A két forrás együtt is érvényes (több mű idézhető); a feltöltött forrás (`sourceText`) SOHA nem hiteles szöveg.
2. **Irodalmi lecke felismerése** (`isLiteratureLesson`): a tantárgy irodalom / olvasás; a vegyes „magyar nyelv és irodalom”
   csak megnevezett műnél („Szerző: Cím” alak, műfajszó a címben, vagy korpusz-találat); bármely tantárgynál korpusz-találat; a
   csatolt hiteles szöveg önmagában is irodalmi leckévé teszi. Mérés a 267 publikált leckén: 10 irodalmi lecke felismerve, 0 téves
   (a 11. — Jókai életrajz — nem idéz művet).
3. **Determinisztikus kapu** (`server/studio/gates/quote-gate.ts`, modell nélkül):
   - minden „…” / "…" közötti, legalább 3 szavas idézet, amely a műnek van tulajdonítva, normalizálva (NFC, kisbetű, írásjel és
     szóköz egységesítve, **ékezet megmarad**, régi ô/û → ő/ű) szerepeljen a hiteles szövegben; a sortörés-jel („/”) és a kihagyás
     („…”, „[...]”) mentén darabolva minden ≥ 3 szavas darab; a kitöltendő hely (`___`) egy-két szót helyettesíthet;
   - **tulajdonítás**: nem műidézet (nem mérjük) az az idézet, amely a szerző nevét / a mű címét tartalmazza (állítás a műről),
     vagy amelyet közvetlenül (≤ 80 karakter) más beszélő / javítandó állítás vezet be („Egy tanuló ezt írja:”, „Javítsd ki a
     mondatot:”, „NEM a versből való”); a tévhitek (`misconceptions`) és a feleletválasztós kérdések rossz válaszai kimaradnak
     (csak a `correctIndex` szerinti opció mérődik). A többi nem egyező idézet hiba, ha a mezőben tulajdonítás-jelző van
     (versszak, sor, idéz, a vers, költő, a szerző neve / a mű címe …) vagy a szavai ≥ 60%-a a mű szókincséből való;
   - **szerkezeti állítások** (csak egyetlen verses hiteles szövegnél): „N versszakból / versszakos” = a versszakok száma;
     „N sorból / soros” (N > 4) = az összes sor vagy egy versszak sorszáma; „N. versszak” ≤ versszakszám; „összesen N sor” = sorszám.
     Részhalmazra utaló alak („az első két versszakból”) nem állítás a szerkezetről.
   - Mérés a valódi leckéken: hiteles (3ceb55ca) 23–25 egyező idézet, **0 hiba**; kitalált (f2266bb7) **23 egyedi hibás idézet + 2
     szerkezeti hiba** („7 versszakból”).
4. **Bekötés a motorba** (`single-run/engine.ts`, a forrás-fedettségi kapu után, a lecke mentése és a kiadási kapu előtt):
   - `report` (alap): mér, a telemetriába (`gateResults`, `gate: "quote"`) és a job kimenetébe (`output.quoteGate`) ment, és az
     adminnak látható minőségi jelzést ad (`qualityNotes`: `quote_gate` a hibás idézetek listájával, ill. `authentic_text_missing`
     hiteles szöveg nélküli irodalmi leckénél) + `warnings`; a közzétételt NEM állítja meg;
   - `enforce`: bukásnál PONTOSAN EGY célzott javító forduló a fő beszélgetésben (a kérés a hibás idézeteket, a szerkezeti hibákat és
     a hiteles szöveget adja; a válasz `{ "replacements": [ { "from", "to" } ] }` szövegcsere-folt, amely csak a megjelenő mezőkön
     fut; a foltos lecke csak akkor marad, ha a séma és a végkapu átengedi), utána újramérés; ha még bukik — vagy irodalmi
     leckéhez nincs hiteles szöveg —, a lecke **piszkozatként mentve, közzététel nélkül** (`gateStop: { gate: "quote" }`, a job
     „error” állapotú, az ok a hibás idézetek listája — az admin a futás hibájában látja). A kapunál megállt job folytatása nem kap
     újabb javító fordulót.
   - `off`: a kapu nem fut. A kapu kivétele egyik módban sem állítja meg a gyártást (`gateErrors`, napló).
   - Kapcsoló: `STUDIO_QUOTE_GATE=report|enforce|off` (Render env), alap `report`; érvénytelen érték → `report`.
5. **Tesztek** (fizetős generálás NINCS): a valódi rossz és jó Családi kör lecke idézet- és szerkezetmezői
   (`tests/fixtures/irodalom-idezet-csaladi-kor.json`) a korpusz hiteles szövegével; a motorbekötés a meglévő hamis
   beszélgetéssel (`tests/single-run-engine.test.ts` mintája).

## Elfogadás

- A rossz Családi kör lecke a kapun bukik (≥ 20 egyedi hibás idézet, a „7 versszakból” szerkezeti hiba), a jó átmegy (0 hiba).
- `report`: a lecke közzétéve, a job kimenetén `quoteGate` + `qualityNotes` jelzés; `enforce`: egy javító forduló, utána
  bukásnál nincs közzététel (`gateStop.gate = "quote"`), átmenésnél a javított lecke megy ki.
- Irodalmi lecke hiteles szöveg nélkül: `report` → `authentic_text_missing` jelzés; nem irodalmi lecke: nincs jelzés.
- A Studio űrlapon csatolt szöveg eljut a motorig, és a job kimenetén megmarad.

## Következő lépés (nem ebben a PR-ben)

Néhány valódi irodalmi gyártás `report` módú megfigyelése (telemetria `gate: "quote"`, téves riasztás aránya), utána
`STUDIO_QUOTE_GATE=enforce` a Renderen; a korpusz bővítése a gyakori 5–8. osztályos művekkel; visszamenőleges szűrés
mérőszkripttel.
