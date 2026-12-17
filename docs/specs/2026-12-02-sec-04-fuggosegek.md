# SEC-04 — Futásidejű függőségek ismert CVE-i (nem törő frissítés) (2026-12-02)

Szülő: BIZTONSAGI-AUDIT (`docs/security/2026-12-02-biztonsagi-audit.md`, SEC-04, magas).

## Probléma (mért)
`npm audit` (source): 2 kritikus, 23 magas, 32 közepes, 1 alacsony; a trivy és az osv-scanner egyező. Interneten elérhető,
futásidejű csomagok DoS / megkerülés CVE-kkel: `body-parser`, `path-to-regexp`, `ws` + `engine.io` + `socket.io-adapter`
(nyilvános rt-kapu), `compression`, `follow-redirects`, `lodash`, `dompurify`, `proxy-addr`.

## Döntés
- `npm audit fix --package-lock-only` (force NÉLKÜL — csak a semver-tartományon belüli frissítés), és a közvetlen `ws`
  függőség `^8.23.1`-re emelése (kisverzió). Eredmény: 58 → 24 sebezhetőség, kritikus 2 → 0, magas 23 → 10.
- A maradék 10 magas tétel törő (major) frissítést igényel (zod 3→4, nodemailer, pdfjs-dist, vite, socket.io-client ws,
  canvas / tar telepítési lánc): külön tétel SEC-04b. A `pdfjs-dist` JS-futtatási CVE-je ellen minden hívás
  `isEvalSupported: false`-szal fut (`client/src/components/ReactPdfViewer.tsx:60`, `server/studio/*`).
- Őr-teszt: a lockfájl futásidejű csomagjai nem eshetnek vissza a javított verzió alá.

## Elfogadás
- `npm audit`: 0 kritikus; a fenti futásidejű csomagok javított verzión; a teljes tesztkör zöld.
