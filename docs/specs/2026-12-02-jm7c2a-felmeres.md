# JM7c-2a — Felmérés: mely funkciók függnek a nem admin `req.user`-től (P-019 első al-tétele)

Forrás: `docs/specs/2026-11-16-jatekok-jatekelmeny-vegrehajtas.md` „JM7c-2 — Meglévő nem admin `users` sorok kapcsolása
játékos-miniprofilhoz” (3329. sor), **Lépések (1)**: „felmérés: mely funkciók függnek a nem admin `req.user`-től”. Feladat-DB:
P-019 → P019-JM7C2A. Alap: `origin/main` 1447b45b (2026-12-02).

## Miért külön szelet
A P-019 (JM7c-2, JM8a, JM8b, JM9, JM10, JM11) L méretű, és a JM7c-2 hitelesítési út-változás — a terv szerint új független
biztonsági review kötelező. A kódváltozás (migráció, kapcsolás, `auth.ts`) csak a pontos függőségi lista után tervezhető:
ez a szelet azt rögzíti, kódváltozás nélkül.

## Módszer (megismételhető)
`git grep -n "req\.user\b\|req\.user\.\|req\.isAuthenticated()\|isAuthenticated\b[,)]" origin/main -- server` (80 találat), majd
minden találathoz a legközelebbi útvonal-deklaráció és a router felcsatolása (`app.use(…)`, `<router>.use(isAuthenticatedAdmin)`).
Admin-őr alatt (nem érinti a JM7c-2-t): `/api/admin/*` (`app.use('/api/admin', isAuthenticatedAdmin, adminRouter)`, benne a
`/backups/*`, `/improved-files/*`, `/improvement-backups/*`), `/api/studio/*` (studio, lesson-pipeline, web-research, workflow
routerek saját `use(isAuthenticatedAdmin)`-nal), `/api/admin/advent/*`, `tracks-routes.ts`, `/api/admin/materials/*`,
`/api/html-files*` írás. A `tracks-routes.ts` NEM egészében admin-őrzött (review #801): a `GET /api/tracks/mine` nyilvános (F12).

## A nem admin `req.user`-től függő funkciók (a JM7c-2 hatóköre)
| # | Végpont / hely | Mire használja a `req.user`-t | Nem admin felhasználónál ma | JM7c-2 teendő |
|---|---|---|---|---|
| F1 | `GET /api/auth/user` (`server/routes.ts` ~1006) | a belépett fiók adatai (e-mail, név, `isAdmin`) | a tanuló / szülő látja magát | marad; a kliens a játékos-munkamenetet külön kérdezi (`/api/player/me`) |
| F2 | `GET /api/games/sync-eligibility`, `POST /api/games/score` (`isAuthenticated`, ~1429 / ~1454) + `gameScoreUserLimiter` kulcs (`server/lib/game-score-limits.ts:21`) | a játék-eredmény a `users.id`-hez és az értesítő-listához kötve | belépett tanuló pontot küldhet | a kapcsolt miniprofil a JM8a pontkönyvbe ír; a régi út változatlan (JM8b terv) |
| F3 | Mentett gyakorlókör: `/api/lessons/practice/*` 6 végpont (`server/rewards/practice-router.ts`, `lessonPublicRouter.use("/practice")`) | `users.id` → `lesson_attempts` | csak belépve menthető, vendég helyben | NEM költözik: a gyakorlás jogosultsága a `users` sorhoz marad (a terv „kupon / gyakorlás átvezetése” pontja külön döntés — lásd D1) |
| F4 | Ismétlés / értékelés: `/api/lessons/review/*` (`server/rewards/review-router.ts`, limiter kulcs `review:<users.id>`) | `users.id` | belépett tanuló | mint F3 |
| F5 | Lecke-eredmény e-mail: `POST /api/lessons/:lessonId/results` és `/results/status` (`server/lesson-result-email.ts:482, 512`) | a címzett az `ADMIN_EMAILS` / `ADMIN_EMAIL` (`:211`); a `users.id` névfeloldás és tulajdonos- / körkulcs (`459–463, 482–487, 556–557`) | vendég is küldhet | a 2c-ben a Passport-azonosság megmarad (F1–F4 változatlan), így a név és a korábbi eredményrészek összerendelése nem szakad meg |
| F6 | Kliens-hibanapló `POST /api/client-error` (`server/routes/client-error.ts:104`) | opcionális azonosító a naplóba | – | változatlan |
| F7 | Valós idejű jegy `POST /api/rt/ticket` (`server/routes/rt.ts:48–50, 98–114`; a `:78` a státuszé) | azonosság hiányában `user` jegy; kapcsolt játékosnál a `player` ág élvez elsőbbséget, és `on` módban szobanyitást enged | tanuló `user` jeggyel | 2c: a kapcsolt tanuló a `player` ágra kerül — a szobanyitási jog változása a biztonsági review része |
| F8 | Lecke-nézet `GET /dev/:id` (`qualityNoticeFor(req.user, …)`, ~3264) | a belső minőség-felirat csak adminnak | tanuló nem látja | változatlan (admin-jog: `isAdminUser`) |
| F9 | `isAuthenticated` köztes réteg (`server/auth.ts` ~336) és a Passport `deserializeUser` | munkamenet → `users` sor | belépett tanuló | a kapcsolás itt NEM történhet (minden kérésnél futna) — csak a belépés visszahívásában |
| F10 | Játékos-oldal: `POST /api/player/auth/verify` 409 élő `req.user` mellett (`server/player/auth-routes.ts:157`), a játékos Google-út két élő-Passport-munkamenetet elutasító őre (`server/player/google.ts:152–162`, „fiok-munkamenet”), a `/api/player/auth/link-info` `accountSession` jelzője (`auth-routes.ts:145`), `requirePlayer` (`server/player/require-player.ts:21`) `req.user`-t NEM fogad el | a két munkamenet elválasztása (review #445 K3) | a tanuló-belépés NEM ad játékos-jogot | **ez a JM7c-2 lényege**: a megerősített e-mailű, nem admin `users`-belépés a játékos-munkamenetet is beállítja (kapcsolt miniprofil) — a 409-ág ennek megfelelően módosul |
| F11 | Nyilvános Próba- és kuponfolyamat: `server/studio/lesson-routes.ts` `learnerOf()` (162–178) a `req.user.id` alapján választ tulajdonost — `/:id/proba`, `/coupons/active`, `/coupons/:id/start`, `/coupons/:id/bonus` (250–289) | a kupon / Próba tulajdonosa | belépett tanuló a saját kuponjait látja | csak játékos-munkamenetre váltva a korábbi felhasználói kuponok ujjlenyomattal sem érhetők el (`server/rewards/coupon-quiz.ts:15–19`) → a 2c megtartja a Passport-azonosságot, VAGY külön átvezetés kell (D2) |
| F12 | `GET /api/tracks/mine` (nyilvános; `server/tracks-routes.ts:19–38`, felcsatolás `server/routes.ts:1949`) | a `sessionEmailKeys` a nem admin `req.user.email`-t is használja a tananyagcsoport-tagsághoz | belépett tanuló a csoportjait látja | változatlan, ha a Passport-azonosság megmarad |

## Következmények a JM7c-2 további szeleteire
- **JM7c-2b (adat):** additív migráció `player_accounts.legacy_user_id` → `users.id` (egyedi, `ON DELETE SET NULL`) + a
  tárolóban idempotens `linkLegacyUser(usersRow)` (tanácsadó zár a `users.id`-re, mint a `linkLearner`); szabályok: listás
  admin címe SOHA nem kap automatikus kapcsolást; tiltott `users` sor → tiltott játékos; név / profilkép nem másolódik (review
  #449 K3 (2)). DB-teszt: idempotencia ×3, listás admin kizárva, tiltás öröklődik. Bekötés NINCS.
- **JM7c-2c (bekötés, biztonsági review):** `auth.ts` Google-visszahívás: nem admin + megerősített e-mail → `linkLegacyUser` +
  `req.session.player`. FIGYELEM (review #801): a `setPlayerSession()` (`server/player/session.ts:28–35`) újragenerálja a
  munkamenetet és csak a `player` kulcsot menti — az `auth.ts:227` `req.login()` UTÁN hívva elveszne a Passport-azonosság, és
  F1–F5, F11, F12 a következő kérésen nem működne. A 2c-ben rögzítendő: a két azonosság közös, biztonságos megőrzése (egy
  regenerálás a login előtt, utána mindkét kulcs írása) + teszt, hogy a belépés után F1 és a játékos-végpont is él; F10 409-ág; a nyilvános „Belépés” gomb a
  játékos-útra; a jogosultsági mátrix új „kapcsolt tanuló” szerepe (`admin-authz-matrix-db.integration.ts`). Kapcsoló mögött.
- F3/F4 (gyakorlás, ismétlés) és F2 (régi pont-út) a `users`-hez kötve marad; a játékos-pontkönyv a JM8a/JM8b.

## Döntés-jelöltek (tulajdonosi)
- D1: a mentett gyakorlókör (F3/F4) a kapcsolt miniprofillal is elérhető legyen-e (ma csak `users`-munkamenettel)? A JM7c-2b/c
  enélkül is elkészíthető; a terv „kupon / gyakorlás átvezetése” pontja ezen múlik.
- D2: a kuponok / Próba (F11) tulajdonosa maradjon-e a `users` sor (Passport-azonosság megőrzése mellett), vagy költözzön a
  miniprofilhoz (adat-átvezetés).

## Elfogadás
- [x] A nem admin `req.user`-függő funkciók listája forráshivatkozással (F1–F12; a review #801 kiegészítéseivel), a módszer
  megismételhető (a `learnerOf()`-szerű közvetett olvasókat a grep nem találja — ezek kézi átnézésből).
- [x] A JM7c-2 további szeletei (2b adat, 2c bekötés) a lista alapján pontosítva, a feladat-DB-ben felvéve.
