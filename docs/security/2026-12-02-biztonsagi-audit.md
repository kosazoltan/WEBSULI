# WEBSULI biztonsági audit — 2026-12-02 (BIZTONSAGI-AUDIT)

Tulajdonosi kérés: „végezz biztonsági auditot a teljes programra, hogy ne tudják kívülről feltörni”.
Hatókör: `source/server` (Express API + Socket.IO rt), `source/client` (React SPA), `source/shared`, CI (`.github/workflows`),
éles konfiguráció (`source/vercel.json`, `render.yaml`) és a git-történet.

Módszer és korlátok:
- Éles rendszer ellen CSAK passzív olvasás: HTTP-fejlécek (`curl -D`), publikus végpontok belépés nélkül
  (`/api/config`, `/api/health`, `/robots.txt`, egy `/dev/:id`), az éles JS-bundle letöltése és titokkeresése. Terheléses /
  fuzz / brute-force / injekciós próba élesen NEM volt.
- Aktív próba csak helyben (helyi Express-példány, ugyanaz a middleware-lánc, ld. SEC-02).
- Eszközök: `gitleaks detect --redact` (történet + munkafa + éles bundle), `trivy fs --scanners vuln,secret,misconfig source`,
  `osv-scanner` (`source/package-lock.json`), `npm audit --json`, `actionlint`, `rg` célzott kódkeresés, a meglévő
  route-leltár (`tests/support/route-inventory.ts`, `tests/admin-route-guard.test.ts`).
- Titok értéke sehol nem szerepel: lelet = fájl + sor + típus (+ commit).

## Összesítés

| Súlyosság | Darab | Leletek |
|---|---|---|
| kritikus | 1 | SEC-01 |
| magas | 3 | SEC-02, SEC-03, SEC-04 |
| közepes | 3 | SEC-05, SEC-06, SEC-09 |
| alacsony | 2 | SEC-07, SEC-08 |

Súlyosság-skála: **kritikus** = kívülről, hitelesítés nélkül, azonnal kihasználható, és teljes rendszer/infrastruktúra-
hozzáférést vagy adatvesztést adhat; **magas** = kívülről hitelesítés nélkül kihasználható, a szolgáltatás egészét
(elérhetőség, költség) érinti; **közepes** = kihasználás feltételhez kötött vagy a hatás részleges; **alacsony** =
mélységi védelem hiánya / információszivárgás csekély hatással.

Minden lelet külön feladat-DB tétel (`python scripts/kovetelmeny/feladat.py tetel SEC-<NN>`), szülő: BIZTONSAGI-AUDIT.

## Leletek

### SEC-01 — Titkok a nyilvános git-történetben (KRITIKUS)
- Bizonyíték (`gitleaks detect --no-banner --redact`, 30 találat a történetben; a repó `PUBLIC` — `gh repo view`):
  - `GITHUB_PRIVATE_KEY.txt:1` — `private-key`, commit `b15c9eb3` (2025-12-13; „Test SSH deploy”), egy 1652 karakteres teljes
    privát kulcs; törölve `ca854b41`-ben, de a történetben elérhető.
  - `HOSTINGER-API-TOKEN-SETUP.md:5`, `:38`, `MCP-SETUP-COMPLETE.md:44`, `MCP-CONFIG-FIXED.md:23`, `add-mcp-config.ps1:45`,
    `setup-mcp-hostinger.md:26`, `:47` — `generic-api-key` (Hostinger API-token, 48 karakter), commit `b9612259` (2026-01-12).
  - `GITHUB-SECRETS-SSH-KEY-FIX.md:14`, `GITHUB-ACTIONS-DEPLOYMENT-FIX.md:41`, `GITHUB-SECRETS-SSH-KEY-EXPLAINED.md:10,17` —
    kulcsrészletek (1–3 sor, `...`-tal csonkítva; önmagukban nem használhatók, de a fenti teljes kulcsot megerősítik).
  - A jelenlegi fában (`gitleaks --no-git`) csak tesztfixtúrák (pl. `tests/support/rt-harness.ts:54`, `tests/design-assets.test.ts:36`)
    és tároló-kulcsnevek (`seenHistory.ts:10`) — hamis pozitív. Az éles JS-bundle-ben (4 fájl) nincs találat.
