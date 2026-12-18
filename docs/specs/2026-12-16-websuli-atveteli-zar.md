# WebSuli átvételi zár ellenőrzése (#891)

Az első kódcommit (aef02c7f0) csak a scripts/hermes/session-atvetel.mjs fájlt érintette. Az akkori docs/specs alatt az unknown_execution és az aktiv-session.lock kezelésére nem találtunk önálló előzetes tervet. Ez a terv a mostani zárjavításra vonatkozik.

## Cél és határ

A scripts/hermes/session-atvetel.mjs minden tulajdonosírást a projekt saját kizárólagos zárával védjen. A source/tests/hermes-session-relay.test.ts ideiglenes Hermes könyvtárban vizsgálja a határeseteket. A gateway, az archiválás, a cron és a többi projekt viselkedése nem változik. Éles átvételt nem végzünk.

## Elfogadás

- Ha a zár több mint 120 másodperces, szabályos PID és UUID tartozik hozzá, a folyamatpróba ESRCH hibát ad, és a zár változatlan, akkor a kizárólagos helyreállító átveheti.
- Ha a zár friss, olvashatatlan, sérült, közben megváltozik, a folyamat él vagy állapota bizonytalan, akkor az átvétel 7-es kóddal álljon meg. A helyreállító csak a saját őrfájlját távolítsa el.
- Ha még nincs tulajdonos, a bejegyzéshez is kell a zár. Az azonos tulajdonos ne írja újra az állományt. A száraz próba ne írjon fájlt.