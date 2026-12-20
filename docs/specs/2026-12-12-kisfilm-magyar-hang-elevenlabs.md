# KISFILM-AKCENTUS-HANGCSERE — magyar narráció (#395)

A 2026. december 12-i tulajdonosi döntés szerint csak az ElevenLabs mondhatja a magyar részeket.
A korábbi mérés 10 Gemini/Aoede és 48 OpenAI/nova címkéjű filmet talált. Ez korábbi állapot, a darabszámot
és az újrahangosítás eredményét most nem mértük. Az akkori 6 USD felső határ nem jelent új futtatási engedélyt.

## Hatókör és elfogadás

1. Ha a gyártás környezeti beállítása hiányzik, ismeretlen, Gemini vagy OpenAI, akkor a
   `source/server/lesson-clips-tts.ts` az OpenRouter ElevenLabs hangját választja. Az 1–4. osztályban Vera,
   egyébként Csaba az első. Csak az ElevenLabs váltóhangja és közvetlen szolgáltatása lehet tartalék.
   A közvetlen ElevenLabs elsődlegesként is kérhető. A kikapcsolt hang és a tartalék tiltása érvényes marad.
   Ha nincs megfelelő hang, a fejezet vár. A régi szolgáltatók közvetlen adaptertesztjei megmaradnak.
2. Ha a `source/scripts/kisfilm-ujrahang.mts` külön engedéllyel fut, csak a megadott időtől készült,
   kész kódos filmek két pontos címkéje (`gemini/Aoede`, `openai/nova`) választható. Natív szakasz,
   címkézetlen, vegyes vagy már javított film kizárt. A záron belül a címkét és a szakaszokat újra ellenőrizni kell.
   Az első hibánál megáll. A #910 szerinti egyszeri rövidítés kerete és a felmerült díjak elszámolása megmarad.
3. A #907 beszédfelismerése, Astra és Opus modelljei, a #910 hangvágása, az idegen nyelvi hangok és a
   korosztályi hozzárendelés változatlanok. Nincs éles futtatás, adatírás vagy visszamenőleges gyártás.

## #918 – A kézi eszköz keretvédelme

Az OpenRouter ElevenLabs díja a kimondott szöveg hosszától függ. A hívások tartalékán felül minden szintézispróba karakterdíja férjen bele a meglévő plafonba. A záron belül a tárolt narrációval számoljunk. Rövidítés után újra ellenőrizzük a tényleges szöveget és a már elköltött összeget a hangkérés előtt. Natív szakaszt a kézi magyar út nem készít.
