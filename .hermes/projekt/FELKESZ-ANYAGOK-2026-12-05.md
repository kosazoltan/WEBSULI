# FELKESZ-ANYAGOK-BEFEJEZES — felmérés és terv (2026-12-05)

Tulajdonosi döntés (12-05): új leckét magunktól nem gyártunk; kivétel a DB-ben félkész anyagok befejezése az új szabályok
szerint (gyakorlatiasság, változatosság, nyelvkapu). Ez a szelet **csak felmérés + terv, éles írás nélkül**.

**Forrás:** éles DB, csak olvasva (`D:/tmp/withlivedb.sh`, `PGOPTIONS=default_transaction_read_only=on` + `BEGIN READ ONLY … ROLLBACK`),
lekérdezések: `.hermes/projekt/FELKESZ-ANYAGOK-2026-12-05.sql` (mérés 2026-12-05 ~14:00).

## 1. Mit jelent a „félkész” (kód)
- Stúdió-piszkozat = `studio_jobs` sor, mentett, nem publikált leckével és nem `ok` állapottal, vagy futó / tervre váró job;
  kizárva `recoveryState ∈ superseded|remanufactured|remanufacturing|discarded` — `source/server/studio/lesson-pipeline-routes.ts:431-474`.
- Állapotok: `studio_jobs.step/status` (`source/shared/schema.ts:807-810`), `one_step_runs.phase` (…`|parked|error`, `schema.ts:782-783`),
  lecke publikálatlan = `lessons.published_at IS NULL` (`schema.ts:703`), térkép `knowledge_maps.status` (`schema.ts:614-615`).
- Megállás oka a jobon marad, a piszkozat megmarad (`source/server/studio/single-run/engine.ts:866-871`).
- Befejezési utak (admin-session kell): Újragyártás `POST /drafts/:jobId/remake` (`lesson-pipeline-routes.ts:575`), tervre váró
  Folytatás `/continue` (`:564`), elvetés `/discard` (`:548`), kész párú piszkozatok kötegelt elvetése (`:556`).
- Bank: `lessons.json.experience.{quiz,tasks,methods}` — a 273 publikált leckéből 272-nek ≥40 kvíztétele van, 0 feladat nélküli
  → „kevés kérdésű bank” kategória **üres** (a P7C-MARADEK-115 bankjavítás nem félkész, nem része).

## 2. Összkép (számok)
| Mérés | Érték |
|---|---|
| `studio_jobs` nem `done/ok` | 17 (ebből 4 már `discarded`, 3 `remanufactured`) |
| publikálatlan `lessons` | 12 |
| `knowledge_maps` lecke nélkül (mind `approved`) | 85 (66-nak ±3 napon belül van kész párja, 84-nek azonos évf.+tárgy) |
| `lesson_workflow_runs` nem `done` | 45 (ebből 15 `repair` = bankjavítás, nem félkész) |
| publikált lecke fejezet kisfilm nélkül | 461 / 2390 (90 `failed` klip 60 leckén; 42 lecke 0 klippel) |

## 3. Tétellista kategóriánként
**A — valódi félkész, tulajdonosi forrással, nincs kész párja → BEFEJEZENDŐ (2)**
| job / térkép | Évf. | Tárgy | Cím | Állapot | Megállás | Mentett | Forrás |
|---|---|---|---|---|---|---|---|
| 3f5a213f / 517e3d19 | 9 | biológia | A növények országa – főbb csoportok, evolúciós újítások | error/error | 11-18 20:23, „A szerver újraindult a lecke-készítés közben” | semmi (üres output) | 6 feltöltött PDF (tankönyvfejezet + feladatok) |
| c1f48138 / a252d6a0 | 6 | Magyar ny. és irod. | Verselemzés: rímek és költői eszközök | error/error | 11-28 19:53, ugyanaz (szerver-újraindulás) | tananyagterv + jóváhagyott terv + `ownerInstruction` | 1 PDF (`09_verselemzes_koltoi_eszkozok.pdf`) |

