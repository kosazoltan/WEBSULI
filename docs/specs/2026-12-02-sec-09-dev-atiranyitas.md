# SEC-09 — A régi HTML-anyag ne fusson a websuli.vip eredetén (2026-12-02)

Szülő: BIZTONSAGI-AUDIT (`docs/security/2026-12-02-biztonsagi-audit.md`, SEC-09, közepes; review #771).

## Probléma
A `source/vercel.json` a `/dev/:path*` útvonalat REWRITE-tal proxyzza a Renderre, így a `https://websuli.vip/dev/:id`
címen a régi (feltöltött / generált) HTML-anyag a websuli.vip eredetén fut; a Render-válasz CSP-je `'unsafe-inline'` /
`'unsafe-eval'` szkriptet enged, `sandbox` nélkül. Ha egy ilyen anyag rosszindulatú szkriptet tartalmaz, és egy bejelentkezett
admin a websuli.vip-es címen nyitja meg, a szkript az alkalmazás eredetén fut (localStorage, azonos eredetű munkamenetes API).

## Mért tény
A SPA a tananyagot mindig a külön eredetről tölti: `client/src/pages/Preview.tsx:81`
`${materialOrigin}/dev/${id}`, a `materialOrigin` élőben `https://websuli-api-eu.onrender.com` (`/api/config`). A websuli.vip-es
`/dev/` útvonalat az alkalmazás nem használja (csak régi, kívülről megosztott linkek érhetik el).

## Döntés
- A `/dev/:path*` rewrite helyett ÁTIRÁNYÍTÁS (307, `permanent: false`) ugyanarra a Render-címre: a régi linkek működnek, a
  tartalom viszont a külön (Render) eredeten fut, ahol a websuli.vip munkamenete és tárhelye nem érhető el.
- A lekérdezési rész (pl. `?lt=` tanulói token) a Vercel-átirányításon változatlanul átmegy.

## Elfogadás
- A `vercel.json`-ban nincs `/dev/` rewrite; van `/dev/:path*` → `https://websuli-api-eu.onrender.com/dev/:path*` átirányítás.
- Élő ellenőrzés a telepítés után: `curl -sI https://websuli.vip/dev/<id>` → 307, `Location: https://websuli-api-eu.onrender.com/dev/<id>`.
