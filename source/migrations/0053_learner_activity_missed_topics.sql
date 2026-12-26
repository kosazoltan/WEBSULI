-- SZULOI-HETI-KERDESTEMA (docs/specs/2026-12-06-szuloi-heti-kerdestema.md; owner approved the migration on 2026-12-05, G4.5):
-- per quiz round at most 3 missed question topics ({ topic, question } — section heading + first 80 characters of the question),
-- never the child's answer. Same 365-day retention and learner cascade as the row itself.
-- Additive, idempotent, nullable. Rollback (down): ALTER TABLE learner_activity DROP COLUMN IF EXISTS missed_topics;
ALTER TABLE learner_activity ADD COLUMN IF NOT EXISTS missed_topics jsonb;
