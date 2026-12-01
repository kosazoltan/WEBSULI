import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * SESSION-RELAY slice 2 (docs/specs/2026-12-01-session-relay-autonom.md): the relayed Desktop session continues on its own.
 * folytat.mjs nudges the live WEBSULI session only when it is truly idle; the decisions that need no gateway are checked
 * here against a fixture state.db (--db-only), so the test never touches a real session.
 */

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const FOLYTAT = join(ROOT, "scripts/hermes/folytat.mjs");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const REPO = "D:\\repo\\WEBSULI";
const NOW = () => Math.floor(Date.now() / 1000);

type Msg = { role: string; content?: string; tool?: boolean };
type Sess = { id: string; started: number; last: number; archived?: number; source?: string; cwd?: string; title?: string; msgs?: Msg[] };

function fixture(sessions: Sess[], files: Record<string, string> = {}): string {
  const home = mkdtempSync(join(tmpdir(), "folytat-"));
  const spec = JSON.stringify({ db: join(home, "state.db"), sessions });
  const build = `
    import { DatabaseSync } from 'node:sqlite';
    const { db: path, sessions } = JSON.parse(process.argv[1]);
    const db = new DatabaseSync(path);
    db.exec("CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, archived INTEGER, started_at REAL, last_activity_at REAL, cwd TEXT, title TEXT)");
    db.exec("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, tool_calls TEXT, tool_name TEXT)");
    for (const s of sessions) {
      db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?,?)').run(s.id, s.source ?? 'local', s.archived ?? 0, s.started, s.last, s.cwd ?? ${JSON.stringify(REPO)}, s.title ?? null);
      for (const m of s.msgs ?? []) db.prepare('INSERT INTO messages (session_id, role, content, tool_name) VALUES (?,?,?,?)').run(s.id, m.role, m.content ?? '', m.tool ? 'terminal' : null);
    }
    db.close();`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", build, spec], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(join(home, rel, ".."), { recursive: true });
    writeFileSync(join(home, rel), body);
  }
  return home;
}

function run(home: string, ...args: string[]) {
  const r = spawnSync(process.execPath, [FOLYTAT, "--db-only", ...args], {
    encoding: "utf8",
    env: { ...process.env, HERMES_HOME: home, WEBSULI_REPO: REPO },
  });
  return { status: r.status, res: JSON.parse(r.stdout.trim().split("\n").pop() || "{}"), stderr: r.stderr };
}

const idleDone: Msg[] = [{ role: "user", content: "feladat" }, { role: "tool", tool: true }, { role: "assistant", content: "kész a lépés" }];
const old = () => NOW() - 3600;

test("folytat: no live interactive WEBSULI session -> skip", () => {
  const home = fixture([{ id: "cron-1", source: "cron", started: old(), last: old(), msgs: idleDone }]);
  const { status, res } = run(home);
  assert.equal(status, 0);
  assert.equal(res.action, "skip");
  assert.match(res.reason, /no live interactive/);
});

test("folytat: an idle session whose last answer has no stop marker passes the store checks (newest wins)", () => {
  const home = fixture([
    { id: "s-old", started: old() - 100, last: old(), msgs: idleDone },
    { id: "s-new", started: old(), last: old(), msgs: idleDone },
    { id: "s-home", started: old() + 10, last: old(), cwd: "C:\\Users\\x", title: "masik projekt", msgs: idleDone },
  ]);
  const { res } = run(home);
  assert.equal(res.action, "db-ok");
  assert.equal(res.session_id, "s-new");
});

test("folytat: stop markers, a user-last turn and recent activity are skipped", () => {
  for (const [msgs, last, re] of [
    [[...idleDone.slice(0, 2), { role: "assistant", content: "döntés kell [VÁR-TULAJDONOSRA]" }], old(), /stop marker \[VÁR-TULAJDONOSRA\]/],
    [[...idleDone.slice(0, 2), { role: "assistant", content: "minden kész [MUNKA-KÉSZ]" }], old(), /stop marker \[MUNKA-KÉSZ\]/],
    [[...idleDone, { role: "user", content: "új kérés" }], old(), /last message role user/],
    [idleDone, NOW() - 60, /active/],
  ] as [Msg[], number, RegExp][]) {
    const { res } = run(fixture([{ id: "s1", started: old(), last, msgs }]));
    assert.equal(res.action, "skip");
    assert.match(res.reason, re);
  }
});

test("folytat: two nudges in a row without any tool call stop the loop (no progress)", () => {
  const nudge = (n: string): Msg => ({ role: "user", content: `[FOLYTAT] folytasd ${n}` });
  const stuck = [...idleDone, nudge("1"), { role: "assistant", content: "ok" }, nudge("2"), { role: "assistant", content: "ok" }];
  assert.match(run(fixture([{ id: "s1", started: old(), last: old(), msgs: stuck }])).res.reason, /no progress/);
  const working = [...idleDone, nudge("1"), { role: "tool", tool: true }, { role: "assistant", content: "lépés" }, nudge("2"), { role: "assistant", content: "ok" }];
  assert.equal(run(fixture([{ id: "s1", started: old(), last: old(), msgs: working }])).res.action, "db-ok");
});

