# SESSION-EGY-ELO — egyetlen élő WEBSULI-session, a relé új sessionje LÁTHATÓAN nyílik

**Feladat:** SESSION-EGY-ELO (szülő: SESSION-RELAY)
**Dátum:** 2026-12-01
**Állapot:** terv

## Mért hiba (12-01)

A relé 09:40-kor új sessiont indított a gateway-en át (`uj-session.mjs`), de a Desktop nem hozta előre, és nem is nyitotta meg →
a tulajdonos nem látta, hogy a munka folytatódik, ezért kézzel új chatet nyitott. Két session fejlesztett párhuzamosan
(ugyanarra a PR-re 2 lánc + 3 merge-ciklus, K5d kétszer tervezve). Az új session ráadásul más modellen indult (a gateway
alapértelmezése, nem a régi sessioné). A második élő sessiont semmi nem jelezte: a `session-archive.sh` cwd = repó + cím
alapján szűr, a home-cwd chatet nem látja.

## Cél

1. `uj-session.mjs`: az új session a régi session modelljét / szolgáltatóját örökli (state.db `sessions` sora,
   `--inherit <id>`, alap: `HERMES_SESSION_ID`), beszédes címet kap („WEBSULI fejlesztés — relé <dátum>”), és a bizonyított
   indulás után a Desktopban MEGNYÍLIK: `hermes://open/<session-id>` (mérve: a Desktop-napló `[deeplink] delivered open/<id>`).
   `--no-open` kikapcsolja. A JSON-kimenet `opened` mezője mutatja.
2. `session-atvetel.mjs`: átvétel — ez a session (vagy `--to`) lesz az egyetlen író; a `aktiv-session.txt` szerinti másik
   session futó köre és sorban álló promptjai a gateway-en át törlődnek (`prompt.cancel`), a session archiválódik, a cronok
   átirányulnak. `--dry-run` mellékhatás nélkül.
3. `session-start.md`: ha a folytonosság-plugin „MÁSIK ÉLŐ SESSION”-t jelez (Hermes-agent 276a62b99), előbb átvétel vagy
   megállás — párhuzamos fejlesztés tilos.

## Nem-cél

- A régi session OS-folyamatainak (lánc, merge-one) automatikus leölése — nem rendelhetők sessionhöz; a kimenet jelzi.

## EARS-elfogadás

- WHEN a relé új sessiont indít, THEN a `session.create` a régi session modelljét és szolgáltatóját, valamint címet kap.
- WHEN az új session indulása bizonyított és nincs `--no-open`, THEN a `hermes://open/<id>` link megnyílik.
- WHEN egy másik session az élő író, THEN `session-atvetel.mjs` leállítja a körét, archiválja, és ezt a sessiont jegyzi be.
- WHEN az átvevő maga az élő író, THEN nincs mellékhatás („already-owner”).
