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
`/api/html-files*` írás.

## A nem admin `req.user`-től függő funkciók (a JM7c-2 hatóköre)
| # | Végpont / hely | Mire használja a `req.user`-t | Nem admin felhasználónál ma | JM7c-2 teendő |
|---|---|---|---|---|
| F1 | `GET /api/auth/user` (`server/routes.ts` ~1006) | a belépett fiók adatai (e-mail, név, `isAdmin`) | a tanuló / szülő látja magát | marad; a kliens a játékos-munkamenetet külön kérdezi (`/api/player/me`) |
| F2 | `GET /api/games/sync-eligibility`, `POST /api/games/score` (`isAuthenticated`, ~1429 / ~1454) + `gameScoreUserLimiter` kulcs (`server/lib/game-score-limits.ts:21`) | a játék-eredmény a `users.id`-hez és az értesítő-listához kötve | belépett tanuló pontot küldhet | a kapcsolt miniprofil a JM8a pontkönyvbe ír; a régi út változatlan (JM8b terv) |
| F3 | Mentett gyakorlókör: `/api/lessons/practice/*` 6 végpont (`server/rewards/practice-router.ts`, `lessonPublicRouter.use("/practice")`) | `users.id` → `lesson_attempts` | csak belépve menthető, vendég helyben | NEM költözik: a gyakorlás jogosultsága a `users` sorhoz marad (a terv „kupon / gyakorlás átvezetése” pontja külön döntés — lásd D1) |
| F4 | Ismétlés / értékelés: `/api/lessons/review/*` (`server/rewards/review-router.ts`, limiter kulcs `review:<users.id>`) | `users.id` | belépett tanuló | mint F3 |
| F5 | Lecke-eredmény e-mail: `POST /api/lessons/:lessonId/results` és `/results/status` (`server/lesson-result-email.ts:482, 512`) | opcionális `users.id` (a belépett tanuló címére megy az eredmény) | vendég is küldhet (név + cím nélkül) | változatlan |
| F6 | Kliens-hibanapló `POST /api/client-error` (`server/routes/client-error.ts:104`) | opcionális azonosító a naplóba | – | változatlan |
| F7 | `GET /api/rt/status` (`server/routes/rt.ts:78`) | opcionális (admin-mezők) | – | változatlan |
| F8 | Lecke-nézet `GET /dev/:id` (`qualityNoticeFor(req.user, …)`, ~3264) | a belső minőség-felirat csak adminnak | tanuló nem látja | változatlan (admin-jog: `isAdminUser`) |
| F9 | `isAuthenticated` köztes réteg (`server/auth.ts` ~336) és a Passport `deserializeUser` | munkamenet → `users` sor | belépett tanuló | a kapcsolás itt NEM történhet (minden kérésnél futna) — csak a belépés visszahívásában |
| F10 | Játékos-oldal: `POST /api/player/auth/verify` 409 élő `req.user` mellett (`server/player/auth-routes.ts:157`), `requirePlayer` (`server/player/require-player.ts:21`) `req.user`-t NEM fogad el | a két munkamenet elválasztása (review #445 K3) | a tanuló-belépés NEM ad játékos-jogot | **ez a JM7c-2 lényege**: a megerősített e-mailű, nem admin `users`-belépés a játékos-munkamenetet is beállítja (kapcsolt miniprofil) — a 409-ág ennek megfelelően módosul |

## Következmények a JM7c-2 további szeleteire
- **JM7c-2b (adat):** additív migráció `player_accounts.legacy_user_id` → `users.id` (egyedi, `ON DELETE SET NULL`) + a
  tárolóban idempotens `linkLegacyUser(usersRow)` (tanácsadó zár a `users.id`-re, mint a `linkLearner`); szabályok: listás
  admin címe SOHA nem kap automatikus kapcsolást; tiltott `users` sor → tiltott játékos; név / profilkép nem másolódik (review
  #449 K3 (2)). DB-teszt: idempotencia ×3, listás admin kizárva, tiltás öröklődik. Bekötés NINCS.
- **JM7c-2c (bekötés, biztonsági review):** `auth.ts` Google-visszahívás: nem admin + megerősített e-mail → `linkLegacyUser` +
  `req.session.player` (a `server/player/session.ts` egyetlen belépési útján); F10 409-ág; a nyilvános „Belépés” gomb a
  játékos-útra; a jogosultsági mátrix új „kapcsolt tanuló” szerepe (`admin-authz-matrix-db.integration.ts`). Kapcsoló mögött.
- F3/F4 (gyakorlás, ismétlés) és F2 (régi pont-út) a `users`-hez kötve marad; a játékos-pontkönyv a JM8a/JM8b.

## Döntés-jelöltek (tulajdonosi)
- D1: a mentett gyakorlókör (F3/F4) a kapcsolt miniprofillal is elérhető legyen-e (ma csak `users`-munkamenettel)? A JM7c-2b/c
  enélkül is elkészíthető; a terv „kupon / gyakorlás átvezetése” pontja ezen múlik.

## Elfogadás
- [x] A nem admin `req.user`-függő funkciók teljes listája forráshivatkozással (F1–F10), a módszer megismételhető.
- [x] A JM7c-2 további szeletei (2b adat, 2c bekötés) a lista alapján pontosítva, a feladat-DB-ben felvéve.
