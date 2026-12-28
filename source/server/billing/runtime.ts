/** Előfizetés F3 — a fizetés futó példánya és ütemezése. Kulcs nélkül minden belépési pont tétlen. */
import { BILLING_TERMS_VERSION } from "@shared/billing";
import { dbPool } from "../db";
import { logger } from "../lib/logger";
import { getBaseUrl } from "../utils/config";
import { connectedInvoicer, stripeConfig, vatSetting } from "./config";
import { createDocumentRunner, createDocumentStore } from "./documents";
import { createBillingService, type BillingService } from "./service";
import { createBillingStore } from "./store";
import { createOwnMaterialStore } from "../own-materials/store";
import { createPlayerAccountStore } from "../player/account-store";
import { createStripeClient, type StripeClient } from "./stripe-client";
import type { IncomingEvent } from "./stripe-webhook";
import { createWithdrawalStore } from "./withdrawals";

export const billingStore = createBillingStore(dbPool);
export const withdrawalStore = createWithdrawalStore(dbPool);
export const documentStore = createDocumentStore(dbPool);
let current: { key: string; service: BillingService } | null = null;

const errorName = (error: unknown): string => (error instanceof Error ? error.name : "hiba");

function notifyAdmin(subject: string, detail: string): void {
  logger.warn(`[BILLING] ${subject}: ${detail}`);
  if (process.env.NODE_ENV === "test") return; // tesztben nincs valódi levél
  void import("../resend").then(({ sendAdminNotification }) => sendAdminNotification(`WebSuli fizetés – ${subject}`, `<p>${detail}</p>`))
    .catch((error: unknown) => logger.error(`[BILLING] az adminértesítés nem ment ki: ${errorName(error)}`));
}

export const documentRunner = createDocumentRunner({ store: documentStore, locks: billingStore, invoicer: () => connectedInvoicer(), vat: () => vatSetting(), notify: notifyAdmin, log: (message) => logger.info(message) });
export const invoicingReady = (): boolean => connectedInvoicer() !== null && vatSetting() !== null;

async function mailParent(ownerId: string, mail: { subject: string; html: string; text: string }, idempotencyKey: string): Promise<void> {
  if (process.env.NODE_ENV === "test") throw new Error("Tesztkörnyezetben nincs valódi levél.");
  const email = await createPlayerAccountStore(dbPool).playerEmailById(ownerId);
  if (!email) return;
  const { sendPrivateEmail } = await import("../resend");
  await sendPrivateEmail(email, mail, "Fizetési levél", idempotencyKey);
}

/** F14: a Stripe-kliens a pillanatnyi kulccsal, csak lekérdezéshez. */
export function stripeReader(): StripeClient | null {
  const config = stripeConfig();
  return config && createStripeClient({ secretKey: config.secretKey });
}

/** A szolgáltatás a pillanatnyi kulccsal; nincs (jó módú) kulcs → null. */
export function billingService(): BillingService | null {
  const config = stripeConfig();
  if (!config) return null;
  if (current?.key !== config.secretKey) {
    const service = createBillingService({
      store: billingStore, withdrawals: withdrawalStore, stripe: createStripeClient({ secretKey: config.secretKey }), baseUrl: getBaseUrl, termsVersion: BILLING_TERMS_VERSION,
      mail: mailParent, grantPurchase: createOwnMaterialStore(dbPool).grantPurchase, notify: notifyAdmin, log: (message) => logger.info(message),
    });
    current = { key: config.secretKey, service };
  }
  return current!.service;
}

export const saveStripeEvent = (event: IncomingEvent): Promise<void> => billingStore.saveEvent({ provider: "stripe", ...event });

let draining = false;
/** A várakozó események feldolgozása, amíg van; egyszerre egy futás. */
export function drainBillingEvents(): void {
  const service = billingService();
  if (!service || draining) return;
  draining = true;
  void (async () => { while (await service.processEvents()) { /* a következő adag */ } })()
    .catch((error: unknown) => logger.error(`[BILLING] eseményfeldolgozás: ${errorName(error)}`)).finally(() => { draining = false; });
}

/** Fióktörlés után azonnal; hiba esetén az óránkénti egyeztetés pótolja. */
export function cancelOrphanBilling(): void {
  void billingService()?.cancelOrphans(new Date()).catch((error: unknown) => logger.error(`[BILLING] gazdátlan előfizetés: ${errorName(error)}`));
}

const MINUTE_MS = 60_000;
/** Percenként az elmaradt események, levelek, elállások és bizonylatok, óránként az egyeztetés. */
export function startBillingJobs(): void {
  let ticks = 0;
  setInterval(() => {
    drainBillingEvents();
    void billingService()?.sendMails().catch((error: unknown) => logger.error(`[BILLING] levelek: ${errorName(error)}`));
    void billingService()?.withdrawals.runDue().catch((error: unknown) => logger.error(`[BILLING] elállások: ${errorName(error)}`));
    // Kulcs nélkül nincs fizetés, így számlasor sem.
    if (billingService()) void documentRunner.runDue().catch((error: unknown) => logger.error(`[BILLING] bizonylatok: ${errorName(error)}`));
    if (ticks++ % 60 === 0) void billingService()?.reconcile().catch((error: unknown) => logger.error(`[BILLING] egyeztetés: ${errorName(error)}`));
  }, MINUTE_MS).unref();
}
