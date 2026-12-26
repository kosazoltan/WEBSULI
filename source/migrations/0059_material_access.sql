-- Előfizetés F1 (docs/specs/2026-12-26-elofizetes-f1-tartalomzar.md): ingyenes / fizetős tananyag. Alapból minden ingyenes: a migráció semmit
-- nem zár le; a zárat a CONTENT_PAYWALL kapcsolja (alapból KI). Additív, idempotens.
-- Visszaállítás (down): ALTER TABLE html_files DROP COLUMN IF EXISTS access_level;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE html_files ADD COLUMN IF NOT EXISTS access_level varchar(8) NOT NULL DEFAULT 'free' CONSTRAINT html_files_access_level_check CHECK (access_level IN ('free', 'paid'));
