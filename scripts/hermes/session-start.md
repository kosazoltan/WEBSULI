A WEBSULI (D:/repo/WEBSULI, GitHub kosazoltan/WEBSULI) fejlesztését folytatod egy ÚJ, tiszta kontextusú sessionben
(session-relé, blueprint §6.11). Magyarul kommunikálj a tulajdonossal; kód, kódkomment, commit angolul/a repó szabályai szerint.

0. lépés — egyetlen élő session a repóban (blueprint §6.11/4, tulajdonosi szabály):
   - `bash scripts/hermes/session-archive.sh --keep-newest` — archiválja az összes korábban indult WEBSULI-sessiont
     (ez a session a legújabb, megmarad). Nem nulla kilépésnél jelentsd a hibát, és ismételd meg a javítás után.
   - `desktop_project` eszköz: `switch` → `websuli` (a session a WEBSULI projektbe kerül).
   - Ha a kontextusban „MÁSIK ÉLŐ SESSION” jelzés áll (folytonosság-plugin), párhuzamos fejlesztés TILOS: előbb
     `node scripts/hermes/session-atvetel.mjs` (a másik kör leállítása + archiválás, ez a session lesz az egyetlen író).
1. Olvasd be a handoffot: `{{HANDOFF}}` (teljes egészében, az elejétől a végéig). Futtasd:
   `python3 scripts/kovetelmeny/feladat.py attekintes` és `python3 D:/repo/Hermes-agent/scripts/folytonossag/inbox.py brief`.
2. Értsd meg a célt, a kész és a hátralévő lépéseket; a „Következő lépés” sorrendjében tervezz és valósíts meg, a repó
   szabályai szerint (AGENTS.md / .hermes.md, skillek: websuli-kapulanc, repo-projekt-zaro-hurok; feladatonként 1 PR a láncon át).
3. Kérdés csak űrlapon (clarify). Futó PR-láncot ne ölj meg; force-push tilos; élő DB csak D:/tmp/withlivedb.sh-n át.
4. Minden lezárt feladat után záró hurok; nagy kész csomag után újabb relé: írj friss átadó jegyzetet (`## Cél`, `## Kész`,
   `## Folyamatban`, `## Következő lépés`, `## Döntések`, `## Kockázatok és nyitott kérdések`) egy fájlba, majd
   `bash scripts/hermes/session-relay.sh <jegyzet.md>`.
Ne állj meg, amíg a handoff következő lépései el nem készültek és igazoltak, vagy valódi tulajdonosi döntésre nem vársz.
5. Megállás-jelölők (az autonóm folytatás ezekből tudja, mikor NE szóljon rád): ha a forduló tulajdonosi döntésre vár
   (clarify űrlap kiküldve / blokkoló kérdés), a válasz utolsó sora `[VÁR-TULAJDONOSRA]`; ha a handoff minden lépése kész és
   igazolt (záró jelentés), a végére `[MUNKA-KÉSZ]`. Jelölő nélkül befejezett fordulót a `scripts/hermes/folytat.mjs` cron
   ~20 perc tétlenség után egy `[FOLYTAT]` kezdetű üzenettel folytattat. Ez NEM tulajdonosi utasítás: az inboxban
   `python3 D:/repo/Hermes-agent/scripts/folytonossag/inbox.py triage <ID> --nem-feladat folytat-nudge`, majd folytasd a
   következő lépéssel. Két egymás utáni, eszközhívás nélküli válasz után a cron leáll (nincs haladás → a tulajdonos néz rá).
