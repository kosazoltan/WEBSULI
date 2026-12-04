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