- Kihasználhatóság: bárki klónozhatja a nyilvános repót és kiolvashatja a történetet. Ha a kulcs még érvényes a Hostinger VPS-en
  (authorized_keys / deploy key) vagy a Hostinger-token nincs visszavonva: VPS- és fiókhozzáférés (DNS, szerverek).
- Javítás: kódból nem javítható → **DÖNTÉS-KELL** (lépések a jelentés végén). Történet-tisztítás (`git filter-repo`) csak a
  visszavonás UTÁN, opcionálisan (a már kiszivárgott titkot nem teszi újra titokká).

### SEC-02 — Hitelesítés nélküli 150 MB-os JSON-feldolgozás hamis sütivel (MAGAS)
- Kód: `source/server/index.ts:318-327` + `source/server/lib/body-limits.ts:40` (`needsLargeBody`): a 150 MB-os parser a
  POST/PUT/PATCH `/api/admin/`, `/api/studio/`, `/api/html-files` kérésekre fut, ha a kérés `Cookie` fejlécében szerepel a
  `connect.sid=` szöveg — a süti érvényességét senki nem nézi, és a parser a munkamenet / Passport / admin-őr ELŐTT fut.
- Helyi reprodukálás (ugyanaz a middleware-lánc, 40 MB JSON, `/api/admin/backups/import`):
  `cookie=none → 413, parsedBytes=0` vs `cookie=connect.sid=forged → 401, parsedBytes=41943051, +232 MB RSS`.
  150 MB-os testtel néhány párhuzamos kérés kimeríti a 2 GB-os Render-példányt (teljes API-kiesés: leckék, játék, rt).
- A 2026-09-05-i audit ezt „elfogadott maradék felület”-nek írta (`docs/specs/audit-4day-fixes-2026-09-05.md` §5); a mért
  memóriahatás alapján nem elfogadható.
- Javítás: a nagy parser csak a munkamenet + Passport UTÁN, hitelesített admin felhasználónak fut; mindenki más az 1 MB-os
  parsert kapja (413). PR: ld. feladat-DB SEC-02.

### SEC-03 — Nyilvános döntőbíró: egy IP kimeríti a napi fizetős keretet (MAGAS)
- Kód: `source/server/arbiter/routes.ts` (`POST /api/lessons/arbiter`, anonim, Origin-allowlist), `source/server/arbiter/arbiter.ts:14-17`
  (`ARBITER_MODEL = claude-opus-5-5`, `ARBITER_DAILY_LIMIT = 2000` globális), `source/server/index.ts:394-400`
  (`arbiterLimiter`: 60 kérés / 15 perc / IP).
- Számolás: 60 / 15 perc = 5760 kérés / nap / IP > 2000 → egyetlen IP kb. 8,5 óra alatt elfogyasztja a teljes napi keretet.
  A gyorsítótár-kulcs a válaszszöveget is tartalmazza, így véletlen válaszok mindig fizetős hívást indítanak. Az Origin-fejlécet
  szkript tetszőlegesen beállítja. Hatás: napi ~2000 Opus-hívás költsége (+ a tartalék-modell foglalása) és a tanulók
  nyitott válaszainak AI-ellenőrzése aznapra leáll (determinisztikus pontozóra esik vissza).
- Javítás: IP-nkénti NAPI plafon a döntőbírón (osztálynyi NAT-ot is kiszolgál, de a globális keret legfeljebb töredékét
  foglalhatja). PR: SEC-03.

### SEC-04 — Futásidejű függőségek ismert magas CVE-kkel (MAGAS)
- `npm audit` (source): 2 kritikus, 23 magas, 32 közepes, 1 alacsony; `trivy`: 2 kritikus, 27 magas; `osv-scanner` egyező.
- Interneten elérhető, futásidejű és javítható (nem törő frissítéssel): `body-parser` (DoS: érvénytelen limit / záró bájtok),
  `path-to-regexp` (ReDoS), `ws` / `engine.io` / `socket.io-adapter` (DoS — az rt-kapu nyilvános), `compression` (memóriaszivárgás),
  `qs` (DoS), `nodemailer` (cím-allowlist megkerülés), `zod` (memória-kimerítés), `follow-redirects` (hitelesítő fejléc
  szivárgás), `lodash`, `dompurify` (közepes).
