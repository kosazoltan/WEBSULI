/**
 * P-054 J3 (docs/specs/2026-12-02-or-j3-resend-webhook.md): signed Resend webhook. A hard bounce or a spam complaint switches
 * the address off (`email_subscriptions.is_subscribed`, `extra_email_addresses.is_active`) and leaves an `email_logs` row, so
 * the senders stop mailing it. Without `RESEND_WEBHOOK_SECRET` the endpoint is closed (503, no write).
 * Signature: Svix format (Resend) — base64(HMAC-SHA256(secret, `${id}.${timestamp}.${rawBody}`)), timestamp within ±5 minutes.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import express, { type Express } from "express";
import { logger } from "../lib/logger";

const TOLERANCE_SEC = 5 * 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type SuppressKind = "bounced" | "complained";
/** Storage port. `suppress` returns false when the same (email, kind, resendId) was already recorded (idempotent). */
export type ResendWebhookStore = { suppress(email: string, kind: SuppressKind, resendId: string | null): Promise<boolean> };

export type SignatureCheck = { ok: true } | { ok: false; status: 400 | 401; reason: string };

export function verifySvixSignature(input: { secret: string; id?: string; timestamp?: string; signature?: string; body: string; nowSec: number }): SignatureCheck {
  const { id, timestamp, signature } = input;
  if (!id || !timestamp || !signature) return { ok: false, status: 401, reason: "missing-signature-headers" };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(input.nowSec - ts) > TOLERANCE_SEC) return { ok: false, status: 400, reason: "timestamp-out-of-tolerance" };
  const key = Buffer.from(input.secret.startsWith("whsec_") ? input.secret.slice(6) : input.secret, "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${input.body}`).digest();
  for (const part of signature.split(" ")) {
    const [version, value] = part.split(",", 2);
    if (version !== "v1" || !value) continue;
    const given = Buffer.from(value, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return { ok: true };
  }
  return { ok: false, status: 401, reason: "bad-signature" };
}

export type ResendAction =
  | { action: "suppress"; kind: SuppressKind; recipients: string[]; resendId: string | null }
  | { action: "log"; kind: "transient-bounce"; recipients: string[]; resendId: string | null }
  | { action: "ignore" };

function recipientsOf(to: unknown): string[] {
  const list = Array.isArray(to) ? to : typeof to === "string" ? [to] : [];
  return [...new Set(list.filter((v): v is string => typeof v === "string").map(v => v.trim().toLowerCase()).filter(v => EMAIL_RE.test(v)))];
}

export function classifyResendEvent(payload: unknown): ResendAction {
  const p = (payload ?? {}) as { type?: unknown; data?: { email_id?: unknown; to?: unknown; bounce?: { type?: unknown } } };
  const data = p.data ?? {};
  const resendId = typeof data.email_id === "string" ? data.email_id : null;
  const recipients = recipientsOf(data.to);
  if (p.type === "email.complained") return { action: "suppress", kind: "complained", recipients, resendId };
  if (p.type === "email.bounced") {
    // Only an explicitly transient (soft) bounce is kept; a permanent or untyped bounce switches the address off.
    if (data.bounce?.type === "Transient") return { action: "log", kind: "transient-bounce", recipients, resendId };
    return { action: "suppress", kind: "bounced", recipients, resendId };
  }
  return { action: "ignore" };
}

/** Log-safe error label: class name and SQLSTATE code only — never the message (it may contain SQL parameters / addresses). */
export function errorLabel(error: unknown): string {
  if (!(error instanceof Error)) return "ismeretlen hiba";
  const code = (error as { code?: unknown; cause?: { code?: unknown } }).code ?? (error as { cause?: { code?: unknown } }).cause?.code;
  return typeof code === "string" ? `${error.name} (${code})` : error.name;
}

export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  return at > 0 ? `${email[0]}***${email.slice(at)}` : "***";
}

/** The domain of `Name <user@domain>` or `user@domain`; null when there is none. */
export function senderDomain(address: unknown): string | null {
  if (typeof address !== "string") return null;
  return /@([^\s@<>]+)>?\s*$/.exec(address)?.[1]?.toLowerCase() ?? null;
}

type Headers = Record<string, string | string[] | undefined>;
const header = (h: Headers, name: string) => { const v = h[name]; return Array.isArray(v) ? v[0] : v; };

