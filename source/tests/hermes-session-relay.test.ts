import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * SESSION-RELAY (session-relay blueprint §6.11, Hermes-specific): the relay starts a NEW Desktop-visible session through
 * the shared gateway (session.create + prompt.submit) — never through cron, whose sessions the Desktop does not show
 * (owner, 2026-12-01) — and keeps exactly one live WEBSULI session (archive every session that started earlier).
 */

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

test("uj-session.mjs refuses a missing cwd/prompt with exit 2 and a JSON line", () => {
  const r = spawnSync(process.execPath, [join(ROOT, "scripts/hermes/uj-session.mjs"), "--cwd", join(ROOT, "nincs-ilyen-mappa")], {
    encoding: "utf8",
  });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout.trim()).ok, false);
});

test("uj-session.mjs creates a Desktop (gui) session over the gateway and proves the turn from the session store", () => {
  const src = read("scripts/hermes/uj-session.mjs");
  assert.match(src, /'session\.create'/);
  assert.match(src, /source: 'gui'/);
  assert.match(src, /'prompt\.submit'/);
  assert.match(src, /message_count/);
});

test("session-relay.sh never uses cron and archives the older sessions after the new one started", () => {
  const relay = read("scripts/hermes/session-relay.sh");
  const code = relay.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");
  assert.doesNotMatch(code, /hermes cron/);
  const start = code.indexOf("uj-session.mjs");
  const archive = code.indexOf("session-archive.sh");
  assert.ok(start > 0 && archive > start, "archive must run after the new session is proven");
  assert.match(code, /lanc-futtat/); // running chain guard
  assert.match(code, /--check/); // handoff check before the switch
  assert.match(code, /set -u -o pipefail/);
  assert.match(code, /exit 10/); // a failed archive is not reported as success
});

test("session-archive.sh: usage error exits 2, failures propagate, the newest interactive session is kept", () => {
  const archive = read("scripts/hermes/session-archive.sh");
  assert.match(archive, /set -u -o pipefail/);
  assert.match(archive, /exit \$fail/);
  assert.match(archive, /source NOT IN \('cron', 'subagent'\)/);
  const r = spawnSync("bash", [join(ROOT, "scripts/hermes/session-archive.sh")], { encoding: "utf8" });
  assert.equal(r.status, 2);
});

test("uj-session.mjs --dry-run returns before session.create (no stray session)", () => {
  const src = read("scripts/hermes/uj-session.mjs");
  assert.ok(src.indexOf("if (dry)") < src.indexOf("'session.create'"), "dry-run must stop before session.create");
});

test("session-start.md: step 0 archives the other sessions and moves the chat into the WEBSULI project", () => {
  const prompt = read("scripts/hermes/session-start.md");
  for (const token of ["{{HANDOFF}}", "session-archive.sh --keep-newest", "desktop_project", "clarify", "session-relay.sh <jegyzet.md>"]) {
    assert.ok(prompt.includes(token), `missing ${token}`);
  }
});

test("session-relay.sh hands node.exe a native prompt path even when TMPDIR is an MSYS path (SESSION-RELAY-TMPDIR)", () => {
  const relay = read("scripts/hermes/session-relay.sh");
  const lines = relay.split(/\r?\n/);
  const def = lines.findIndex((l) => /^prompt="\$\{TMPDIR/.test(l));
  const conv = lines.findIndex((l) => /^prompt=\$\(cygpath -m "\$prompt" 2>\/dev\/null \|\| echo "\$prompt"\)$/.test(l));
  const call = lines.findIndex((l) => l.includes("uj-session.mjs") && l.includes("--prompt-file"));
  assert.ok(def >= 0 && conv > def && call > conv, "the prompt path must be converted with cygpath -m before node runs");
  // behaviour: MSYS TMPDIR -> native path where cygpath exists (Git Bash), unchanged where it does not (Linux CI)
  const r = spawnSync("bash", ["-c", `prompt="\${TMPDIR}/x.md"; ${lines[conv]}; printf %s "$prompt"`], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: "/tmp" },
  });
  assert.equal(r.status, 0, r.stderr);
  const hasCygpath = spawnSync("bash", ["-c", "command -v cygpath"], { encoding: "utf8" }).status === 0;
  if (hasCygpath) assert.match(r.stdout, /^[A-Za-z]:\/.*\/x\.md$/);
  else assert.equal(r.stdout, "/tmp/x.md");
});
