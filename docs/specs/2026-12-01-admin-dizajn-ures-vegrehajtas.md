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

- [ ] docs
- [ ] RED
- [ ] kód + utána-képek
- [ ] kapuk + lánc
