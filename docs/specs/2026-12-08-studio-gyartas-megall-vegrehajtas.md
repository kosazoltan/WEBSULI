# STUDIO-GYARTAS-MEGALL — végrehajtás

Terv: docs/specs/2026-12-08-studio-gyartas-megall.md

## Mérés (élő DB, `BEGIN READ ONLY … ROLLBACK`; 2026-12-01 → 12-08)

| Osztály | Futás | Job | Állapot |
|---------|------:|-----|---------|
| irodalmi idézet-kapu (nincs hiteles műszöveg) | 8 | 1 | szándékos kapu, a job utána kész |
| `glossary` > 100 (ZodError) | 5 | 2 | javítva #751 |
| egyválasztós kis/nagybetűs opció (végellenőrzés) | 5 | 2 | javítva #800 |
| kiadási kapu `underscores` | 3 | 1 | javítva #808 |
| kiadási kapu `source-file` (misconceptions) | 3 | 1 | nyitott — külön PR |
| szerver-újraindulás | 1 | 1 | infra |
| **bank javítólista: hiányzó `mode` (ZodError)** | 1 | 1 | **ez a PR** |

Összesen 34 futás: 26 hiba, 8 kész. A mai megállás (`045bb22c`, 5. fejezet): 0. kísérlet tartalmi lelet → JAVÍTÁSI MÓD;
1. és 3. kísérlet javítólistája `tasks[2].mode` nélkül → `packetPatchSchema.parse` ZodError → csomag nélkül ért véget.

## Lépések

1. RED: `source/tests/studio-gyartas-megall.test.ts` — E1 (mért eset: javítólista `mode` nélkül → a fő ágon pontosan a
   képernyőkép hibája: „A 1. fejezet bankcsomagja a javító kör után sem megfelelő: [… "mode" … "Required"]”), E2 (változatlan
   kérdés: minden hiányzó kötelező mező öröklődik), E3 (átírt kérdés: tartalmi mező nem öröklődik, olvasható hiba ID-val),
   E4 (az utolsó kísérlet illeszthetetlen javítólistája után mentő kivétel).
2. Kód: `server/studio/experience-builder.ts` — `fillRepairItemsFromOriginal` (séma előtti kiegészítés), `describePatchError`
   (olvasható hiba), utolsó kísérletnél `salvagePacket` a javítási alapon.
3. Review-kör (PR #868, tulajdonosi szabály 12-08: csak helyesség/biztonság a PR-ban): RED E6 (opció-kötött kulcs, fixture
   háromszögterület-kérdés felcserélt opciókkal), E7 (mentés + válaszkulcs-teszt), E8 (`bonus`/`format`), E9 (ID-escape) →
   javítás. Utókövetés: STUDIO-BANKJAVITO-METHOD-MEZOK (módszerfajtánkénti feltételes mezők).
4. Ellenőrzés: egyfájlos teszt, érintett bank-tesztek, `npm run check` (nehez.sh), eslint a változott fájlokra, preflight.

## A tulajdonos piszkozata

`POST /api/studio/jobs/:id/resume` → `jobStopInfo(...).resumable` (`singleRunResumable`) → `resumeSingleRun` →
`runSingleResume` → `resumePointOf` stage `bank` (mentett lecke + `experienceCheckpoint`, 9 rész) → `buildLessonExperience`
a checkpointtal: a 9 kész csomag modellhívás nélkül, a hiányzó csomagok a javított `buildUnit`/`applyBankPacketRepair`-en.
