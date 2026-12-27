/** Előfizetés F2 (docs/specs/2026-12-26-elofizetes-f2-adatmodell.md) A4–A7, eldobható PostgreSQL-en; a táblák a 0058 migrációból valók. */
import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { getTableConfig } from "drizzle-orm/pg-core";
import { dbPool } from "./support/authz-db-harness";
import { billingAccounts, billingDocuments, billingEvents, billingMails, billingOrders, billingPayments, billingRefunds, billingSubscriptions, billingWithdrawals } from "../shared/schema";
import { LIVE_STATES, SUBSCRIPTION_STATES, addDays, entitlementOf } from "../shared/billing";
import { mulberry32 } from "../shared/seeded";
import { createBillingStore, type SubscriptionInput } from "../server/billing/store";

const TABLES = [billingAccounts, billingOrders, billingSubscriptions, billingPayments, billingEvents, billingMails, billingWithdrawals, billingRefunds, billingDocuments];
const store = createBillingStore(dbPool);
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
const START = new Date("2027-01-01T00:00:00Z"), END = new Date("2027-02-01T00:00:00Z");
const ADDRESS = { name: "Minta Szülő", country: "HU", postalCode: "1011", city: "Budapest", address: "Minta utca 1." };

let n = 0;
async function parent() {
  const [row] = await q<{ id: string }>(`INSERT INTO player_accounts (email) VALUES ($1) RETURNING id`, [`f2-${++n}@example.test`]);
  return { ownerId: row!.id, accountId: await store.ensureAccount(row!.id, ADDRESS) };
}
const input = (accountId: string, externalId: string, over: Partial<SubscriptionInput> = {}): SubscriptionInput =>
  ({ accountId, provider: "stripe", externalId, product: "alap_ho", state: "active", periodStart: START, periodEnd: END, cancelAtPeriodEnd: false, ...over });
const rows = (accountId: string) => q<{ external_id: string; state: string; grace_until: Date | null }>(
  `SELECT external_id, state, grace_until FROM billing_subscriptions WHERE account_id = $1 ORDER BY created_at, external_id`, [accountId]);

beforeEach(async () => { await dbPool.query("DELETE FROM billing_documents; DELETE FROM billing_payments; DELETE FROM billing_subscriptions; DELETE FROM billing_orders; DELETE FROM billing_accounts"); });
after(() => dbPool.end());

