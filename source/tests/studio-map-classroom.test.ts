/**
 * STUDIO-TERKEP-EVFOLYAM-JAVITAS (docs/specs/2026-12-07-studio-terkep-evfolyam.md): the owner corrects a knowledge map's target
 * grade from the Studio so remake / from-map / continue (which inherit `knowledge_maps.classroom`) run with the right grade.
 *
 * Covered here (no database): body validation (integer 0-12), the endpoint logic against an in-memory store (conditional write,
 * audit line, 404 / 409 / unchanged), the HTTP wiring of the handler, and the real `studioRouter`: the route is registered and a
 * non-admin gets 403 (unauthenticated 401) before the handler runs.
 */
import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import express, { type NextFunction, type Request, type Response } from "express";

// No database connection: an unreachable loopback address (the pool only logs, no query is made) — same as admin-route-guard.
process.env.DATABASE_URL = "postgresql://authz:***@127.0.0.1:1/map_classroom";
process.env.SESSION_SECRET ??= "map-classroom-test-secret-0123456789";

const { parseMapClassroomBody, changeMapClassroom, mapClassroomHandler } = await import("../server/studio/map-classroom");
const { studioRouter } = await import("../server/studio/routes");

type Row = { id: string; classroom: number; status: string };

function memoryStore(rows: Row[], opts: { raceTo?: number } = {}) {
  const writes: Array<{ id: string; from: number; to: number }> = [];
  const loads: string[] = [];
  return {
    writes,
    loads,
    async load(id: string) { loads.push(id); const r = rows.find((x) => x.id === id); return r ? { ...r } : undefined; },
    async update(id: string, from: number, to: number) {
      writes.push({ id, from, to });
      const r = rows.find((x) => x.id === id);
      if (opts.raceTo !== undefined && r) r.classroom = opts.raceTo; // another admin changed it between load and write
      if (!r || r.classroom !== from) return false;
      r.classroom = to;
      return true;
    },
  };
}

async function withApp(app: express.Express, run: (base: string) => Promise<void>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  try { await run(`http://127.0.0.1:${addr.port}`); }
  finally { await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))); }
}

function asUser(user: Record<string, unknown> | null) {
  return (req: Request, _res: Response, next: NextFunction) => {
    (req as unknown as { user?: unknown }).user = user ?? undefined;
    (req as unknown as { isAuthenticated: () => boolean }).isAuthenticated = () => user !== null;
    next();
  };
}

describe("parseMapClassroomBody — only an integer grade 0-12 is accepted", () => {
  for (const ok of [0, 1, 7, 12]) {
    it(`accepts ${ok}`, () => assert.deepEqual(parseMapClassroomBody({ classroom: ok, expectedClassroom: ok }), { ok: true, classroom: ok, expectedClassroom: ok }));
  }
  for (const bad of [-1, 13, 7.5, "7", null, undefined, Number.NaN]) {
    it(`rejects ${String(bad)} (${typeof bad})`, () => {
      const r = parseMapClassroomBody({ classroom: bad, expectedClassroom: 4 });
      assert.equal(parseMapClassroomBody({ classroom: 4, expectedClassroom: bad }).ok, false);
      assert.equal(r.ok, false);
      assert.match((r as { message: string }).message, /0 és 12/);
    });
  }
  it("rejects a missing body", () => assert.equal(parseMapClassroomBody(undefined).ok, false));
});

