/**
 * Előfizetés F14 (docs/specs/2026-12-27-elofizetes-f14-elesitesi-ellenorzo.md) — mi hiányzik még a fizetés bekapcsolásához. Csak olvas; a
 * válaszban kulcs vagy titok soha nincs, csak a megléte. A vásárlást nem ez, hanem a `billingEnabled` engedi.
 */
import type { Express, RequestHandler } from "express";
import type { Pool } from "pg";
import { BILLING_LAUNCH_BLOCKERS, BILLING_TERMS_VERSION, priceLookupKey, PRODUCTS, SELLABLE_PRODUCTS, SELLABLE_PURCHASES, type ProductCode } from "@shared/billing";
import type { ReadinessItem, ReadinessView } from "@shared/billing-readiness";
import { logger } from "../lib/logger";
import { familyAccountsEnabled } from "../player/family-routes";
import { logRetentionOn } from "../log-retention";
import { playerAccountsEnabled } from "../player/require-player";
import { subscribeConfirmEnabled } from "../subscribe-confirm";
import { billingEnabled, connectedInvoicer, stripeConfig, vatSetting } from "./config";
import { contentPaywallEnabled } from "./gate";
import { priceMatches } from "./service";
import type { StripeClient } from "./stripe-client";

export type ReadinessFacts = {
  family: boolean; logRetention: boolean; mail: boolean; subscribeConfirm: boolean; stripe: "kesz" | "nincs-kulcs" | "rossz-mod" | "nincs-webhook"; live: boolean;
  /** Hiányzó vagy eltérő árak; null: most nem kérdezhető le. */
  wrongPrices: ProductCode[] | null; lastEventAt: Date | null; vat: boolean; invoicer: boolean; termsFinal: boolean; blockers: readonly string[];
  materials: { free: number; paid: number }; saleOpen: boolean; paywallOn: boolean;
};

const day = (at: Date) => at.toLocaleString("hu-HU", { timeZone: "Europe/Budapest", dateStyle: "long", timeStyle: "short" });

export function stripeState(env: NodeJS.ProcessEnv): ReadinessFacts["stripe"] {
  if (stripeConfig(env)) return "kesz";
  const key = (env.STRIPE_SECRET_KEY ?? "").trim();
  if (!/^(?:sk|rk)_(live|test)_/.test(key)) return "nincs-kulcs";
  return /_live_/.test(key.slice(0, 8)) === (env.NODE_ENV === "production") ? "nincs-webhook" : "rossz-mod";
}

export function buildReadiness(f: ReadinessFacts): ReadinessView {
  const items: ReadinessItem[] = [];
  const add = (id: string, title: string, owner: ReadinessItem["owner"], ok: boolean | null, done: string, todo: string) =>
    void items.push({ id, title, owner, state: ok === null ? "ismeretlen" : ok ? "kesz" : "teendo", next: ok ? done : todo });
  const keys = f.stripe === "kesz", kind = f.live ? "Az éles" : "A próba";

  add("family", "Szülői fiók és családi fiók", "te", f.family, "Be van kapcsolva.", "Kapcsold be a kiszolgálón: PLAYER_ACCOUNTS=on és FAMILY_ACCOUNTS=on.");
  add("mail", "Levélküldés", "te", f.mail, "A levélküldő be van állítva.", "Állítsd be a kiszolgálón a RESEND_API_KEY és a RESEND_FROM_EMAIL értékét.");
  add("subscribe-confirm", "Feliratkozás megerősítése levélben", "te", f.subscribeConfirm, "Idegen cím nem iratkoztatható fel.", "Kapcsold be a kiszolgálón: SUBSCRIBE_CONFIRM=on.");
  add("log-retention", "Régi naplók törlése 90 nap után", "te", f.logRetention, "Naponta fut.", "Most csak számol. Nézd meg a kiszolgáló naplójában a [LOG-RETENTION] sort, és ha rendben van: LOG_RETENTION=on.");
  add("stripe-keys", "Stripe-kulcsok", "te", keys, `${kind} kulcs és a webhook titka a helyén van.`, {
    "nincs-kulcs": "Tedd a Stripe titkos kulcsát közvetlenül a kiszolgáló beállításaiba: STRIPE_SECRET_KEY.",
    "nincs-webhook": "A kulcs jó. Hiányzik a webhook titka: STRIPE_WEBHOOK_SECRET.",
    "rossz-mod": f.live ? "Az éles kiszolgálón próbakulcs áll. Ide az éles kulcs kell." : "A próbakiszolgálón éles kulcs áll. Ide a próbakulcs kell.", kesz: "",
  }[f.stripe]);
  add("stripe-prices", "Árak a Stripe-ban", "fejlesztes", !keys ? false : f.wrongPrices && !f.wrongPrices.length, "Mind a hat ár egyezik a listával.", !keys ? "A Stripe-kulcs után hozható létre: npx tsx scripts/stripe-prices.ts"
    : f.wrongPrices ? `Hiányzik vagy eltér: ${f.wrongPrices.map((code) => `${code} (${PRODUCTS[code].huf.toLocaleString("hu-HU")} Ft)`).join(", ")}. Futtasd: npx tsx scripts/stripe-prices.ts` : "A Stripe most nem válaszol. Nézd meg újra egy kicsit később!");
  add("stripe-webhook", "Értesítések a Stripe-tól", "te", f.lastEventAt !== null, f.lastEventAt ? `A legutóbbi: ${day(f.lastEventAt)}.` : "", "Még nem érkezett egy sem. Vedd fel a Stripe-ban ezt a címet: /api/webhooks/stripe, és végezz egy próbafizetést.");
  add("vat", "Áfabeállítás", "konyvelo", f.vat, "Be van állítva.", "A könyvelő döntése után: BILLING_VAT=27 vagy BILLING_VAT=AAM.");
  add("invoicer", "Számlázóprogram", "te", f.invoicer, "A Számlázz.hu be van kötve.", `Tedd a Számlázz.hu Számla Agent kulcsát közvetlenül a kiszolgáló beállításaiba: ${f.live ? "SZAMLAZZ_AGENT_KEY" : "SZAMLAZZ_TEST_AGENT_KEY (próbafiókból)"}.`);
  add("terms", "Végleges jogi szövegek", "ugyved", f.termsFinal, "Az ügyvéd által jóváhagyott szöveg él.", "Az ÁSZF, az adatkezelési és az elállási tájékoztató most tervezet. Ügyvéd nézze át!");
  add("materials", "Ingyenes és fizetős tananyagok", "te", f.materials.free > 0 && f.materials.paid > 0, `${f.materials.free} ingyenes, ${f.materials.paid} fizetős.`, f.materials.paid ? "Most minden tananyag fizetős. Jelölj ki ingyeneseket a „Fájlok” fülön!" : "Most minden tananyag ingyenes. Jelöld ki az ingyeneseket a „Fájlok” fülön; a többi fizetős lesz.");
  add("blockers", "Próba valódi Stripe-fiókkal", "fejlesztes", f.blockers.length === 0, "A programban nincs több rögzített akadály.", `A programban még rögzített akadály: ${f.blockers.join("; ")}. Ezek a próba és a bekötések után törölhetők.`);
  const ready = items.every((i) => i.state === "kesz");
  add("sale", "Vásárlás bekapcsolása", "te", f.saleOpen, "A szülők előfizethetnek.", ready ? "Minden kész. Kapcsold be a kiszolgálón: BILLING_ENABLED=on." : "Utolsó előtti lépés, amikor fent minden kész: BILLING_ENABLED=on.");
  add("paywall", "Fizetős tananyagok zárása", "te", f.paywallOn, "A fizetős tananyag csak előfizetőnek nyílik.", "Utolsó lépés, a vásárlás után: CONTENT_PAYWALL=on. Addig minden tananyag nyitva van.");
  return { saleOpen: f.saleOpen, paywallOn: f.paywallOn, items };
}

