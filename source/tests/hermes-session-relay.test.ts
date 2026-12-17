import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

test("SESSION-EGY-ELO: uj-session.mjs inherits model/provider, titles the session and opens it in the Desktop after the proof", () => {
  const src = read("scripts/hermes/uj-session.mjs");
  const create = src.slice(src.indexOf("'session.create'"), src.indexOf("'prompt.submit'"));
  for (const key of ["model", "provider", "title"]) assert.match(create, new RegExp(`\\b${key}\\b`), `session.create without ${key}`);
  assert.match(src, /SELECT model, billing_provider FROM sessions WHERE id = \?/);
  const proof = src.indexOf("if (n >= 1)");
  const open = src.indexOf("hermes://open/");
  assert.ok(open > 0 && proof > 0, "the new session must be opened with the hermes://open/<id> deep link");
  assert.match(src, /--no-open/);
  assert.match(src, /opened/);
});

test("SESSION-EGY-ELO: session-atvetel.mjs cancels the other live session, archives it and records this one", () => {
  const src = read("scripts/hermes/session-atvetel.mjs");
  for (const token of ["'prompt.cancel'", "'session.resume'", "'archive', '--chat-id'", "aktiv-session.txt", "cron-atiranyit.py"]) {
    assert.ok(src.includes(token), `missing ${token}`);
  }
  // --dry-run has no side effect: it answers before the gateway is touched
  assert.ok(src.indexOf("if (dry)") < src.indexOf("gateway attach"), "dry-run must stop before the gateway");
  const r = spawnSync(process.execPath, [join(ROOT, "scripts/hermes/session-atvetel.mjs"), "--dry-run", "--to", "proba-session"], {
    encoding: "utf8",
    env: { ...process.env, LOCALAPPDATA: join(ROOT, "nincs-ilyen-mappa") },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout.trim()).ok, true);
});

test("SESSION-EGY-ELO: session-start.md stops on a second live session (take over or stop)", () => {
  const prompt = read("scripts/hermes/session-start.md");
  assert.ok(prompt.includes("MÁSIK ÉLŐ SESSION") && prompt.includes("session-atvetel.mjs"));
});

