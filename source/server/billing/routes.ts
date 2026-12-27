/**
 * Előfizetés F3 (docs/specs/2026-12-26-elofizetes-f3-stripe.md) — a szülő fizetési végpontjai, a `/api/player` alatt. Őrsorrend, mint a családi
 * fióknál: PLAYER_ACCOUNTS → FAMILY_ACCOUNTS → Origin (írásnál) → korlát → `requirePlayer`. A CSRF-őr a routes.ts-ben globális.
 *
 *   GET  /billing               → { enabled, termsVersion, subscription, withdrawUntil, withdrawal, purchases, address, payments }
 *   POST /billing/checkout      → { product, address, terms, immediateStart, withdrawalNotice, idempotencyKey } → { url, orderId }
 *   GET  /billing/orders/:id    → { status, product, access } (a fizetés utáni oldal ezt kérdezi; a visszatérés önmagában semmit nem ad)
 *   POST /billing/cancel        → { cancel: boolean } (lemondás az időszak végére / visszavonás)
 *   POST /billing/card          → { url } (kártyacsere a Stripe oldalán)
 *   POST /billing/withdraw-purchase → { orderId, name, confirm: true } (F12: elállás egyszeri vásárlástól; mint fent)
 *   POST /billing/withdraw      → { name, confirm: true } (F7: elállás; a vásárlás kapcsolója és a szolgáltató elérhetősége nem zárja)
 * Napló: név, cím, e-mail soha.
 */
import express, { type Request, type RequestHandler, type Response, type Router } from "express";
import { z } from "zod";
import { BILLING_TERMS_VERSION, entitlementOf, SELLABLE_PRODUCTS, SELLABLE_PURCHASES, type ProductCode } from "@shared/billing";
import { logger } from "../lib/logger";
import { enforceOriginAllowlist } from "../lib/origin-guard";
import { limiter, requireFamilyFlag } from "../player/family-routes";
import type { FamilyStore } from "../player/family-store";
import { createRequirePlayer, requirePlayerAccountsFlag } from "../player/require-player";
import type { PlayerStore } from "../player/store";
import type { BillingService } from "./service";
import type { BillingStore } from "./store";
import type { WithdrawalStore } from "./withdrawals";

const line = (max: number) => z.string().trim().min(1).max(max).refine((v) => ![...v].some((c) => c < " " || c === "\u007f"));
export const addressSchema = z.object({ name: line(200), postalCode: z.string().trim().regex(/^[1-9]\d{3}$/), city: line(100), address: line(200) }).strict();
const consentSchema = z.object({ terms: z.literal(true), immediateStart: z.literal(true), withdrawalNotice: z.literal(true) });
const SELLABLE: readonly ProductCode[] = [...SELLABLE_PRODUCTS, ...SELLABLE_PURCHASES];
const orderSchema = z.object({ product: z.string(), idempotencyKey: z.string().uuid() });
const STATUS = { ALREADY_SUBSCRIBED: 409, VIP_ONLY: 409, JUST_PAID: 409, NO_PURCHASE: 409, PURCHASE_USED: 409, KEY_REUSED: 409, NO_SUBSCRIPTION: 409, WITHDRAWAL_EXPIRED: 409, PRICE_MISMATCH: 503, PROVIDER_UNAVAILABLE: 502 } as const;

