# P-054 J8b — böngészős web-push e2e: valódi feliratkozás, tárolás, küldés-oldal helyi push-szolgáltató-utánzaton

Feladat-DB: P-054 (J8 folytatása). Függés: #791 (`feat/or-j8-push-e2e`, a küldéskori őr `server/push-delivery.ts`) — ez az ág
arról ágazik. Tulajdonosi döntés (2026-12-02, űrlap): „Igen, legyen böngészős teszt is (lassabb CI)”.

## Mérés (spike, 2026-12-02, Playwright 1.57, Windows)
- Alap headless (`chromium-headless-shell`), új kontextus: `Notification.permission` = `denied`, `pushManager.subscribe` →
  `AbortError: Registration failed - permission denied` (a `grantPermissions(["notifications"])` és a CDP
  `Browser.setPermission push` sem segít — a Playwright kontextusa inkognitó-szerű, ott a Push API tiltott).
- Tartós profil (`launchPersistentContext`) + `channel: "chromium"` (új headless mód): engedély `granted`, a feliratkozás
  VALÓDI — végpont `https://jmt17.google.com/fcm/send/…`, `p256dh` / `auth` kulcsokkal.
- Valódi küldés a Google push-szolgáltatására: HTTP 201, de a fej nélküli böngésző 20 s alatt NEM kapta meg (a teszt-Chromium
  GCM-csatornája nem él) → a küldés-oldalt helyi utánzaton mérjük, a böngésző `push` eseményét CDP
  `ServiceWorker.deliverPushMessage` váltja ki.
- Lelet: a `jmt17.google.com` végpontot a feliratkozási allowlist (`server/lib/push-endpoint.ts`) elutasítja (400) — a
  Chromium-alapú (nem Chrome) böngészők feliratkozása élesben is elbukhat. Élesben a bővítés tulajdonosi döntés
  (DÖNTÉS-KELL); ez a PR csak e2e-módban (`WEBSULI_E2E=1`) engedi a `PUSH_E2E_EXTRA_HOSTS` gazdanevét.

## Megoldás
- `server/lib/push-endpoint.ts`: `isAllowedHost` a `PUSH_E2E_EXTRA_HOSTS` (vesszős lista) gazdáit CSAK `isE2eMode()` mellett
  fogadja el; HTTPS továbbra is kötelező. Éles (nem e2e) folyamatban a változó hatástalan (egységteszt).
- `playwright.config.ts`: a futás eleji teszt-VAPID-pár (`web-push generateVAPIDKeys`, `E2E_VAPID_PUBLIC/PRIVATE`; a
  workerek öröklik) → webszerver `PUBLIC_VAPID_KEY` / `PRIVATE_VAPID_KEY`; `PUSH_E2E_EXTRA_HOSTS=jmt17.google.com`. Titok nincs
  a repóban (a pár futásonként új).
- `tests/push-subscribe-browser.spec.ts`: tartós profil + új headless; Notification-engedély a kontextusban; az alkalmazás
  saját service workere; `pushManager.subscribe` a szerver `/api/push/vapid-public-key` kulcsával; `POST /api/push/subscribe`
  → a sor az eldobható e2e-DB `push_subscriptions` táblájában (azonos kulcsok); küldés a szerver `deliverPush`-ával
  (küldéskori őr) és a `web-push` valódi titkosításával/VAPID-aláírásával egy helyi push-szolgáltató-utánzatra (a valódi végpont
  útvonalán): `aes128gcm`, `TTL`, `vapid t=…, k=…` (k = szerver kulcs, ES256-aláírás a kulccsal ellenőrizve, `aud` = a valódi
  végpont origója); a böngészőben CDP `deliverPushMessage` → a SW `push` kezelője értesítést mutat (`getNotifications`);
  végül `POST /api/push/unsubscribe` törli a sort.

## Nem fedett (és miért)
A titkosított csomag böngészőbeli visszafejtése (a valódi szolgáltatón át érkező push) — a fej nélküli teszt-Chromium nem
fogad valódi push-t (mérve fent); a titkosítás→visszafejtés láncot a #791 node-tesztje (RFC 8291 visszafejtés) fedi.
