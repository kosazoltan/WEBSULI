-- Előfizetés F3 (docs/specs/2026-12-26-elofizetes-f3-stripe.md): a megrendeléshez tartozó fizetőoldal azonosítója. Additív, idempotens.
-- Visszaállítás (down): ALTER TABLE billing_orders DROP COLUMN IF EXISTS checkout_id;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE billing_orders ADD COLUMN IF NOT EXISTS checkout_id varchar(255) CONSTRAINT billing_orders_checkout_id_unique UNIQUE;
