-- Előfizetés S2d (docs/specs/2026-12-26-elofizetes-s2d-szuloi-level.md): a szülő kapja a gyerekei eredményleveleit; ezzel kapcsolja ki.
-- Additív, idempotens. Visszaállítás (down): ALTER TABLE families DROP COLUMN IF EXISTS result_emails;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE families ADD COLUMN IF NOT EXISTS result_emails boolean NOT NULL DEFAULT true;