test("SESSION-EGY-ELO review: take-over honours HERMES_HOME like the relay and folytat.mjs", () => {
  const home = mkdtempSync(join(tmpdir(), "atvetel-"));
  try {
    mkdirSync(join(home, "projekt-tudas", "websuli"), { recursive: true });
    writeFileSync(join(home, "projekt-tudas", "websuli", "aktiv-session.txt"), "regi-session\n");
    const r = spawnSync(process.execPath, [join(ROOT, "scripts/hermes/session-atvetel.mjs"), "--dry-run", "--to", "uj-session"], {
      encoding: "utf8",
      env: { ...process.env, HERMES_HOME: home, LOCALAPPDATA: join(home, "nem-ez") },
    });
    assert.equal(r.status, 0, r.stderr);
    const res = JSON.parse(r.stdout.trim());
    assert.equal(res.action, "would-take-over");
    assert.equal(res.from, "regi-session");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("SESSION-EGY-ELO review: no ownership change while the old session still works or the cron retarget fails", () => {
  const src = read("scripts/hermes/session-atvetel.mjs");
  const archive = src.indexOf("'archive', '--chat-id'");
  const stillBusy = src.indexOf("still-running");
  assert.ok(stillBusy > 0 && stillBusy < archive, "a still-running old session must stop the take-over before the archive");
  assert.doesNotMatch(src, /cron-atiranyit\.py[^;]*;\s*\}\s*catch\s*\{\s*\/\*/, "a failed cron retarget must not be swallowed");
  assert.ok(src.indexOf("cron-atiranyit.py") < src.lastIndexOf("writeFileSync(aktivFile"), "record the new writer only after the crons follow");
});

test("SESSION-EGY-ELO review: takeovers are serialized by a lock and only the exact unknown_execution error counts as a dead admission", () => {
  const src = read("scripts/hermes/session-atvetel.mjs");
  assert.ok(src.includes("aktiv-session.lock") && src.includes("flag: 'wx'"), "exclusive-create lock");
  assert.ok(src.indexOf("flag: 'wx'") < src.indexOf("'prompt.cancel'"), "lock before any cancel");
  assert.ok(src.includes("err.gatewayMessage !== 'unknown_execution'"), "exact discriminator");
  assert.doesNotMatch(src, /\/unknown_execution\/\.test/);
});

test("SESSION-EGY-ELO review: a held takeover lock stops a second takeover with exit 7 and no change", () => {
  const home = mkdtempSync(join(tmpdir(), "atvetel-lock-"));
  try {
    const dir = join(home, "projekt-tudas", "websuli");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "aktiv-session.txt"), "regi-session\n");
    writeFileSync(join(dir, "aktiv-session.lock"), "1 now\n");
    const r = spawnSync(process.execPath, [join(ROOT, "scripts/hermes/session-atvetel.mjs"), "--to", "uj-session"], {
      encoding: "utf8", env: { ...process.env, HERMES_HOME: home },
    });
    assert.equal(r.status, 7, r.stdout + r.stderr);
    assert.equal(readFileSync(join(dir, "aktiv-session.txt"), "utf8").trim(), "regi-session");
  } finally { rmSync(home, { recursive: true, force: true }); }
});
test("#891 review: rejecting a FRESH lock leaves no reclaim guard behind (later stale recovery is not blocked)", () => {
  const home = mkdtempSync(join(tmpdir(), "atvetel-fresh-"));
  try {
    const dir = join(home, "projekt-tudas", "websuli");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "aktiv-session.txt"), "regi-session\n");
    writeFileSync(join(dir, "aktiv-session.lock"), "1 now\n");
    const r = spawnSync(process.execPath, [join(ROOT, "scripts/hermes/session-atvetel.mjs"), "--to", "uj-session"], {
      encoding: "utf8", env: { ...process.env, HERMES_HOME: home },
    });
    assert.equal(r.status, 7, r.stdout + r.stderr);
    assert.equal(existsSync(join(dir, "aktiv-session.lock.reclaim")), false, "the reclaim guard must be removed before exit");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("SESSION-EGY-ELO review: stale-lock recovery is exclusive (reclaim guard) and the lock is released only by its owner", () => {
  const home = mkdtempSync(join(tmpdir(), "atvetel-reclaim-"));
  try {
    const dir = join(home, "projekt-tudas", "websuli");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "aktiv-session.txt"), "regi-session\n");
    const lock = join(dir, "aktiv-session.lock");
    writeFileSync(lock, "1 old\n");
    const past = new Date(Date.now() - 600000);
    utimesSync(lock, past, past); // stale
    writeFileSync(join(dir, "aktiv-session.lock.reclaim"), "other recoverer\n"); // another recoverer is mid-recovery
    const r = spawnSync(process.execPath, [join(ROOT, "scripts/hermes/session-atvetel.mjs"), "--to", "uj-session"], {
      encoding: "utf8", env: { ...process.env, HERMES_HOME: home },
    });
    assert.equal(r.status, 7, r.stdout + r.stderr);
    assert.equal(readFileSync(lock, "utf8"), "1 old\n", "the stale lock is untouched while another recoverer holds the guard");
    assert.equal(readFileSync(join(dir, "aktiv-session.txt"), "utf8").trim(), "regi-session");
  } finally { rmSync(home, { recursive: true, force: true }); }
  const src = read("scripts/hermes/session-atvetel.mjs");
  assert.ok(src.includes("readFileSync(lockFile, 'utf8').trim() === token"), "exit handler unlinks only our own lock");
});