export function createBillingRouter(deps: {
  store: Pick<PlayerStore, "getPlayer">; families: Pick<FamilyStore, "getFamily">; billing: BillingStore; withdrawals: WithdrawalStore; emailOf: (id: string) => Promise<string | null>;
  service: () => BillingService | null; enabled: () => boolean;
}): Router {
  const router = express.Router();
  const requirePlayer = createRequirePlayer(deps.store);
  const read = [requirePlayerAccountsFlag, requireFamilyFlag, limiter(240), requirePlayer];
  const write = [requirePlayerAccountsFlag, requireFamilyFlag, enforceOriginAllowlist, limiter(30), requirePlayer];
  const handle = (what: string, work: (req: Request, res: Response, ownerId: string) => Promise<unknown>): RequestHandler => async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { await work(req, res, (res.locals.player as { id: string }).id); } catch (error) {
      logger.error(`[BILLING] ${what} hiba: ${error instanceof Error ? error.name : "ismeretlen"}`);
      res.status(500).json({ ok: false, code: "SERVER_ERROR" });
    }
  };
  const fail = (res: Response, status: number, code: string) => res.status(status).json({ ok: false, code });

  router.get("/billing", ...read, handle("lekérés", async (_req, res, ownerId) => {
    const now = new Date(), [subscription, account, payments, withdrawUntil, withdrawal, purchases] = await Promise.all([
      deps.billing.liveSubscriptionOf(ownerId), deps.billing.accountOf(ownerId), deps.billing.paymentsOf(ownerId), deps.withdrawals.deadlineOf(ownerId), deps.withdrawals.statusOf(ownerId, now), deps.withdrawals.purchasesOf(ownerId, now),
    ]);
    return res.json({ enabled: deps.enabled(), termsVersion: BILLING_TERMS_VERSION, subscription, withdrawUntil, withdrawal, purchases, address: account?.address ?? null, payments });
  }));

  router.post("/billing/checkout", ...write, handle("fizetés indítása", async (req, res, ownerId) => {
    const service = deps.enabled() ? deps.service() : null;
    if (!service) return fail(res, 404, "DISABLED");
    if (!consentSchema.safeParse(req.body).success) return fail(res, 400, "CONSENT_REQUIRED");
    const order = orderSchema.safeParse(req.body), address = addressSchema.safeParse((req.body as { address?: unknown }).address);
    const product = order.success ? SELLABLE.find((code) => code === order.data.product) : undefined;
    if (!order.success || !product) return fail(res, 400, "BAD_REQUEST");
    if (!address.success) return fail(res, 400, "BAD_ADDRESS");
    if (!await deps.families.getFamily(ownerId)) return fail(res, 409, "NO_FAMILY");
    const email = await deps.emailOf(ownerId);
    if (!email) return fail(res, 401, "UNAUTHORIZED");
    const result = await service.startCheckout({ id: ownerId, email }, { product, address: { ...address.data, country: "HU" }, idempotencyKey: order.data.idempotencyKey });
    return result.ok ? res.json(result) : fail(res, STATUS[result.code], result.code);
  }));

  router.get("/billing/orders/:id", ...read, handle("megrendelés", async (req, res, ownerId) => {
    const order = await deps.billing.orderOf(ownerId, req.params.id!);
    if (!order) return fail(res, 404, "NOT_FOUND");
    return res.json({ status: order.status, product: order.product, access: entitlementOf(await deps.billing.liveSubscriptionOf(ownerId), new Date()).tier !== "none" });
  }));

  router.post("/billing/cancel", ...write, handle("lemondás", async (req, res, ownerId) => {
    const parsed = z.object({ cancel: z.boolean() }).strict().safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "BAD_REQUEST");
    const result = await deps.service()?.setCancel(ownerId, parsed.data.cancel) ?? { ok: false as const, code: "PROVIDER_UNAVAILABLE" as const };
    return result.ok ? res.json({ ok: true, subscription: await deps.billing.liveSubscriptionOf(ownerId) }) : fail(res, STATUS[result.code], result.code);
  }));

  router.post("/billing/withdraw", ...write, handle("elállás", async (req, res, ownerId) => {
    const now = new Date(), parsed = z.object({ name: line(200), confirm: z.literal(true) }).strict().safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "BAD_REQUEST");
    const result = await deps.withdrawals.declare(ownerId, parsed.data.name, now);
    if (!result.ok) return fail(res, STATUS[result.code], result.code);
    logger.info(`[BILLING] elállás rögzítve: ${result.id}`);
    // Az elismervény és a leállítás a válasz után megy; ha most nem sikerül, a percenkénti futás pótolja.
    void deps.service()?.withdrawals.run(result.id).catch((error: unknown) => logger.error(`[BILLING] elállás ${result.id}: ${error instanceof Error ? error.name : "hiba"}`));
    return res.json({ ok: true, withdrawal: await deps.withdrawals.statusOf(ownerId, now) });
  }));

  router.post("/billing/withdraw-purchase", ...write, handle("vásárlás elállása", async (req, res, ownerId) => {
    const now = new Date(), parsed = z.object({ orderId: line(64), name: line(200), confirm: z.literal(true) }).strict().safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "BAD_REQUEST");
    const result = await deps.withdrawals.declarePurchase(ownerId, parsed.data.orderId, parsed.data.name, now);
    if (!result.ok) return fail(res, STATUS[result.code], result.code);
    logger.info(`[BILLING] elállás rögzítve: ${result.id}`);
    void deps.service()?.withdrawals.run(result.id).catch((error: unknown) => logger.error(`[BILLING] elállás ${result.id}: ${error instanceof Error ? error.name : "hiba"}`));
    return res.json({ ok: true, purchases: await deps.withdrawals.purchasesOf(ownerId, now) });
  }));

  router.post("/billing/card", ...write, handle("kártyacsere", async (_req, res, ownerId) => {
    const result = await deps.service()?.cardUpdateUrl(ownerId) ?? { ok: false as const, code: "PROVIDER_UNAVAILABLE" as const };
    return result.ok ? res.json(result) : fail(res, STATUS[result.code], result.code);
  }));

  return router;
}
