/** Előfizetés F3 — a fizetés kapcsolói és kulcsai. A kulcs csak a környezetből jön, naplóba és hibaüzenetbe soha nem kerül. */
import { BILLING_LAUNCH_BLOCKERS, BILLING_TERMS_VERSION } from "@shared/billing";
import { familyAccountsEnabled } from "../player/family-routes";
import { playerAccountsEnabled } from "../player/require-player";

export type StripeConfig = { secretKey: string; webhookSecret: string; live: boolean };

/** Éles kulcs csak éles szerveren, próbakulcs csak azon kívül; hiány vagy eltérés → null (a fizetés minden része áll). */
export function stripeConfig(env: NodeJS.ProcessEnv = process.env): StripeConfig | null {
  const secretKey = (env.STRIPE_SECRET_KEY ?? "").trim(), webhookSecret = (env.STRIPE_WEBHOOK_SECRET ?? "").trim();
  const mode = /^(?:sk|rk)_(live|test)_/.exec(secretKey)?.[1];
  if (!mode || !webhookSecret.startsWith("whsec_")) return null;
  const live = mode === "live";
  return live === (env.NODE_ENV === "production") ? { secretKey, webhookSecret, live } : null;
}

/** Indítható-e új vásárlás. Élesben csak végleges szövegekkel és üres akadálylistával. */
export function billingEnabled(env: NodeJS.ProcessEnv = process.env, blockers: readonly string[] = BILLING_LAUNCH_BLOCKERS, terms: string = BILLING_TERMS_VERSION): boolean {
  if (!["on", "1", "true"].includes((env.BILLING_ENABLED ?? "").trim().toLowerCase())) return false;
  if (!stripeConfig(env) || !playerAccountsEnabled(env) || !familyAccountsEnabled(env)) return false;
  return env.NODE_ENV !== "production" || (blockers.length === 0 && terms !== "tervezet");
}
