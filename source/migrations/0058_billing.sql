-- Előfizetés F2 (docs/specs/2026-12-26-elofizetes-f2-adatmodell.md): számlázási fiók, megrendelés, előfizetés, fizetés, szolgáltatói esemény.
-- Gyerekadat egyikben sincs. A szülői fiók törlésekor a számlázási sor megmarad (bizonylatőrzés), a hivatkozás NULL lesz.
-- Additív, idempotens; a kényszernevek a Drizzle-sémáéval azonosak. Amíg nincs szolgáltató bekötve (F3), a táblák üresek.
-- Visszaállítás (down), csak üres tábláknál:
--   DROP TABLE IF EXISTS billing_events, billing_payments, billing_subscriptions, billing_orders, billing_accounts;
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS billing_accounts (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_account_id varchar,
  name varchar(200) NOT NULL,
  country char(2) NOT NULL,
  postal_code varchar(16) NOT NULL,
  city varchar(100) NOT NULL,
  address varchar(200) NOT NULL,
  stripe_customer_id varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_accounts_owner_account_id_unique UNIQUE (owner_account_id),
  CONSTRAINT billing_accounts_stripe_customer_id_unique UNIQUE (stripe_customer_id),
  CONSTRAINT billing_accounts_owner_account_id_player_accounts_id_fk FOREIGN KEY (owner_account_id) REFERENCES player_accounts(id) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS billing_orders (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id varchar NOT NULL,
  product varchar(16) NOT NULL,
  amount_huf integer NOT NULL,
  price_version varchar(32) NOT NULL,
  terms_version varchar(32) NOT NULL,
  consented_at timestamptz NOT NULL,
  idempotency_key varchar(64) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_orders_idempotency_key_unique UNIQUE (idempotency_key),
  CONSTRAINT billing_orders_account_id_billing_accounts_id_fk FOREIGN KEY (account_id) REFERENCES billing_accounts(id) ON DELETE RESTRICT,
  CONSTRAINT billing_orders_amount_check CHECK (amount_huf > 0),
  CONSTRAINT billing_orders_status_check CHECK (status IN ('pending', 'paid', 'expired'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS billing_orders_account_idx ON billing_orders (account_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS billing_subscriptions (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id varchar NOT NULL,
  provider varchar(16) NOT NULL,
  external_id varchar(255) NOT NULL,
  product varchar(16) NOT NULL,
  state varchar(16) NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  grace_until timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_subscriptions_account_id_billing_accounts_id_fk FOREIGN KEY (account_id) REFERENCES billing_accounts(id) ON DELETE RESTRICT,
  CONSTRAINT billing_subscriptions_provider_check CHECK (provider IN ('stripe', 'paypal')),
  CONSTRAINT billing_subscriptions_state_check CHECK (state IN ('pending', 'active', 'past_due', 'suspended', 'expired', 'ended', 'revoked')),
  CONSTRAINT billing_subscriptions_period_check CHECK (period_start < period_end),
  CONSTRAINT billing_subscriptions_grace_check CHECK ((state = 'past_due') = (grace_until IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_external_unique ON billing_subscriptions (provider, external_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS billing_subscriptions_one_live ON billing_subscriptions (account_id) WHERE state IN ('pending', 'active', 'past_due', 'suspended');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS billing_payments (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id varchar NOT NULL,
  subscription_id varchar,
  order_id varchar,
  provider varchar(16) NOT NULL,
  external_id varchar(255) NOT NULL,
  amount_huf integer NOT NULL,
  paid_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_payments_account_id_billing_accounts_id_fk FOREIGN KEY (account_id) REFERENCES billing_accounts(id) ON DELETE RESTRICT,
  CONSTRAINT billing_payments_subscription_id_billing_subscriptions_id_fk FOREIGN KEY (subscription_id) REFERENCES billing_subscriptions(id) ON DELETE RESTRICT,
  CONSTRAINT billing_payments_order_id_billing_orders_id_fk FOREIGN KEY (order_id) REFERENCES billing_orders(id) ON DELETE RESTRICT,
  CONSTRAINT billing_payments_provider_check CHECK (provider IN ('stripe', 'paypal')),
  CONSTRAINT billing_payments_amount_check CHECK (amount_huf > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS billing_payments_external_unique ON billing_payments (provider, external_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS billing_payments_account_idx ON billing_payments (account_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS billing_events (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  provider varchar(16) NOT NULL,
  event_id varchar(255) NOT NULL,
  type varchar(100) NOT NULL,
  object_id varchar(255),
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  error_code varchar(64),
  CONSTRAINT billing_events_provider_check CHECK (provider IN ('stripe', 'paypal'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS billing_events_event_unique ON billing_events (provider, event_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS billing_events_open_idx ON billing_events (next_attempt_at) WHERE processed_at IS NULL;