- Nem kihasználható nálunk (indoklással): `proxy-addr` kritikus (IPv4-mapped IPv6 *alhálózat*-bizalom; nálunk
  `trust proxy = 1` hop-szám + saját `client-ip.ts`), `cross-spawn` kritikus (Windows batch-fájl indítás, csak fejlesztői eszköz).
- Törő frissítést igénylő (`zod` 3→4, `nodemailer` 9→10+, `pdfjs-dist` 3.11→6, `vite` 6→8, `socket.io-client`, `drizzle-kit`,
  `madge`): külön tétel **SEC-04b**. A `pdfjs-dist` JS-futtatási CVE-je (rosszindulatú PDF) ellen minden hívás
  `isEvalSupported: false`-szal fut (`client/src/components/ReactPdfViewer.tsx:60`, `server/studio/pdf-page-render.ts:42`,
  `server/studio/document-source.ts:123`) — enyhítve.
- Javítás: `npm audit fix` (force nélkül) + teljes tesztkör. PR: SEC-04.
- SEC-04b állapot (2026-12-02, `npm audit --omit=dev` a SEC-04 lockfájlján: 9 magas, mind főverzió-váltás):
  - `ws` (socket.io-client → engine.io-client `~8.21.0`): SEC-04b-1, `overrides` (az audit „socket.io-client@4.2.0” javaslata visszalépés). PR #793.
  - `nodemailer` 9 → 10.6.2: SEC-04b-2. PR #794.
  - `zod` 3 → 4.6.7 (+ drizzle-zod 0.8, zod-validation-error 5, @hookform/resolvers 5): SEC-04b-4, ~40 sor kód (6 API-törés). PR #797.
  - `pdfjs-dist` 3.11 → ≥ 4.2: SEC-04b-3 BLOKKOLT — a `@react-pdf-viewer/core` 3.12 (2023 óta nincs kiadás) peer `pdfjs-dist ^2 || ^3`;
    előbb megjelenítő-csere kell (tulajdonosi döntés: a default-layout eszköztár funkciói). Enyhítve: `isEvalSupported: false`.
    A `tar` / `@mapbox/node-pre-gyp` magas tétel a pdfjs 3 opcionális `canvas` láncán jön (telepítéskori), a pdfjs-cserével tűnik el.
  - `nanoid` 2.1.11 (hunspell-asm 4.0.2 alatt): SEC-04b-5 — nem kihasználható (a hívás `nanoid(45)`, fix pozitív méret; a CVE
    negatív / nem egész méretet kíván); a hunspell-asm 4.0.2 a legfrissebb.
  - Fejlesztői (nem `--omit=dev`): `vite` 6 → 8, `drizzle-kit`, `madge` — nem futásidejű, külön tétel.

### SEC-05 — A websuli.vip SPA-HTML biztonsági fejlécek nélkül (KÖZEPES)
- Passzív élő mérés (`curl -D - https://websuli.vip/`): csak `Strict-Transport-Security: max-age=63072000` és
  `Access-Control-Allow-Origin: *`; NINCS `Content-Security-Policy` / `X-Frame-Options` (keretezés), `X-Content-Type-Options`,
  `Referrer-Policy`. Az API-válaszokon (Helmet) ezek megvannak; a `source/vercel.json` `headers` csak a `/lesson/(.*)`-ra ad CSP-t.
- Hatás: az admin- és játékfelület idegen oldalba keretezhető (clickjacking; a `SameSite=Lax` süti miatt a keretben nincs
  bejelentkezett admin, ezért közepes), MIME-szaglás, a teljes URL Referer-ként kimegy.
- Javítás: `vercel.json` globális fejlécek: `X-Frame-Options: SAMEORIGIN`, CSP `frame-ancestors 'self'; object-src 'none';
  base-uri 'self'` (szkriptet nem korlátoz → törés nélkül), `X-Content-Type-Options: nosniff`, `Referrer-Policy`. PR: SEC-05.
  A deploy a merge után a Vercelen automatikus (repóbeli fájl, nem felületi beállítás).

### SEC-06 — Nyilvános e-mail-feliratkozás megerősítés nélkül + felsorolás (KÖZEPES)
- Kód: `source/server/routes.ts:1642-1680` (`POST /api/subscribe-email`): bármely címet feliratkoztat megerősítés (double
  opt-in) nélkül; a már feliratkozott címre eltérő választ ad („Ez az email cím már fel van iratkozva”, 400) → felsorolható,
  ki iratkozott fel (szülők / gyerekek címei).
