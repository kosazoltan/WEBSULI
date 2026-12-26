# Pótlás – nyitott hibák – végrehajtás

Terv: docs/specs/2026-12-26-potlas-nyitott-hibak.md · Ág: `potlas/2026-12-26` (az `integracio/2026-12-26` ágra épül)

1. **Kliens és HTML:** H1, H2, H10.
2. **Értesítések:** H3, H4.
3. **Stúdió:** H5–H9.
4. **Feliratkozás:** H11 – `server/subscribe-email.ts` (aláírt token, `POST /api/subscribe-email/confirm`), `storage.confirmExtraEmail`,
   `/feliratkozas` oldal, párbeszédablak „nézd meg a postaládád” állapota.
5. **Teszt:** tételenként RED → GREEN a meglévő tesztfájlokban (`mobil-kozmetika`, `push-delivery`, `resend-webhook`, `quote-gate`, `lesson-split`,
   `subscribe-email`, a bankjavító tesztje, `kisfilm-nyelvi-*`), böngészős teszt a `/feliratkozas` oldalra.
6. **Leltár:** `docs/potlas-leltar-2026-12-26.md` – tételenként állapot és bizonyíték.
7. **Ellenőrzés:** `check`, `check:test`, `lint`, racsni, `build`, `test:learning-db`, érintett böngészős tesztek, `gate:push`.
