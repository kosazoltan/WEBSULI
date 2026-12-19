# KISFILM-NYELVI-NATIV-HANG — nyelvi leckék kisfilmjeiben az idegen nyelvű szegmenseket natív hang olvassa fel

**Feladat:** KISFILM-NYELVI-NATIV-HANG (szülő: KISFILM-HANG-TERMESZETES)
**Dátum:** 2026-12-03
**Állapot:** terv
**Alap:** a `feat/kisfilm-hang-elevenlabs` ág (KISFILM-HANG-TERMESZETES: ElevenLabs v4 Turbo OpenRouteren, Csaba/Vera) — az ág
még nincs a mainen (a lánca kétszer idegen, izoláltan zöld tesztfájlon bukott), ezért EGY PR-ban megy ezzel a változással.

## Tulajdonosi hibajelentés (2026-12-03, szó szerint)

„hiba: a nyelvleckék kisfilmjeiben az angol kifejezéseket magyarul olvassa fel ami ügye nem angol. megoldás csak a nyelvi
tananyagoknál mindig egy natív amerikai hang olvassa fel az angol kifejezéseket tagolva legyen a hang a nyelvekhez!!”

Kiegészítő utasítás (12-03): „ellenőrizd hogy az elkészült nyelvi filmek helyesek-e és javítsd” — a nyelvi kisfilmekre felülírja
a „kész kisfilmek maradnak” szabályt (audit + újrahangosító szkript; a tömeges futtatás a merge/élesítés után a fő sessioné).

## Mért ok

- A kódos kisfilm narrációja lépésenként EGY hangkérés a magyar narrátorral (`speakChecked(step.say, voice)`), előtte a
  `spokenHu` magyar kiejtés-átalakító a teljes szövegre fut. A forgatókönyv-prompt nem ismeri az idegen nyelvet, a `say` csak
  szöveg — így az angol szót (pl. „apple”, „Good morning”) a magyar hang magyarosan olvassa, a „3 apples”-ből „három apples” lesz.
- Élő előszűrés (fő session, 12-03): ~37 angol lecke, 286 kész kisfilm (251 kódos, 35 videós) érintett.

## Cél (EARS)

1. Nyelvkonfiguráció (`shared/clip-lang.ts`): tantárgykulcs (`subjectKeyOf`) → idegen nyelv: `angol` → `en`/`en-US`, natív
   ElevenLabs amerikai hang, OpenAI angol tartalékhang + angol utasítás; `nemet` (`de-DE`), `francia` (`fr-FR`) bejegyzés
   OpenAI-tartalékkal (natív ElevenLabs-hang env-ből: `LESSON_CLIP_NATIVE_VOICE_DE` / `_FR`; az `_EN` felülírja az alapot).
   WHEN a lecke tantárgya nem idegen nyelv, THEN semmi nem változik (prompt, hang, költség bájtra azonos).
2. Struktúrált jelölés: nyelvi leckénél a forgatókönyv-prompt egy kiegészítő blokkot kap: minden idegen nyelvű kifejezés
   `[en]…[/en]` címkében. A szerver szigorú elemzővel (nem találgatással) a címkét eltávolítja: a tárolt `say` tiszta szöveg
   (felirat, hosszkorlát, ábra-időzítés változatlan), a szegmensek a lépés `langSpans` mezőjébe kerülnek
   (`[{from,to,lang}]`, karakter-eltolás a `say`-ben). Hibás címke (be nem zárt, egymásba ágyazott, üres, más nyelv) → javító
   kör a meglévő hibalistával. A címke nélküli nyelvi forgatókönyv elfogadott (nincs mit natívan felolvasni).
3. Hang: a magyar szegmenseket a magyar narrátor (Csaba/Vera, a meglévő lánc), az idegen szegmenseket a NATÍV hang olvassa,
   „tagolva”: lassítva (`tempo` 0,9), előtte/utána 300 ms szünettel, mondatzáró írásjellel; a szegmensek mp3-ai ffmpeg-gel
   egy lépés-hanggá fűzve. A felirat a tiszta `say`, a szóidők (whisper) a kész, összefűzött hangból jönnek → szinkron marad.
4. A `spokenHu` a jelölt idegen szegmenst NEM alakítja (szám, mértékegység, képlet).
5. Tartaléklánc idegen szegmensre: OpenRouter ElevenLabs natív hang → OpenAI angol hang (angol utasítással) → közvetlen
   ElevenLabs (csak kulccsal, natív hang). SOHA nem magyar hang (Csaba/Vera/Aoede/nova magyar utasítással); ha egyik sem
   érhető el, a lépés (és a fejezet) sikertelen.
6. Hangkapu: a jelölt lépésnél a magyar felismerő eltérése az idegen szegmens betűszámával korrigált (a magyar rész hibája
   számít), így az angol szó nem okoz felesleges fizetős újrapróbát.
7. KISFILM-HANG-EGYSEG: az egységesítés a jelölt szöveggel hangosít újra (az idegen szegmens natív marad).

## Nem-cél

- Videós (`shots`) kisfilm gyártási útja (hibrid módban az angol tárgy a videós útra menne): ott a jelenet-szöveg más úton
  készül; az audit a 35 videós nyelvi kisfilmet jelenti, az újrahangosítás a kódos kisfilmekre készül (DÖNTÉS-KELL a videósokra).