test("folytat: the relay's active-session file wins over a newer chat; the single-writer session is never nudged", () => {
  const sessions: Sess[] = [
    { id: "relay-s", started: old(), last: old(), msgs: idleDone },
    { id: "kerdes-chat", started: old() + 50, last: old(), msgs: idleDone },
  ];
  const home = fixture(sessions, { "projekt-tudas/websuli/aktiv-session.txt": "relay-s\n" });
  assert.equal(run(home).res.session_id, "relay-s");
  const locked = fixture(sessions, { "projekt-tudas/websuli/egyiro.lock": "kerdes-chat\n2026-12-01T00:00:00Z\n" });
  const r = run(locked);
  assert.equal(r.res.action, "skip");
  assert.match(r.res.reason, /single-writer/);
});

test("folytat: invalid --idle-min is a usage error", () => {
  const { status, res } = run(fixture([]), "--idle-min", "0");
  assert.equal(status, 2);
  assert.equal(res.action, "error");
});

test("folytat-cron.sh: silent on skip, prints on error", () => {
  const cron = join(ROOT, "scripts/hermes/folytat-cron.sh");
  const env = { ...process.env, HERMES_HOME: fixture([]), WEBSULI_REPO: REPO };
  const quiet = spawnSync("bash", [cron, "--db-only"], { encoding: "utf8", env });
  assert.equal(quiet.status, 0);
  assert.equal(quiet.stdout.trim(), "");
  const loud = spawnSync("bash", [cron, "--db-only", "--idle-min", "0"], { encoding: "utf8", env });
  assert.match(loud.stdout, /error/);
});

test("session-relay.sh: old session from HERMES_SESSION_CHAT_ID, active-session file, side-effect-free --dry-run", () => {
  const relay = read("scripts/hermes/session-relay.sh");
  assert.match(relay, /HERMES_SESSION_CHAT_ID/);
  assert.match(relay, /aktiv-session\.txt/);
  assert.match(relay, /--dry-run/);
  const code = relay.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");
  assert.ok(code.indexOf("dry") < code.indexOf("egyiro.lock"), "--dry-run must stop before the single-writer lock");
});

test("session-start.md: stop-marker convention and the nudge is not an owner instruction", () => {
  const prompt = read("scripts/hermes/session-start.md");
  for (const token of ["[VÁR-TULAJDONOSRA]", "[MUNKA-KÉSZ]", "[FOLYTAT]", "--nem-feladat"]) {
    assert.ok(prompt.includes(token), `missing ${token}`);
  }
});

test("relay scripts hand node a native script path (Git Bash /d/... paths fail in node.exe)", () => {
  for (const f of ["scripts/hermes/session-relay.sh", "scripts/hermes/folytat-cron.sh"]) {
    assert.match(read(f), /pwd -W 2>\/dev\/null \|\| pwd/, f);
  }
});

test("cron-atiranyit.py: jobs delivering to the old chat are retargeted to the new session, others untouched", () => {
  const home = mkdtempSync(join(tmpdir(), "cronretarget-"));
  mkdirSync(join(home, "cron"));
  const jobs = [
    { id: "watchdog", deliver: "origin", origin: { platform: "local", chat_id: "old-s" } },
    { id: "explicit", deliver: "local:old-s,telegram:42", origin: null },
    { id: "index", deliver: "local", origin: { platform: "local", chat_id: "old-s" } },
    { id: "other", deliver: "origin", origin: { platform: "local", chat_id: "masik" } },
  ];
  writeFileSync(join(home, "cron", "jobs.json"), JSON.stringify({ jobs }));
  const r = spawnSync("python3", [join(ROOT, "scripts/hermes/cron-atiranyit.py"), "--old", "old-s", "--new", "new-s", "--dry-run"], {
    encoding: "utf8",
    env: { ...process.env, HERMES_HOME: home },
  });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split(/\r?\n/);
  assert.deepEqual(lines, ["TERV watchdog: origin -> local:new-s", "TERV explicit: local:old-s,telegram:42 -> local:new-s,telegram:42"]);
  const relay = read("scripts/hermes/session-relay.sh");
  assert.ok(relay.indexOf("cron-atiranyit.py\" --old \"$old_sid\" --new \"$new_sid\"") > relay.indexOf("uj-session.mjs\" --cwd"));
});

test("folytat: review fixes — separator-bounded cwd, end-only stop marker, every nudge carries the prefix", () => {
  const backup = fixture([
    { id: "valodi", started: old(), last: old(), msgs: idleDone },
    { id: "backup", started: old() + 50, last: old(), cwd: "D:\\repo\\WEBSULI-backup", msgs: idleDone },
    { id: "alkonyvtar", started: old() - 50, last: old(), cwd: "D:\\repo\\WEBSULI\\source", msgs: idleDone },
  ]);
  assert.equal(run(backup).res.session_id, "valodi");
  const quoted = [...idleDone.slice(0, 2), { role: "assistant", content: "A [MUNKA-KÉSZ] jelölő kezelését megírtam, az élő próba hátravan." }];
  assert.equal(run(fixture([{ id: "s1", started: old(), last: old(), msgs: quoted }])).res.action, "db-ok");
  const src = read("scripts/hermes/folytat.mjs");
  assert.match(src, /startsWith\(NUDGE_PREFIX\) \? rawText : `\$\{NUDGE_PREFIX\} \$\{rawText\}`/);
  assert.match(read("scripts/hermes/session-relay.sh"), /base="\$\{HERMES_HOME:-/);
  assert.match(read("scripts/hermes/session-archive.sh"), /WEBSULI-backup is not the repo/);
});
