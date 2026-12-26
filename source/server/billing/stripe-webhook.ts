/**
 * Előfizetés F3 (docs/specs/2026-12-26-elofizetes-f3-stripe.md, 2. szerződés) — aláírt Stripe-webhook. Az aláírás a NYERS törzsre szól, ezért a
 * JSON-feldolgozó előtt van bekötve. Kulcs vagy titok nélkül zárva (503). Az eseményből csak az azonosító, a típus és az objektum
 * azonosítója tárolódik.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import express, { type Express } from "express";
import { errorLabel } from "../email/resend-webhook";
import { logger } from "../lib/logger";
import type { StripeConfig } from "./config";

export const TOLERANCE_SEC = 300;

export function verifyStripeSignature(input: { secret: string; header: string | undefined; body: string; nowSec: number }): { ok: true } | { ok: false; status: 400 | 401 } {
  const parts = (input.header ?? "").split(",").map((p) => p.trim().split("=", 2) as [string, string | undefined]);
  const timestamp = parts.find(([k]) => k === "t")?.[1];
  const expected = createHmac("sha256", input.secret).update(`${timestamp}.${input.body}`).digest();
  // Csak a `v1` számít; több is lehet (titokcsere közben).
  const match = !!timestamp && /^\d{1,12}$/.test(timestamp) && parts.some(([k, v]) => {
    const given = k === "v1" && v && /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, "hex") : null;
    return given !== null && timingSafeEqual(given, expected);
  });
  if (!match) return { ok: false, status: 401 };
  return Math.abs(input.nowSec - Number(timestamp)) > TOLERANCE_SEC ? { ok: false, status: 400 } : { ok: true };
}

/** A feldolgozott típusok; minden más tudomásul véve, mentés nélkül. */
export const HANDLED_EVENTS = [
  "checkout.session.completed", "checkout.session.expired", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted",
  "invoice.paid", "invoice.payment_failed", "invoice.payment_action_required", "refund.updated", "refund.failed", "charge.dispute.created", "charge.dispute.closed",
] as const;
export type HandledEvent = (typeof HANDLED_EVENTS)[number];
export type IncomingEvent = { eventId: string; type: HandledEvent; objectId: string };

const text = (v: unknown): string | null => (typeof v === "string" && v.length > 0 && v.length <= 255 ? v : null);

export async function handleStripeWebhook(
  req: { signature: string | undefined; body: string },
  deps: { config: StripeConfig | null; save: (event: IncomingEvent) => Promise<void>; now?: () => number },
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!deps.config) return { status: 503, body: { ok: false, reason: "disabled" } };
  const check = verifyStripeSignature({ secret: deps.config.webhookSecret, header: req.signature, body: req.body, nowSec: Math.floor((deps.now ?? Date.now)() / 1000) });
  if (!check.ok) return { status: check.status, body: { ok: false, reason: check.status === 400 ? "timestamp" : "signature" } };
  let event: { id?: unknown; type?: unknown; livemode?: unknown; data?: { object?: { id?: unknown } } } | null;
  try { event = JSON.parse(req.body); } catch { return { status: 400, body: { ok: false, reason: "invalid-json" } }; }
  const eventId = text(event?.id), objectId = text(event?.data?.object?.id), type = HANDLED_EVENTS.find((t) => t === event?.type);
  if (event?.livemode !== deps.config.live || !eventId || !objectId || !type) return { status: 200, body: { ok: true, action: "ignored" } };
  await deps.save({ eventId, type, objectId });
  return { status: 200, body: { ok: true, action: "queued" } };
}

export function mountStripeWebhook(app: Express, deps: { config: () => StripeConfig | null; save: (event: IncomingEvent) => Promise<void>; wake: () => void }): void {
  app.post("/api/webhooks/stripe", express.raw({ type: "*/*", limit: "512kb" }), async (req, res) => {
    try {
      const body = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
      const result = await handleStripeWebhook({ signature: req.get("stripe-signature"), body }, { config: deps.config(), save: deps.save });
      res.status(result.status).json(result.body);
      if (result.body.action === "queued") deps.wake();
    } catch (error) {
      logger.error(`[STRIPE-WEBHOOK] mentési hiba: ${errorLabel(error)}`);
      res.status(500).json({ ok: false, reason: "internal" });
    }
  });
}