- Hatás: harmadik fél címére kéretlen levelek a WEBSULI domainről (levélhírnév, GDPR-hozzájárulás hiánya), feliratkozók
  felsorolása. CSRF-token + IP-korlát van, de a token nyilvánosan lekérhető.
- Javítás (1. lépés, későbbi SEC-06 javító-PR — ez az audit-PR csak dokumentál, a `routes.ts:1677-1678` ma is eltérő 400-as
  választ ad): egységes válasz duplikátumra (felsorolás megszüntetése). A megerősítő levél (double opt-in) adatséma-
  és levélfolyamat-változás → külön szelet **SEC-06b** (a SEC-06 javító-PR-ra épül).

### SEC-09 — Régi HTML-anyag a websuli.vip eredetén is fut (`/dev` rewrite) (KÖZEPES)
- Kód: `source/vercel.json:31-34` a `/dev/:path*` útvonalat rewrite-tal (nem átirányítással) proxyzza a Renderre, így a
  `https://websuli.vip/dev/:id` címen megnyitott régi HTML-anyag a websuli.vip eredetén fut; a válasz CSP-je
  (`source/server/index.ts:207-232`) `'unsafe-inline'` / `'unsafe-eval'` szkriptet enged, `sandbox` nélkül; a HTML-t a
  `source/server/routes.ts` `app.get("/dev/:id")` adja vissza.
- Hatás: ha egy importált / generált HTML-anyag rosszindulatú szkriptet tartalmaz, és egy bejelentkezett admin a websuli.vip-es
  címen nyitja meg, a szkript az alkalmazás eredetén fut: eléri a localStorage-ot és az azonos eredetű, munkamenetes API-t.
  Feltételhez kötött (rosszindulatú anyag + admin megnyitása) → közepes.
- Javítás: a főeredetű elérés megszüntetése — a `/dev/:path*` rewrite helyett átirányítás a külön (Render) eredetre, vagy a
  `/dev/*` válaszra `Content-Security-Policy: sandbox allow-scripts …` (az eredet elválasztása). PR: SEC-09.

### SEC-07 — Admin-belépés: időzítéses fiók-felsorolás, csak IP-alapú korlát (ALACSONY)
- Kód: `source/server/auth.ts:143-157`: ismeretlen e-mailnél bcrypt nélkül azonnal válaszol, ismertnél `bcrypt.compare` fut
  (~50–100 ms) → az admin-cím időzítéssel kitalálható. `loginLimiter` (`index.ts:383`) csak IP-kulcsú (10 / 15 perc).
- Hatás: célzott (elosztott) jelszópróbálgatás könnyebb; a Google-belépés + engedélylista miatt alacsony.
- Javítás: ismeretlen címre is álhash-összevetés (állandó idő). PR: SEC-07.

### SEC-08 — 5xx-válaszok belső hibaszövege (ALACSONY)
- Kód: ~56 helyen `res.status(500).json({ message: err.message })` (pl. `routes.ts:1711`, `:1774` nyilvános `/api/html-files*`);
  a szűrő (`index.ts:463-468`) tiltólistás: csak `Failed query:`, `does not exist`, `violates` szövegre cserél.
  Kapcsolódási hiba (`ECONNREFUSED`, `connect ETIMEDOUT <ip>`), `relation`, `column`, `syntax error`, Neon-hibaszöveg átjut.
- Javítás: a szűrő bővítése a DB / hálózati / stack-jellegű mintákra. PR: SEC-08.

## Területenkénti felmérés (14 terület)

1. **Hitelesítés és munkamenet — megfelelő (+SEC-07).** `connect-pg-simple`, süti `httpOnly`, `secure` (éles), `sameSite: lax`,
   24 h (`auth.ts:107-133`); belépéskor `req.session.regenerate` (`auth.ts:225`, `:299`; játékos: `player/session.ts:30`), kilépéskor
   `session.destroy` + `clearCookie` (`auth.ts:312-326`); login/logout Origin-allowlist (`auth.ts:269`); admin = jelző ÉS
   engedélylista ÉS nem tiltott (`lib/admin-access.ts:177`); OAuth state + PKCE, return-to őr (`tests/auth-return-to.test.ts`).
