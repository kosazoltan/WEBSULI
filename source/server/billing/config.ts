/** Előfizetés F3 — a fizetés kapcsolói és kulcsai. A kulcs csak a környezetből jön, naplóba és hibaüzenetbe soha nem kerül. */
import { BILLING_LAUNCH_BLOCKERS, BILLING_TERMS_VERSION, VAT_SETTINGS, type VatSetting } from "@shared/billing";
import { familyAccountsEnabled } from "../player/family-routes";
import { playerAccountsEnabled } from "../player/require-player";
import type { Invoicer } from "./documents";
import { createSzamlazzInvoicer } from "./szamlazz";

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

/** F16: a Számlázz.hu kulcsa. Éles szerveren csak az éles, azon kívül csak a próbafióké: próbafizetésből nem lehet valódi számla. */
export function szamlazzConfig(env: NodeJS.ProcessEnv = process.env): { agentKey: string; prefix: string | null } | null {
  const agentKey = ((env.NODE_ENV === "production" ? env.SZAMLAZZ_AGENT_KEY : env.SZAMLAZZ_TEST_AGENT_KEY) ?? "").trim();
  return /^\S{20,}$/.test(agentKey) ? { agentKey, prefix: (env.SZAMLAZZ_PREFIX ?? "").trim() || null } : null;
}

/** F6, F16: a bekötött számlázóprogram; kulcs nélkül null, és a számlasorok várakoznak. */
export function connectedInvoicer(env: NodeJS.ProcessEnv = process.env): Invoicer | null {
  const config = szamlazzConfig(env);
  return config && createSzamlazzInvoicer(config);
}

/** Az éles vásárlás feltételei: végleges szöveg, üres akadálylista, bekötött számlázó és áfabeállítás. */
export const launchReady = (env: NodeJS.ProcessEnv, blockers: readonly string[], terms: string, invoicer: Invoicer | null): boolean =>
  blockers.length === 0 && terms !== "tervezet" && invoicer !== null && vatSetting(env) !== null;

/** Indítható-e új vásárlás; élesben csak, ha a `launchReady` is teljesül. */
export function billingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!["on", "1", "true"].includes((env.BILLING_ENABLED ?? "").trim().toLowerCase())) return false;
  if (!stripeConfig(env) || !playerAccountsEnabled(env) || !familyAccountsEnabled(env)) return false;
  return env.NODE_ENV !== "production" || launchReady(env, BILLING_LAUNCH_BLOCKERS, BILLING_TERMS_VERSION, connectedInvoicer(env));
}
