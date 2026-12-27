/** Előfizetés F3 — a fizetés kapcsolói és kulcsai. A kulcs csak a környezetből jön, naplóba és hibaüzenetbe soha nem kerül. */
import { BILLING_LAUNCH_BLOCKERS, BILLING_TERMS_VERSION, VAT_SETTINGS, type VatSetting } from "@shared/billing";
import { familyAccountsEnabled } from "../player/family-routes";
import { playerAccountsEnabled } from "../player/require-player";
import type { Invoicer } from "./documents";

export type StripeConfig = { secretKey: string; webhookSecret: string; live: boolean };

/** Éles kulcs csak éles szerveren, próbakulcs csak azon kívül; hiány vagy eltérés → null (a fizetés minden része áll). */
export function stripeConfig(env: NodeJS.ProcessEnv = process.env): StripeConfig | null {
  const secretKey = (env.STRIPE_SECRET_KEY ?? "").trim(), webhookSecret = (env.STRIPE_WEBHOOK_SECRET ?? "").trim();
  const mode = /^(?:sk|rk)_(live|test)_/.exec(secretKey)?.[1];
  if (!mode || !webhookSecret.startsWith("whsec_")) return null;
  const live = mode === "live";
  return live === (env.NODE_ENV === "production") ? { secretKey, webhookSecret, live } : null;
}

/** F6: az áfakezelés a könyvelő döntése szerint (27 vagy AAM); hiányzó vagy ismeretlen érték → null, nincs számlázás. */
export const vatSetting = (env: NodeJS.ProcessEnv = process.env): VatSetting | null => VAT_SETTINGS.find((v) => v === (env.BILLING_VAT ?? "").trim().toUpperCase()) ?? null;

/** F6: a bekötött számlázóprogram. A könyvelő választása után ide kerül; addig a számlasorok várakoznak. */
export const connectedInvoicer = (): Invoicer | null => null;

/** Az éles vásárlás feltételei: végleges szöveg, üres akadálylista, bekötött számlázó és áfabeállítás. */
export const launchReady = (env: NodeJS.ProcessEnv, blockers: readonly string[], terms: string, invoicer: Invoicer | null): boolean =>
  blockers.length === 0 && terms !== "tervezet" && invoicer !== null && vatSetting(env) !== null;

/** Indítható-e új vásárlás; élesben csak, ha a `launchReady` is teljesül. */
export function billingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!["on", "1", "true"].includes((env.BILLING_ENABLED ?? "").trim().toLowerCase())) return false;
  if (!stripeConfig(env) || !playerAccountsEnabled(env) || !familyAccountsEnabled(env)) return false;
  return env.NODE_ENV !== "production" || launchReady(env, BILLING_LAUNCH_BLOCKERS, BILLING_TERMS_VERSION, connectedInvoicer());
}