2. **Jogosultság / IDOR — megfelelő.** A route-leltár (294 regisztráció) a valódi router-veremből generált: minden `/api/admin`,
   `/api/studio` végpont láncában `isAuthenticatedAdmin` (`tests/admin-route-guard.test.ts`), minden őr nélküli végpont
   indokolt `PUBLIC_ENDPOINTS` listán (93 tétel); dinamikus 9-szerepű mátrix eldobható DB-n (`tests/admin-authz-matrix-db.integration.ts`).
   Kézi szúrópróba: lecke-olvasás csak `publishedAt` mellett (`studio/lesson-routes.ts:62,95,126`), gyakorlás/kupon/ismétlés
   a munkamenet saját `userId`-jére szűr, játékos-végpontok `requirePlayer`/`requireOwnData`. A `html_files`-nak nincs
   publikálatlan állapota (minden anyag szándékosan nyilvános).
3. **Injekció — megfelelő.** SQL: Drizzle paraméterezett `sql```; nyers `.query(` interpolációk csak konstansokat / `$n`
   helyőrzőt fűznek (`player/account-store.ts:277`, `memory/admin-routes.ts:39`, `db-advisory-lock.ts:69`); `sql.raw` csak
   konstans + `Math.floor(ms)` (`lesson-clips-db.ts:19-20`). Parancs: csak `execFile`/`exec`-tömb argumentumokkal
   (`lesson-clips-providers.ts:260,365`, `lesson-clips-tts.ts:93`), shell nélkül; ffmpeg-bemenet szerver által generált ideiglenes fájl.
4. **XSS — részben megfelelő (+SEC-09).** `dangerouslySetInnerHTML` csak DOMPurify-allowlistes SVG-n (`shared/illustration-svg.ts:112-130`:
   script/foreignObject/use/a/animate/set/style/href tiltva, `javascript:`/`data:`/külső `url(` elutasítva) és a shadcn chart CSS-én;
   lecke = adat, React-renderelés, szigorú CSP a `/lesson/*`-on (`vercel.json`); régi HTML-anyag a külön eredeten
   (`websuli-api-eu.onrender.com/dev/:id`, élőben ellenőrzött CSP) a websuli.vip sütiket nem éri el, DE a `vercel.json` `/dev/:path*`
   rewrite-ja ugyanezt a websuli.vip eredetén is kiszolgálja — maradó kockázat: SEC-09. Hiányzó SPA-fejlécek: SEC-05.
5. **SSRF — megfelelő.** Külső letöltés csak `studio/safe-fetch.ts`-en: https, 443-as port, nincs URL-hitelesítő, DNS-feloldás után
   IP-ellenőrzés (privát/link-local/CGNAT/IPv6-beágyazott tartományok tiltva) és a feloldott címre rögzített kapcsolat; mind admin-
   végpont. Nyilvános SSRF-felület: push-feliratkozás → `lib/push-endpoint.ts` host-utótag-allowlist. Google TTS fix hoszt.
6. **Fájlfeltöltés — megfelelő (+SEC-02).** Nincs multer; feltöltés base64 JSON-ként, csak admin-útvonalon; ZIP (DOCX/PPTX/ODP)
   kibontás előtt méretkapu (`studio/web-document.ts` `guardZip`, #592); dokumentum-letöltés 15 MB plafon (`safe-fetch.ts`
   `DOCUMENT_MAX_BYTES`). A nagy parser hitelesítés előtti futása: SEC-02.
7. **CSRF / CORS / fejlécek — megfelelő az API-n, hiányos a SPA-n (SEC-05).** CORS: allowlist, hibás eredet 403
   (`index.ts:95-114`, preflight azonos szabállyal); CSRF-token az írásokon, Origin-allowlist a token nélküli végpontokon
   (`lib/origin-guard.ts`, `tests/origin-guard-order.test.ts`); Helmet + HSTS preload + COOP/CORP az API-n (élőben ellenőrzött).
