# TGM S3a-1b — az ábrafolt a forrásra kötve: forrás-korpusz, okkal eldobott ábrák, `telemetry.visuals`, egy javító forduló

Követelmény: P-028 („A lecke tartsa meg a forrás-PDF ábráit”). Szülőterv: `docs/specs/2026-11-18-tananyag-gyartas-minoseg.md`
(S3), végrehajtás: `docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md` („S3a” szakasz, 3–6. lépés). Előző szelet:
`docs/specs/2026-11-29-tgm-s3a1a-forras-fajtak-hirdetese.md` (#678 — a gyártó promptjai BE kapcsoló + leltár mellett hirdetik az öt
forrás-fajtát).

## Miért most, mi hiányzik (mérve a főágon, 2026-11-29)

- Az S3a-1a óta a gyártó BE kapcsolónál forráshoz kötött ábrát kér (`sourceVisualId`-val, a tétel celláival / lépéseivel), DE az
  ábrafolt illesztője (`server/studio/visual-patch.ts`) ezt ugyanazzal a mércével méri, mint a kitalált ábrát:
  (1) a „felirat nevezze meg szó szerint a jelölt fogalmat” szabály (`:95-101`) kidobja azt a forrástáblát, amelynek cellái és
  felirata nem tartalmazzák a fogalom nevét — a forrás tétele oldalszámmal igazolt, a szabály itt téves pozitív;
  (2) az illusztráció / 3D-jelenet feliratai csak a lecke szövegéből lehetnek (`corpus`, `:55`) — a forrás tételének szövege nem számít;
  (3) a nem létező `sourceVisualId` (a modell kitalálta) változatlanul a blokkba kerül;
  (4) az eldobás oka csak szöveges `rejected[]`, a futás telemetriájában semmi nem marad belőle.
- A 4. állomás után a címke-tisztító (`stripUngroundedAnimateLabels`) a forráshoz kötött blokkról is leveszi a meg nem nevezett
  fogalom címkéjét, a címke nélkül maradó blokk eltűnik — és ha a fejezetben ez volt az egyetlen ábra, az `ensureSectionVisuals` a
  példából **pótló `process`** ábrát tesz a helyére: a forrás ábrája helyett egy kitalált.
- Ha egy forráshoz kötött ábra kiesik, a modell nem kap esélyt a javításra (az egész ábrafolt egy forduló).

## Hatókör (S3a-1b — egy PR)

1. `server/studio/visual-patch.ts`:
   - `opts.sourceVisuals?: ReadonlyArray<SourceVisual>` — a futás leltára. Ha meg van adva (csak BE kapcsolónál, a motor KI-nél nem
     ad leltárt), a foltban kapott, a leltárban NEM szereplő `sourceVisualId` törlődik (nem eldobás: jegyzet a `notes`-ban), az ábra
     forráshoz nem kötöttként mérődik tovább. Leltár nélkül a mai viselkedés (az azonosító ellenőrzés nélkül marad).
   - forráshoz kötött ábra (érvényes azonosító): az illusztráció / 3D-jelenet feliratainak korpusza a lecke szövege + a tétel
     `sourceVisualTexts` szövege; a „felirat nevezze meg a fogalmat” szabály nem fut. A többi ellenőrzés (paraméter-séma, blokk-séma,
     a fejezetben tanított fogalom, `replace` célja) változatlan.
   - a visszatérés bővül: `proposed` (a folt ábráinak száma) és `dropped: Array<{ section: number; animKind?: string;
     sourceVisualId?: string; reason: string }>` — minden kiesett ábra egy sora (a `rejected[]` szöveg marad a meglévő hívóknak).
     A `sourceVisualId` a sorban csak érvényes (leltárbeli) azonosítónál áll.
2. `server/studio/grounding.ts` `stripUngroundedAnimateLabels(lesson, concepts, opts?)`: `opts.sourceBoundIds` — az ilyen
   `sourceVisualId`-jú blokk címkéi nem vesznek el (az illesztő már mérte a fejezet-fogalmat). Opció nélkül a mai viselkedés.
   Ezzel a forráshoz kötött ábra a 4. állomás után megmarad, így a fejezetben **nincs pótló `process`** (az `ensureSectionVisuals`
   csak ábra nélküli fejezetbe tesz ábrát; a modul nem változik, a viselkedést teszt rögzíti).
