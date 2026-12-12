# WEBSULI — cél, mai állapot, hézagok, terv (2026-12-05)

Tulajdonosi fókusz (12-05): „a websuli további javítása, fejlesztése és használhatóvá tétele”, „hogy végre tudják használni a
srácok tanulásra”. Minden más (CI, E2E-infra, Hermes-eszközök) **másodlagos**. Források: repó @ `origin/main c678672b`,
feladat-DB (`feladat.py`, 12-05 08:06), élő oldal (websuli.vip / websuli-api-eu.onrender.com, 12-05 09:00).

## 1. Cél és ok

- **Kinek:** a tulajdonos (szülő/admin) saját gyerekeinek
  (`docs/specs/2026-10-18-tanuloi-profil.md:8`; „Én szülő vagyok”: `docs/specs/2026-11-03-udvozlo-jatekkartyak-szulo.md:3-4`);
  a „Mai felfedezés” hatóköre „csak a saját gyerekek” (`docs/specs/2026-10-19-mai-felfedezes-hirlevel.md:1,5`).
  Évfolyam-cél: 3–12. („a teljes általános és középiskola le legyen fedve”: `docs/specs/2026-09-29-jatekok-3-12-evfolyam.md:4-5`).
- **Mire:** az iskolai anyagból (feltöltött forrás, tanmenet) készült négylapos, gyakorlatias tananyag + kvíz + gyakorlás +
  jutalomjáték (`docs/specs/2026-09-11-learning-product-release.md:5-7`; `docs/lesson-improvement.md:5`); az eredmény a
  szülőhöz e-mailben jut („küldje el e-mailben a két adminnak”: `docs/specs/2026-10-17-eredmeny-email.md:3-4`).
