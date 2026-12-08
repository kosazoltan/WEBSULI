-- KISFILM-KLIP-HANG-TAROLAS (docs/specs/2026-12-06-kisfilm-klip-hang-tarolas.md): the narrating voice of a clip row, e.g.
-- 'gemini/Aoede', 'elevenlabs/Vera', 'openai/nova'; a mixed narration joins labels with '+', native segments follow as '|en=...'
-- (shared/clip-voice.ts). The re-voicers skip rows already on the target voice. NULL = unknown (older row / not determinable).
-- Additive, nullable, idempotent; older code never reads it (a rollback is safe).
-- Rollback (down): ALTER TABLE lesson_clips DROP COLUMN IF EXISTS voice;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE lesson_clips ADD COLUMN IF NOT EXISTS voice varchar(160);
