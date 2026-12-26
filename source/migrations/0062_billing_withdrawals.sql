-- Előfizetés F7 (docs/specs/2026-12-26-elofizetes-f7-elallas.md): elállási nyilatkozat és visszatérítés. Additív, idempotens.
-- Visszaállítás (down), csak üres tábláknál: DROP TABLE IF EXISTS billing_refunds, billing_withdrawals;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS billing_withdrawals (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id varchar NOT NULL,
  name varchar(200) NOT NULL,
  received_at timestamptz NOT NULL,
  ack_sent_at timestamptz,
  stopped_at timestamptz,
  approved_at timestamptz,
  approved_by varchar,
  failed_at timestamptz,
  refunded_at timestamptz,
  refund_mail_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  next_run_at timestamptz,
  CONSTRAINT billing_withdrawals_subscription_id_unique UNIQUE (subscription_id),
  CONSTRAINT billing_withdrawals_subscription_id_billing_subscriptions_id_fk FOREIGN KEY (subscription_id) REFERENCES billing_subscriptions(id) ON DELETE RESTRICT,
  CONSTRAINT billing_withdrawals_approved_check CHECK ((approved_at IS NULL) = (approved_by IS NULL) AND (refunded_at IS NULL OR failed_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS billing_withdrawals_due_idx ON billing_withdrawals (next_run_at) WHERE next_run_at IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS billing_refunds (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  withdrawal_id varchar NOT NULL,
  payment_id varchar NOT NULL,
  provider varchar(16) NOT NULL,
  external_id varchar(255) NOT NULL,
  amount_huf integer NOT NULL,
  status varchar(24) NOT NULL,
  approved_by varchar,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_refunds_withdrawal_id_billing_withdrawals_id_fk FOREIGN KEY (withdrawal_id) REFERENCES billing_withdrawals(id) ON DELETE RESTRICT,
  CONSTRAINT billing_refunds_payment_id_billing_payments_id_fk FOREIGN KEY (payment_id) REFERENCES billing_payments(id) ON DELETE RESTRICT,
  CONSTRAINT billing_refunds_provider_check CHECK (provider IN ('stripe', 'paypal')),
  CONSTRAINT billing_refunds_amount_check CHECK (amount_huf > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS billing_refunds_external_unique ON billing_refunds (provider, external_id);
