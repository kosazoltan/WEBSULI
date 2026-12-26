-- Előfizetés S2c (docs/specs/2026-12-26-elofizetes-s2c-gyerek-belepes.md): a gyerek eszközének egyszeri belépőkódja. Gyerekenként egy sor
-- (az új kód a régit lecseréli); csak a kód HMAC-lenyomata tárolódik. Additív, idempotens; a kényszernevek a Drizzle-sémáéval azonosak.
-- Visszaállítás (down): DROP TABLE IF EXISTS family_pair_codes;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS family_pair_codes (
  learner_id varchar PRIMARY KEY,
  code_hash char(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  CONSTRAINT family_pair_codes_code_hash_unique UNIQUE (code_hash),
  CONSTRAINT family_pair_codes_learner_id_learners_id_fk FOREIGN KEY (learner_id) REFERENCES learners(id) ON DELETE CASCADE
);