3. `server/studio/single-run/engine.ts` (4. állomás), csak BE kapcsolónál és nem üres leltárnál:
   - az illesztő a leltárt kapja; ha a folt illeszthető, és van eldobott **forráshoz kötött** ábra: **EGY** célzott javító forduló a fő
     beszélgetésben (`A PROGRAM ELLENŐRZÉSE (ábrajavítás): …` — a kiesett ábrák fejezete, azonosítója, fajtája és oka; „add vissza
     CSAK ezeknek a javított ábrafoltját”), `timed(telemetry, "ábrák", …, { fix: true })` méréssel. A javító folt az addigi leckére
     illesztődik; ha nem illeszthető vagy újra eldob, az végleges (második javító forduló nincs), az ok a telemetriában marad.
   - `telemetry.visuals = { proposed, kept, dropped, fixRound, failure? }` (`shared/run-telemetry.ts`, új opcionális mező;
     `RUN_VISUALS_LIMITS`: legfeljebb 40 eldobott sor, ok ≤ 200 karakter). `proposed` / `kept`: a két forduló ábráinak összege
     (javasolt / beillesztett); `dropped`: a végleges kiesések (a megjavított első körös sor kikerül); `failure`: a „nem illeszthető”
     / „elmaradt” ág oka. A JobMonitor kapusorában egy sor (`telemetryView`).
   - a címke-tisztító a leltár azonosítóit kapja (`sourceBoundIds`).
   - a forráspótló forduló illesztője (`coveragePatchedLesson`) ugyanígy a leltárt és az azonosítókat kapja.
4. KI kapcsolónál (vagy üres leltárnál) a kérések, a lecke és a telemetria bájtra a főágé: nincs javító forduló, nincs
   `telemetry.visuals` (a `tests/source-visuals-flag.test.ts` és a meglévő motortesztek változatlanul zöldek).

## Nem része

- S3a-2 (feladat-DB: P-028-S3A2): determinisztikus normalizálás a séma előtt (vak J4, tt J5 — üres opcionális, számcella, rövid sor,
  hosszú tábla bontása), a tesztek ereje (vak J9: F8, P4 / P5, S13 / S14 / S18 / S19, E4 / E5 / E7), visszakapcsolás BE → KI (tt J8).
- S3b (szókeret, szerző, lektor, bank), SK1c (`enforce`), S10/1 mérés (fizetős élő gyártás — nem itt).
- A `role-skills.ts` animator skill szövege nem változik (indok: S3a-1a terv).

## Elfogadás

- E1: forráshoz kötött tábla, amelynek cellái és felirata nem tartalmazzák a fogalom nevét és a lecke szövegében sincsenek → megmarad;
  ugyanez `sourceVisualId` nélkül kiesik, a `dropped` sora megnevezi az okot (fejezet, fajta, ok).
- E2: a leltárban nem szereplő `sourceVisualId` lekerül a blokkról, jegyzettel; leltár nélkül megmarad (mai viselkedés).
- E3: forráshoz kötött illusztráció felirata a tétel szövegéből elfogadott; ugyanaz forrás nélkül „a leckében nem szereplő felirat”.
- E4: a címke-tisztító `sourceBoundIds` mellett a forráshoz kötött blokkot megtartja, és utána az `ensureSectionVisuals` nem tesz
  pótló ábrát; opció nélkül a mai viselkedés (a blokk eltűnik, a pótló ábra megjelenik).
- E5: motor BE + leltár: eldobott forrásábra → pontosan egy `ábrajavítás` forduló (az `ábrák` állomás javító fordulójaként mérve) →
  a javított ábra a leckében, `telemetry.visuals.dropped` üres; ismételt hibánál is csak egy forduló, a `dropped` az okot tartalmazza;
  nem illeszthető foltnál `failure` kitöltve.
- E6: motor KI: ugyanazzal a modellválasszal nincs `ábrajavítás` forduló, nincs `telemetry.visuals`.
- E7: `tests/visual-patch.test.ts`, `tests/section-visuals.test.ts`, `tests/single-run-engine.test.ts`, `tests/run-telemetry.test.ts`,
  `tests/source-visuals-flag.test.ts` zöld; `npm run check:test`, `tsc` 0 hiba.
