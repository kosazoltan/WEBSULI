# GWP-ASTEROID — eredményképernyő napi-kihívás jelvénnyel (2026-12-04)

Feladat: E2E-GWP-ASTEROID. Ág: `fix/gwp-asteroid-eredmeny`.

## Probléma (mért)
A main fe160884-en `tests/game-win-paths.spec.ts:73` (`/games/space-asteroid-quiz`) 12-04 óta determinisztikusan bukik:
390×844 viewporton a „Vissza a játékokhoz” gomb alja 861–862 px > 846 px (viewport + 2).

## Gyökérok (mért, `page.clock.setFixedTime` diagnosztika, 14 futás)
- NEM a `gameDayKey()` játékseed: a teszt `?seed=42`-t ad, a seed így nem napfüggő.
- A NAPI KIHÍVÁS (`client/src/lib/dailyChallenge.ts`, `getTodaysPick(todayISO())` = FNV-1a(dátum) mod 7) a 12-04-i napon a
  `space-asteroid-quiz`. A győzelemkor `markDailyCompleted()` fut, és a friss localStorage-ban a „Az út kezdete” (`daily_1`)
  jelvény is megjelenik — 7 helyett 8 jelvénysor az eredménykártyán (+34 px).
- Mért (aszteroida): 12-03 (nem napi) 7 jelvény, párbeszéd 834/818 px, gomb alja 827 px (ZÖLD); 12-04 (napi) 8 jelvény,
  868/818 px, gomb alja 862 px (PIROS). A párbeszéd már 12-03-on is túlcsordult (16 px), a gombsor a görgethető tartalom
  végén ül — egy jelvénnyel több és a kis telefonon a gombok a látható részen kívül kerülnek.
- A többi játék a saját napi kihívás-napján (+`daily_1`): tornado 797, speed-math 763, tsunami 757, brainrot 754,
  word-ladder 738 px — ma mind elfér, de a teszt napfüggő (holnap más játék kap +1 sort).

## Javítás
1. Termék (`ResultBadges` + `index.css`): sok új jelvénynél (≥ 4) tömör címke (ikon + név, a „Új jelvény:” felirat és a
   pont elmarad — az akadálymentes név változatlan); az eredménykártya gombsora (`.game-result-actions`) ragadós a kártya
   alján, így hosszabb tartalomnál is mindig látszik (a törzs görgethető).
2. Teszt: a `game-win-paths` minden játékot a SAJÁT napi kihívás-napján futtat (`page.clock.setFixedTime`, a napot a
   termék `getTodaysPick`-je adja) — determinisztikus és a leghosszabb (napi jelvényes) tartalmat méri. A mércék
   (≥ 44 px, alja ≤ viewport + 2, oldal-túlfolyás ≤ 2) változatlanok.

## Elfogadás
- `game-win-paths.spec.ts` teljes fájl 5× egymás után zöld (nehez.sh), érintett játék-specek zöldek, `check:test`,
  `git diff --check`.




## Nem-célok (review #849, Sourcery)
- Nem változik a napi kihívás kiválasztása (`getTodaysPick`), a jelvény-szabályok és a pontozás.
- Nem változik a `game-win-paths` mércéje (≥ 44 px gomb, alja ≤ viewport + 2, oldal-túlfolyás ≤ 2), és nincs timeout/retry/skip.
- Nem cél az eredménykártya teljes újratervezése; csak a tartalomtól függő magasság kezelése (tömör jelvény, ragadós gombsor).

## Határesetek
- Napi kihívás-nap minden játékra (+`daily_1`): a teszt minden játékot a saját napján futtat — a leghosszabb tartalom.
- Sok új jelvény (≥ 4): tömör címke; 1–3 jelvény: a korábbi teljes címke (változatlan kinézet).
- Nagyon kis képernyő (390×600): a ragadós gombsor görgetésig eltakarhatja a kártya törzsében lévő „Menü / Tovább” gombot —
  külön utókövetés: RESULT-RAGADOS-SOR-KIS-KEPERNYO (mérés + javítás).
- Fekvő telefon és tablet: a gombsor ragadós marad, a törzs görget; a mércék a 390×844-es nézetre vonatkoznak.
- Felolvasó: a tömör címke akadálymentes neve azonos a teljes címkéével.

## EARS-elfogadási feltételek
- **Amikor** egy játék eredményképernyője 390×844-es nézetben megnyílik, **a rendszer** minden gombját ≥ 44 px magasan és
  az alsó élét legfeljebb 846 px-en jeleníti meg, a napi kihívás-jelvénnyel együtt is.
- **Ha** a győzelem ≥ 4 új jelvényt ad, **akkor a rendszer** tömör (ikon + név) jelvénycímkéket mutat, az akadálymentes név
  változatlanul hagyásával.
- **Amíg** az eredménykártya tartalma magasabb a látható területnél, **a rendszer** a gombsort a kártya alján látható
  helyzetben tartja, a törzset görgethetővé teszi.
- **A rendszer** a `game-win-paths` tesztet minden játékra a játék saját napi kihívás-napján (rögzített órával) futtatja,
  így az eredmény a futtatás naptári napjától független.
