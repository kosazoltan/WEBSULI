/**
 * P-018 — multiplayer (live match) error log (docs/specs/2026-12-02-p018-mp-hibanaplo.md). Owner decision 2026-12-02: MP stays
 * on for everyone; we measure with an error log whether anything needs fixing.
 *
 * Events (side × kind × code) are aggregated in memory and flushed (one UPSERT per batch) into the existing `error_logs` table:
 * `error_type = mp:<side>:<kind>`, `fingerprint = md5(side|kind|code)`, `occurrence_count += n`, `email_sent = true` (no mail).
 * Only enumerated kinds and sanitised codes are stored — never a name, e-mail, IP or room code. Retention: the `error_logs`
 * policy of P-054 J10B (90 days after the last occurrence). Without a configured writer (tests, E2E) nothing reaches the DB.
 */
import { createHash } from "node:crypto";
import { sanitizeMpCode } from "../../shared/duel/mp-error-code";
export { sanitizeMpCode };

export const MP_ERROR_KINDS = ["connect", "sync", "disconnect", "invalid-state", "socket", "internal", "other"] as const;
export type MpErrorKind = (typeof MP_ERROR_KINDS)[number];
export type MpErrorSide = "server" | "client";
export type MpErrorRow = { side: MpErrorSide; kind: MpErrorKind; code: string; count: number };

const CONNECT = new Set([
  "UNSUPPORTED_VERSION", "INVALID_TICKET", "CAPACITY", "FEATURE_DISABLED", "GAME_NOT_ENABLED", "SERVER_RESTART",
  "ORIGIN_NOT_ALLOWED", "ACCOUNT_REQUIRED", "ROOM_NOT_FOUND", "ROOM_FULL", "ROOM_STARTED", "ALREADY_IN_ROOM",
]);
const INVALID_STATE = new Set([
  "BAD_MESSAGE", "BAD_PHASE", "NOT_IN_ROOM", "NOT_HOST", "ALREADY_ANSWERED", "ROUND_CLOSED", "BAD_OPTION", "NOT_ENOUGH_PLAYERS",
]);
const SOCKET = new Set(["RATE_LIMITED", "SLOW_CLIENT", "NO_ROOM_TIMEOUT"]);

/** Server-side rejection code → owner category. */
export function classifyRtCode(code: string): MpErrorKind {
  if (CONNECT.has(code)) return "connect";
  if (INVALID_STATE.has(code)) return "invalid-state";
  if (SOCKET.has(code)) return "socket";
  if (code === "INTERNAL") return "internal";
  if (code === "KICKED") return "disconnect";
  return "other";
}

/** Client report body → `{ kind, code }` (extra fields dropped); unknown kind → null. */
export function parseMpClientError(body: unknown): { kind: MpErrorKind; code: string } | null {
  if (!body || typeof body !== "object") return null;
  const { kind, code } = body as { kind?: unknown; code?: unknown };
  if (typeof kind !== "string" || !(MP_ERROR_KINDS as readonly string[]).includes(kind)) return null;
  return { kind: kind as MpErrorKind, code: sanitizeMpCode(code) };
}

export type MpErrorWriter = (rows: MpErrorRow[]) => Promise<void>;

export function createMpErrorLog(opts: { maxKeys?: number; writer?: MpErrorWriter }) {
  const maxKeys = opts.maxKeys ?? 200;
  if (!Number.isSafeInteger(maxKeys) || maxKeys < 2) throw new RangeError("maxKeys must reserve both sides");
  let writer = opts.writer ?? null;
  const buf = new Map<string, MpErrorRow>();
  let ordinary = 0;
  const add = (row: MpErrorRow) => {
    const key = `${row.side}|${row.kind}|${row.code}`;
    const cur = buf.get(key);
    if (cur) cur.count += row.count;
    else if (row.code === "OVERFLOW") buf.set(key, { ...row });
    else if (ordinary < maxKeys - 2) {
      ordinary++;
      buf.set(key, { ...row });
    } else add({ ...row, kind: "other", code: "OVERFLOW" });
  };
  // Serialize periodic, admin and shutdown writes, including the final batch received in flight.
  let pending = Promise.resolve(0);
  const flushOrThrow = () => {
    const batch = pending.then(async () => {
      if (!writer || buf.size === 0) return 0;
      const rows = [...buf.values()];
      buf.clear();
      ordinary = 0;
      try {
        await writer(rows);
        return rows.length;
      } catch {
        for (const r of rows) add(r);
        throw new Error("Multiplayer error log write failed");
      }
    });
    pending = batch.catch(() => 0);
    return batch;
  };
  return {
    record(side: MpErrorSide, kind: MpErrorKind, code: unknown): void {
      add({ side, kind, code: sanitizeMpCode(code), count: 1 });
    },
    setWriter(w: MpErrorWriter | null): void {
      writer = w;
    },
    flushOrThrow,
    flush: () => flushOrThrow().catch(() => 0),
  };
}

export type MpErrorLog = ReturnType<typeof createMpErrorLog>;

/** Process-wide log (the gateway metrics and the client endpoint feed it; `index.ts` wires the DB writer in production). */
export const mpErrorLog = createMpErrorLog({});

export function mpErrorFingerprint(r: Pick<MpErrorRow, "side" | "kind" | "code">): string {
  return createHash("md5").update(`mp|${r.side}|${r.kind}|${r.code}`).digest("hex");
}

/** One atomic statement, so a failed batch never replays a committed prefix. */
export function mpErrorUpsertSql(): string {
  return "INSERT INTO error_logs (fingerprint, error_type, severity, message, environment, occurrence_count, email_sent,"
    + " first_seen_at, last_seen_at) SELECT fp, typ, 'WARN', msg, $2, n, true, now(), now()"
    + " FROM jsonb_to_recordset($1::jsonb) AS batch(fp text, typ text, msg text, n integer)"
    + " ON CONFLICT (fingerprint) DO UPDATE SET occurrence_count = error_logs.occurrence_count + EXCLUDED.occurrence_count,"
    + " last_seen_at = now()";
}

type PgLike = { query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[] }> };

export function pgMpErrorWriter(pool: PgLike, environment = process.env.NODE_ENV ?? "production"): MpErrorWriter {
  return async (rows) => {
    if (!rows.length) return;
    const batch = rows.map((r) => ({
      fp: mpErrorFingerprint(r), typ: `mp:${r.side}:${r.kind}`, msg: `MP ${r.side} ${r.kind} ${r.code}`, n: r.count,
    }));
    await pool.query(mpErrorUpsertSql(), [JSON.stringify(batch), environment.slice(0, 20)]);
  };
}

export type MpErrorSummaryRow = { side: string; kind: string; code: string; count: number; firstSeen: string; lastSeen: string };

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

export function mpErrorSummaryFromRows(rows: Array<Record<string, unknown>>): MpErrorSummaryRow[] {
  return rows.map((r) => {
    const [, side = "", kind = ""] = String(r.error_type).split(":");
    const code = String(r.message).split(" ").slice(3).join(" ");
    return { side, kind, code, count: Number(r.occurrence_count), firstSeen: iso(r.first_seen_at), lastSeen: iso(r.last_seen_at) };
  });
}

export async function mpErrorSummary(pool: PgLike): Promise<MpErrorSummaryRow[]> {
  const { rows } = await pool.query(
    "SELECT error_type, message, occurrence_count, first_seen_at, last_seen_at FROM error_logs"
      + " WHERE error_type LIKE 'mp:%' ORDER BY last_seen_at DESC LIMIT 500",
  );
  return mpErrorSummaryFromRows(rows as Array<Record<string, unknown>>);
}