async function wrongPrices(stripe: StripeClient): Promise<ProductCode[] | null> {
  try {
    const checked = await Promise.all([...SELLABLE_PRODUCTS, ...SELLABLE_PURCHASES].map(async (code) => ({ code, ok: (await stripe.pricesByLookupKey(priceLookupKey(code))).some((p) => priceMatches(code, p)) })));
    return checked.filter((c) => !c.ok).map((c) => c.code);
  } catch { return null; }
}

export async function collectReadiness(deps: { pool: Pick<Pool, "query">; stripe: StripeClient | null; mailReady: () => boolean; env?: NodeJS.ProcessEnv }): Promise<ReadinessView> {
  const env = deps.env ?? process.env, stripe = stripeState(env);
  const [prices, rows] = await Promise.all([
    stripe === "kesz" && deps.stripe ? wrongPrices(deps.stripe) : null,
    deps.pool.query<{ lastEventAt: Date | null; free: number; paid: number }>(
      `SELECT (SELECT max(received_at) FROM billing_events WHERE provider = 'stripe') AS "lastEventAt",
              (SELECT count(*)::int FROM html_files WHERE family_id IS NULL AND access_level = 'free') AS free, (SELECT count(*)::int FROM html_files WHERE family_id IS NULL AND access_level = 'paid') AS paid`),
  ]);
  const { lastEventAt, free, paid } = rows.rows[0]!;
  return buildReadiness({
    family: playerAccountsEnabled(env) && familyAccountsEnabled(env), mail: deps.mailReady(), subscribeConfirm: subscribeConfirmEnabled(env), logRetention: logRetentionOn(env), stripe, live: env.NODE_ENV === "production", wrongPrices: prices, lastEventAt,
    vat: vatSetting(env) !== null, invoicer: connectedInvoicer(env) !== null, termsFinal: BILLING_TERMS_VERSION !== "tervezet", blockers: BILLING_LAUNCH_BLOCKERS, materials: { free, paid },
    saleOpen: billingEnabled(env), paywallOn: contentPaywallEnabled(env),
  });
}

export function registerReadinessAdmin(app: Express, admin: RequestHandler, deps: { pool: Pick<Pool, "query">; stripe: () => StripeClient | null; mailReady: () => boolean }): void {
  app.get("/api/admin/billing-readiness", admin, async (_req, res) => {
    res.set("Cache-Control", "private, no-store");
    try { res.json(await collectReadiness({ ...deps, stripe: deps.stripe() })); } catch (error) {
      logger.error(`[admin-readiness] hiba: ${error instanceof Error ? error.name : "ismeretlen"}`);
      res.status(500).json({ message: "Az ellenőrzőlista most nem tölthető be" });
    }
  });
}
