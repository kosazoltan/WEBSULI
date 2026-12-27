/** Előfizetés F8 — a saját tananyag futó példánya: levelek és az óránkénti futás (havi keret, takarítás). */
import { dbPool } from "../db";
import { buildOwnMaterialMail } from "../billing/mails";
import { logger } from "../lib/logger";
import { familyAccountsEnabled } from "../player/family-routes";
import { createPlayerAccountStore } from "../player/account-store";
import { getBaseUrl } from "../utils/config";
import { createOwnMaterialStore } from "./store";

export const ownMaterialStore = createOwnMaterialStore(dbPool);
const failed = (what: string) => (error: unknown) => logger.error(`[OWN-MATERIAL] ${what}: ${error instanceof Error ? error.name : "hiba"}`);

/** Új kérés: az admin értesítést kap, a kérés tartalma nélkül. */
export function notifySubmitted(): void {
  if (process.env.NODE_ENV === "test") return;
  void import("../resend").then(({ sendAdminNotification }) => sendAdminNotification("WebSuli – új saját tananyag kérés", "<p>Egy VIP család saját tananyagot kért. A kérés az admin felületen, a Szülői összesítő fülön látható.</p>")).catch(failed("adminértesítés"));
}

/** Kész vagy elutasított kérés: levél a szülőnek. A levél hibája nem érinti az átadást. */
export function mailClosed(kind: "done" | "rejected", { ownerId, topic }: { ownerId: string; topic: string }, reason = ""): void {
  if (process.env.NODE_ENV === "test") return;
  void (async () => {
    const email = await createPlayerAccountStore(dbPool).playerEmailById(ownerId);
    if (!email) return;
    const { sendPrivateEmail } = await import("../resend");
    await sendPrivateEmail(email, buildOwnMaterialMail(kind, { topic, reason }, getBaseUrl()), "Saját tananyag levél");
  })().catch(failed("levél a szülőnek"));
}

export function startOwnMaterialJobs(): void {
  const run = () => {
    if (!familyAccountsEnabled()) return;
    const now = new Date();
    void ownMaterialStore.grantVip(now).catch(failed("havi keret"));
    void ownMaterialStore.purge(now).catch(failed("takarítás"));
  };
  setInterval(run, 60 * 60_000).unref();
}
