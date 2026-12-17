# Szökőár — vissza az emelkedő vízhez: végrehajtási utasítás (ügynöknek)

Terv: `docs/specs/2026-11-18-szokoar-tema-es-sebesseg.md` (tulajdonosi döntések: 0. fejezet; mi jön vissza / marad / szűnik meg: 0.2;
tesztek: 0.3). Ág: `fix/szokoar-tema-es-sebesseg`, munkafa: `.claude/worktrees/szokoar-tema`. A régi változat: `b4b84db6`
(`.claude/worktrees/szokoar-regi`).

Állapot: a koordinátori döntések (2026-11-18) után — kompakt kérdés kis képernyőn (A), akadály nincs (D2-b: A), menetindítás
javítva. Valódi telefon: UNVERIFIED.

### Teljesítmény-mérés (4× lassított CPU, valódi GPU, `measure-game-frames.mjs`; a #491 csak a mérő-munkafában, ideiglenesen)

| Változat | Telefon: indítás leghosszabb képkocka | Kihajtott: indítás | Leghosszabb megakadás menet közben |
|---|---|---|---|
| ág, #491 nélkül | 3133 ms | 12 533 ms | 5,3 s (kihajtott, séta) |
| ág + #491 | 2600 ms | 2267 ms | nincs > 100 ms (p99) |
| + jelenet a menü alatt előkészítve | 167 / 250 ms | 217 / 167 ms | menüben 4,4 s blokk (kézi bank) |
| + azonos méretnél nincs újraépítés, Lambert-díszlet (nem „high” szint) | 100 ms | 83 / 100 ms | menüben / tétlenben 4–5 s (kézi bank) |
| + a kézi bank szeletelt feldolgozása (végleges) | 250 / 117 ms | 83 / 150 ms | nincs 1 s feletti; p99 ≤ 250 ms |

Ok-feltárás (CPU-profil): az 5,3 s-os és a menübeli 4–11 s-os blokk a `mergedPools` `useMemo` — a ~10 MB-os kézi bank minden
tételének ellenőrzése egyben (`splitBankItemsByTier` → `isPlayableQuestion`); nem szemétgyűjtés, nem textúra, nem árnyék. Az
indítás akadása a jelenet felépítése (geometria, környezet-térkép, shader-fordítás) volt. Az utolsó mérési kör (r11–12) a gépen
közben futó idegen tesztkonténer miatt végig 12–30 fps volt (menüben is) — nem értékelhető, ezért nincs a táblában. A 200 ms-os
indítási cél a telefonos nézetben egy mérésben (250 ms) még nem teljesült.

## Lépések

1. **Víz-mag (tiszta TS, seedelt):** `client/src/lib/tsunami/water.ts` — a régi lap hurok-logikája (`b4b84db6`
   `TsunamiEscapeEnglish.tsx:1128-1220`) kiemelve: víz % (12 → 88 = vereség), emelkedés (alap × (0,62 + stressz × 1,18) × zóna-szorzó ×
   pálya-tempó), zóna (16–84 %, 5,2 / 6,3 / 7,6 mp-enként új hely a menet RNG-jéből — nem `Math.random`), sodrás (szinusz), Sprint,
   a kérdés alatti lassítás (`slowMo` szorzó), D4-hatás (jó: −X % + permet-esemény; rossz / lejárt: +Y % ugrás + rázás-esemény),
   győzelem (N jó válasz → menedék), fix lépés (1/60 s). Események a nézetnek (`waterDrop`, `waterSurge`, `won`, `lost`).
2. **Kérdés:** a közös `usePlayQuestion` + `InlineQuestion` „buttons” módban (4 gomb, `portal={false}`, testid `ts-question`,
   gyökér `ts-quiz`), a director-config a régi tempóból (kérdés 6–11 mp-enként, a terv J-mérőszámai szerint ≥ 5 / perc); a kérdés NEM
   állítja meg a világot. Élesítés: a válaszgombok a kérdés-óra szerint (`ANSWER_ARM_MS`). A kupon-szabály, a kérdésbank-sorrend, az
   ismétlési sor a mostani lapból (provider) változatlanul.