- **Miért:** a gyerekek otthoni, játékos, az aktuális iskolai témához igazított tanulása; a szülő lássa, ki mit tanult
  (`docs/specs/2026-10-18-tanuloi-profil.md:3-4`). Pedagógiai mérce: tudás közvetlenül és egy héttel később
  (`docs/learning-pilot.md:3`). A tananyag legyen gyakorlatias, ne lexikális (`memoria.py utasitasok` #2, #3, #5).
- **Prioritás (tulajdonos):** előbb a websuli működése, a játékjavítások a sor végére (`memoria.py utasitasok` #6).
- **Nem kereskedelmi:** fizetési kód nincs a kliensben (`rg -il "stripe|előfizet|checkout" source/client/src`: csak
  `stripEmphasis`, shader-`stripe`, szótár); a modellköltséget a tulajdonos fizeti (USD-keretek: #10, #24). Kifejezett
  „nem kereskedelmi” mondat a repóban NINCS — következtetés.

## 2. Mai állapot (a gyerek szemszögéből)

| Felület | Belépés nélkül | Belépve | Szám / mérés |
|---|---|---|---|
| Tananyagok (főoldal, évfolyamszűrő) | igen | igen | **277** anyag (273 lecke, 3 HTML, 1 PDF); évf.: 3.→28, 4.→61, 5.→59, 6.→33, **7.→5**, 8.→49, 9.→34, besorolatlan 8; **1–2. és 10–12. évf.: 0** (`/api/html-files`, 12-05) |
| Tantárgyak | | | matek 68, angol 41, magyar nyelvtan 25, természetism. 24, töri 20, környezet 19, irodalom 18, kémia 12, info 11, fizika 10, bio 9, föci 9, ének 5, francia 2 |
| Lecke + kvíz + feladat | igen (helyi pontozás) | igen (szerveroldali, mentett) | eredménylevél a szülőnek mindkét esetben (`2026-10-17-eredmeny-email.md`) |
| Kisfilmek (fejezetenként) | igen | igen | kódos pótlás 1432/2015 fejezet kész (12-02, KISFILM-KODBOL-POTLAS 63%); **224 nyelvi kisfilm hibás hangú** (KISFILM-NYELVI-UJRAHANG) |
| Játékok (7 + Párbaj) | helyi XP | becenév+avatar, napi sorozat, +50 XP; felhő-ranglista Google-lel | élő `/games` 12-05 |
| Adventi naptár | igen | pontok (10/ablak, 100 → ajándék) | élő websuli.vip/adventi-naptar 12-05; ADVENT-PONT elesítve, élőben nem ellenőrzött |
| Admin / Stúdió (szülő) | — | gyártás forrásból, javítás, statisztika | ADMIN-DIZAJN elesítve, tulajdonosi megtekintésre vár |

Feladat-DB: 409 nyitott (tervezve 107, folyamatban 77, review 77, beolvadt 65, élesítve 20, élőben ellenőrzött 36,
blokkolt 15, beadva 12), lezárt 429.

## 3. Hézagok a „srácok használják tanulásra” célhoz

**Termék (elsődleges)**
1. **Tananyag-mennyiség / lefedettség:** 7. évf. 5 lecke, 1–2. és 10–12. évf. 0; tanévközben (dec.) kevés friss lecke
   (2026-12: 5). Feladat-DB-tétel NINCS (→ javaslat J1).
2. **Tananyag-minőség, gyakorlatiasság:** P-028 (S3B1–S3B4, SK1C), P-029 (SK3B), P-033 (SK5B/C), P-030-SK2-ENFORCE,
   FOTERV-D3, GYARTAS-KEZDO-KERES, GYARTAS-TOBB-LECKE, P7C-tényhibák, IRODALOM-IDEZET-ENFORCE (blokkolt),
   PONTOZO-SZOREND-MERES, BL-S3/S4 (nagy forrásnál 16,5% lefedettség). Régi leckék: ≈115 alacsony gyakorlati arányú lecke
   bankjavítása halasztva (P7C-MARADEK-115 „kesz/HALASZTVA”).
3. **Nyelvi leckék natív hangja:** KISFILM-NYELVI-NATIV-HANG (blokkolt PR-nyitáson), -UTOLAGOS-JAVITAS, -UJRAHANG (224 db),
   KISFILM-HANG-TERMESZETES (review).
4. **Kisfilmek:** KISFILM-KODBOL(-POTLAS) ~580 fejezet hátra, KISFILM-POTLAS-MARADEK, -NAPI-KERET-EHEZES (beadva),
   KISFILM-POTLAS-BUKASOK (16% bukás), KISFILM-KLIP-HANG-TAROLAS.
5. **Játékok:** P-009/P009-S2 kérdésbank, P-012 Szólétra, P-013/K-040 Szökőár, P-015 Brain Rot, P-021 Aszteroida, P-016,
   P-018/P-019 (JM8–JM11 pontkönyv, barátok, osztálytermi mód), K-031/K-037/K-039. Tulajdonos: a sor végén (#6).
6. **Mobil használhatóság:** P-017 (95%), FELADAT#268 (95%), RESULT-RAGADOS-SOR-KIS-KEPERNYO, SPEC jatekok-mobil-szobank;
   rendszeres élő mobil végigjárás (lecke → kvíz → levél) tétel NINCS (→ J3).
7. **Szülői visszajelzés:** EMAIL-FELBESZAKADT(-DEPLOY) élesen nem igazolt, SPEC eredmeny-email-atadas; használati mérés
   (ki mennyit tanul) tétel NINCS (→ J4).
8. **Admin-gyártás megbízhatósága:** ANGOL-4-FELEVI-UJRAGYARTAS (blokkolt: csak a tulajdonos böngészőjéből indítható),
   STUDIO-OPCIO-NAGYBETU-DUP, GYARTAS-GLOSSZARIUM-100 (beolvadt, élőben nem igazolt), GYAK-KVOTA-KOLTSEG, ADMIN-DIZAJN*.
9. **Biztonság:** SEC-01 (titok a git-történetben, blokkolt döntésen), BIZTONSAGI-AUDIT, SEC-02…09, SEC-04b-* (zod, pdfjs,
   vite8), P-054 J3–J10 szkript-őrök.

**Másodlagos (infra, becslés ~150):** E2E-*, FLAKE-*/JATEKTESZT-STABIL, CI-*/GH-*/ACTIONS-*/PUSH-KERET-30, GPU-*,
GROK-KIVEZETES, TARTALEK-GPT62, VEZERLO-REGISZTER-DB, P-045/050/051/053/060, FELADAT#31/#270/#274, REVIZIO-TELJES.
Nyilvántartási zaj: 88 nyitott `PR-xxx` tétel és 55 „tervezve” `SPEC:2026-12-02-*`, jórészt PR-ral már fedve
(FDB-SPEC-SZINKRON). Infra csak annyi, amennyi a terméket átengedi.

## 4. Terv

### (a) Azonnali olcsó lezárások (élő ellenőrzés → `kesz --bizonyitek`), ~0 USD
1. **Határidős (advent 12-24-ig):** ADVENT-PONT, ADVENT-PONT-A — élő Playwright 390×844 egy ablakon.
2. Élőben ellenőrzött → kesz: KISFILM-NINCS-BEMUTATKOZAS, KISFILM-MATEK-KEP, KISFILM-KEPKAPU-GYOKEROK, KISFILM-SAJAT-HANG,
   KISFILM-ELAKAD, KISFILM-POTLAS-1115, KISFILM-HANG-EGYSEG, OWNER-KISFILM-OLCSO-MODELL, P-029-TABLA-ARITMETIKA,
   P-030-FAJTA-EGYHANGU, P-028-S3A1A/B, P-029-S4B, P7C-ALPOK-ANGOL-BANK + 6× P7C-xxxxxxxx, SPEC hang-elomelegites,
   HANG-AKTIVALAS, SPEC kockavadasz-m5-kupon, P-031, J3A-INTEGRACIO.
3. Élesítve → élő ellenőrzés: KISFILM-HANG-402, KISFILM-HANG-KVOTA, IRODALOM-IDEZET-KAPU, GYAK-KVOTA-KOLTSEG,
   P-028-SOURCEFILE-URES, P-028-S3A2, P-029-S4A, P-030, P-030-S6C2A/C, KIADASI-KAPU-PROBLEM-BLANK, EMAIL-FELBESZAKADT.
4. Beolvadt → élő ellenőrzés: STUDIO-OPCIO-NAGYBETU-DUP, GYARTAS-GLOSSZARIUM-100, EMAIL-FELBESZAKADT-DEPLOY,
   M1-SZOBA-KILEPES, PARBAJ-VV-GOMB, G5-FLOW-ABLAK, JK/K-045/P-006/JATEK-KEZESSEG, P021-NAPI-SEED, P021-G15A-JELVENY,
   SEC-02/03/05/06/07, SEC-04b-1/2, P-054.
5. Nyilvántartás: `PR-xxx` és PR-ral fedett `SPEC:*` tételek összevonása (FDB-SPEC-SZINKRON).

### (b) Kész ágon várakozó termékláncok (`D:/tmp/lanc-sor.lst` a 155. sor után), javasolt sorrend
Termék: 1 `kisfilm-defr` → 2 `kisfilm-potlas-maradek` → 3 `kisfilm-napi-keret` → 4 `hangkvota-nap` → 5 `tobblecke-1204`
→ 6 `s3b1-szokeret` → 7 `s3b2-szerzo-lektor` → 8 `s3b4-fedettseg-kapcsolo` → 9 `s3b4-auto` → 10 `sk2-enforce-1204`
→ 11 `sk3b-1204` → 12 `sk5b-1204` → 13 `foterv-d3` → 14 `p7c-szovegcsere` → 15 `sec08` → 16 `sec04bzod` → 17 `fuggb`
→ 18 `orj7` → 19 `j10b` → (játékok, a sor végén) `kerdesbank-s2`, `szoletra-s2`, `szokoar2`, `szunet-rajz`, `jatek-j5b1`,
`j5b2`, `g15a-pool`, `g15a-cpu`. Infra (`e2e*`, `g43reuse`, `gyorsbukas3` … `dockermeres`) csak ha a terméket blokkolja. Megj.: `tobblecke-1204`, `sk2-enforce-1204`,
`e2erepozar` 12-05-én rc=1 (`lanc-sor.sum`) — újrafuttatás előtt a bukás oka.

### (c) Még meg nem kezdett termékfeladatok, érték szerint
| # | Kód | Mit ad a gyereknek | Méret | Függőség | Döntés? |
|---|---|---|---|---|---|
| 1 | KISFILM-NYELVI-UJRAHANG | 224 angol/nyelvi kisfilm helyes (natív) kiejtéssel | M (~8 USD) | NATIV-HANG merge + élesítés | nem (12-05 döntve) |
| 2 | **J1 TANANYAG-EVFOLYAM-LEFEDETTSEG** (hiányzik) | minden évfolyamán van aktuális lecke (7. évf.: 5 → ≥20) | L | tulajdonosi forrás/tanmenet | **igen** |
| 3 | **J2 TANANYAG-REGI-BANKJAVITAS** (= P7C maradék) | régi ≈115 lecke kvíze gyakorlatias | L (≈400 USD) | P7C-szovegcsere | **igen** |
| 4 | BL-S3-FORRASSZOVEG + BL-S4-DARABOLT-KINYERES | nagy forrásból is teljes lecke (16,5% → ≥80%) | M+M | P-028 S3b | nem |
| 5 | PONTOZO-SZOREND-MERES | jó válasz ne bukjon szórend miatt | S | — | nem |
| 6 | RESULT-RAGADOS-SOR-KIS-KEPERNYO | kis telefonon is látszik az eredmény | S | PR-849 | nem |
| 7 | **J3 MOBIL-TANULOUT-ELO** (hiányzik) | heti élő végigjárás telefonon: lecke→kvíz→levél | S | — | nem |
| 8 | **J4 TANULASI-HASZNALAT-MERES** (hiányzik) | szülő látja, ki mennyit tanult (heti összegzés) | M | eredménylevél | igen (tartalom) |
| 9 | KISFILM-KLIP-HANG-TAROLAS | nem hangolódik újra/keverten a kisfilm | S | — | nem |
| 10 | P019-JM10 osztálytermi mód (+JM8A/B pontkönyv) | testvérek/osztály közös játék | L | JM7C2B/C | igen (sor vége, #6) |

Utána: P009-S3, P021-G15B, P015-J5B4, P-013/014, FOTERV-D5, SEC-04b-3c, FELADAT#265.

### (d) „Kész” (elfogadási feltételek a célhoz)
- **K1 tartalom:** a célzott 3–12. évfolyamon évfolyamonként ≥ 20 publikált lecke, legalább matek + magyar + angol + 1 természettudomány
  (ma a 7. évf. bukik, a 10–12. évf. 0 lecke — a „kész” állapothoz ezek is kellenek; a J1 döntés dönthet a hatókör szűkítéséről, de azt itt
  rögzíteni kell); havonta ≥ 1 új lecke az aktuális iskolai témához gyerekenként.
- **K2 minőség:** minden publikált lecke átmegy a kiadási kapukon (P-033 baseline 0 hiba), gyakorlati arány ≥ 60%
  (utasítás #5), 0 nyitott lektor-tényhiba.
- **K3 kisfilm:** a publikált leckék fejezeteinek ≥ 95%-ához van kisfilm; nyelvi leckén 0 idegen szöveg magyar hanggal.
- **K4 mobil:** 390×844-en lecke → kvíz → eredmény → levél végigvihető 0 konzolhibával (élő Playwright, hetente, J3).
- **K5 szülő:** minden befejezett kvízről 1 (és csak 1) eredménylevél; 0 hamis „félbehagyva” 14 napig.
- **K6 gyártás:** a Stúdió egy kért leckét tulajdonosi beavatkozás nélkül publikál (≥ 4/5 egymás utáni gyártás).
- **K7 használat:** a gyerekek hetente ≥ 3 leckét/kvízt fejeznek be (J4 mérése szerint).

## 5. Nyitott tulajdonosi döntések
1. **J1:** melyik évfolyamra/tantárgyra és milyen forrásból (tankönyv/tanmenet) készüljön új lecke, és mekkora havi USD-keret.
2. **J2 / P7C-MARADEK-115:** a ≈115 régi lecke bankjavítása (≈400 USD) — indul-e most (halasztva).
3. **KISFILM-KODBOL-POTLAS:** a maradék ~580 fejezet (futtat4: KOR4_CAP 55 USD) — „billing rendezése után” — mehet-e.
4. **ANGOL-4-FELEVI-UJRAGYARTAS:** a Stúdióban „Folytatás” vagy „Újragyártás” megnyomása (csak a tulajdonos tudja).
5. **SEC-01:** Hostinger-token és SSH-kulcs visszavonása (tulajdonos: „a legvégén”) — időpont.
6. **ADMIN-DIZAJN:** élő megtekintés és elfogadás.
7. **IRODALOM-IDEZET-ENFORCE / P-028-S3B4:** a kapuk tiltó módra kapcsolása (Render env) a mérés után.
8. **J4:** mit mutasson a szülői heti összegzés (és kell-e egyáltalán).
9. **P-054-J10C:** megőrzési söprés élesítése (esedékes 12-16).

Javasolt új feladat-DB-tételek (nem létrehozva): J1 TANANYAG-EVFOLYAM-LEFEDETTSEG, J2 TANANYAG-REGI-BANKJAVITAS,
J3 MOBIL-TANULOUT-ELO, J4 TANULASI-HASZNALAT-MERES.
