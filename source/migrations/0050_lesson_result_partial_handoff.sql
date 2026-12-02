-- EMAIL-FELBESZAKADT-DEPLOY (docs/specs/2026-12-02-eredmeny-email-atadas.md; tulajdonosi döntés A, 2026-12-02): a várakozó
-- „félbehagyva” pillanatkép leállításkor ide kerül (átadás), egy másik példány a hátralévő késleltetéssel átveszi; a küldés előtti
-- atomi foglalás `UPDATE … WHERE status = 'pending' RETURNING`. A tanuló végleges kvízbeküldésének tartós nyoma (példányok között)
-- a lesson_result_learner_finals tábla: ennek alapján marad el a közben befejezett tanuló „félbehagyva” levele.
-- Additív, idempotens. Visszaállítás (down): DROP TABLE IF EXISTS lesson_result_partial_handoff; DROP TABLE IF EXISTS lesson_result_learner_finals;
CREATE TABLE IF NOT EXISTS lesson_result_partial_handoff (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id varchar NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  round_id varchar(128) NOT NULL,
  owner_key char(64) NOT NULL,
  answered integer NOT NULL DEFAULT 0,
  started_at bigint,
  received_at timestamp with time zone NOT NULL,
  due_at timestamp with time zone NOT NULL,
  payload jsonb,
  status varchar(8) NOT NULL DEFAULT 'pending' CONSTRAINT lesson_result_partial_handoff_status_check CHECK (status IN ('pending', 'sent', 'dropped')),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT lesson_result_partial_handoff_pending_has_payload CHECK (status <> 'pending' OR payload IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS lesson_result_partial_handoff_pending_unique ON lesson_result_partial_handoff(lesson_id, round_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS lesson_result_partial_handoff_pending_due ON lesson_result_partial_handoff(due_at) WHERE status = 'pending';
CREATE TABLE IF NOT EXISTS lesson_result_learner_finals (
  owner_key char(64) NOT NULL,
  lesson_id varchar NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  round_id varchar(128) NOT NULL,
  started_at bigint,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_key, lesson_id, round_id)
);
CREATE INDEX IF NOT EXISTS lesson_result_learner_finals_age ON lesson_result_learner_finals(created_at);
