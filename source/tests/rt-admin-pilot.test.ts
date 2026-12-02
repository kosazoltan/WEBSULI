import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { connectPlayer, getTicket, startHarness, type Harness, type Player } from "./support/rt-harness";

/* docs/specs/2026-12-02-p018-mp-admin-pilot.md (owner decision 2026-12-02): with MP_MODE=admin the realtime duel is reachable
   ONLY with an admin account — students neither see nor reach it (no join ticket, handshake refused, status reports it off). */

const harnesses: Harness[] = [];
const players: Player[] = [];
async function harness(env: Record<string, string>) {
  const h = await startHarness({ env });
  harnesses.push(h);
  return h;
}
after(async () => {
  for (const p of players) p.close();
  for (const h of harnesses) await h.close().catch(() => {});
});
const status = async (h: Harness, headers: Record<string, string> = {}) => (await fetch(`http://127.0.0.1:${h.port}/api/rt/status`, { headers })).json();

describe("P-018 admin pilot — MP_MODE=admin is admin-only", () => {
  it("R2: a guest or non-admin user gets no ticket at all (join included); an admin gets both", async () => {
    const h = await harness({ MP_MODE: "admin" });
    const created = await getTicket(h, { intent: "create" }, { "x-test-user": "admin" });
    assert.equal(created.status, 200);
    const host = await connectPlayer(h, created.json.ticket as string);
    players.push(host);
    const ack = await host.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} });
    assert.equal(ack.ok, true, JSON.stringify(ack));
    const code = (ack as { roomCode: string }).roomCode;
    assert.deepEqual(await getTicket(h, { intent: "join", code }), { status: 403, json: { code: "FEATURE_DISABLED" } }, "guest join");
    assert.deepEqual(await getTicket(h, { intent: "join", code }, { "x-test-user": "user" }), { status: 403, json: { code: "FEATURE_DISABLED" } }, "non-admin join");
    assert.equal((await getTicket(h, { intent: "join", code }, { "x-test-user": "admin2" })).status, 200, "a second admin account joins");
  });

  it("R3: the handshake refuses a non-admin ticket (e.g. issued before the mode switch)", async () => {
    const h = await harness({ MP_MODE: "admin" });
    const guest = h.rt.tickets!.issue({ kind: "guest", sub: "guest:y", nickname: "Kis Róka", avatar: null, grade: null, intent: { kind: "join", code: "ABCD" } });
    await assert.rejects(connectPlayer(h, guest.ticket), (e: Error & { code?: string }) => e.code === "FEATURE_DISABLED");
  });

  it("R4: the status hides the online part from non-admins; counts and mode stay readable for the deploy scheduler", async () => {
    const h = await harness({ MP_MODE: "admin" });
    for (const headers of [{}, { "x-test-user": "user" }] as Array<Record<string, string>>) {
      const st = await status(h, headers);
      assert.equal(st.enabled, false);
      assert.equal(st.available, "off");
      assert.equal(st.mode, "admin");
      assert.equal(st.activeMatches, 0);
    }
    const admin = await status(h, { "x-test-user": "admin" });
    assert.equal(admin.enabled, true);
    assert.notEqual(admin.available, "off");
  });

  it("R5: `on` mode is unchanged — a guest still joins with the code", async () => {
    const h = await harness({ MP_MODE: "on" });
    assert.equal((await status(h)).enabled, true);
    const created = await getTicket(h, { intent: "create" }, { "x-test-user": "admin" });
    const host = await connectPlayer(h, created.json.ticket as string);
    players.push(host);
    const ack = await host.request("room:create", { gameId: "parbaj", mode: "duel", grade: 5, settings: {} });
    assert.equal(ack.ok, true, JSON.stringify(ack));
    const join = await getTicket(h, { intent: "join", code: (ack as { roomCode: string }).roomCode });
    assert.equal(join.status, 200, JSON.stringify(join.json));
  });
});
