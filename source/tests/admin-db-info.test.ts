// P-053-A: /api/admin/database/info counts rows instead of loading whole tables (docs/specs/2026-12-02-p053-database-info-szamlalas.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDatabaseInfo, DATABASE_INFO_TABLES } from "../server/admin-db-info";

test("buildDatabaseInfo: the response shape is unchanged and the counts come from the counters", async () => {
  const calls: string[] = [];
  const info = await buildDatabaseInfo({
    countMaterials: async () => { calls.push("materials"); return 268; },
    countUsers: async () => { calls.push("users"); return 12; },
    databaseUrl: "postgresql://host.example/db",
  });
  assert.deepEqual(info, {
    materials: 268,
    users: 12,
    tables: [...DATABASE_INFO_TABLES],
    databaseType: "PostgreSQL",
    databaseUrl: "postgresql://host.example/db",
  });
  assert.deepEqual(calls.sort(), ["materials", "users"]);
});

test("buildDatabaseInfo: a non-numeric counter result is a number (pg count can arrive as a string)", async () => {
  const info = await buildDatabaseInfo({
    countMaterials: async () => "7" as unknown as number,
    countUsers: async () => 0,
    databaseUrl: undefined,
  });
  assert.equal(info.materials, 7);
  assert.equal(info.users, 0);
  assert.equal(info.databaseUrl, undefined);
});

test("routes.ts: database/info no longer loads the whole users table or the lesson list", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../server/routes.ts", import.meta.url), "utf8");
  const at = src.indexOf('adminRouter.get("/database/info"');
  assert.ok(at > 0);
  const body = src.slice(at, src.indexOf("adminRouter.get(", at + 10));
  assert.doesNotMatch(body, /db\.select\(\)\.from\(users\)/);
  assert.doesNotMatch(body, /getAllHtmlFiles\(/);
  assert.match(body, /buildDatabaseInfo\(/);
});
