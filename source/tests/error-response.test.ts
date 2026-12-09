import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { GENERIC_SERVER_ERROR, sanitizeServerErrorMessage } from "../server/lib/error-response";

/**
 * SEC-08 (docs/specs/2026-12-02-sec-08-hibauzenet.md): ~56 handlers answer `{ message: err.message }` on 500; the old filter
 * only caught `Failed query:` / `does not exist` / `violates`, so network, SQL, auth and JS-internal error texts leaked.
 */

const LEAKS = [
  "Failed query: select * from users",
  'relation "html_files" does not exist',
  "duplicate key value violates unique constraint \"users_email_key\"",
  "connect ECONNREFUSED 10.0.0.5:5432",
  "connect ETIMEDOUT 3.120.11.4:5432",
  "getaddrinfo ENOTFOUND ep-cool-db-123456.eu-central-1.aws.neon.tech",
  "read ECONNRESET",
  'syntax error at or near "FROM"',
  'column "foo" of relation "bar" is ambiguous',
  "password authentication failed for user \"neondb_owner\"",
  "Cannot read properties of undefined (reading 'id')",
  "storage.getFoo is not a function",
  "ENOENT: no such file or directory, open '/opt/render/project/src/source/dist/x.html'",
  "Error: boom\n    at Object.<anonymous> (D:\\repo\\WEBSULI\\source\\server\\routes.ts:12:3)",
  "terminating connection due to administrator command",
];
const USER_MESSAGES = [
  "Nem sikerült feliratkozni. Próbáld újra később.",
  "Szöveg felolvasása sikertelen",
  "A lecke sérült, szólj az adminnak.",
  "Hiba",
];

test("SEC-08: a belső hibaszövegek általános üzenetre cserélődnek", () => {
  for (const msg of LEAKS) assert.equal(sanitizeServerErrorMessage(msg), GENERIC_SERVER_ERROR, msg);
});

test("SEC-08: a szándékos magyar felhasználói üzenetek változatlanok", () => {
  for (const msg of USER_MESSAGES) assert.equal(sanitizeServerErrorMessage(msg), msg);
});

test("SEC-08: az index.ts res.json-szűrője a közös függvényt hívja", () => {
  const src = readFileSync(new URL("../server/index.ts", import.meta.url), "utf8");
  assert.match(src, /sanitizeServerErrorMessage\(/);
});

test("SEC-08 review #774: ambiguous column, pg_hba and common TypeError shapes are hidden too", () => {
  for (const msg of [
    'column reference "id" is ambiguous',
    'no pg_hba.conf entry for host "10.1.2.3", user "app", database "websuli", no encryption',
    "Cannot destructure property 'endpoint' of 'req.body' as it is undefined.",
    "Cannot convert undefined or null to object",
    "Cannot set properties of undefined (setting 'x')",
  ]) assert.equal(sanitizeServerErrorMessage(msg), GENERIC_SERVER_ERROR, msg);
});
