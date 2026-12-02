/**
 * P-018 — client-side multiplayer error report (docs/specs/2026-12-02-p018-mp-hibanaplo.md, E3): connection errors,
 * unrequested disconnects, server `error` events and out-of-order room states are sent as `{ kind, code }` to /api/mp-error.
 * Never a name, e-mail or room code. Per page: at most 20 reports, the same kind + code at most once per 30 s.
 */
export type MpClientErrorKind = "connect" | "sync" | "disconnect" | "invalid-state" | "socket" | "internal" | "other";
export type MpReport = (kind: MpClientErrorKind, code: unknown) => void;

const shortCode = (code: unknown): string => {
  const c = typeof code === "string" ? code.trim().replace(/\s+/g, "_") : "";
  return /^[A-Za-z0-9_.:-]{1,40}$/.test(c) ? c : "OTHER";
};

export function createMpErrorReporter(opts: {
  send: (body: { kind: MpClientErrorKind; code: string }) => void; now?: () => number; max?: number; dedupeMs?: number;
}): MpReport {
  const now = opts.now ?? Date.now;
  const max = opts.max ?? 20;
  const dedupeMs = opts.dedupeMs ?? 30_000;
  const lastAt = new Map<string, number>();
  let sent = 0;
  return (kind, code) => {
    const c = shortCode(code);
    const key = `${kind}|${c}`;
    const t = now();
    const prev = lastAt.get(key);
    if (sent >= max || (prev !== undefined && t - prev < dedupeMs)) return;
    lastAt.set(key, t);
    sent++;
    try {
      opts.send({ kind, code: c });
    } catch {
      /* reporting must never break the game */
    }
  };
}

/** Socket.IO disconnect reason → code; our own close (`io client disconnect`) is not an error. */
export function disconnectReasonCode(reason: string): string | null {
  return reason === "io client disconnect" ? null : shortCode(reason);
}

/** Default reporter (browser only): fire-and-forget POST, errors swallowed. */
export const reportMpError: MpReport = createMpErrorReporter({
  send: (body) => {
    if (typeof window === "undefined" || typeof fetch !== "function") return;
    void fetch("/api/mp-error", {
      method: "POST", credentials: "same-origin", keepalive: true,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).catch(() => undefined);
  },
});
