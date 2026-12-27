-- Előfizetés F12 (docs/specs/2026-12-27-elofizetes-f12-tananyag-vasarlas.md): egyszeri vásárlás — vita, levél, elállás és keret a megrendeléshez. Additív, idempotens.
-- Visszaállítás (down), csak vásárlás nélkül: ALTER TABLE own_material_credits DROP COLUMN IF EXISTS order_id; ALTER TABLE billing_withdrawals DROP COLUMN IF EXISTS order_id;
-- ALTER TABLE billing_withdrawals ALTER COLUMN subscription_id SET NOT NULL; ALTER TABLE billing_orders DROP COLUMN IF EXISTS disputed_at, DROP COLUMN IF EXISTS mailed_at,
-- DROP COLUMN IF EXISTS mail_attempts, DROP COLUMN IF EXISTS mail_next_at;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE billing_orders ADD COLUMN IF NOT EXISTS disputed_at timestamptz, ADD COLUMN IF NOT EXISTS mailed_at timestamptz,
  ADD COLUMN IF NOT EXISTS mail_attempts integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS mail_next_at timestamptz;
--> statement-breakpoint
ALTER TABLE billing_withdrawals ADD COLUMN IF NOT EXISTS order_id varchar;
--> statement-breakpoint
ALTER TABLE billing_withdrawals ALTER COLUMN subscription_id DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE own_material_credits ADD COLUMN IF NOT EXISTS order_id varchar;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'billing_withdrawals_order_id_unique') THEN
    ALTER TABLE billing_withdrawals ADD CONSTRAINT billing_withdrawals_order_id_unique UNIQUE (order_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'billing_withdrawals_order_id_billing_orders_id_fk') THEN
    ALTER TABLE billing_withdrawals ADD CONSTRAINT billing_withdrawals_order_id_billing_orders_id_fk FOREIGN KEY (order_id) REFERENCES billing_orders(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'billing_withdrawals_subject_check') THEN
    ALTER TABLE billing_withdrawals ADD CONSTRAINT billing_withdrawals_subject_check CHECK (num_nonnulls(subscription_id, order_id) = 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'own_material_credits_order_id_billing_orders_id_fk') THEN
    ALTER TABLE own_material_credits ADD CONSTRAINT own_material_credits_order_id_billing_orders_id_fk FOREIGN KEY (order_id) REFERENCES billing_orders(id) ON DELETE SET NULL;
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS billing_payments_order_idx ON billing_payments (order_id) WHERE order_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS own_material_credits_order_idx ON own_material_credits (order_id) WHERE order_id IS NOT NULL;
