// Process-tree helpers shared by qa:ci-local (heavy-job nehez.sh slots), gate:e2e and the test:e2e harness lock
// (CI-LOCAL-NEHEZ-HELY; #858 review, docs/specs/2026-12-03-e2e-repo-zar.md "Kiegészítés 2026-12-06").
import { execFileSync } from 'node:child_process';

function defaultRun(platform) {
  if (platform === 'win32') {
    return execFileSync('powershell.exe', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress'],
    { encoding: 'utf8', windowsHide: true, timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
  }
  return execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8', timeout: 30_000, maxBuffer: 64 * 1024 * 1024 });
}

function escapeControlChars(out) {
  // Exact fidelity: a raw control character inside a JSON string becomes its \u00XX escape, so JSON.parse yields the very
  // same character (no new separators that could make a foreign command line look like a nehez.sh argument). The trailing
  // CRLF is trimmed first; -Compress output is one line, so every remaining control character sits inside a string
  // (ConvertTo-Json escapes backslashes, so none can follow a lone escape backslash).
  const s = String(out).trim();
  let r = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    r += c < 0x20 ? `\\u${c.toString(16).padStart(4, '0')}` : s[i];
  }
  return r;
}

function parse(out, platform) {
  // PROC-TREE-VEZERLOKARAKTER (2026-12-08): ConvertTo-Json leaves raw control characters (U+001A from a mis-encoded "→" in a
  // foreign command line) unescaped → JSON.parse threw → the whole table read as "unknown" → every heavy ci-local job "not
  // run". The trailing CRLF is trimmed and every other control character is re-escaped (\u00XX) — the parsed command line
  // keeps the exact original characters, so ancestry matching sees the same text as before.
  if (platform === 'win32') return [].concat(JSON.parse(escapeControlChars(out))).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, cmd: p.CommandLine || '' }));
  return String(out).split(/\r?\n/).filter(Boolean).map((l) => {
    const m = l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
    return m ? { pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3] } : null;
  }).filter(Boolean);
}

/**
 * Every process as { pid, ppid, cmd } (one PowerShell CIM query on Windows, `ps` elsewhere), retried `attempts` times.
 * @returns {Array<{ pid: number, ppid: number, cmd: string }> | null} null = the table could not be read (unknown, not empty)
 */
export function processTable({ run = defaultRun, attempts = 3, platform = process.platform } = {}) {
  for (let i = 0; i < attempts; i++) {
    try { return parse(run(platform), platform); } catch { /* CIM / ps busy or timed out: retry */ }
  }
  return null;
}

// `<bash> <path>/nehez.sh …` as the process' own script — not a `bash -c "… nehez.sh …"` wrapper that only mentions it. Both
// the bash and the script path may be quoted (with spaces inside).
export const NEHEZ_PROC = /^(?:"[^"]*\bbash(?:\.exe)?"|[^"\s]*\bbash(?:\.exe)?)\s+(?:"[^"]*nehez\.sh"|[^"\s]*nehez\.sh)(?:\s|$)/i;

/**
 * True when one of our ancestor processes is nehez.sh — this process already runs in a nehez.sh slot, so asking another one
 * would wait for itself. The process tree, not the slot `pid` file: nehez.sh writes an MSYS pid, and two MSYS runtimes (Git
 * for Windows, Hermes' own git) do not see each other's pids (measured 12-05).
 * @returns {boolean | null} null = unknown (process table unreadable, or our own process is not in it)
 */
export function runsInsideNehez({ pid = process.pid, procs = processTable() } = {}) {
  if (!Array.isArray(procs)) return null;
  const by = new Map(procs.map((p) => [Number(p.pid), p]));
  if (!by.has(Number(pid))) return null;
  const seen = new Set();
  for (let cur = by.get(Number(pid))?.ppid; cur && !seen.has(cur); cur = by.get(cur)?.ppid) {
    seen.add(cur);
    const p = by.get(cur);
    if (!p) break;
    if (NEHEZ_PROC.test(p.cmd)) return true;
  }
  return false;
}
