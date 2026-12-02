# SEC-05 — Biztonsági fejlécek a websuli.vip SPA-n (Vercel) (2026-12-02)

Szülő: BIZTONSAGI-AUDIT (`docs/security/2026-12-02-biztonsagi-audit.md`, SEC-05, közepes).

## Probléma (élőben mérve, passzív `curl -D -`)
`https://websuli.vip/` (a Vercel szolgálja a React SPA-t, köztük az `/admin` felületet): csak HSTS és
`Access-Control-Allow-Origin: *`. Nincs keretezés-tiltás (`X-Frame-Options` / CSP `frame-ancestors`), `X-Content-Type-Options`,
`Referrer-Policy`. Az API-válaszokon (Render, Helmet) ezek megvannak; a `vercel.json` csak a `/lesson/(.*)`-ra ad CSP-t.

## Döntés
A `source/vercel.json` `headers` új szabálya minden NEM átírt (nem `/api/`, `/auth/`, `/dev/`) útvonalra:
- `X-Frame-Options: SAMEORIGIN` és `Content-Security-Policy: frame-ancestors 'self'; object-src 'none'; base-uri 'self'`
  (csak keretezés / plugin / base — szkriptet, stílust, kapcsolatot NEM korlátoz, így a SPA nem törhet);
- `X-Content-Type-Options: nosniff`; `Referrer-Policy: strict-origin-when-cross-origin`.
A `/lesson/(.*)` saját szigorú CSP-je marad (két CSP-fejléc metszete érvényes; az új a lecke-CSP részhalmaza).
A `/api/`, `/auth/`, `/dev/` válaszai a Render fejléceit viszik (a `/dev/` régi HTML-anyag saját profilja érintetlen).
A változás repóbeli fájl, a Vercel a merge utáni telepítéssel alkalmazza (nem felületi beállítás).

## Elfogadás
- A `vercel.json` globális szabálya a négy fejlécet adja, a `/api/`, `/auth/`, `/dev/` kivételével.
- Élő ellenőrzés a telepítés után: `curl -D - https://websuli.vip/` → a négy fejléc megvan.
