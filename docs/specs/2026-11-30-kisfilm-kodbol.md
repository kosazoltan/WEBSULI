# KISFILM-KODBOL — kódból (Three.js) készülő fejezet-kisfilm a WEBSULI-ben

Tulajdonosi kérés (2026-11-30, kötelező): a három jóváhagyott kódos demó (`D:/tmp/kisfilm-html/v2-1-4/` — 1–4. évfolyam, fényes
3D játékvilág, érmék, szintlépés; `v3-5-8/` — 5–8., sötét tengerészkék milliméterpapír, a 9+. fontjai és feliratstílusa, borostyán / türkiz / piros,
kiemelkedő 3D csempék, kamera-utazás a táblák között, figura / pasztell / játék-UI nélkül (`JELENTES-V3.md`); `v2-9plus/` — 9–12., filmes
mozgógrafika, mélységi tipográfia, 3D térkép, részecskék) stílusában a WEBSULI maga gyártson kisfilmet. Költség (mért,
`D:/tmp/kisfilm-html/JELENTES.md`): a videós kisfilm ≈0,69 USD/fejezet, a saját jelenet-DSL-es kódos kisfilm ≈0,01–0,05 USD/fejezet.

## Elvek
- **Biztonság:** a modell SOHA nem ír böngészőben futó kódot. Egy JSON jelenet-idővonalat ír, amelyet szigorú (zod `.strict()`)
  séma és tartalmi validátor ellenőriz; a saját Three.js lejátszónk rajzolja. Minden szöveg sima szöveg (HTML, markdown, webcím tilos).
- **Tanítás elsőként (a jóváhagyott v3 10 soros szerkezete):** kérdés → fogalmak → szabály → miért → bizonyítás → kidolgozott
  példa → egyszerűsítés / legegyszerűbb alak → gyakori hiba → összefoglaló; 7–10 lépés, a kisfilm legfeljebb 75 mp. Minden
  lépéshez saját, a kimondott szóhoz időzített ábra tartozik. A szereplők nem mutatkoznak be.
- **Időzítés (a v3 ismert gyengéje: ±0,3 s becslés):** lépésenként külön hangfájl → a lépéshatár MÉRT; a lépésen belül mért
  szóidő (`words`), ahol a szolgáltató ad ilyet, különben a karakterarányos becslés.
- **Hang:** Gemini TTS Aoede, tartalék OpenAI Nova, kisfilmenként egy hang (a meglévő `speakChecked` + `unifyVoice`, #691/#695/#702).
- **Változatosság:** 18 előre definiált grafikai változat (sávonként 6): paletta, témavilág, kiemelő grafika, ábra-skin, áttűnés,
  tipográfia. A választás determinisztikus (lecke + fejezet), a szomszédos fejezetek MINDEN tengelyen különböznek, a változat
  a korosztályhoz illik (1–4 játékos játékvilág, 5–8 érett, 9–12 filmes).
- **Lejátszó:** a Three.js külön, lustán betöltött csomagrészben (a leckeoldal nem nő), felirat a hanghoz szinkronban, mobil
  minőség-visszaesés (izzás ki, kisebb pixelarány). A Safari-őr (`tests/no-lookbehind-client.test.ts`) érvényes.

## Szeletek (egy PR / szelet, lánccal)
1. **K1 — DSL + séma + változatok** (`shared/clip-scene.ts`, `shared/clip-variants.ts`): `codeClipSchema` (v3), tartalmi
   validátor (`codeClipProblems`), a lépés-ábra kimondott szóhoz kötött felfedési ütemezése (`revealSchedule`), 18 változat és
   a determinisztikus, szomszéd-ismétlés nélküli választás (`codeClipVariantFor`). Tesztek: ≥15 különböző változat, sávonként ≥5,
   szomszédos fejezet minden tengelyen eltér, sáv-illeszkedés, a séma a futtatható kódot / HTML-t / ismeretlen mezőt elutasítja.
2. **K2 — kliens lejátszó** (`client/src/lesson-runtime/clips/code/`): a DSL három sávstílusban (a demókból átvett világ- és
   UI-elemek), `React.lazy` + dinamikus `import("three")` → külön csomagrész; felirat a hanghoz; minőség-lépcső; a meglévő
   kisfilm-UI (fejezetgomb, „Kisfilmek lejátszása”) a v3 kisfilmet is nyitja; Playwright-füstteszt fixture-jelenettel.
3. **K3 — szerveres gyártás** `LESSON_CLIP_MODE=video|code|hybrid` (alap: `video`, a próba sikeréig változatlan): tanító
   forgatókönyv → JSON-jelenetek a meglévő szövegmodellel (validálás + javító kör), Aoede-hang lépésenként (időzítés a hang
   hosszából), tárolás: JSON + hang (MP4 nincs), költségnapló. A korábbi videós kisfilm a v3 JSON `fallback` mezőjében marad
   (a médiája nem lesz árva).
4. **K4 — próba:** élő leckéből sávonként egy (3 lecke, ≤5 USD) kódos kisfilm; a nyilvános API-n Playwright-tal igazolva, hogy
   lejátszódik (képernyőképek `D:/tmp/kisfilm-kodbol-pilot/`); csak sikeres próba után `LESSON_CLIP_MODE=code` a Renderen.

## A jelenet-DSL (v3)
```
{ v: 3, kind: "code", band: <DesignThemeId>, family: "play"|"studio"|"cinema", variant: <változat-azonosító>,
  title, steps: [ { role, say, audio?, ms?, words?, visual } ] (7–10), fallback?: <v2 kisfilm> }
```
- `role` (ebben a sorrendben, ismétlődhet): `hook` (első, `title` ábrával) · `terms` · `rule` · `why` · `proof` · `example` ·
  `simplify` · `mistake` · `recap` (utolsó, `recap` ábrával). Kötelező: hook, terms, rule, why, example, mistake, recap.
- Plafonok (K3/K5 mérés után, a kód `CODE_CLIP_LIMITS`): lépésenként 100 / 130 / 140 karakter, összesen 700 / 900 / 900 (play / studio / cinema), a hang összesen ≤ 75 mp.
- `visual` (zárt lista): `title`, `statement`, `formula`, `equation`, `steps`, `compare`, `mistake`, `bars`, `fraction`,
  `numberLine`, `groups`, `timeline`, `cycle`, `recap`. Minden mező hossza / darabszáma korlátos; szám csak véges.
- Tartalmi kapuk (a v2-vel közösek): csak a fejezet számai, nincs HTML / markdown / webcím, nincs bemutatkozás.
- Szinkron: az ábra elemei akkor jelennek meg, amikor a narráció kimondja az elemhez tartozó első szót (`revealSchedule`);
  ha a szó nem hangzik el, egyenletes eloszlás a lépés hosszán.
