import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";

import { createSubscribeEmailHandler } from "../server/subscribe-email";

/**
 * SEC-06 (docs/specs/2026-12-02-sec-06-feliratkozas.md): the public subscription answered 400 "already subscribed" for a
 * known address and 200 for a new one — anyone could test whether an address is on the WEBSULI list. Both now get the
 * same 200 answer.
 */

async function withApp(store: Set<string>, failWith: Error | null, run: (post: (body: unknown) => Promise<{ status: number; text: string }>) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.post("/api/subscribe-email", createSubscribeEmailHandler({
    async addExtraEmail(email) {
      if (failWith) throw failWith;
      if (store.has(email)) throw new Error("duplicate key value violates unique constraint");
      store.add(email);
    },
  }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/subscribe-email`;
  const post = async (body: unknown) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  };
  try { await run(post); } finally { server.close(); }
}

test("SEC-06: új és már feliratkozott címre azonos válasz (nincs felsorolás)", async () => {
  await withApp(new Set(["szulo@example.com"]), null, async (post) => {
    const fresh = await post({ email: "uj@example.com", classrooms: [3] });
    const known = await post({ email: "szulo@example.com", classrooms: [3] });
    assert.equal(fresh.status, 200);
    assert.deepEqual(known, fresh);
  });
});

test("SEC-06: hibás bemenet továbbra is 400", async () => {
  await withApp(new Set(), null, async (post) => {
    assert.equal((await post({ email: "nem-cim", classrooms: [3] })).status, 400);
    assert.equal((await post({ email: "a@b.hu", classrooms: [] })).status, 400);
    assert.equal((await post({ email: "a@b.hu", classrooms: [13] })).status, 400);
    assert.equal((await post({ classrooms: [1] })).status, 400);
  });
});

test("SEC-06: adatbázis-hiba 500, a hiba szövege nélkül", async () => {
  await withApp(new Set(), new Error("connect ECONNREFUSED 10.0.0.5:5432"), async (post) => {
    const r = await post({ email: "a@b.hu", classrooms: [1] });
    assert.equal(r.status, 500);
    assert.ok(!r.text.includes("ECONNREFUSED"));
  });
});

/* SEC-06b (docs/specs/2026-12-26-potlas-nyitott-hibak.md, H11): two-step subscription behind SUBSCRIBE_CONFIRM. */
const { createSubscribeConfirm, readSubscription, signSubscription, subscribeConfirmEnabled, SUBSCRIBE_LINK_TTL_MS } = await import("../server/subscribe-confirm");

test("SEC-06b: alapból KI; a token aláírt, lejár, és nem írható át", () => {
  assert.deepEqual([{}, { SUBSCRIBE_CONFIRM: "igen" }, { SUBSCRIBE_CONFIRM: "on" }].map((e) => subscribeConfirmEnabled(e as NodeJS.ProcessEnv)), [false, false, true]);
  const s = { email: "szulo@example.com", classrooms: [3, 5] };
  const token = signSubscription(s, "titok", 1000);
  assert.deepEqual(readSubscription(token, "titok", 1000 + SUBSCRIBE_LINK_TTL_MS - 1), s);
  assert.equal(readSubscription(token, "titok", 1000 + SUBSCRIBE_LINK_TTL_MS), null, "lejárt");
  assert.equal(readSubscription(token, "másik titok", 1000), null);
  const [, sig] = token.split(".");
  const forged = `${Buffer.from(JSON.stringify(["mas@example.com", [1], 9e15])).toString("base64url")}.${sig}`;
  for (const bad of [forged, "", "a.b", `${token}.x`, token.slice(0, -2), null, 5, "x".repeat(2000)]) assert.equal(readSubscription(bad, "titok", 1000), null, String(bad).slice(0, 20));
});

test("SEC-06b: megerősítésig semmi nem tárolódik; ismert címre nem megy levél, a válasz azonos; címenként 10 percenként egy levél", async () => {
  const active = new Set(["ismert@example.com"]);
  const mails: Array<{ to: string; text: string }> = [];
  let ready = true;
  const flow = createSubscribeConfirm({
    isSubscribed: async (email) => active.has(email), subscribe: async ({ email }) => { active.add(email); },
    send: async (to, mail) => { mails.push({ to, text: mail.text }); }, mailReady: () => ready, secret: () => "titok", baseUrl: () => "https://websuli.vip",
  });
  const app = express();
  app.use(express.json());
  app.post("/s", createSubscribeEmailHandler({ addExtraEmail: async () => assert.fail("megerősítés előtt nem tárolhat"), confirmation: { enabled: () => true, request: flow.request } }));
  app.post("/c", flow.confirm);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, text: await r.text() };
  };
  try {
    const fresh = await post("/s", { email: "Uj@example.com", classrooms: [3] });
    assert.equal(fresh.status, 200);
    assert.equal(JSON.parse(fresh.text).pending, true);
    assert.deepEqual(await post("/s", { email: "ismert@example.com", classrooms: [3] }), fresh, "ugyanaz a válasz");
    await post("/s", { email: "uj@example.com", classrooms: [3] });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(mails.map((m) => m.to), ["Uj@example.com"], "ismert címre és 10 percen belül újra nem megy levél");
    const token = /https:\/\/websuli\.vip\/feliratkozas#t=(\S+)/.exec(mails[0]!.text)![1];
    assert.equal((await post("/c", { token: `${token}x` })).status, 400);
    assert.equal(active.has("Uj@example.com"), false);
    assert.equal((await post("/c", { token })).status, 200);
    assert.equal(active.has("Uj@example.com"), true);
    ready = false;
    assert.equal((await post("/s", { email: "harmadik@example.com", classrooms: [3] })).status, 503, "levélküldés nélkül nem ígér levelet");
  } finally { server.close(); }
});
