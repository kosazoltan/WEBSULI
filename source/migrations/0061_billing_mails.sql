-- Előfizetés F5 (docs/specs/2026-12-26-elofizetes-f4-f5-szuloi-fizetes.md): a szülőnek küldött fizetési levelek nyoma (szakaszonként egy). Cím nincs benne.
-- Visszaállítás (down): DROP TABLE IF EXISTS billing_mails;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS billing_mails (
  subscription_id varchar NOT NULL,
  kind varchar(24) NOT NULL,
  period_key varchar(32) NOT NULL,
  attempts integer NOT NULL DEFAULT 1,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CONSTRAINT billing_mails_pk PRIMARY KEY (subscription_id, kind, period_key),
  CONSTRAINT billing_mails_subscription_id_billing_subscriptions_id_fk FOREIGN KEY (subscription_id) REFERENCES billing_subscriptions(id) ON DELETE CASCADE
);
