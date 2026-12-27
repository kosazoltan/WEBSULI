-- Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md): a család saját tananyagai, a kérések, a lapok és a keret. Additív, idempotens.
-- Visszaállítás (down): ELŐBB a családi anyagok törlése (DELETE FROM html_files WHERE family_id IS NOT NULL), különben nyilvánossá válnának! Utána
-- DROP TABLE IF EXISTS own_material_credits, own_material_files, own_material_requests; ALTER TABLE html_files DROP COLUMN IF EXISTS family_id;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE html_files ADD COLUMN IF NOT EXISTS family_id varchar;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'html_files_family_id_families_id_fk') THEN
    ALTER TABLE html_files ADD CONSTRAINT html_files_family_id_families_id_fk FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'html_files_family_free_check') THEN
    ALTER TABLE html_files ADD CONSTRAINT html_files_family_free_check CHECK (family_id IS NULL OR access_level = 'free');
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS html_files_family_idx ON html_files (family_id) WHERE family_id IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS own_material_requests (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id varchar NOT NULL,
  grade smallint NOT NULL,
  subject varchar(60) NOT NULL,
  topic varchar(200) NOT NULL,
  note varchar(1000) NOT NULL DEFAULT '',
  status varchar(16) NOT NULL DEFAULT 'draft',
  html_file_id varchar,
  run_id varchar,
  run_started_at timestamptz,
  reject_reason varchar(500),
  handled_by varchar,
  created_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  closed_at timestamptz,
  CONSTRAINT own_material_requests_html_file_id_unique UNIQUE (html_file_id),
  CONSTRAINT own_material_requests_family_id_families_id_fk FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
  CONSTRAINT own_material_requests_html_file_id_html_files_id_fk FOREIGN KEY (html_file_id) REFERENCES html_files(id) ON DELETE SET NULL,
  CONSTRAINT own_material_requests_grade_check CHECK (grade BETWEEN 1 AND 12),
  CONSTRAINT own_material_requests_status_check CHECK (status IN ('draft', 'waiting', 'working', 'done', 'rejected') AND (status = 'draft') = (submitted_at IS NULL) AND (status IN ('done', 'rejected')) = (closed_at IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS own_material_requests_family_idx ON own_material_requests (family_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS own_material_requests_draft_unique ON own_material_requests (family_id) WHERE status = 'draft';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS own_material_files (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id varchar NOT NULL,
  position smallint NOT NULL,
  mime varchar(32) NOT NULL,
  bytes bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT own_material_files_request_id_own_material_requests_id_fk FOREIGN KEY (request_id) REFERENCES own_material_requests(id) ON DELETE CASCADE,
  CONSTRAINT own_material_files_position_check CHECK (position BETWEEN 1 AND 5),
  CONSTRAINT own_material_files_mime_check CHECK (mime IN ('image/jpeg', 'application/pdf'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS own_material_files_position_unique ON own_material_files (request_id, position);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS own_material_credits (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id varchar NOT NULL,
  source varchar(16) NOT NULL,
  reference varchar(128) NOT NULL,
  subscription_id varchar,
  request_id varchar,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT own_material_credits_request_id_unique UNIQUE (request_id),
  CONSTRAINT own_material_credits_family_id_families_id_fk FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
  CONSTRAINT own_material_credits_subscription_id_billing_subscriptions_id_fk FOREIGN KEY (subscription_id) REFERENCES billing_subscriptions(id) ON DELETE SET NULL,
  CONSTRAINT own_material_credits_request_id_own_material_requests_id_fk FOREIGN KEY (request_id) REFERENCES own_material_requests(id) ON DELETE SET NULL,
  CONSTRAINT own_material_credits_source_check CHECK (source IN ('vip', 'purchase'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS own_material_credits_reference_unique ON own_material_credits (source, reference);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS own_material_credits_family_idx ON own_material_credits (family_id);