test("#891 review: an OLD lock whose owner process is still alive is never taken over (age alone is not a crash)", () => {
  const home = mkdtempSync(join(tmpdir(), "atvetel-live-"));
  try {
    const dir = join(home, "projekt-tudas", "websuli");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "aktiv-session.txt"), "regi-session\n");
    const lock = join(dir, "aktiv-session.lock");
    writeFileSync(lock, `${process.pid} slow-owner\n`); // this test process is alive
    const past = new Date(Date.now() - 600000);
    utimesSync(lock, past, past);
    const r = spawnSync(process.execPath, [join(ROOT, "scripts/hermes/session-atvetel.mjs"), "--to", "uj-session"], {
      encoding: "utf8", env: { ...process.env, HERMES_HOME: home },
    });
    assert.equal(r.status, 7, r.stdout + r.stderr);
    assert.equal(readFileSync(lock, "utf8"), `${process.pid} slow-owner\n`, "a live owner's lock is untouched");
    assert.equal(existsSync(join(dir, "aktiv-session.lock.reclaim")), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("SESSION-EGY-ELO review: a failed model lookup stops the relay instead of silently using the gateway default", () => {
  const src = read("scripts/hermes/uj-session.mjs");
  const fn = src.slice(src.indexOf("function inheritedModel"), src.indexOf("function openInDesktop"));
  assert.doesNotMatch(fn, /\.catch\(\s*\(\)\s*=>\s*\(\{\}\)\s*\)/);
  assert.match(fn, /throw new Error/);
});

test("SESSION-EGY-ELO: the stopped session gets a standing stop order (background-process notifications wake it again)", () => {
  const src = read("scripts/hermes/session-atvetel.mjs");
  const submit = src.indexOf("'prompt.submit'");
  assert.ok(submit > 0, "the take-over must leave a stop order in the old session");
  assert.ok(src.includes("LEÁLLVA"), "the stop order asks for the one-word answer");
  assert.ok(submit > src.indexOf("still-running") && submit < src.indexOf("'archive', '--chat-id'"), "order: idle → stop order → archive");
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

test("#891: an initial owner must respect the lock and only ESRCH permits stale recovery", () => {
  const home = mkdtempSync(join(tmpdir(), "atvetel-first-"));
  try {
    const dir = join(home, "projekt-tudas", "websuli");
    mkdirSync(dir, { recursive: true });
    const owner = join(dir, "aktiv-session.txt");
    const lock = join(dir, "aktiv-session.lock");
    const dead = spawnSync(process.execPath, ["-e", ""]);
    assert.equal(dead.status, 0);
    const suffix = " 6a9c8143-3161-48fe-bd44-77c7af31cf51\n";
    const run = (token: string, age: number, error?: string) => {
      writeFileSync(lock, token);
      const time = new Date(Date.now() - age);
      utimesSync(lock, time, time);
      const stub = error ? ["--import", "data:text/javascript," + encodeURIComponent(
        "process.kill=()=>{throw Object.assign(new Error(),{code:" + JSON.stringify(error) + "})}"
      )] : [];
      return spawnSync(process.execPath, [...stub, join(ROOT, "scripts/hermes/session-atvetel.mjs"), "--to", "first"], {
        encoding: "utf8", env: { ...process.env, HERMES_HOME: home, PATH: "" },
      });
    };
    const stale = dead.pid + suffix;
    const cases: [string, number, string?][] = [
      [stale, 0], [process.pid + suffix, 180000], ["", 180000], [dead.pid + "x" + suffix, 180000],
      [dead.pid + " bad\n", 180000], ["2147483648" + suffix, 180000],
      [stale, 180000, "EPERM"], [stale, 180000, "EINVAL"], [stale, 180000, "EACCES"],
    ];
    for (const [token, age, error] of cases) {
      const r = run(token, age, error);
      assert.equal(r.status, 7, r.stderr || r.stdout);
      assert.equal(existsSync(owner), false);
      assert.equal(readFileSync(lock, "utf8"), token);
      assert.equal(existsSync(lock + ".reclaim"), false);
    }
    const r = run(stale, 180000);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.equal(readFileSync(owner, "utf8"), "first\n");
    assert.equal(existsSync(lock), false);
    assert.equal(existsSync(lock + ".reclaim"), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