describe("changeMapClassroom — endpoint logic", () => {
  it("rewrites only the target grade with a conditional write and one audit line", async () => {
    const store = memoryStore([{ id: "m1", classroom: 4, status: "approved" }]);
    const lines: string[] = [];
    const r = await changeMapClassroom(store, { mapId: "m1", body: { classroom: 7, expectedClassroom: 4 }, actorId: "admin-1" }, (l) => lines.push(l));
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { map: { id: "m1", classroom: 7, previousClassroom: 4, status: "approved" } });
    assert.deepEqual(store.writes, [{ id: "m1", from: 4, to: 7 }]);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /m1/);
    assert.match(lines[0], /4\. → 7\. osztály/);
    assert.match(lines[0], /admin-1/);
  });

  it("invalid grade → 400 without reading or writing", async () => {
    const store = memoryStore([{ id: "m1", classroom: 4, status: "approved" }]);
    const r = await changeMapClassroom(store, { mapId: "m1", body: { classroom: 13, expectedClassroom: 4 }, actorId: "admin-1" }, () => {});
    assert.equal(r.status, 400);
    assert.equal(store.loads.length, 0);
    assert.equal(store.writes.length, 0);
  });

  it("unknown map → 404", async () => {
    const store = memoryStore([]);
    const r = await changeMapClassroom(store, { mapId: "nope", body: { classroom: 7, expectedClassroom: 4 }, actorId: "admin-1" }, () => {});
    assert.equal(r.status, 404);
    assert.equal(store.writes.length, 0);
  });

  it("same grade → 200 unchanged, no write and no audit line", async () => {
    const store = memoryStore([{ id: "m1", classroom: 7, status: "draft" }]);
    const lines: string[] = [];
    const r = await changeMapClassroom(store, { mapId: "m1", body: { classroom: 7, expectedClassroom: 7 }, actorId: "admin-1" }, (l) => lines.push(l));
    assert.equal(r.status, 200);
    assert.equal((r.body as { unchanged?: boolean }).unchanged, true);
    assert.equal(store.writes.length, 0);
    assert.equal(lines.length, 0);
  });

  it("missing initial grade → 400 without reading", async () => {
    const store = memoryStore([]);
    const r = await changeMapClassroom(store, { mapId: "m1", body: { classroom: 7 }, actorId: "admin-1" }, () => {});
    assert.equal(r.status, 400);
    assert.deepEqual(store.loads, []);
  });

  it("a stale editor cannot overwrite another admin's grade before the first server read", async () => {
    const store = memoryStore([{ id: "m1", classroom: 5, status: "approved" }]);
    const lines: string[] = [];
    for (const classroom of [7, 5]) {
      const r = await changeMapClassroom(store, { mapId: "m1", body: { classroom, expectedClassroom: 4 }, actorId: "admin-1" }, (l) => lines.push(l));
      assert.equal(r.status, 409);
    }
    assert.deepEqual(store.writes, []);
    assert.deepEqual(lines, []);
  });

  it("grade changed meanwhile → 409, nothing overwritten silently", async () => {
    const store = memoryStore([{ id: "m1", classroom: 4, status: "approved" }], { raceTo: 5 });
    const lines: string[] = [];
    const r = await changeMapClassroom(store, { mapId: "m1", body: { classroom: 7, expectedClassroom: 4 }, actorId: "admin-1" }, (l) => lines.push(l));
    assert.equal(r.status, 409);
    assert.equal(lines.length, 0);
  });
});

describe("HTTP wiring", () => {
  it("mapClassroomHandler reads :id, the JSON body and the admin id", async () => {
    const store = memoryStore([{ id: "m1", classroom: 4, status: "approved" }]);
    const lines: string[] = [];
    const app = express();
    app.use(express.json());
    app.use(asUser({ id: "admin-9", isAdmin: true }));
    app.patch("/maps/:id/classroom", mapClassroomHandler(store, (l) => lines.push(l)));
    await withApp(app, async (base) => {
      const res = await fetch(`${base}/maps/m1/classroom`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ classroom: 7, expectedClassroom: 4 }) });
      assert.equal(res.status, 200);
      assert.equal(((await res.json()) as { map: { classroom: number } }).map.classroom, 7);
    });
    assert.deepEqual(store.writes, [{ id: "m1", from: 4, to: 7 }]);
    assert.match(lines[0], /admin-9/);
  });

  it("the real studioRouter registers PATCH /maps/:id/classroom", () => {
    const stack = (studioRouter as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> }).stack;
    assert.ok(stack.some((l) => l.route?.path === "/maps/:id/classroom" && l.route.methods.patch === true));
  });

  for (const [who, user, status] of [["non-admin", { id: "u1", isAdmin: false }, 403], ["anonymous", null, 401]] as const) {
    it(`the real studioRouter answers ${status} to a ${who} before the handler runs`, async () => {
      const app = express();
      app.use(express.json());
      app.use(asUser(user));
      app.use("/api/studio", studioRouter);
      await withApp(app, async (base) => {
        const res = await fetch(`${base}/api/studio/maps/m1/classroom`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ classroom: 7, expectedClassroom: 4 }) });
        assert.equal(res.status, status);
      });
    });
  }
});
