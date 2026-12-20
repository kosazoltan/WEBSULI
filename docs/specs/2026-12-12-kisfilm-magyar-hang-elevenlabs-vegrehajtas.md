# KISFILM-AKCENTUS-HANGCSERE — végrehajtás

Terv: `docs/specs/2026-12-12-kisfilm-magyar-hang-elevenlabs.md`. A #910 utáni illesztés 2026. december 18-án.

1. A `source/tests/kisfilm-magyar-hang-elevenlabs.test.ts` a gyártási beállításokat, a két pontos címkét
   és a natív szakaszok kizárását ellenőrizze. A `kisfilm-ujrahang.test.ts` rögzítse a zárat és a #910 keretátadását.
   A szolgáltatótesztek explicit bemenettel továbbra is fedjék a régi adaptereket. A `lesson-clip-worker.test.ts`
   válaszméret-próbájában közvetlen ElevenLabs elsődlegest kell beállítani az ElevenLabs felismerő vizsgálatához.
2. A `source/server/lesson-clips-tts.ts` szűrje a gyártási beállítást. A `lesson-clips-providers.ts` felismerése
   maradjon a főági. A `lesson-clips-voice.ts` közös kiválasztási feltételét a `source/scripts/kisfilm-ujrahang.mts`
   a listázáskor és a zár alatt is alkalmazza. A címkézetlen kiterjesztés és a hibán átugrás kimarad.
3. A `source` könyvtárban a gyors ellenőrzés parancsa
   `node --import tsx --test tests/kisfilm-magyar-hang-elevenlabs.test.ts`. Elvárt kilépés 0, minden eset sikeres.
   Az újrahangosítási és szolgáltatóteszteket a teljes ellenőrzés előtt külön is mérni kell.
   A `git diff --cached --check 2c1237f70` kimenete legyen üres. Nincs éles ellenőrzés.

## 2026. december 18-i helyi mérések

- A kiválasztó függvény bevezetése után a célzott teszt 4/5. A régi Gemini-beállítás még a Gemini, OpenAI,
  ElevenLabs sort adta. A beállítás javítása után 5/5, kilépési kód 0.
- A `source` könyvtárban a `node --import tsx --test --test-name-pattern='the script pins|the script filters|cost cap reserves' tests/kisfilm-ujrahang.test.ts`
  parancs 3/3 sikeres ellenőrzéssel zárult, kilépési kód 0. Ez a szkript szerkezetét és a költségtartalékot ellenőrzi.
- A teljes kapu, a további szolgáltatótesztek és a tényleges hangminőség ellenőrzése függőben marad.
  A címkézett filmek darabszámát és állapotát újra kell mérni bármely külön engedélyezett futtatás előtt.

A #918 két észrevételéhez a kisfilm-ujrahang tesztben ellenőrizzük az 1400 karakteres példát, a számok kimondott hosszát és szűk keretnél a nulla hanghívást. A lesson-clips-code modulban és a kézi parancsban a közös szolgáltatói egységárral számoljunk, és minden felvétel előtt vizsgáljuk meg a maradékot. Csak helyettesített hívásokat használjunk.
