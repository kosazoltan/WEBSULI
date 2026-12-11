-- ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md): stored admin override of the file card subject.
-- subject_override: a key of shared/subject-override.ts, 'egyeb' (the "Egyéb" group) or NULL (automatic = computed subject).
-- subject_override_by / subject_override_at: who set it and when (audit). Written only by server/material-subject.ts.
-- Additive, idempotent, nullable (no rewrite of existing rows).
-- Rollback (down): ALTER TABLE html_files DROP COLUMN IF EXISTS subject_override_at, DROP COLUMN IF EXISTS subject_override_by, DROP COLUMN IF EXISTS subject_override;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE html_files ADD COLUMN IF NOT EXISTS subject_override varchar(32);
--> statement-breakpoint
ALTER TABLE html_files ADD COLUMN IF NOT EXISTS subject_override_by varchar REFERENCES users(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE html_files ADD COLUMN IF NOT EXISTS subject_override_at timestamptz;
