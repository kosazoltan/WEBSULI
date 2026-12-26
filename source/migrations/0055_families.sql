-- Előfizetés S2a (docs/specs/2026-12-26-elofizetes-s2a-csaladi-fiok.md): családi fiók — a szülő a player_accounts fiókja, a gyerek egy
-- learners sor. Kapcsolótábla, nem learners.family_id: az utóbbi a player_accounts → learners → families → player_accounts kört hozná létre.
-- RESTRICT: gyerekprofil soha nem maradhat gazdátlanul (admin tanulónak látszana) — a törlés sorrendjét a family-store.ts végzi.
-- learners.family_managed: a 0032 óta a tanulónév az EGÉSZ rendszerben egyedi (learners_name_lower_unique), ezért két család nem vehetett
-- volna fel azonos nevű gyereket. Az egyediség mostantól csak az admin tanulókra vonatkozik (a név szerinti szinkron erre épít).
-- Additív (a névindex cseréjén kívül), idempotens; a kényszernevek a Drizzle-sémáéval azonosak. A funkciót a FAMILY_ACCOUNTS kapcsolja (alapból KI).
-- Visszaállítás (down), csak végleges elvetéskor, a családi gyerekek törlése után:
--   DELETE FROM learners WHERE id IN (SELECT learner_id FROM family_children);
--   DROP TABLE IF EXISTS family_children; DROP TABLE IF EXISTS family_consents; DROP TABLE IF EXISTS families;
--   CREATE UNIQUE INDEX learners_name_lower_unique ON learners (lower(name)); ALTER TABLE learners DROP COLUMN IF EXISTS family_managed;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE learners ADD COLUMN IF NOT EXISTS family_managed boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS learners_admin_name_lower_unique ON learners (lower(name)) WHERE NOT family_managed;
--> statement-breakpoint
DROP INDEX IF EXISTS learners_name_lower_unique;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS families (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_account_id varchar NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT families_owner_account_id_unique UNIQUE (owner_account_id),
  CONSTRAINT families_owner_account_id_player_accounts_id_fk FOREIGN KEY (owner_account_id) REFERENCES player_accounts(id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS family_consents (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id varchar NOT NULL,
  kind varchar(16) NOT NULL,
  version varchar(32) NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT family_consents_family_id_families_id_fk FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
  CONSTRAINT family_consents_kind_check CHECK (kind IN ('terms', 'privacy', 'guardian'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS family_consents_unique ON family_consents (family_id, kind, version);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS family_children (
  learner_id varchar PRIMARY KEY,
  family_id varchar NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT family_children_learner_id_learners_id_fk FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE,
  CONSTRAINT family_children_family_id_families_id_fk FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS family_children_family_idx ON family_children (family_id);
