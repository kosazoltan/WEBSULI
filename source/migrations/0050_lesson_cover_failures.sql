-- P-054 J5 (docs/specs/2026-12-02-or-j5-borito-tartos-szamlalo.md): durable cover-retry counter. Additive, idempotent.
-- A key with failures >= 3 gets no further paid image call; manual reset = delete its row.
CREATE TABLE IF NOT EXISTS lesson_cover_failures (
  cover_id varchar(200) PRIMARY KEY,
  failures integer NOT NULL DEFAULT 0,
  last_error text,
  last_failed_at timestamptz NOT NULL DEFAULT now()
);
