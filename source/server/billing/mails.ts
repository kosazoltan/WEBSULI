/** Előfizetés F5 — a szülő fizetési levelei: melyik esedékes (tiszta függvény az állapotból), és mi áll benne. Gyerekadat nincs bennük. */
import { GRACE_DAYS, PRODUCTS, addDays, refundDeadline, withdrawalDeadline, type ProductCode, type PurchaseProduct, type SubscriptionView } from "@shared/billing";
import { addMonths, PURCHASE_MONTHS } from "@shared/own-materials";
import { FRONTEND_FAMILY_PATH } from "@shared/family";
import { escapeHtml } from "../lib/error-sanitize";

export type MailKind = "started" | "failed_0" | "failed_7" | "failed_13" | "cancelled" | "renewal";
export type DueMail = { kind: MailKind; periodKey: string };
export type MailSubject = SubscriptionView & { createdAt: Date };

const DAY = (date: Date): string => date.toISOString().slice(0, 19);
/** Régi előfizetéshez (pl. visszaállított adatbázis) nem megy utólag visszaigazolás. */
const STARTED_WINDOW_DAYS = 3;
export const RENEWAL_NOTICE_DAYS = 14;

/** Az éppen esedékes levelek; kimaradt futás után a sikertelen fizetésnek csak a legfrissebb szakasza. */
export function dueMails(sub: MailSubject, now: Date): DueMail[] {
  if (sub.state === "past_due" && sub.graceUntil && now < sub.graceUntil) {
    const started = addDays(sub.graceUntil, -GRACE_DAYS);
    const kind = now >= addDays(started, 13) ? "failed_13" : now >= addDays(started, 7) ? "failed_7" : "failed_0";
    return [{ kind, periodKey: DAY(sub.graceUntil) }];
  }
  if (sub.state !== "active") return [];
  const due: DueMail[] = [];
  if (now < addDays(sub.createdAt, STARTED_WINDOW_DAYS)) due.push({ kind: "started", periodKey: "" });
  if (sub.cancelAtPeriodEnd) due.push({ kind: "cancelled", periodKey: DAY(sub.periodEnd) });
  else if (PRODUCTS[sub.product].months === 12 && now >= addDays(sub.periodEnd, -RENEWAL_NOTICE_DAYS) && now < sub.periodEnd) due.push({ kind: "renewal", periodKey: DAY(sub.periodEnd) });
  return due;
}

const huf = (amount: number) => `${amount.toLocaleString("hu-HU").replace(/\s/g, "\u00a0")}\u00a0Ft`;
const day = (date: Date) => date.toLocaleDateString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric" });

export function buildBillingMail(kind: MailKind, sub: SubscriptionView, links: { baseUrl: string; payUrl: string | null }): { subject: string; html: string; text: string } {
  const { huf: price, tier, months } = PRODUCTS[sub.product];
  const pack = `${tier === "vip" ? "VIP" : "Alap"} csomag, ${huf(price)} ${months === 12 ? "évente" : "havonta"}`;
  const family = `${links.baseUrl}${FRONTEND_FAMILY_PATH}`, until = sub.graceUntil ? day(sub.graceUntil) : "";
  const pay = { label: "Fizetés rendezése", url: links.payUrl ?? family }, manage = { label: "Előfizetésem", url: family };
  const how = "Bármelyik kártyával fizethetsz. Ha a bankod jóváhagyást kér, ugyanott megadhatod.";
  const mails: Record<MailKind, { subject: string; lines: string[]; button: { label: string; url: string } }> = {
    started: { subject: "Elindult a WebSuli előfizetésed", button: manage, lines: [
      `Köszönjük az előfizetést! ${pack}.`, `A mostani időszak eddig tart: ${day(sub.periodEnd)}. Utána automatikusan megújul.`,
      "A Családom oldalon bármikor lemondhatod két kattintással, indoklás nélkül. A kifizetett időszak végéig ilyenkor is minden tananyag elérhető.",
    ] },
    failed_0: { subject: "Nem sikerült az előfizetésed megújítása", button: pay, lines: [`A bankod nem engedte a terhelést (${pack}).`, `A tananyagok ${until} napjáig elérhetők maradnak. Addig rendezd a fizetést!`, how] },
    failed_7: { subject: "Egy hét múlva megszűnik az előfizetésed", button: pay, lines: [`Még mindig nem sikerült a terhelés (${pack}).`, `Ha ${until} napjáig nem rendezed a fizetést, az előfizetés megszűnik.`, how] },
    failed_13: { subject: "Holnap megszűnik az előfizetésed", button: pay, lines: [`Ez az utolsó emlékeztető: nem sikerült a terhelés (${pack}).`, `Az előfizetés ${until} napján megszűnik, ha addig nem rendezed a fizetést.`, how] },
    cancelled: { subject: "Lemondtad a WebSuli előfizetésedet", button: manage, lines: [`Az előfizetésed nem újul meg, több terhelés nem lesz. A tananyagok ${day(sub.periodEnd)} napjáig elérhetők.`, "Ha meggondolod magad, addig a Családom oldalon visszavonhatod a lemondást."] },
    renewal: { subject: `Hamarosan megújul az éves előfizetésed`, button: manage, lines: [`Az éves előfizetésed ${day(sub.periodEnd)} napján automatikusan megújul. Ekkor ${huf(price)} terhelést indítunk a megadott kártyán.`, "Ha nem szeretnéd folytatni, előtte a Családom oldalon két kattintással lemondhatod."] },
  };
  return render(mails[kind]);
}