- Az élesítés (Render env) és a tömeges újrahangosítás élő futtatása — a merge után a fő session.

## Audit + újrahangosítás (12-03 kiegészítés)

- `source/scripts/kisfilm-nyelvi-audit.mts` (csak olvas): a nyelvi tantárgyú leckék kész kisfilmjei; kisfilmenként egy olcsó
  modellhívás (JSON): van-e idegen szegmens (→ magyar hang olvasta = HIBA), angol nyelvhelyesség, tartalmi helyesség,
  képernyő ↔ narráció egyezés, és a JAVASOLT jelölt `say` lépésenként. Kimenet: `AUDIT.md` + `.json`, költségnapló.
- `source/scripts/kisfilm-nyelvi-ujrahang.mts`: az audit JSON-ból a kódos kisfilm `say`-ét (szükség esetén javított szöveggel)
  és `langSpans`-ét veszi, a jelenet/ábra változatlan, CSAK a hang készül újra (`revoiceCodeClip`). Idempotens (a már natív
  szegmenses kisfilm kimarad), megszakítható (állapotfájl), költségnapló, `--dry`, `--cap`. Élő írás csak `--write`-tal.

## Nyelvkapu (12-05 kiegészítés — tulajdonosi szabály, akcentus-tilalom)

Tulajdonos (2026-12-05, szó szerint): „az angol hang ne olvasson magyar szöveget, mert az úgy akcentusos, és magyar hang ne
olvasson angolt, mert az is akcentusos lesz” — ugyanígy német / francia.

Mért kockázat (a 12-03-i audit `D:/tmp/kisfilm-nyelvi/audit.json`, 276 kisfilm, 2035 egység, hálózat nélkül újramérve): a
modell jelölése után 43 kisfilm 184 egységében maradt jelöletlen angol / francia szó a magyar részben (pl. „he, she és it”,
„Gyakori hiba: she play”, „am, is vagy are”), 1 egységben magyar mondat került `[en]` címkébe („Minden történésnek oka van”).

Cél (EARS) — determinisztikus, hálózat nélküli kapu (`shared/clip-lang-gate.ts`) a jelölt narráción, MINDEN szintézis előtt:

8. (a) WHEN egy jelölt idegen szegmens (`[en]` / `[de]` / `[fr]`) magyar-specifikus betűt tartalmaz (angol: áéíóöőúüű; német:
   áéíóőúű — az ä ö ü ß német; francia: áíóöőúű — az é è ê à ç… francia) vagy gyakori magyar funkciószót (a, az, és, hogy, nem,
   is, egy, ez, mint, vagy… szóhatárral; a nyelvben is létező szavak — angol a / is / mint, francia a / de / te / mi — kivéve),
   THEN a kapu hibát ad.
9. (b) WHEN a jelöletlen (magyar) szövegben a lecke nyelvének gyakori funkciószava áll (angol the / are / you / I / my / what /
   do / does / this / that / please / thank / hello…; német der / die / das / ich / und / ist…; francia la / les / je / est / tu /
   il…; szóhatárral, a magyarban is létező szavak — is, a, has, be, le, ma, mit, ja, du, hat — nélkül), a nyelv saját betűje
   (német ä ß; francia à â ç è ê ë î ï ô ù û œ), vagy a kisfilm MÁSHOL jelölt kifejezése jelöletlenül (a lecke saját
   kifejezéslistája: a jelölt szegmensek, amelyekben nem-magyar írásmódú szó vagy funkciószó van), THEN a kapu hibát ad.
10. Indokolt kivételek (nincs téves riasztás): számjegy nem betű; többszavas idegen szegmensben a nagybetűs szó név
    („My name is Péter.”); a magyar „I.” (római szám) és „az I betű” nem az angol „I”; jövevényszó-lista (café…); a magyar
    alakú kifejezés („December 24”) nem kifejezéslista-tétel.
11. Gyártás (kódos kisfilm): WHEN a kész forgatókönyv (rövidítés után) a kapun elbukik, THEN EGY célzott újrajelölő hívás megy
    a hibás lépésekkel és a hibaszöveggel (csak címke változhat, a szöveg betűre azonos — más válasz elutasítva); IF utána is
    hibás, THEN a fejezet `nyelvkapu: <n>. lépés: …` okkal bukik (napló + hibalista), hang NEM készül. A rövidítő kör kimenete
    nem vezethet be új kapuhibát (különben az eredeti szöveg marad).
12. Hanglánc (utolsó védvonal): a natív szegmenses hang (`nativeSegmentSpeech`) a kapun elbukó szöveget egyik hangnak sem
    küldi el (`nyelvkapu:` hiba) — így az újrahangosítás és az egységesítés is védett.
13. Újrahangosító szkript: kapuhibás kisfilmre nincs terv (kihagyva, a sértések naplózva). Audit-szkript: a kapuhibás egység
    jelölési probléma (`<i>: nyelvkapu: …`, egy célzott újrajelölés), a jelentés összesítője és táblázata a sértéseket
    egységenként listázza (régi audit-JSON-ra is, `--report-only`).