8. **Rate limit és AI-költség — SEC-03.** Valódi kliens-IP (`lib/client-ip.ts`: Vercel-titok / Cloudflare-tartomány / socket),
   login 10/15 perc, TTS három korlát, feliratkozás, kommentek, Próba, eredmény-levél korlátjai. Nyilvános fizetős modellt csak
   a döntőbíró indít (gyártás, web-kutatás, kisfilm, TTS-gyártás admin). A nyilvános `/api/tts` a nem hivatalos, ingyenes
   Google Translate TTS (60/15 perc/IP) — költséget nem okoz.
9. **Websocket / rt — megfelelő.** Egyszer használható jegy (`realtime/ticket.ts`, `POST /api/rt/ticket` Origin + IP-korlát),
   Origin/Sec-Fetch-Site őr a kézfogáson és a névtéren (`gateway.ts:136-144`, `:225`, `:252`), `maxHttpBufferSize` 4 KB,
   kapcsolat-plafon összesen és IP-nként, üzenetenkénti token-vödör, `cookie: false`, állapot-visszaállítás kikapcsolva.
   Az engine.io/ws DoS-CVE: SEC-04.
10. **Titkok — SEC-01.** Történet: SEC-01; fa: csak fixtúra; kliens-bundle: csak `VITE_*` kapcsolók (`ADVENT_CALENDAR`,
    `ENABLE_GAME_TEST_HOOKS`, `ENABLE_RUNTIME_PROBE`, `LESSON_STREAK_BADGE`, `RESULT_OUTBOX_ENABLED`), az éles bundle gitleaks-tiszta;
    naplók: a `res.json` naplózó csak metaadatot ír (`index.ts:471+`).
11. **Függőségek — SEC-04.**
12. **CI/CD és ellátási lánc — megfelelő.** `actionlint`: 0 hiba; minden harmadik féltől származó action SHA-ra rögzítve; nincs
    `pull_request_target`, nincs `${{ github.event.* }}` shell-interpoláció; legkisebb jog (`contents: read`; auto-review:
    `pull-requests/issues: write` titok nélkül); a `RENDER_API_KEY` csak `push: main` / ütemezett / kézi futásban
    (`render-settings.yml`), fork-PR nem éri el.
13. **Adatvédelem — megfelelő (+SEC-06).** Naplóban e-mail csak `maskEmail`-lel (`auth.ts:145`, `player/*`), tanulói azonosító
    aláírt token, játékos-végpontok e-mail nélkül / maszkolva, adatletöltés és fióktörlés csak sajátra. Feliratkozás: SEC-06.
14. **Prompt-injekció — megfelelő, maradék kockázattal.** A döntőbíró rendszerüzenete a gyerek válaszát ADATNAK nyilvánítja
    (`arbiter/arbiter.ts:49`), kimenete sémára ellenőrzött (`parseArbiterVerdict`); a gyártásban a forrás „ADAT, nem utasítás”
    keretben megy (`studio/step-io.ts`, `run-step.ts`), a modellnek nincs titokhoz / írási eszközhöz hozzáférése (web-kutatás:
    csak `web_search` + `web_fetch`, admin indítja), a kimenet sémán + tisztítókon + kapukon megy át, publikálás admin-döntés.
    Maradék: egy injekciós weboldal téves tartalmat csempészhet a leckébe → a meglévő tényellenőrző kapuk és az admin-átnézés fogja.

## DÖNTÉS-KELL

- **SEC-01 (kritikus):** 1) Hostinger hPanel → API-tokenek: a 2026-01-12-én létrehozott token visszavonása (ha még létezik), új
  csak szükség esetén, repón kívül tárolva. 2) A `GITHUB_PRIVATE_KEY.txt` kulcspárja: a nyilvános felét eltávolítani minden
  `~/.ssh/authorized_keys`-ből (Hostinger VPS) és a GitHub-fiók / repó Deploy keys listájából (GitHub → Settings → SSH keys és
  repó → Settings → Deploy keys), a `VPS_SSH_KEY`-szerű GitHub Actions-titkot törölni, ha még létezik. 3) Ha a VPS már nem
  használt: a VPS leállítása. 4) Opcionális, a visszavonás UTÁN: történet-tisztítás `git filter-repo --path GITHUB_PRIVATE_KEY.txt
  --path HOSTINGER-API-TOKEN-SETUP.md … --invert-paths` + force push (minden nyitott PR / munkafa újraalapozását igényli — tulajdonosi döntés).