export async function handleResendWebhook(
  req: { headers: Headers; body: string },
  /** `sender`: our own `RESEND_FROM_EMAIL` — the webhook is account-wide, another project's bounce must not switch our addresses off. */
  deps: { secret: string | undefined; store: ResendWebhookStore; sender?: string; now?: () => number; log?: (message: string) => void },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const secret = deps.secret?.trim();
  if (!secret) return { status: 503, body: { ok: false, reason: "disabled" } };
  const check = verifySvixSignature({
    secret, id: header(req.headers, "svix-id"), timestamp: header(req.headers, "svix-timestamp"), signature: header(req.headers, "svix-signature"),
    body: req.body, nowSec: Math.floor((deps.now ?? Date.now)() / 1000),
  });
  if (!check.ok) return { status: check.status, body: { ok: false, reason: check.reason } };
  let payload: unknown;
  try { payload = JSON.parse(req.body); } catch { return { status: 400, body: { ok: false, reason: "invalid-json" } }; }
  const log = deps.log ?? ((m: string) => logger.warn(m));
  const own = senderDomain(deps.sender), from = senderDomain((payload as { data?: { from?: unknown } } | null)?.data?.from);
  if (own && from && own !== from) return { status: 200, body: { ok: true, action: "foreign-sender", recipients: 0 } };
  const event = classifyResendEvent(payload);
  if (event.action === "ignore") return { status: 200, body: { ok: true, action: "ignored", recipients: 0 } };
  const masked = event.recipients.map(maskEmail).join(", ");
  if (event.action === "log") {
    log(`[RESEND-WEBHOOK] átmeneti visszapattanás (nincs tiltás): ${masked} (${event.resendId ?? "?"})`);
    return { status: 200, body: { ok: true, action: "logged", recipients: event.recipients.length } };
  }
  let fresh = 0;
  for (const email of event.recipients) if (await deps.store.suppress(email, event.kind, event.resendId)) fresh++;
  log(`[RESEND-WEBHOOK] ${event.kind === "bounced" ? "kemény visszapattanás" : "spam-panasz"} — cím letiltva: ${masked} (${event.resendId ?? "?"}, új: ${fresh})`);
  return { status: 200, body: { ok: true, action: "suppressed", recipients: event.recipients.length } };
}

/** Production store: the existing opt-out flags + one `email_logs` row per (address, kind, resend id). */
export const dbResendWebhookStore: ResendWebhookStore = {
  async suppress(email, kind, resendId) {
    const { db } = await import("../db");
    const { sql } = await import("drizzle-orm");
    return db.transaction(async tx => {
      // Review #783: two parallel deliveries of the same event are serialised (no unique key on email_logs), across instances too.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`resend-webhook|${email}|${kind}|${resendId ?? ""}`}))`);
      const { rows } = await tx.execute(sql`SELECT 1 FROM email_logs WHERE lower(recipient_email) = ${email} AND status = ${kind}
        AND resend_id IS NOT DISTINCT FROM ${resendId} LIMIT 1`);
      if (rows.length) return false;
      await tx.execute(sql`UPDATE email_subscriptions SET is_subscribed = false, updated_at = now() WHERE lower(email) = ${email} AND is_subscribed`);
      await tx.execute(sql`UPDATE extra_email_addresses SET is_active = false, updated_at = now() WHERE lower(email) = ${email} AND is_active`);
      // Előfizetés S2d: a szülő címére sem megy több eredménylevél; a családi oldalon visszakapcsolhatja.
      await tx.execute(sql`UPDATE families SET result_emails = false FROM player_accounts p WHERE p.id = families.owner_account_id AND p.email = ${email} AND families.result_emails`);
      await tx.execute(sql`INSERT INTO email_logs (recipient_email, status, resend_id, error) VALUES (${email}, ${kind}, ${resendId}, ${"resend-webhook"})`);
      return true;
    });
  },
};

/** Mounted BEFORE the JSON body parser: the signature covers the raw body. */
export function mountResendWebhook(app: Express, store: ResendWebhookStore = dbResendWebhookStore): void {
  app.post("/api/webhooks/resend", express.raw({ type: "*/*", limit: "256kb" }), async (req, res) => {
    try {
      const body = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
      const r = await handleResendWebhook({ headers: req.headers, body }, { secret: process.env.RESEND_WEBHOOK_SECRET, store, sender: process.env.RESEND_FROM_EMAIL });
      res.status(r.status).json(r.body);
    } catch (error) {
      // Review #783: a DB error message carries the SQL parameters (the address) — only the error class is logged.
      logger.error(`[RESEND-WEBHOOK] feldolgozási hiba: ${errorLabel(error)}`);
      res.status(500).json({ ok: false, reason: "internal" });
    }
  });
}
