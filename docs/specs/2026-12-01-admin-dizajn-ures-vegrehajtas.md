# Végrehajtás: ADMIN-DIZAJN-URES

Terv: docs/specs/2026-12-01-admin-dizajn-ures.md

## Lépések

1. Docs: terv + ez a jegyzet + a megfelelési lista (`2026-12-01-admin-dizajn-megfeleles.md`).
2. RED: `tests/admin-dizajn.spec.ts` V9.1 teszt (minden fül, 1366) — az origin/main kódon bukik (9 balra igazított szöveg).
3. Kód: `client/src/pages/admin.css` `.ws-empty` + `.ws-empty-sm`; az admin üres-állapot szövegei `ws-empty` osztályt kapnak
   (WorkflowHistory, PlayersPanel, LearnersPanel, TrackAssignmentsCard, ParentDashboardPanel, EmailDiagnosticsPanel, DailyReminderCard,
   LessonRepairWorkbench, TagManager, ExtraEmailsManager, AdminFileDashboard, MaterialImprover, MaterialImprovementBackups,
   admin.tsx megtekintések).
4. Utána-képek (`ADMIN_SHOTS_DIR=D:/tmp/admin-qa-shots/ures-utana`), célzott e2e, tsc, check:test, eslint, preflight → lánc
   (`LANC_NO_MERGE=1`).

## Állapot

- [x] docs (72f601ca)
- [x] RED (81c009ab): `-g V9.1` az origin/main kódon bukik — 12 eltérés (9 balra igazított, Futások `rgb(15, 23, 42)`, 3 középre
  igazított, de nem `.ws-empty`).
- [x] kód: `.ws-empty` 14 komponensben + `.ws-empty-sm` (kártyán / szakaszon belüli tömör változat); `tests/admin-dizajn.spec.ts`
  12/12 zöld (4,2 perc); utána-képek 37 db `D:/tmp/admin-qa-shots/ures-utana/`; előtte/utána lap:
  `D:/tmp/admin-qa-shots/ures-elotte-utana-{1366,390}.png` (`vision_analyze`: mind a 7 fülön középre igazított, halk, törés nélkül).
- [x] `tsc` 0, `check:test` 0, eslint (változott tsx) 0.
- [ ] kapuk + lánc

## Review-javítás (#747)

- Az admin fájllista üres állapota (`EmptyState.tsx`, csak az admin használja) is `ws-empty`; az üres állapot saját címsora is halk
  (`.ws-admin .ws-empty :is(h2, h3, h4)` → `--wa-muted`).
- A V9.1 teszt a fájl-, javítottfájl- és mentéslistát üresen kapja (csak ebben a tesztben), `h2`–`h4`-et is mér, és fülenként
  megköveteli, hogy a 12 üres fül mindegyikén legyen mért üres állapot. Mutáció (EmptyState `ws-empty` nélkül) → bukik; teljes spec 12/12.