**B — megszakadt újragyártás, a régi lecke közben kézzel javítva (IRODALOM-JAV-* kész) (2)**
| job / térkép | Évf. | Tárgy | Cím | Állapot | Megállás | Mentett | Forrás |
|---|---|---|---|---|---|---|---|
| a3f26576 / d74f8401 | 8 | Magyar irodalom | Modern magyar líra (Kosztolányi, Babits…) | author/error | 11-29 21:20, kézi leállítás: költségplafon (12/8 fejezetes terv bankja) | terv | 1 hiteles versszöveg-fájl |
| 1ef863ff / 8defc730 | 8 | Irodalom | Ady Endre élete és költészete | author/error | ugyanaz | terv | 1 ELTE txt |
Kész pár: c898b203 és 00c430fe (publikált, IRODALOM-JAV kézi javítással).

**C — elavult piszkozat, a tananyag más azonosítón PUBLIKÁLT → csak takarítás, 0 USD (7 job + 11 lecke)**
- Jobok: 41a94054 (Műveleti sorrend 5 → kész 73bcdab7/9a0c63ea), cda4b74c (Fehérlófia 5, gate/ok → kész 7c715ab3),
  b5aa3e21 (Szöveges feladatok 9 → dbdc4330), 92988dd6 + 8b20e337 (Mesék, mondák 5, kiadási kapu `source-file` / újraindulás
  12-04 → kész 18a643ac 12-04 20:19), 4a65f689 + 193cea1f (10-16 óta `waiting` workflow → kész 6f66a535, 834f580e).
- Már elvetve (`discarded`): 4d0b569a, 59182cca, 15e3078f, 13964e02.
- Publikálatlan leckék kész párral: 1b34f4af, 5c99fb32, c8cf25c7, 8ac9794a, f2266bb7 (szándékosan elrejtve, IRODALOM-JAV),
  f8ef62a3/3f3c2337/34f42964 (Angol 4 félévi), 016cba27/868bd45f/f7c9ab95 (Mesék 5).
- 5e6384cd: a job `error`, de a leckéje (d2043ac4) publikált → nincs teendő.

**D — teszt/belső forrás, nem tulajdonosi anyag → NEM fejezzük be (1 job + 9 árva térkép)**
- 0fb4afeb / lecke a69f003f (Informatika 9, forrás: `ls-2-lecke-keszites-hasznalat.md`, 09-14 szerver-újraindulás).
- Árva teszttérképek: 14eb23be, e5487fba, 9212548d (víz körforgása próbák), abc0bb31 (TESZT), 3d10f0b8, ce6fb679, fbeff4d8,
  26f803bb, fe0460f4 (09-07 `.md` források). A többi 76 árva térképnek kész párja van (pl. virágos növények → b422f96c).

