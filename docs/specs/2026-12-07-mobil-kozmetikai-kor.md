# MOBIL-KOZMETIKAI-KOR — mobil kozmetikai kör (C1–C6)

Szülő: MOBIL-TANULOUT-ELO (élő mobil végigjárás 2026-12-06, `D:/tmp/mobil-ut/leletek.md` KOZMETIKAI C1–C6).
Feladat-DB: `MOBIL-KOZMETIKAI-KOR`.

## Leletek és döntés tételenként

| # | lelet (mért) | ok | döntés |
|---|---|---|---|
| C1a | Üresen hagyott szabad szöveges feladat: „Hiányos · 0 pont · Még nincs benne minden fontos fogalom, és rövid is: írj legalább 4 szót.” (a kvíz ilyenkor „Nem válaszoltál”) | `evaluateOpenAnswer` az üres választ is a rövid-válasz ágon ítéli | **kód**: üres (csak szóköz) válasz → `fail`, 0 pont, „Nem válaszoltál.”; a fejléc „Nem válaszoltál · 0 pont” (a kvízzel egyező), az ok-sor elmarad |
| C1b | Számolós feladat: „A(z) a rész eredménye hiányzik vagy hibás.” — a belső „a” részcímke és az „A(z)” kiszivárog | `answer-value.ts` fix `A(z) ${part} rész` minta | **kód**: egyrészes feladatnál „A feladat …” (a belső címke nem látszik); többrészesnél helyes névelővel és jelöléssel: „Az a) rész”, „A b) rész”, „A 2. rész”, „A „hányados” rész”; a mértékegység elől a „a(z)” elmarad („… cm mértékegységgel …”) |
| C2 | A kisfilm végén csak „Újra az elejéről”, nincs továbblépés; a gyereknek az X-et kell megtalálnia | a lejátszók befejezett állapotában nincs tovább-gomb | **kód**: befejezett állapotban feltűnő „Tovább a leckéhez” gomb (bezárja a lejátszót) mindkét lejátszóban (Clip2Player, CodeClipPlayer) |
| C3a | Legacy 4. o. „English Grammar with Pictures” HTML: ékezet nélküli magyar utasítás („Nezd meg a kepeket es irj 8 angol mondatot…”) | feltöltött HTML-tartalom | **tartalom** — csak listázva (élő DB-írás tilos); javítás: az anyag újrafeltöltése ékezetes szöveggel |
| C3b | Ugyanott `user-scalable=no` (nagyítás tiltva) | a teljes HTML-dokumentumként feltöltött anyag saját viewport-metáját a kiszolgáló változatlanul hagyja | **kód**: a kiszolgált anyagban a viewport-meta nagyítást tiltó része (`user-scalable=no/0`, `maximum-scale` < 5) felülíródik → nagyítható (az app saját viewportjával egyezően) |
| C4 | HTML/PDF anyag megnyitásakor konzol-404 `GET /api/lessons/by-file/<id>` | a Preview szándékosan PÁRHUZAMOSAN előtölti a leckét, amíg az anyag típusa ismeretlen (Review #275, „nincs vízesés”); nem lecke anyagnál a 404 a várt, csendes válasz | **nem javítva ebben a körben**: a zaj megszüntetése vagy a párhuzamos előtöltés feladását (lassabb leckemegnyitás 275/279 anyagon), vagy az API-szerződés (404 → 200 üres) megváltoztatását kívánja; a felület működik → külön döntés |
| C5 | 11 px-es szövegek: főoldal „A TANANYAGKÉSZÍTÉST TÁMOGATJA”, kártyák évfolyamcímkéje („5. osztály”), a szűrő súgója („Egyszerre mindkettő is bekapcsolható.”), kódos kisfilm szerepcímkéje („KÉRDÉS”, „FOGALMAK”) — a futások `metrics.tiny` listája | `.sponsor-bar-label` 11px (mobil + csempe), `ClassroomBadge` és a `UserFileList` súgó `text-[11px]`, `.cc-role` `clamp(11px, …)` | **kód**: legalább 12 px |
| C6 | Gépies generált mondat: „Az első a Gyakorlófeladat: 742 − 586. A második a Gyakorlófeladat: 680 − 592.” (3. o., 5. fejezet) | a szerző modell a fogalomtár címkéjét („Gyakorlófeladat: 742 − 586”) szó szerint mondatba tette | **tartalom** — csak listázva (lecke `c6e58c75…`, 5. fejezet 1. blokk); javítás a lecke-javító úton |

## Nem cél

- Élő DB-írás (C3a, C6 tartalom), a lecke-HTML generátor (`server/ai/lesson-html-spec.ts`) beágyazott régi pontozójának
  átírása (régi, HTML-ként gyártott anyagok; új gyártás nem ezt használja).
- C4 (lásd fent — DÖNTÉS-KELL jellegű).

## Elfogadás

- Unit `source/tests/mobil-kozmetika.test.ts`:
  - C1a: `evaluateOpenAnswer("")` / csak szóköz → `{ fail, 0, "Nem válaszoltál." }`, a nem üres rövid válasz üzenete változatlan;
    `verdictHeadline` → „Nem válaszoltál” / „Elfogadva” / „Részben jó” / „Hiányos”; a nézet ezt használja (forrásőr).
  - C1b: `huPartSubject` / `huPartAllative` táblázat (egyrészes, a/b/f/x/Q, 1/2, szavas, névelős címke); a pontozó üzenetei közt
    nincs „A(z)” (több tipikus feladaton).
  - C2: `ClipEndContinue` „Tovább a leckéhez” gombot ad, és mindkét lejátszó befejezett állapotban megjeleníti (forrásőr).
  - C3b: `allowViewportZoom` — `user-scalable=no`, `maximum-scale=1` felülírva, a többi tartalom és a viewport nélküli HTML
    változatlan; a kiszolgáló a teljes HTML-ágon alkalmazza (forrásőr).
  - C5: a három szabály legalább 12 px (forrásőr).
- A meglévő `open-answer-short.test.ts` üzenet-elvárásai az új szöveghez igazodnak (az üres válasz kikerül a „rövid, hibás”
  listából, külön elvárást kap).

## Review-kör (PR #867, Sourcery) — szélső esetek

- **C3b-R1 (biztonság, High):** az `allowViewportZoom` a publikus `/dev/:id` kiszolgálásban fut, a bemenet feltöltött HTML.
  A régi regex (`<meta\b[^>]*\bname…[^>]*>`) minden `<meta` előtagtól a dokumentum végéig visszalépett: 20 000 lezáratlan
  `<meta ` előtag → >1 s (mért), 5 000 `<meta name=viewport ` előtag → >180 s (mért, a folyamatot le kellett lőni).
  **Döntés:** lineáris szkennelés — a `<meta` kezdetet egy előre haladó keresés adja, a tag vége az első utána álló `>`;
  ha nincs több `>`, a szkennelés megáll (utána nem lehet teljes tag). A tagon belül attribútum-tokenizáló (név = érték, idézett
  vagy idézetlen érték), visszalépő minta nélkül. Elfogadás: 20 000 × `<meta `, 20 000 × `<meta name=viewport `,
  20 000 × `<meta name="viewport" content="` (mind `>` nélkül) → változatlan kimenet, `vm`-időkorláton (1 s) belül.
- **C3b-R2 (helyesség):** a `data-content` (és bármely `…-content`) attribútum nem a `content`; csak a pontosan `content` nevű
  attribútum íródik át, a `data-content` érintetlen. Ismétlődő attribútumnál az első számít (HTML-szabály). A `name` értéke
  kis-nagybetűtől független `viewport`, idézet nélkül is.
- **C1a-R (helyesség, v1-paritás + szabályverzió):** a `docs/lesson-improvement.md` szerint „A v1 pontozó változatlan (régi
  leckék, HTML-paritás)”, és „A szabályszöveg verziója a csomag-hash és a telemetria része”. **Döntés:** a pontozó (v1 ÉS v2)
  üres válaszra a főág szerinti eredményt adja (állapot, pont, indoklás változatlan) — így a HTML-referencia (`ee_evaluate`)
  üzenetparitása és az `open-answer-2` szabályverzió/lenyomat igaz marad, a bank-csomagok kulcsa és a kiadási kapu
  (`rulesVersion`) nem változik. A „Nem válaszoltál” csak MEGJELENÍTÉS: a Feladatok fül a tanuló tényleges (üres / csak
  szóköz) válaszából dönt (`verdictHeadline(verdict, answer)` → „Nem válaszoltál · 0 pont”, az ok-sor elmarad).
  Elfogadás: `evaluateOpenAnswerV1/V2("")` és `"   "` = a rövid-válasz ág eredménye (v1: `shortAndIncompleteReason`), nincs
  „Nem válaszoltál.” a pontozó kimenetében; `verdictHeadline({fail}, "  ")` → „Nem válaszoltál”, nem üres válasznál
  „Hiányos”; a nézet a válaszszöveget adja át (forrásőr).
- **C2-R (tesztminőség, utókövetés helyett olcsón):** a teszt a gomb `onClick`-jét meghívja, és az `onContinue` lefut.
