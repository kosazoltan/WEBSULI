-- KISFILM-NAPI-KERET-EHEZES (docs/specs/2026-12-02-kisfilm-napi-keret-ehezes.md): who wrote the clip row — the server's
-- background round ('server'), the local backfill script ('backfill') or the re-voicing batch ('revoice'). The server's daily
-- lesson cap counts only its own ('server') rows. NULL = written before this column existed (not counted).
-- Additive, idempotent. Rollback (down): ALTER TABLE lesson_clips DROP COLUMN IF EXISTS producer;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE lesson_clips ADD COLUMN IF NOT EXISTS producer varchar(8) CHECK (producer IN ('server', 'backfill', 'revoice'));