**E — kész lecke gyakorlóbank nélkül (1)**: 2dc12886 „Matek – Összefoglaló” (4. o., 09-06, `experience` hiányzik,
5 ellenőrző blokk, 0 próbálkozás, 0 megtekintés).
  **12-05 frissítés (tulajdonosi döntés: újragyártás ~12 USD):** a lecke NEM rossz térképre címkézett — a c53973f8 a saját, helyesen
  kivonatolt térképe; a forrás (30 Viber-kép, `source_text` 9314 kar.) 7–8. o. geometria, a 09-06-i régi motor scope-modellje 4-et
  talált (`detail: "low"`), a qwen szerző 4. o. számtant hallucinált, a csak-ID fedettségi kapu átengedte (javítva aznap: `48e75b52`,
  #196). A `remake` 409 (csak error-jobra) és a térkép 4-es évfolyamát vinné; a from-map is. Helyes út: új feltöltés a forrással,
  kérés „7. osztályos szinten…”, utána a régi `a86a9207` fájl törlése. Lépések: `D:/tmp/felkesz-studio-utmutato.md` „E — újragyártás”.

**F — nyom nélküli megszakadt futás, nincs mentett anyag (2)**: 8a7b1b31 (11-26 feltöltés, „a végrehajtó megszakadt”, nincs
térkép/job), fc389f88 (11-05 webStudio, „egy oldal sem volt letölthető forrás”). Csak újra-beadással folytatható.

**G — ANGOL-4-FELEVI: KÉSZ, nem félkész.** Job 6667ebc4 `done/ok`, lecke e0eec2c2 publikálva 2026-12-03 03:36, 11/11 fejezet
kisfilm `ready`. A feladat-DB `ANGOL-4-FELEVI-UJRAGYARTAS` „blokkolt” állapota **elavult** → csak visszaolvasó ellenőrzés kell.

**H — kisfilm-hézag (461 fejezet)**: a `KISFILM-KODBOL-POTLAS` (folyamatban) viszi; itt nem duplikáljuk.

## 4. Befejezési terv és költség
Költségalap: élő telemetria, 2026-11-27 óta 18 sikeres futás: átlag 12,26 / medián 11,46 / max 25,15 USD
(lekérdezés q13; a GYAK-KVOTA-KOLTSEG ~12,5 USD-t mért); 34 napos alapvonal átlag 6,58 / p95 12,07 USD (`source/shared/run-budget.ts:36-43`,
árak `:14`). Bank-kör: P7C ≈400 USD / 115 lecke ≈ 3,5 USD/lecke (feladat-DB P7C-MARADEK-115). Kisfilm ≈0,042 USD/klip
(`docs/specs/2026-12-01-kisfilm-potlas-bukasok.md:4`: 380 klip 15,9 USD).

| Tétel | Teendő | Becslés (USD) | Tulajdonosi gomb? |
|---|---|---|---|
| A1 3f5a213f Biológia 9 | Stúdió **Újragyártás** (remake a mentett 6 PDF-ből; az aktuális motor már a gyakorlatias/változatos/nyelvkapus szabályokkal fut) → ügynöki visszamérés + kisfilm | 12 (7–25; 6 PDF miatt inkább felső) + ~0,4 kisfilm | **IGEN** (admin-session; nincs gépi admin-út) |
| A2 c1f48138 Verselemzés 6 | Stúdió **Újragyártás** (mentett terv + tulajdonosi utasítás) → visszamérés + kisfilm | 11 (7–25) + ~0,4 | **IGEN** |
| B a3f26576, 1ef863ff | Javaslat: **elvetés** (a régi leckék kézzel javítva); alternatíva újragyártás kisebb (≤8 fejezet) tervvel | 0 (vagy 2×12–25) | **DÖNTÉS-KELL** |
| C 7 job + 11 lecke | „Kész párral rendelkező piszkozatok törlése” köteg + egyedi elvetés (visszaállítható `recoveryState`) | 0 | igen (admin gomb), nem sürgős |
| D teszt | elvetés / hagyás | 0 | nem kötelező |
| E 2dc12886 | **döntve 12-05: újragyártás** — új feltöltés a forrással, 7. o. kéréssel (remake/from-map NEM), utána a régi fájl törlése | ~12 (7–25) | **IGEN** (tulajdonos indítja, az „A” admin-fiókkal) |
| F 2 futás | nincs mit folytatni; csak ha a tulajdonos újra beadja | 0 | — |
| G ANGOL-4 | lecke + 11 kisfilm visszaolvasása, feladat-DB → kész | 0 | nem |

**Összesen:** alap (A1+A2+E) = 12 + 11 + 12 + 2×0,4 kisfilm ≈ **35,8 USD** (sáv 3×7 … 3×25 + 0,8 = 21,8–75,8); B újragyártással +24–50 → legfeljebb ≈ **125,8 USD**.

## 5. Javasolt végrehajtási szeletek
1. **ANGOL-4 lezárás (0 USD):** e0eec2c2 + 11 kisfilm csak-olvasó ellenőrzése, feladat-DB állapot javítása (blokkolt → kész).
2. **A1+A2 újragyártás (≤~50 USD keret, tulajdonosi gomb):** a tulajdonos a Stúdió „Tananyag draft” listán megnyomja az
   Újragyártást a 3f5a213f és c1f48138 piszkozatra; ügynök: lecke-id, gyakorlati arány, nyelvkapu, kisfilm visszamérés.
3. **Takarítás + döntések (0 USD):** C/D köteg-elvetés gombja, B (elvetés vs. újragyártás) és E (bank vs. elrejtés) döntés.

DÖNTÉS-KELL: B két irodalmi újragyártás sorsa; E bank nélküli lecke; A1+A2 USD-keret jóváhagyása.