const moment = (date: Date) => date.toLocaleString("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** F7: átvételi elismervény az elállásról (a nyilatkozat tartalma és ideje), illetve értesítés a visszatérítésről. */
export function buildWithdrawalMail(kind: "received" | "refunded", w: { product: ProductCode; name: string; receivedAt: Date }, baseUrl: string): { subject: string; html: string; text: string } {
  const listed = PRODUCTS[w.product], once = "materials" in listed;
  const contract = once ? `${listed.materials} saját tananyag egyszeri vásárlása, ${huf(listed.huf)}` : `WebSuli előfizetés, ${listed.tier === "vip" ? "VIP" : "Alap"} csomag, ${huf(listed.huf)} ${listed.months === 12 ? "évente" : "havonta"}`;
  const button = { label: "Családom", url: `${baseUrl}${FRONTEND_FAMILY_PATH}` };
  return render(kind === "received" ? { subject: "Megkaptuk az elállásodat", button, lines: [
    "Ez a levél igazolja, hogy megkaptuk az elállási nyilatkozatodat.", `Beérkezett: ${moment(w.receivedAt)}`, `Elálló neve: ${w.name}`, `Szerződés: ${contract}`,
    `A teljes befizetett összeget legkésőbb ${day(refundDeadline(w.receivedAt))} napjáig visszautaljuk ugyanoda, ahonnan fizettél.`, once ? "A megvásárolt tananyagokat már nem lehet felhasználni. Az előfizetésedet ez nem érinti." : "Az előfizetés megszűnik, több terhelés nem lesz. A fiókod és a gyerekek eredményei megmaradnak.",
  ] } : { subject: once ? "Visszautaltuk a vásárlásod árát" : "Visszautaltuk az előfizetésed árát", button, lines: [
    `A ${moment(w.receivedAt)} időpontban beérkezett elállásod alapján a teljes befizetett összeget visszautaltuk ugyanoda, ahonnan fizettél.`, "A bankodtól függően néhány napba telhet, mire megjelenik a számládon.",
  ] });
}

/** F12: az egyszeri vásárlás visszaigazolása. */
export function buildPurchaseMail(order: { product: PurchaseProduct; amountHuf: number; paidAt: Date }, baseUrl: string): { subject: string; html: string; text: string } {
  const { materials } = PRODUCTS[order.product], last = new Date(withdrawalDeadline(order.paidAt).getTime() - 1);
  return render({ subject: "Megkaptuk a fizetésedet a saját tananyagért", button: { label: "Kérem a tananyagot", url: `${baseUrl}${FRONTEND_FAMILY_PATH}` }, lines: [
    `Köszönjük a vásárlást! ${materials} saját tananyag, ${huf(order.amountHuf)}, egyszeri fizetés. Nem újul meg.`,
    `A Családom oldalon tölthetsz fel hozzá lapokat, eddig: ${day(addMonths(order.paidAt, PURCHASE_MONTHS))}.`,
    `${day(last)} végéig indoklás nélkül elállhatsz a vásárlástól a Családom oldalon, és visszakapod a teljes árát, amíg egyetlen tananyagot sem kértél belőle.`,
    "A számlát külön e-mailben küldjük.",
  ] });
}

/** F8: elkészült vagy nem teljesíthető saját tananyag. */
export function buildOwnMaterialMail(kind: "done" | "rejected", request: { topic: string; reason: string }, baseUrl: string): { subject: string; html: string; text: string } {
  const button = { label: "Családom", url: `${baseUrl}${FRONTEND_FAMILY_PATH}` };
  return render(kind === "done" ? { subject: "Elkészült a saját tananyagotok", button, lines: [
    `Kész a tananyag, amelyet kértél: ${request.topic}.`, "Csak a ti családotok látja. A gyerek a főoldal tetején találja, te pedig a Családom oldalon nyithatod meg.", "Az előfizetés lejárta után is a tiétek marad.",
  ] } : { subject: "Ezt a tananyagot most nem tudjuk elkészíteni", button, lines: [
    `Nem tudjuk elkészíteni, amit kértél: ${request.topic}.`, `Az ok: ${request.reason}`, "A felhasznált lehetőség visszajár, és még legalább 30 napig élhetsz vele.",
  ] });
}

function render({ subject, lines, button }: { subject: string; lines: string[]; button: { label: string; url: string } }): { subject: string; html: string; text: string } {
  const text = ["Szia!", "", ...lines, "", `${button.label}: ${button.url}`].join("\n");
  const html = `<!DOCTYPE html>
<html lang="hu"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"></head>
<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937; background: #f9fafb; padding: 24px;">
  <div style="max-width: 480px; margin: 0 auto; background: #ffffff; border-radius: 12px; padding: 24px;">
    <h1 style="font-size: 22px; margin: 0 0 12px;">${escapeHtml(subject)}</h1>
    ${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("\n    ")}
    <p style="margin: 24px 0;"><a href="${escapeHtml(button.url)}" rel="noreferrer" style="display: inline-block; background: #2563eb; color: #ffffff; padding: 12px 24px; border-radius: 8px; text-decoration: none;">${escapeHtml(button.label)}</a></p>
  </div>
</body></html>`;
  return { subject, html, text };
}
