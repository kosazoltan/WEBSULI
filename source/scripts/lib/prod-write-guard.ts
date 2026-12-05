/**
 * P-054 J7 (docs/specs/2026-12-02-or-j7-eles-irasor.md): production write guard for local write scripts. A remote database
 * (anything but localhost / 127.0.0.1 / ::1 / host.docker.internal) is written only with an explicit, script- and day-bound
 * confirmation: `WEBSULI_PROD_WRITE=<script>@<today, Europe/Budapest>`. The URL is never printed; only a masked host.
 */
import { basename, extname } from "node:path";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "host.docker.internal"]);

export class ProdWriteRefused extends Error {
  constructor(message: string) { super(message); this.name = "ProdWriteRefused"; }
}

export function dbTarget(url: string): { kind: "local" | "remote"; maskedHost: string } {
  let parsed: URL | null;
  try { parsed = new URL(url); } catch { parsed = null; }
  // Review #786: pg-connection-string lets ?host= / ?hostaddr= override the URL authority (same rule as server/lib/e2e-mode.ts) —
  // such a URL is never "local", and the effective (overriding) host is the one that is masked.
  const override = parsed?.searchParams.get("hostaddr") ?? parsed?.searchParams.get("host") ?? null;
  const host = (override ?? parsed?.hostname ?? "").toLowerCase();
  if (override === null && LOCAL_HOSTS.has(host)) return { kind: "local", maskedHost: host };
  const labels = host.split(".").filter(Boolean);
  const first = labels[0] ?? "?";
  const prefix = first.includes("-") ? `${first.split("-")[0]}-***` : "***";
  // Only the registrable tail is shown (2 labels of a long host, 1 of a short one) — never the full host name.
  const tail = labels.length > 2 ? labels.slice(-2).join(".") : labels.slice(-1).join(".");
  return { kind: "remote", maskedHost: labels.length >= 2 ? `${prefix}.${tail}` : "***" };
}

export function budapestDay(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function scriptNameFromArgv(argv: readonly string[] = process.argv): string {
  const file = argv[1] ? basename(argv[1]) : "ismeretlen";
  return file.slice(0, file.length - extname(file).length) || file;
}

export function prodWriteVerdict(input: { url: string; env: Readonly<Record<string, string | undefined>>; script: string; now: Date }):
  { ok: true; target: "local" | "remote"; maskedHost: string } | { ok: false; reason: string } {
  const target = dbTarget(input.url);
  if (target.kind === "local") return { ok: true, target: "local", maskedHost: target.maskedHost };
  const expected = `${input.script}@${budapestDay(input.now)}`;
  if (input.env.WEBSULI_PROD_WRITE?.trim() === expected) return { ok: true, target: "remote", maskedHost: target.maskedHost };
  return {
    ok: false,
    reason: `ÉLES ÍRÁS MEGTAGADVA (${input.script} → ${target.maskedHost}): távoli adatbázisba csak szándékos, mai megerősítéssel írunk. `
      + `Ha valóban élesben kell írni: WEBSULI_PROD_WRITE=${expected} (a token csak erre a szkriptre és csak ma érvényes).`,
  };
}

/** Throws BEFORE any connection when the write is not confirmed; logs one `[ÉLES-ÍRÁS]` line for a confirmed remote write. */
export function assertProdWriteAllowed(url: string, opts: { env?: Readonly<Record<string, string | undefined>>; script?: string; now?: Date } = {}): void {
  const v = prodWriteVerdict({ url, env: opts.env ?? process.env, script: opts.script ?? scriptNameFromArgv(), now: opts.now ?? new Date() });
  if (!v.ok) throw new ProdWriteRefused(v.reason);
  if (v.target === "remote") process.stderr.write(`[ÉLES-ÍRÁS] ${opts.script ?? scriptNameFromArgv()} → ${v.maskedHost}\n`);
}
