/**
 * ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md): stored admin subject override for file cards.
 * (1) `withCurriculum` takes the stored override last (key / explicit "Egyéb" / automatic), (2) the admin-only
 * `PUT /api/html-files/:id/subject` route with the REAL `isAuthenticatedAdmin` guard, (3) migration 0054 ↔ Drizzle schema.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import express from "express";
import { getTableConfig } from "drizzle-orm/pg-core";

// No database: unreachable loopback address (the pool only logs). Admin policy: one allow-listed address.
process.env.DATABASE_URL ??= "postgresql://authz:authz@127.0.0.1:1/admin_targy";
process.env.SESSION_SECRET ??= "admin-targy-feluliras-test-secret-0123456789";
process.env.ADMIN_ALLOWLIST = "admin@example.test";

const { withCurriculum } = await import("../server/curriculum/index");
const { SUBJECT_OVERRIDE_KEYS, SUBJECT_OVERRIDE_OTHER } = await import("../shared/subject-override");
const { registerMaterialSubjectRoutes } = await import("../server/material-subject-routes");
const { isAuthenticatedAdmin } = await import("../server/auth");
const { htmlFiles } = await import("../shared/schema");

const bolyai = { id: "c6b4656c-c292-45ea-8471-39273802188b", title: "8. osztály - Bolyai Természettudományi Felkészítő", classroom: 8, contentType: "lesson" };

describe("withCurriculum: the stored override decides last", () => {
  it("no override (null / missing) → the computed subject is unchanged (automatic)", async () => {
    const [plain] = await withCurriculum([{ ...bolyai }]);
    const [auto] = await withCurriculum([{ ...bolyai, subjectOverride: null }]);
    assert.equal(plain.subject, "biologia", "precondition: measured live 2026-12-07 — the title guess gives biologia");
    assert.deepEqual({ subject: auto.subject, curriculum: auto.curriculum }, { subject: plain.subject, curriculum: plain.curriculum });
  });

  it("a subject key wins over the computed subject", async () => {
    const [r] = await withCurriculum([{ ...bolyai, subjectOverride: "termeszetismeret" }]);
    assert.equal(r.subject, "termeszetismeret");
  });

  it("explicit Egyéb → subject null (the „Egyéb” group) and no curriculum position", async () => {
    const files = [
      { id: "2b4e9607-a548-4612-8c71-329ae09367cd", title: "5. osztályos kompetenciamérés felkészítő", classroom: 5, subjectOverride: SUBJECT_OVERRIDE_OTHER },
      { id: "m-5", title: "5. osztály matematika: törtek összeadása", classroom: 5, subjectOverride: SUBJECT_OVERRIDE_OTHER },
    ];
    for (const r of await withCurriculum(files)) {
      assert.equal(r.subject, null, r.id);
      assert.equal(r.curriculum, null, r.id);
    }
  });

  it("an unknown stored value is ignored (automatic), never shown as a group", async () => {
    const [plain] = await withCurriculum([{ ...bolyai }]);
    for (const bad of ["xyz", "nemet", "", "EGYEB"]) {
      const [r] = await withCurriculum([{ ...bolyai, subjectOverride: bad }]);
      assert.equal(r.subject, plain.subject, bad);
    }
  });

  it("the curriculum label stays only within the overriding subject", async () => {
    const math = { id: "m-5", title: "5. osztály matematika: törtek összeadása", classroom: 5 };
    const [plain] = await withCurriculum([{ ...math }]);
    assert.equal(plain.subject, "matematika", "precondition");
    assert.ok(plain.curriculum, "precondition: a curriculum match");
    const [same] = await withCurriculum([{ ...math, subjectOverride: "matematika" }]);
    assert.deepEqual(same.curriculum, plain.curriculum);
    const [other] = await withCurriculum([{ ...math, subjectOverride: "angol" }]);
    assert.equal(other.subject, "angol");
    assert.equal(other.curriculum, null, "a math curriculum label must not stay on an English card");
  });

  it("the selectable keys all have a home-page group name; Egyéb is the separate sentinel", async () => {
    const { SUBJECT_LABELS } = await import("../shared/subjects");
    assert.ok(SUBJECT_OVERRIDE_KEYS.length >= 15);
    for (const k of SUBJECT_OVERRIDE_KEYS) assert.ok(SUBJECT_LABELS[k], k);
    assert.ok(!SUBJECT_OVERRIDE_KEYS.includes(SUBJECT_OVERRIDE_OTHER));
    for (const k of ["termeszetismeret", "informatika", "angol"]) assert.ok(SUBJECT_OVERRIDE_KEYS.includes(k), k);
  });
});

type User = { id: string; email: string; isAdmin: boolean };
async function server(save: (id: string, value: string | null, userId: string) => Promise<{ before: string | null; after: string | null } | null>) {
  const calls = { save: [] as unknown[][], invalidate: 0, log: [] as string[] };
  const app = express();
  app.use(express.json());
  // Test session: the user rides in a header; the REAL admin guard decides.
  app.use((req, _res, next) => {
    const raw = req.headers["x-test-user"];
    const user = typeof raw === "string" ? (JSON.parse(raw) as User) : undefined;
    Object.assign(req, { user, isAuthenticated: () => Boolean(user) });
    next();
  });
  registerMaterialSubjectRoutes(app, {
    guard: isAuthenticatedAdmin,
    save: async (id, value, userId) => { calls.save.push([id, value, userId]); return save(id, value, userId); },
    invalidateFiles: async () => { calls.invalidate += 1; },
    audit: (line) => { calls.log.push(line); },
  });
  const srv = app.listen(0);
  await new Promise((r) => srv.once("listening", r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const put = (id: string, body: unknown, user?: User) => fetch(`${base}/api/html-files/${id}/subject`, {
    method: "PUT",
    headers: { "content-type": "application/json", ...(user ? { "x-test-user": JSON.stringify(user) } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000), // a hung handler is a failure, not a stuck run
  });
  return { calls, put, close: () => new Promise((r) => srv.close(r)) };
}
const admin: User = { id: "admin-1", email: "admin@example.test", isAdmin: true };
const learner: User = { id: "user-2", email: "user@example.test", isAdmin: false };
const id = "c6b4656c-c292-45ea-8471-39273802188b";

describe("PUT /api/html-files/:id/subject", () => {
  it("anonymous → 401, logged-in non-admin → 403; nothing is written", async () => {
    const s = await server(async () => ({ before: null, after: "egyeb" }));
    try {
      assert.equal((await s.put(id, { subjectOverride: "egyeb" })).status, 401);
      assert.equal((await s.put(id, { subjectOverride: "egyeb" }, learner)).status, 403);
      assert.equal(s.calls.save.length, 0);
      assert.equal(s.calls.invalidate, 0);
    } finally { await s.close(); }
  });

  it("invalid key / missing field / bad id → 400; nothing is written", async () => {
    const s = await server(async () => ({ before: null, after: "egyeb" }));
    try {
      for (const body of [{ subjectOverride: "kemia2" }, { subjectOverride: "nemet" }, { subjectOverride: 5 }, {}, { subjectOverride: "auto" }]) {
        assert.equal((await s.put(id, body, admin)).status, 400, JSON.stringify(body));
      }
      assert.equal((await s.put("bad%20id!", { subjectOverride: "egyeb" }, admin)).status, 400);
      assert.equal(s.calls.save.length, 0);
    } finally { await s.close(); }
  });

  it("unknown material → 404, the list cache is not touched", async () => {
    const s = await server(async () => null);
    try {
      assert.equal((await s.put(id, { subjectOverride: "angol" }, admin)).status, 404);
      assert.equal(s.calls.invalidate, 0);
    } finally { await s.close(); }
  });

  it("admin saves Egyéb / a key / automatic (null) → 200, list cache emptied, audit line with old → new and the admin", async () => {
    let current: string | null = null;
    const s = await server(async (_id, value) => { const before = current; current = value; return { before, after: value }; });
    try {
      for (const value of [SUBJECT_OVERRIDE_OTHER, "termeszetismeret", null]) {
        const res = await s.put(id, { subjectOverride: value }, admin);
        assert.equal(res.status, 200, String(value));
        assert.deepEqual(await res.json(), { id, subjectOverride: value });
      }
      assert.deepEqual(s.calls.save, [[id, "egyeb", "admin-1"], [id, "termeszetismeret", "admin-1"], [id, null, "admin-1"]]);
      assert.equal(s.calls.invalidate, 3);
      assert.equal(s.calls.log.length, 3);
      assert.match(s.calls.log[1], new RegExp(`${id}.*egyeb.*termeszetismeret.*admin-1`));
      assert.match(s.calls.log[2], /termeszetismeret.*auto/);
    } finally { await s.close(); }
  });
});

describe("migration 0054 ↔ Drizzle schema", () => {
  const migration = readFileSync(new URL("../migrations/0054_html_files_subject_override.sql", import.meta.url), "utf8");
  it("html_files gets the three nullable override columns, additively", () => {
    const cols = new Map(getTableConfig(htmlFiles).columns.map((c) => [c.name, c]));
    for (const name of ["subject_override", "subject_override_by", "subject_override_at"]) {
      assert.ok(cols.has(name), `schema: ${name}`);
      assert.equal(cols.get(name)!.notNull, false, `${name} nullable`);
      assert.match(migration, new RegExp(`ADD COLUMN IF NOT EXISTS ${name}\\b`), `migration: ${name}`);
    }
    assert.match(migration, /REFERENCES users\(id\) ON DELETE SET NULL/);
    const statements = migration.split(/\r?\n/).filter((l) => !l.trim().startsWith("--")).join("\n");
    assert.doesNotMatch(statements, /DROP\s+(TABLE|COLUMN)/i, "no destructive statement (the rollback is a comment)");
  });
});