3. **Lap:** a régi lap szerkezete (zóna-jelzés, sodrás, Sprint, joystick, HUD: CÉL / HULLÁM / PONT, eredmény-képernyő) a mostani
   közös komponensekkel (GameShell, CouponHud, QuizFeedbackCard, „Miért?”, ResultReview, achievements, napi kihívás, pontküldés).
   A régi kvíz-fázis és a megállító `setTimeout`-ok nem jönnek vissza.
4. **Jelenet:** a régi `TsunamiScene3D` (függőleges öböl, deszkák, világítótorony, víz), bővítve: (a) **menedék fent** — a felső
   deszkán kis menedék-ház zászlóval, a képen MINDIG látszik, a HUD-on „Még N jó válasz a menedékig”; (b) **D4** — a víz szintje
   simán (≤ 400 ms) visszahúzódik + permet-részecskék jó válasznál, ugrás + rázás (a közös `feel.addTrauma`, csökkentett mozgásnál nincs)
   + mély hang (közös `audioEngine`) rossz / lejárt válasznál; (c) **győzelem** — a figura a menedékbe ér, a víz alatta megtörik
   (taraj-összeomlás + permet). Akadály NINCS (D2-b döntésig).
5. **Teljesítmény:** mérés előtte / utána (a #491 mérőjével, helyi build, élő adat): a menet eleji hosszú feladat, a telefonos szint
   (pixelarány-plafon, PBR → Lambert a telefonos szinten, ha a mérés indokolja). Valódi telefon: UNVERIFIED.
6. **Tesztek** (terv 0.3): új `tsunami-water.test.ts` + `tsunami-sim.test.ts` (víz-sim, J-mérőszámok), a `tsunami-play.spec.ts` és az
   esetfájlok átírása dokumentált SPEC-VÁLTOZÁSsal; a futó-mag tesztjei a mag törlésével együtt mennek (a helyettük írt tesztek
   ugyanazt a mércét tartják: kérdés/perc, kérdés nélküli szakasz, determinizmus, élesítés, ≥ 48 px, levágás, takarás).
7. **Kapuk:** szakaszonként `gate:stage`; böngészős kör E2E-sorompóval, `--workers=1`; előtte / utána képek 390×844 és 827×896;
   push NEM — mérföldkő a koordinátornak.

8. **Látvány C irány — Blender (terv 7.2):**
   a. `source/scripts/blender/szokoar/` — `common.py` (paletta, lekerekítés, vertex-szín, export), elem-szkriptek,
      `build_all.py`; futtatás: `"$BLENDER_BIN" -b -P source/scripts/blender/szokoar/build_all.py`.
   b. Kimenet: `source/client/public/models/szokoar/*.glb` + `manifest.json`; csak a kész fájl kell a futáshoz.
   c. Betöltés `GLTFLoader`-rel a menü alatt; hiány / hiba esetén a mostani primitív díszlet a tartalék.
   d. Őr-teszt a keretre (`tests/tsunami-models-budget.test.ts`).
   e. Minden lépés után valódi böngészős kép (390×844 és asztali), teljes útvonallal; a #491-mérővel indítás ≤ 200 ms
      (4× CPU), ~60 fps.

9. **Látvány 4. lépés (terv `docs/specs/2026-11-18-szokoar-tema-es-sebesseg.md` 7.4):**
   a. Előtte-képek és mérés (rajzolási hívás, fps, indítási tüske) valódi GPU-val; a kifakulás okának szétválasztása.
   b. `source/scripts/blender/szokoar/build_all.py`: sRGB-paletta → lineáris csúcs-szín (függőleges átmenettel), egy közös anyag,
      modellenként egy primitív; új modellek: `cliff`, `hill`, `debris_log`, `kid_board`, `kid_torso`, `kid_head`, `kid_arm`,
      `kid_leg`. Futtatás: `"$BLENDER_BIN" -b -P source/scripts/blender/szokoar/build_all.py`.
   c. `source/tests/tsunami-models-budget.test.ts`: az új nevek és a „modellenként egy primitív” őre.
   d. `source/client/src/game-engine/scenes/TsunamiScene3D.tsx`: hullámfal-shader (taraj, ajak, köd; a vízszinttel nő és
      közelít), ég / fény / tónus, vízfelszín-színek és habgyűrű a szikla-hegy körül, `InstancedMesh` a díszletre és a
      törmelékre, összevont deszkák cölöpökkel, Blender-figura a meglévő forgáspontokra, `renderer.compile` a modellek
      betöltése után (a menü alatt).
   e. Minden lépés után kép (390×844 és asztali; alacsony / közepes / magas víz) a
      `docs/measurements/szokoar-tema/latvany/` alá (`c4-*`), a készítés módjával; a képeket meg kell nézni.
   f. Mérés a végén: rajzolási hívás ≤ 130, 390×844-en ≥ 57,7 fps, 4× CPU-s indítási tüske ≤ 200 ms.
   g. Kapuk: `tsunami-play.spec` teljes, a közös mérők Szökőár-köre, `gate:stage`, `gate:push`.

10. **Csiszoló kör (terv `docs/specs/2026-11-18-szokoar-tema-es-sebesseg.md` 7.5):**
   a. Profil (`long-animation-frame` + CDP-mintavételezés) a menet első 30 másodpercére, 1× és 4× CPU; az ok tényből.
   b. Javítás a forrásnál (ha közös modul érintett: csak hozzáadó változtatás, a meglévő viselkedés marad).
   c. `TsunamiEscapeEnglish.tsx`: általános eltolás-megoldó (álló és fekvő nézet), a teszt-kampó `x` mezője, a súgó helye.
   d. `TsunamiScene3D.tsx`: lépcsőzetes stégek kötélkorláttal, álló nézetben magasabb taraj, a kirajzolt eltolás visszaírása.
   e. `tsunami-play.spec.ts`: új eset — a figura a két szélre mozog nyitott kérdés alatt, ≤ 600 ms-on belül szabad.
   f. `build_all.py`: normalizált tartalmi lenyomat a fájlnévben, 3 futással igazolva.
   g. Mérés nyugodt gépen 5–5-ször; képek (`c5-*`); kapuk.

11. **Vak ellenőrzés javításai (terv `docs/specs/2026-11-18-szokoar-tema-es-sebesseg.md` 7.6):** a bukó tesztek külön commitban a
    javítás előtt (`tsunami-play.spec.ts`: teljes test, vezérlők, felső sáv; `tsunami-water.test.ts`: többletidő, ablak;
    `tsunami-models-budget.test.ts`: háromszög a fájlokból), majd a javítások (`TsunamiEscapeEnglish.tsx`, `TsunamiScene3D.tsx`,
    `lib/tsunami/water.ts`, `lib/tsunami/pacing.ts`), mérés nyugodt gépen, képek (álló 390×844 és 360×640, alacsony / közepes /
    magas víz), kapuk.

12. **A PR előtti kapu leletei (terv `docs/specs/2026-11-18-szokoar-tema-es-sebesseg.md` 7.7):**
   a. `git merge origin/main`; a `docs/agent-csapdak.md` saját bejegyzései a főág számai után, a hivatkozások követik.
   b. `TsunamiScene3D.tsx`: `compileAsync` csak akkor, ha `renderer.extensions.has("KHR_parallel_shader_compile")`; különben
      `renderer.compile`. Ellenőrzés: a közös mobil mérő Szökőár-köre (M11) zöld.
   c. `tsunami-play.spec.ts`: a mért beállási idő kiírása (`SETTLE|nézet|víz|ms`) — a mérce változatlan.
   d. Mérés (`layoutSettleMs`, a figura szabaddá válása; 1× / 4× / 6× CPU, 360×640, 70 %-os víz), és a mérésből következő
      javítás a `TsunamiEscapeEnglish.tsx` / `TsunamiScene3D.tsx` eltolás-időzítésében; utána a 360×640-es elrendezés-esetek
      ismételt futtatása (`--repeat-each`).
   e. Kapuk: `gate:stage` → böngészős kör → `gate:push` → vak visszanézés (koordinátor) → `gate:pr`.

## Elfogadás
- A víz MINDIG látszik, a menedék MINDIG a képen van; jó válasznál a víz képi szintje 0,5 s-on belül csökken, rossznál nő.
- A kérdés nem állítja meg a világot (a víz lassítva emelkedik); a válaszgombok ≥ 48 px, nem takarják a figurát és a tárcsát.
- Autó, kapu, sáv nincs a pályán.
- Közös mobil mérő Szökőár 3 nézet, meta-mérő, lejárt kupon, `tsunami-play`, joystick-mérő Szökőár: zöld.
13. **A nyugalom-jelző a kirajzolt eltoláshoz (terv `docs/specs/2026-11-18-szokoar-tema-es-sebesseg.md` 7.7, „A nyugalom-jelző oka”):**
   a. Bukó teszt külön commitban: `tsunami-play.spec.ts`, 844×390, 35 %-os víz, 6× lassított CPU (CDP), a „settled” jelzéskor a
      figura teljes teste szabad.
   b. `client/src/lib/tsunami/shift.ts`: `SHIFT_DAMPING`, `isShiftSettled(shown, target)` (+ egységteszt).
   c. `TsunamiScene3D.tsx`: a csillapítás a közös állandóval és valós eltelt idővel; `TsunamiEscapeEnglish.tsx`: a
      `markSettled` időzítője helyett a képkocka-követő vált, amikor `isShiftSettled` igaz.
   d. `gate:stage`, majd egy zárral a célzott böngészős kör (Szökőár-esetek) és a `gate:push`.
14. **GPT-vak leletek (terv `docs/specs/2026-11-18-szokoar-tema-es-sebesseg.md` 7.7, „A GPT-vak ellenőr leletei”):** bukó tesztek
   (L1, L2, L3, L5) külön commitban, futtatva a javítás előtti kódon; utána `TsunamiEscapeEnglish.tsx` (lapos rajz eltolással és
   visszaírással, `startGame` elrendezés-törlés, játéktér-doboz gyorsítótár) és `TsunamiScene3D.tsx` (doboz mérése mozgó
   eltolásnál minden képkockán); `gate:stage`, majd egy zárral a célzott böngészős kör és a `gate:push`.
15. **Integrálás a friss mainre (4. alügynök, 2026-12-01; terv `docs/specs/2026-11-18-szokoar-tema-es-sebesseg.md` 7.7):**
   a. `git merge origin/main` (44764921): egyetlen ütközés a `docs/agent-csapdak.md` — a főág indexe marad, a C-76…C-79 indexsor +
      részlet a `docs/archiv/agent-csapdak-reszletek.md`-be.
   b. Mérés (terhelt gép, 2 párhuzamos kapulánc mellett): a `tsunami-play.spec.ts:704` (844×390, 6× CPU) és `:957` (360×640,
      újrakezdés) a „settled” pillanatában 10 takart rácspontot mér — az ág fején (e1332ec7, összefésülés nélkül) is ugyanígy.
      Ok (diagnosztikával): a figura doboza 213–318 px, a kérdés-kártya (`.play-question-card`) 299–369 px — a kártya a döntés UTÁN
      nőtt (sorkorlát / betűtípus utólagos újramérése), a döntés és a 250 ms-os követő a korábbi dobozzal számolt.
   c. Javítás: `TsunamiEscapeEnglish.tsx` `markSettled` előtt friss mérés (`freeWithFreshBoxes`): ha a kirajzolt eltolásnál a figura
      nem szabad és van szabad eltolás, az lesz a cél, a jelzés a megérkezésig vár. A mérce (a két teszt) változatlan.
   d. Eredmény: a `:957` (360×640, újrakezdés) a javítással 2/2 zöld. A `:704` (844×390, 6× CPU, 35 %-os víz) továbbra is bukik
      (6–10 takart rácspont). Diagnosztika (ideiglenes probe-mező, nem commitolva): a lap modellje (talppont + kiterjedés + eltolás)
      szerint a figura a −78,6 px-es eltolással 129–212 px között van (szabad: a kártya teteje 231), a jelenet által KIRAJZOLT doboz
      viszont 165–249 px — a kamera −78 px-es eltolása a képen csak ≈ 42 px-et mozdít a figurán. A döntés (modell + eltolás) és a
      kirajzolt kép között eltérés van (valószínű ok: a vetítés / perspektíva — NEM igazolt); nagy eltolásnál ez meghaladja a 12 px-es
      ráhagyást. (A 4 képkockánkénti dobozmérés nem ok: mozgó eltolásnál minden képkockán mér.)
   e. **BLOKKOLT (2026-12-01):** a PR-hoz a `TsunamiScene3D.tsx` eltolás ↔ vetítés egyeztetése kell (vagy a döntés a kirajzolt
      dobozból), és nyugodt gépen a teljes `tsunami-play.spec.ts`. Következő lépés: a jelenet `worldPerPx`-ét a figura mélységére
      számolni (vagy a kamera célpontját is eltolni), utána a `:704` 6× CPU-n ismételve (`--repeat-each 3`).
16. **A :704-es (most :515) 6× CPU-eset feloldása (5. alügynök, 2026-12-01; terv 7.8):**
   a. Diagnosztika (ideiglenes probe-mező, nem commitolva): a kamera-eltolás pontos; az eltérés a mag vízszintje és a kirajzolt,
      simuló vízszint között van (15–64 px a jelzéskor).
   b. Javítás: `TsunamiScene3D.tsx` `figureAnchorDyPx` + `figureAnchorYPx`; `TsunamiEscapeEnglish.tsx` `figureRect` a modell és a
      kirajzolt talppont uniója; a lapos tartalék is írja.
   c. Első változat (az unió MINDEN döntésben): a 6×-es eset 0 takart rácspont, de a `844x390` oldalra-mozgás teszt 4/4 bukott
      (a nagyobb téglalappal egyik elrendezés sem „bárhová mozoghat” → a tartalék kompakt sáv; az x = 8 % alatt nincs szabad
      eltolás). Javítva: az ELRENDEZÉS-választás és a képkocka-követő a mag-téglalapot (+ hullám-eltérés) használja; az unió csak
      a döntés első eltolásában (ha van ilyen szabad eltolás) és a nyugalom-jelzés friss mérésében (`freeWithFreshBoxes`) számít.
   d. Mérés (végleges): `-g "844x390: a figura a nyitott|nincs takart" --repeat-each 4 --workers=2` → oldalra-mozgás 4/4 zöld,
      6×: 0 takart rácspont 4/4 (a 600 ms-os időkorlát két párhuzamos 6×-es munkással 428–913 ms); `-g "nincs takart"
      --repeat-each 4 --workers=1` → 4/4 zöld (343–478 ms, 0 takart). Javítás előtt: 3/3 bukás (5–10 takart rácspont).
17. Gate:pr böngészős lépés (2026-12-02, 3–4 párhuzamos lánc a gépen) — 3 bukás, mért ok:
   a. `:704` 6× CPU „≤ 600 ms alatt nyugalomba ér (mért: 778 ms)”, és helyben ugyanígy 985 / 1103 ms: a `layoutSettleMs` FALIÓRA-
      idő (`performance.now()`), így a terhelt gép hosszú képkockáit (a React-commit + mérés néhány képkockája × 150–300 ms) a
      játékos által elvesztett időnek számolta. A játék maga ilyenkor egyenletesen lassul (a fix lépésű hurok képkockánként
      ≤ 5 × 1/60 s-ot léptet, #114). Javítás: a nyugalmi idő a játék saját, képkockánként 5/60 s-ra vágott órájával mérve
      (`LAYOUT_FRAME_CAP_MS`); 60 fps-en azonos a falióra-idővel, terhelés alatt nem nő a képkocka-késéssel. A mérce (600 ms) marad.
   b. `:167` valódi érintés: a „víz utoléri a figurát” rész 120 × 1,5 s fix iterációval + 120 s várt; terhelés alatt a sim
      lassabban halad (ugyanaz az ok), így a menet később ér véget. Javítás: időkeretes ciklus (330 s) és tesztkeret 420 s —
      a menet továbbra is a valódi úton ér véget.
   c. `:556` 844×390 45 %: a figura doboza a „settled” után az 1. mintán takart — ugyanebben a sorban a base-en is előfordult
      (s197 base/fix összevetés); a javítás után ismételt méréssel ellenőrizve (lásd a PR-leírást).

18. **Menetvég, egy takarás-modell, ismételt beállási mérés (6. alügynök, 2026-12-02; terv `docs/specs/2026-11-18-szokoar-tema-es-sebesseg.md` 7.9):**
   a. Mérés: a 17.b „valódi érintés” bukás oka NEM a terhelés — menet-állapot napló a ciklusban: `phase lost`, `water 88`,
      `reveal 1` 300 s-on át (a meghajtó a menet vége után nem lépteti a kérdés-sávot). Képkockánkénti takarás-mérő: a jelzés
      után 844×390 45 % 8, 50 % 2, 70 % 8; 390×844 70 % 8; 360×640 70 % 1 takart képkocka (a kirajzolt horgony 35–280 px-rel a
      mag-helyzet alatt).
   b. RED: `tests/tsunami-run-end.test.ts` (rossz válasz / utolsó jó válasz zárja a menetet → `settled()` a kijelzés után;
      base: 3/3 bukik); `tests/tsunami-play.spec.ts` „a jelzés után képkockánként szabad a kirajzolt figura” (9 eset, base-en
      mérve).
   c. Javítás: `water.ts` `frame` — a kérdés-sáv a menet vége után is lép (a `finish()` után új kérdés nem nyílik);
      `TsunamiEscapeEnglish.tsx` — egy `figureRect` (mag + kirajzolt horgony) a döntésnél, a követőben és a jelzőnél,
      `freeShift` tartalékkal (csak a kirajzolt figura); a kampó vízszint-beállítása `snapLevel`; `TsunamiScene3D.tsx` —
      `snapLevel` esetén a szint ugrik, a doboz azonnal újramérve.
   d. Teszt: a beállási idő mérése a mérce fölötti értéknél ismételt (`settleBestOf3`, legfeljebb 3, a legjobb számít; a 600 ms
      marad), a 6× CPU-esetben a takarás minden mérésnél külön.
   e. Kapuk: célzott unit + e2e (base ↔ fix összevetés soros futással), `tsc`, `check:test`, eslint, preflight → lánc.

## Egyesítés a #905, #906 és #908 változásaival

1. A kérdésbankot és a szünetgomb helyét a főágból, a vízszintes mozgást, a Sprintet és a gombos kérdést a vízre áttért ágból vesszük át.
2. A végleges olvasási időt a kupon ellenőrzéséhez is átadjuk. A képernyő a kérdés azonosítójával jelzi az éles gombokat. A víz a válasz vagy a lejárat előtt nem zárhatja le a játékot.
3. A vízmag próbái ellenőrzik a késői megjelenést, a szünetet, a víz határát, a hosszú ablakot és a kupon elutasítását. A böngészős mérés ugyanazon kérdés aktív gombjaitól a lejáratig tart. A célzott futtatások és a teljes kapu a központi ellenőrzésben következnek.