describe("Előfizetés F2 — adatbázis", () => {
  it("A4: a migráció oszlopai, indexei és kényszerei egyeznek a kódbeli sémával", async () => {
    for (const table of TABLES) {
      const config = getTableConfig(table);
      const columns = await q<{ column_name: string; is_nullable: string; type: string }>(
        `SELECT a.attname AS column_name, CASE WHEN a.attnotnull THEN 'NO' ELSE 'YES' END AS is_nullable, format_type(a.atttypid, a.atttypmod) AS type
           FROM pg_attribute a WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped`, [config.name]);
      const typeName = (t: string) => t.replace("character varying", "varchar").replace("character", "char").replace("timestamp with time zone", "timestamp with time zone");
      assert.deepEqual(columns.map((c) => `${c.column_name} ${typeName(c.type)} ${c.is_nullable}`).sort(),
        config.columns.map((c) => `${c.name} ${c.getSQLType()} ${c.notNull ? "NO" : "YES"}`).sort(), config.name);
      const constraints = (await q<{ name: string }>(`SELECT conname AS name FROM pg_constraint WHERE conrelid = $1::regclass AND contype IN ('c', 'f', 'u')`, [config.name])).map((r) => r.name).sort();
      const expected = [...config.checks.map((c) => c.name), ...config.foreignKeys.map((f) => f.getName()), ...config.columns.filter((c) => c.isUnique).map((c) => c.uniqueName!)].sort();
      assert.deepEqual(constraints, expected, config.name);
      const indexes = (await q<{ name: string }>(
        `SELECT c.relname AS name FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE i.indrelid = $1::regclass AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid)`,
        [config.name])).map((r) => r.name).sort();
      assert.deepEqual(indexes, config.indexes.map((i) => i.config.name!).sort(), config.name);
    }
  });

  it("A mentés ismételhető, a cím frissül, a hozzáférés a sorból olvasható", async () => {
    const { ownerId, accountId } = await parent();
    assert.equal(await store.liveSubscriptionOf(ownerId), null);
    assert.equal(await store.ensureAccount(ownerId, { ...ADDRESS, city: "Szeged" }), accountId);
    assert.deepEqual(await q(`SELECT city FROM billing_accounts WHERE id = $1`, [accountId]), [{ city: "Szeged" }]);
    for (let i = 0; i < 2; i++) assert.deepEqual(await store.saveSubscription(input(accountId, "sub_1")), { ok: true });
    assert.equal((await rows(accountId)).length, 1);
    assert.deepEqual(entitlementOf(await store.liveSubscriptionOf(ownerId), START), { tier: "alap", until: addDays(END, 3) });
  });

  it("A türelmi idő az első sikertelen próbától számít, pótlás után törlődik", async () => {
    const { ownerId, accountId } = await parent();
    await store.saveSubscription(input(accountId, "sub_g"));
    await store.saveSubscription(input(accountId, "sub_g", { state: "past_due" }), END);
    await store.saveSubscription(input(accountId, "sub_g", { state: "past_due" }), addDays(END, 7));
    assert.deepEqual((await store.liveSubscriptionOf(ownerId))!.graceUntil, addDays(END, 14));
    await store.saveSubscription(input(accountId, "sub_g", { periodStart: END, periodEnd: addDays(END, 28) }), addDays(END, 8));
    assert.equal((await rows(accountId))[0]!.grace_until, null);
  });

  it("Tiltott váltás, idegen fiók, hiányzó fiók: írás nélküli elutasítás", async () => {
    const one = await parent(), two = await parent();
    await store.saveSubscription(input(one.accountId, "sub_x"));
    await store.saveSubscription(input(one.accountId, "sub_x", { state: "ended" }));
    assert.deepEqual(await store.saveSubscription(input(one.accountId, "sub_x")), { ok: false, code: "FORBIDDEN_TRANSITION" });
    assert.deepEqual(await store.saveSubscription(input(one.accountId, "sub_x", { state: "ended", product: "vip_ho" })), { ok: true });
    assert.deepEqual(await q(`SELECT product, state FROM billing_subscriptions`), [{ product: "alap_ho", state: "ended" }], "végállapotú sor nem változik");
    assert.deepEqual(await store.saveSubscription(input(two.accountId, "sub_x")), { ok: false, code: "ACCOUNT_MISMATCH" });
    assert.deepEqual(await store.saveSubscription(input("nincs", "sub_y")), { ok: false, code: "NO_ACCOUNT" });
    assert.equal(await store.liveSubscriptionOf(one.ownerId), null);
  });

  it("A5: párhuzamos mentésnél is egy élő előfizetés marad", async () => {
    const { accountId } = await parent();
    const same = await Promise.all(Array.from({ length: 8 }, () => store.saveSubscription(input(accountId, "sub_same"))));
    assert.ok(same.every((r) => r.ok));
    const others = await Promise.all(Array.from({ length: 8 }, (_, i) => store.saveSubscription(input(accountId, `sub_${i}`))));
    assert.deepEqual(new Set(others.map((r) => (r.ok ? "ok" : r.code))), new Set(["ALREADY_LIVE"]));
    assert.equal((await rows(accountId)).length, 1);
    // Az adatbázis a kód nélkül is őrzi a szabályt.
    await assert.rejects(q(`INSERT INTO billing_subscriptions (account_id, provider, external_id, product, state, period_start, period_end) VALUES ($1, 'paypal', 'I-1', 'alap_ho', 'pending', $2, $3)`,
      [accountId, START, END]), /billing_subscriptions_one_live/);
    const two = [await parent(), await parent()];
    const cross = await Promise.all(two.map((p) => store.saveSubscription(input(p.accountId, "sub_cross"))));
    assert.deepEqual(cross.map((r) => (r.ok ? "ok" : r.code)).sort(), ["ACCOUNT_MISMATCH", "ok"]);
  });

  it("Véletlen állapotsorok: végállapotból nincs kilépés, élő sorból legfeljebb egy", async () => {
    const random = mulberry32(2026), pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
    const { accountId } = await parent();
    const closed = new Map<string, string>();
    for (let i = 0; i < 300; i++) {
      await store.saveSubscription(input(accountId, `sub_r${Math.floor(random() * 12)}`, { state: pick(SUBSCRIPTION_STATES) }), addDays(START, i));
      const now = await rows(accountId);
      assert.ok(now.filter((r) => (LIVE_STATES as readonly string[]).includes(r.state)).length <= 1);
      for (const [id, state] of closed) assert.equal(now.find((r) => r.external_id === id)?.state, state);
      for (const r of now) if (!(LIVE_STATES as readonly string[]).includes(r.state)) closed.set(r.external_id, r.state);
    }
    assert.ok(closed.size >= 3, "a sorozat valóban zárt le előfizetéseket");
  });

  it("A6: a szülői fiók törlése után a számlázási sor hivatkozás nélkül megmarad", async () => {
    const { ownerId, accountId } = await parent();
    await store.saveSubscription(input(accountId, "sub_del", { state: "ended" }));
    await q(`DELETE FROM player_accounts WHERE id = $1`, [ownerId]);
    assert.deepEqual(await q(`SELECT owner_account_id FROM billing_accounts WHERE id = $1`, [accountId]), [{ owner_account_id: null }]);
    assert.equal((await rows(accountId)).length, 1);
  });
});
