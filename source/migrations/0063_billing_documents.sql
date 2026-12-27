-- Előfizetés F6 (docs/specs/2026-12-27-elofizetes-f6-szamlazas.md): számlák és sztornók sora, a vitatott fizetés jelzője. Additív, idempotens.
-- Visszaállítás (down), csak üres táblánál: DROP TABLE IF EXISTS billing_documents; ALTER TABLE billing_subscriptions DROP COLUMN IF EXISTS disputed_at;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS disputed_at timestamptz;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS billing_documents (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id varchar NOT NULL,
  kind varchar(16) NOT NULL,
  amount_huf integer NOT NULL,
  buyer jsonb NOT NULL,
  product varchar(16),
  period_start timestamptz,
  period_end timestamptz,
  status varchar(16) NOT NULL DEFAULT 'waiting',
  number varchar(64),
  provider varchar(32),
  provider_id varchar(255),
  issued_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  next_run_at timestamptz DEFAULT now(),
  error_code varchar(64),
  alerted_at timestamptz,
  edited_by varchar,
  edited_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_documents_payment_id_billing_payments_id_fk FOREIGN KEY (payment_id) REFERENCES billing_payments(id) ON DELETE RESTRICT,
  CONSTRAINT billing_documents_kind_check CHECK (kind IN ('invoice', 'storno')),
  CONSTRAINT billing_documents_amount_check CHECK (amount_huf > 0),
  CONSTRAINT billing_documents_status_check CHECK (status IN ('waiting', 'attention', 'issued') AND (status = 'issued') = (number IS NOT NULL AND issued_at IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS billing_documents_payment_unique ON billing_documents (payment_id, kind);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS billing_documents_open_idx ON billing_documents (next_run_at) WHERE status = 'waiting';
