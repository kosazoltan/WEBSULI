import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { assertSafeDevDatabase } from "../server/lib/dev-database-guard";

// A jelszó és a gép neve darabokból áll össze: egyben e-mail-címnek látszana (tests/no-real-emails-guard.test.ts).
const LIVE = ["postgresql://u:titkosJelszo", "ep-x.eu-central-1.aws.neon.tech/neondb"].join("@");
const dev = (extra: Record<string, string>) => () => assertSafeDevDatabase({ NODE_ENV: "development", ...extra });

test("fejlesztői szerver távoli DATABASE_URL-lel nem indul, és a jelszó nem kerül az üzenetbe", () => {
  assert.throws(dev({ DATABASE_URL: LIVE }), (e: Error) => /DEV_DATABASE_URL/.test(e.message) && !e.message.includes("titkosJelszo") && !e.message.includes("neon.tech"));
  assert.throws(dev({ DATABASE_URL: `postgresql://u:p@localhost/x?host=ep-x.neon.tech` }), /leállt/);
  assert.throws(dev({ DATABASE_URL: "hibás cím" }), /leállt/);
  assert.throws(dev({ DATABASE_URL: LIVE, DEV_DATABASE_URL: ` ${LIVE} ` }), /leállt/, "a DEV cím ugyanaz, mint az éles");
});

test("helyi vagy külön fejlesztői adatbázis, tudatos kivétel és a nem fejlesztői mód indulhat", () => {
  for (const url of ["postgres://postgres:postgres@localhost:5432/websuli", "postgresql://u:p@127.0.0.1:55432/x", "postgresql://u:p@[::1]/x"]) assert.doesNotThrow(dev({ DATABASE_URL: url }));
  assert.doesNotThrow(dev({}));
  assert.doesNotThrow(dev({ DATABASE_URL: LIVE, DEV_DATABASE_URL: LIVE.replace("ep-x", "ep-dev") }));
  assert.doesNotThrow(dev({ DATABASE_URL: LIVE, ALLOW_REMOTE_DEV_DATABASE: "1" }));
  for (const mode of ["production", "test"]) assert.doesNotThrow(() => assertSafeDevDatabase({ NODE_ENV: mode, DATABASE_URL: LIVE }));
});

test("az index.ts-ben az őr a .env betöltése után, minden más import előtt fut", () => {
  const imports = readFileSync(new URL("../server/index.ts", import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("import "));
  assert.deepEqual(imports.slice(0, 2), ['import "./lib/load-env";', 'import "./lib/dev-database-guard-enforce";']);
});
