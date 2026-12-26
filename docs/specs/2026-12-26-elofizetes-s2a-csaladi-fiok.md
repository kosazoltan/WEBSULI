# Spec: Előfizetés S2a – családi fiók, adatbázis és szerveroldal

> Dátum: 2026-12-26 · Szerző: Claude, Kósa Zoltán megbízásából · Állapot: JÓVÁHAGYVA (tulajdonos, 2026-12-26: következő munka a
> „Családi fiók”) · Előzmény: S1 (`feat/elofizetes-s1-biztonsagi-alap`), attól függetlenül beolvasztható.

## 1. Cél

A szülő a saját fiókja alatt hozhasson létre gyerekprofilokat. Két család azonos nevű gyereke soha ne kerüljön egy profilba, és a
családi gyerek adata ne jelenjen meg a mostani, admin által kezelt tanulók között.

Mért kiindulás (`main` @ `4691ac652`):

- A belépés kész: `player_accounts`, nyolcjegyű e-mailes kód és Google (`server/player`), élesben bekapcsolva.
- `syncLearners` (`server/learners.ts`) az ÖSSZES tanulót név szerint párosítja az admin e-mail-listájával. Egy azonos nevű családi
  gyerek így idegen e-mail-címhez kapcsolódna.
- `server/learner-reports.ts` az összes tanulót felsorolja az adminoknak.
- A tanulónév az egész rendszerben egyedi (`learners_name_lower_unique`, 0032-es migráció), így két család nem vehetne fel azonos
  nevű gyereket. A szabály a Drizzle-sémában nincs benne, ezért a tesztkeret eddig nem látta.
- `player_accounts.linked_learner_id` már mutat a `learners` táblára.

## 2. NEM cél (külön szelet)

- S2b: szülői oldal a felületen. S2c: a gyerek belépése saját eszközön (QR- vagy rövid kód).
- S2d: eredménylevél és eredménylista a szülőnek. Fizetés, jogosultság, ÁSZF és adatkezelési szöveg.
- A meglévő tanulók áthelyezése családba.

## 3. Érintett területek

- Új: `source/migrations/0055_families.sql`, `source/shared/family.ts`, `source/server/player/{family-store,family-routes}.ts`
- Módosul: `source/shared/schema.ts`, `source/server/{learners,learner-reports,routes}.ts`, `source/server/player/account-store.ts`,
  `source/scripts/{learning-db-parallel,run-learning-db-tests}.ts`

## 4. Rögzített döntések

1. **Új belépés nincs.** A szülő a meglévő `player_accounts` fiókkal lép be; a családot a `families` sor jelenti.
2. **Kapcsolótábla (`family_children`), nem `learners.family_id`.** Az utóbbi a `player_accounts → learners → families →
   player_accounts` kört hozná létre, amelyet a teljes mentés sorrendi visszaállítása nem tud betölteni.
3. **Törlési szabály:** a tulajdonos fiók és a család idegen kulcsa `RESTRICT`. Fiókot csak a gyerekprofilok és a család törlése után
   lehet törölni, így nem maradhat gazdátlan gyerekprofil, amely admin tanulónak látszana. A `deleteAccount` egy tranzakcióban törli
   mindet.
4. **Elkülönítés:** `learners.family_managed`. A név egyedisége csak az admin tanulókra marad; `syncLearners` és az admin tanulólista
   a családi gyereket nem látja.
5. **Kevés adat:** becenév (a meglévő `checkPlayerNickname` szűrővel) és évfolyam (1–12). Teljes név, születési dátum, iskola nincs.
6. **Hozzájárulás:** ÁSZF, adatkezelés és törvényes képviselői nyilatkozat, mindhárom kötelező; változat és időpont tárolva.
7. **Alapból KI (`FAMILY_ACCOUNTS`).** Élesben akkor sem kapcsol be, amíg a jogi szövegek változata „tervezet”.
8. Családonként legfeljebb 4 gyerek; a családon belül a becenév egyedi. A `families` sor zára véd a párhuzamos kérések ellen.
9. Más család gyerekére minden művelet ugyanúgy 404, mint a nem létezőre.

## 5. Elfogadási kritériumok

| # | Kritérium |
|---|---|
| A1 | Kikapcsolva minden családi végpont 404; éles módban „tervezet” jogi változattal is |
| A2 | Mindhárom nyilatkozat nélkül nem jön létre család; ismételt kérés nem hoz létre másikat |
| A3 | Két család azonos becenevű gyereke két külön profil; egyik sem kapcsolódik az admin e-mail-listájához |
| A4 | Más család gyereke nem módosítható és nem törölhető (404), az adata változatlan |
| A5 | Az 5. gyerek és az azonos becenév elutasítva, párhuzamos kéréseknél is |
| A6 | Fióktörléskor a család, a gyerekek és a tevékenységük törlődik; másik családé és az admin tanulóké nem |
| A7 | Az adatletöltés tartalmazza a családot, a nyilatkozatokat, a gyerekeket és a tevékenységüket |
| A8 | Tiltott fiók 403, belépés nélkül 401 |

## 6. Kockázat és visszaállás

Új táblák, egy új oszlop és a névindex cseréje; a meglévő sorok nem változnak. Visszaállás: a kapcsoló kikapcsolása. A táblák eldobása a migráció fejlécében.
