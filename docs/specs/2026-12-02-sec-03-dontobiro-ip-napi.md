# SEC-03 — Döntőbíró: IP-nkénti napi plafon (2026-12-02)

Szülő: BIZTONSAGI-AUDIT (`docs/security/2026-12-02-biztonsagi-audit.md`, SEC-03, magas).

## Probléma (mért)
A `POST /api/lessons/arbiter` nyilvános, anonim végpont fizetős modellt (Opus 5.5, tartalék GPT-6.1 Sol) hív. Korlátok: IP-nként
60 kérés / 15 perc és egy GLOBÁLIS napi 2000-es keret (`ARBITER_DAILY_LIMIT`). 60 / 15 perc = 5760 / nap / IP > 2000: egyetlen
IP kb. 8,5 óra alatt a teljes napi keretet elfogyasztja (a gyorsítótár-kulcs a válaszszöveget is tartalmazza, a véletlen
válasz mindig fizetős hívás). Hatás: napi ~2000 fizetős hívás költsége, és aznapra minden tanuló nyitott válaszának
AI-ellenőrzése leáll.

## Döntés
- Új, IP-nkénti NAPI korlát: 100 kérés / 24 óra / IP a meglévő 60 / 15 perc mellé. Review #790: egy kérés legfeljebb 2
  fizetős hívás (elsődleges + tartalék, mindkettő külön globális foglalással), így a legrosszabb eset 200 fizetős hívás / IP / nap
  = a globális keret 10%-a (az első változat 200 kérést engedett = 400 hívás = 20%).
  Egy NAT mögötti osztály (≈30 tanuló, néhány nyitott válasz fejenként) belefér; a döntőbíró a kliensben csak javíthat
  (`bestVerdict`), 429-nél a determinisztikus pontozó ítélete marad — a korlát nem rontja a tanuló eredményét.
- A korlátok egy modulban (`server/arbiter/limits.ts`), az `index.ts` onnan köti be.

## Elfogadás
- Egy IP a napi korlát után 429-et kap, a 15 perces korlát változatlan.
- Egyetlen IP legfeljebb a globális napi keret 10%-át foglalhatja.
