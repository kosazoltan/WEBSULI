/**
 * Előfizetés F8 (docs/specs/2026-12-27-elofizetes-f8-sajat-tananyag.md) V1, V2, R2 és F12 V8: csomagválasztás, vásárlás és elállás, a kérés végigvitele, a gyerek saját leckéi és
 * az admin várólistája a böngészőben. A kapcsolók az e2e-ben KI vannak, a válaszok helyettesítettek; a szerveroldalt az own-materials*-db tesztek mérik.
 */
import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const VIP = { product: "vip_ho", state: "active", periodEnd: "2027-01-26T10:00:00Z", graceUntil: null, cancelAtPeriodEnd: false };
// 1×1-es PNG: a kliens ezt is JPEG-gé alakítja.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

async function family(page: Page, opts: { subscription?: typeof VIP | null; credits?: number; requests?: Record<string, unknown>[]; purchases?: Record<string, unknown>[]; path?: string; submit?: () => { status: number; json: unknown } } = {}) {
  const state = { credits: opts.credits ?? 1, requests: opts.requests ?? [], drafts: [] as unknown[], uploads: [] as (string | undefined)[], submits: 0, withdrawn: [] as string[], checkout: null as Record<string, unknown> | null, purchases: opts.purchases ?? [], purchaseWithdraws: [] as unknown[] };
  await page.route("**/api/auth/user", (r) => r.fulfill({ json: null }));
  await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
  await page.route("**/api/player/status", (r) => r.fulfill({ json: { enabled: true } }));
  await page.route("**/api/player/me", (r) => r.fulfill({ json: { id: "p-1", nickname: "Szülő", needsProfile: false } }));
  await page.route("**/api/player/family", (r) => r.fulfill({ json: { family: { children: [{ id: "c-1", name: "Panni", grade: 4 }], resultEmails: true }, maxChildren: 4, consentVersions: { terms: "t", privacy: "t", guardian: "t" } } }));
  await page.route("**/api/player/billing", (r) => r.fulfill({ json: { enabled: true, termsVersion: "tervezet", subscription: opts.subscription === undefined ? VIP : opts.subscription, withdrawUntil: null, withdrawal: null, purchases: state.purchases, address: null, payments: [] } }));
  await page.route("**/api/player/billing/orders/*", (r) => r.fulfill({ json: { status: "paid", product: "sajat_3", access: true } }));
  await page.route("**/api/player/billing/withdraw-purchase", (r) => {
    state.purchaseWithdraws.push(r.request().postDataJSON());
    state.credits = 0;
    state.purchases = state.purchases.map((p) => ({ ...p, withdrawUntil: null, withdrawal: { receivedAt: "2026-12-27T10:00:00Z", refundBy: "2027-01-10T10:00:00Z", refundedAt: null } }));
    return r.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/player/billing/checkout", (r) => { state.checkout = r.request().postDataJSON() as Record<string, unknown>; return r.fulfill({ status: 502, json: { ok: false, code: "PROVIDER_UNAVAILABLE" } }); });
  await page.route("**/api/player/own-materials", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { credits: Array.from({ length: state.credits }, () => ({ expiresAt: "2027-02-26T10:00:00Z" })), requests: state.requests } });
    state.drafts.push(r.request().postDataJSON());
    return r.fulfill({ status: 201, json: { ok: true, id: "r-1" } });
  });
  await page.route("**/api/player/own-materials/r-1/files", (r) => { state.uploads.push(r.request().headers()["content-type"]); return r.fulfill({ status: 201, json: { ok: true } }); });
  await page.route("**/api/player/own-materials/r-1/submit", (r) => {
    state.submits++;
    const reply = opts.submit?.() ?? { status: 200, json: { ok: true } };
    if (reply.status === 200) { state.credits--; state.requests = [{ id: "r-1", grade: 4, subject: "Matematika", topic: "Törtek összeadása", note: "", status: "waiting", submittedAt: "2026-12-27T09:00:00Z", closedAt: null, materialId: null, rejectReason: null }]; }
    return r.fulfill(reply);
  });
  await page.route("**/api/player/own-materials/r-1", (r) => { state.withdrawn.push(r.request().method()); state.credits++; state.requests = []; return r.fulfill({ json: { ok: true } }); });
  await page.goto(opts.path ?? "/csalad");
  await expect(page.getByTestId("family-child")).toBeVisible();
  return state;
}

for (const width of [360, 1280]) {
  test(`V2: ${width} képpontnál a szülő végigviszi a kérést, hibánál semmi nem vész el, utána visszavonhatja`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    let down = true;
    const state = await family(page, { submit: () => (down ? { status: 500, json: { ok: false, code: "SERVER_ERROR" } } : { status: 200, json: { ok: true } }) });
    await expect(page.getByTestId("own-credits")).toContainText("1 tananyagot kérhetsz. Felhasználható eddig: 2027. február 26.");
    await expect(page.getByTestId("own-grade")).toHaveValue("4");
    const submit = page.getByTestId("own-submit");
    await expect(submit).toBeDisabled();
    await page.getByTestId("own-subject").selectOption("Matematika");
    await page.getByTestId("own-topic").fill("Törtek összeadása");
    await expect(submit).toBeDisabled();
    await page.getByTestId("own-files").setInputFiles(Array.from({ length: 6 }, (_, i) => ({ name: `lap${i + 1}.png`, mimeType: "image/png", buffer: PNG })));
    await expect(page.getByTestId("own-error")).toContainText("legfeljebb 5 lapot");
    for (let i = 5; i > 2; i--) await page.getByRole("button", { name: `${i}. lap eltávolítása` }).click();
    expect(await fits(page)).toBe(true);
    await submit.click();
    await expect(page.getByTestId("own-error")).toContainText("Valami elromlott");
    await expect(page.getByTestId("own-topic")).toHaveValue("Törtek összeadása");
    down = false;
    await submit.click();
    await expect(page.getByTestId("own-notice")).toContainText("Megkaptuk a kérésedet");
    expect(state.drafts).toEqual(Array.from({ length: 2 }, () => ({ grade: 4, subject: "Matematika", topic: "Törtek összeadása", note: "" })));
    expect(state.uploads).toEqual(["image/jpeg", "image/jpeg", "image/jpeg", "image/jpeg"]);
    await expect(page.getByTestId("own-no-credit")).toContainText("Ezt a havi kérésedet már felhasználtad");
    await expect(page.getByTestId("own-status")).toHaveText("Megkaptuk, sorra kerül");
    await page.getByTestId("own-withdraw").click();
    await expect(page.getByTestId("form-own-material")).toBeVisible();
    expect(state.withdrawn).toEqual(["DELETE"]);
  });

  test(`V1: ${width} képpontnál a két csomag tartalma és ára egyértelmű, a kiválasztott megy a megrendelésbe`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const state = await family(page, { subscription: null, credits: 0 });
    await expect(page.getByTestId("own-materials")).toHaveCount(0);
    await expect(page.getByTestId("billing-summary")).toContainText(/Alap csomag, 2\s?990 Ft havonta/);
    await page.getByTestId("tier-vip").check();
    await expect(page.getByTestId("billing-summary")).toContainText(/VIP csomag, 7\s?990 Ft havonta/);
    await page.getByTestId("product-vip_ev").check();
    await expect(page.getByTestId("form-billing")).toContainText(/69\s?900 Ft.*havi 5\s?825 Ft/s);
    await page.getByTestId("tier-alap").check();
    await expect(page.getByTestId("billing-summary")).toContainText(/Alap csomag, 24\s?900 Ft évente/);
    await page.getByTestId("tier-vip").check();
    expect(await fits(page)).toBe(true);
    for (const [key, value] of [["name", "Minta Szülő"], ["postalCode", "1011"], ["city", "Budapest"], ["address", "Minta utca 1."]]) await page.getByTestId(`billing-${key}`).fill(value!);
    for (const key of ["terms", "immediateStart", "withdrawalNotice"]) await page.getByTestId(`billing-consent-${key}`).click();
    await page.getByTestId("button-order").click();
    await expect(page.getByTestId("billing-error")).toBeVisible();
    expect(state.checkout?.product).toBe("vip_ev");
  });

  test(`R2: ${width} képpontnál az admin indít, megnéz, átad; elutasításhoz indok kell`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const base = { grade: 4, subject: "Matematika", note: "A közös nevezőt nem érti.", submittedAt: "2026-12-27T09:00:00Z", closedAt: null as string | null, rejectReason: null as string | null, phase: null as string | null, error: null, failed: false, withdrawn: false };
    const first = { ...base, id: "r1", topic: "Törtek összeadása", status: "waiting", files: [{ id: "f1", mime: "image/jpeg" }, { id: "f2", mime: "application/pdf" }], materialId: null as string | null, ready: false };
    const second = { ...base, id: "r2", topic: "Igék", status: "waiting", files: [{ id: "f3", mime: "image/jpeg" }], materialId: null, ready: false };
    const posts: string[] = [];
    await page.route("**/api/**", (r) => r.fulfill({ json: [] }));
    await page.route("**/api/auth/user", (r) => r.fulfill({ json: { id: "fixture", isAdmin: true, firstName: "Teszt" } }));
    await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
    await page.route("**/api/admin/parent-dashboard*", (r) => r.fulfill({ json: { days: 7, cutoff: "2026-12-27T09:00:00Z", students: [], totalStudents: 0, totalXp: 0, totalGames: 0, gamesCatalog: [] } }));
    await page.route("**/api/admin/billing-documents", (r) => r.fulfill({ json: { ready: true, documents: [] } }));
    await page.route("**/api/admin/own-materials", (r) => r.fulfill({ json: [first, second] }));
    await page.route("**/api/admin/own-materials/*/*", (r) => {
      const [id, action] = new URL(r.request().url()).pathname.split("/").slice(-2) as [string, string];
      posts.push(`${id}/${action} ${r.request().postData() ?? ""}`);
      if (action === "start") Object.assign(first, { status: "working", materialId: "m1", ready: true });
      if (action === "deliver") Object.assign(first, { status: "done", closedAt: "2026-12-28T09:00:00Z" });
      if (action === "reject") Object.assign(second, { status: "rejected", closedAt: "2026-12-28T09:00:00Z", rejectReason: "Nem olvasható a lap." });
      return r.fulfill({ json: [first, second] });
    });
    await page.goto("/admin?tab=parent-dashboard");
    const row = page.getByTestId("own-admin-r1"), other = page.getByTestId("own-admin-r2"), confirm = page.getByTestId("own-admin-confirm");
    await expect(row).toContainText(/Törtek összeadása.*Matematika, 4\. osztály.*A közös nevezőt nem érti\..*Indításra vár/s);
    await expect(row.getByRole("link", { name: "2. lap (PDF)" })).toHaveAttribute("href", "/api/admin/own-materials/r1/files/f2");
    await expect(row.getByTestId("own-admin-deliver")).toHaveCount(0);
    await row.getByTestId("own-admin-start").click();
    expect(posts).toEqual([]);
    expect(await fits(page)).toBe(true);
    await confirm.click();
    await expect(row.getByTestId("own-admin-state")).toContainText("Elkészült. Nézd át");
    await expect(row.getByTestId("own-admin-preview")).toHaveAttribute("href", "/preview/m1");
    await row.getByTestId("own-admin-deliver").click();
    await confirm.click();
    await expect(row.getByTestId("own-admin-state")).toContainText("Átadva: 2026. december 28.");
    await other.getByTestId("own-admin-reject").click();
    await expect(confirm).toBeDisabled();
    await page.getByTestId("own-reject-reason").fill("Nem olvasható a lap.");
    await confirm.click();
    await expect(other.getByTestId("own-admin-state")).toContainText("Nem olvasható a lap.");
    expect(posts.map((p) => p.split(" ")[0])).toEqual(["r1/start", "r1/deliver", "r2/reject"]);
  });
}

test("V2: az elkészült megnyitható, az elutasított oka látszik; lejárt csomagnál a régi megmarad", async ({ page }) => {
  const request = { grade: 4, subject: "Matematika", note: "", submittedAt: "2026-12-27T09:00:00Z", closedAt: "2026-12-28T09:00:00Z" };
  await family(page, { subscription: null, credits: 0, requests: [
    { ...request, id: "a", topic: "Törtek", status: "done", materialId: "m1", rejectReason: null }, { ...request, id: "b", topic: "Igék", status: "rejected", materialId: null, rejectReason: "Nem olvasható a lap." },
  ] });
  await expect(page.getByTestId("own-open")).toHaveAttribute("href", "/preview/m1");
  await expect(page.getByTestId("own-materials")).toContainText("Nem olvasható a lap. A kérésed visszajárt");
  await expect(page.getByTestId("own-no-credit")).toContainText("Az eddig elkészültek a tiétek maradnak");
});

test("V2: a gyerek a főoldal tetején találja a saját leckéjét; párosítás nélkül nincs sáv és kérés sem", async ({ page }) => {
  let asked = 0;
  await page.route("**/api/learner/own-materials", (r) => { asked++; return r.fulfill({ json: { lessons: r.request().headers()["x-learner-token"] ? [{ id: "m1", title: "Törtek összeadása", subject: "Matematika", grade: 4 }] : [] } }); });
  await page.route("**/api/learner/me", (r) => r.fulfill({ json: { firstName: "Panni", grade: 4 } }));
  await page.goto("/");
  await expect(page.getByTestId("child-own-materials")).toHaveCount(0);
  expect(asked).toBe(0);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/?t=00000000-0000-4000-8000-000000000000.1.AAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.getByTestId("child-own-m1")).toContainText(/Törtek összeadása.*Matematika, 4\. osztály/s);
  await expect(page.getByTestId("child-own-m1")).toHaveAttribute("href", "/preview/m1");
  expect(await fits(page)).toBe(true);
});

const BOUGHT = { id: "o-1", product: "sajat_3", paidAt: "2026-12-27T09:00:00Z", withdrawUntil: "2027-01-11T23:00:00Z", used: false, withdrawal: null };
for (const width of [360, 1280]) {
  test(`F12 V8: ${width} képpontnál a VIP szülő további tananyagot vásárol; ár, egyszeri jelleg és nyilatkozatok nélkül nem indul`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const state = await family(page, { credits: 0 });
    await page.getByTestId("own-buy").click();
    const form = page.getByTestId("form-own-purchase"), button = form.getByTestId("button-order");
    await expect(form.getByTestId("billing-summary")).toContainText(/1 saját tananyag, 4\s?990 Ft\..*Egyszer fizeted ki/);
    await form.getByTestId("product-sajat_3").check();
    await expect(form.getByTestId("billing-summary")).toContainText(/3 saját tananyag, 12\s?990 Ft\./);
    await expect(form).toContainText(/darabja 4\s?330 Ft/);
    for (const [key, value] of [["name", "Minta Szülő"], ["postalCode", "1011"], ["city", "Budapest"], ["address", "Minta utca 1."]]) await form.getByTestId(`billing-${key}`).fill(value!);
    for (const key of ["terms", "immediateStart"]) await form.getByTestId(`billing-consent-${key}`).click();
    await expect(button).toBeDisabled();
    await form.getByTestId("billing-consent-withdrawalNotice").click();
    expect(await fits(page)).toBe(true);
    await button.click();
    await expect(form.getByTestId("billing-error")).toContainText("Nem terheltünk semmit");
    expect(state.checkout).toMatchObject({ product: "sajat_3", terms: true, immediateStart: true, withdrawalNotice: true });
    expect(JSON.stringify(state.checkout)).not.toContain("990");
  });

  test(`F12 V8: ${width} képpontnál fizetés után köszönő üzenet; az elállás két lépés, és a keret eltűnik`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const state = await family(page, { credits: 3, purchases: [BOUGHT], path: "/csalad?fizetes=o-1" });
    await expect(page.getByTestId("billing-thanks")).toContainText("megkaptuk a fizetést");
    await expect(page.getByTestId("own-credits")).toContainText("3 tananyagot kérhetsz.");
    await expect(page.getByTestId("own-purchase-state")).toContainText("2027. január 11. végéig indoklás nélkül elállhatsz");
    await page.getByTestId("own-purchase-withdraw").click();
    await expect(page.getByRole("alertdialog")).toContainText("Az előfizetésed marad");
    const confirm = page.getByTestId("own-purchase-confirm");
    await expect(confirm).toBeDisabled();
    await page.getByTestId("input-purchase-name").fill("Minta Szülő");
    expect(await fits(page)).toBe(true);
    await confirm.click();
    await expect(page.getByTestId("own-purchase-state")).toContainText("Megkaptuk az elállásodat. A teljes árat legkésőbb 2027. január 10.");
    await expect(page.getByTestId("form-own-material")).toHaveCount(0);
    expect(state.purchaseWithdraws).toEqual([{ orderId: "o-1", name: "Minta Szülő", confirm: true }]);
  });
}

test("F12 V8: Alap csomagnál nincs vásárlás; felhasznált vásárlásnál nincs elállás gomb, csak az oka", async ({ page }) => {
  await family(page, { subscription: { ...VIP, product: "alap_ho" }, credits: 1, purchases: [{ ...BOUGHT, used: true }] });
  await expect(page.getByTestId("own-purchase-state")).toContainText("Már kértél belőle tananyagot");
  await expect(page.getByTestId("own-purchase-withdraw")).toHaveCount(0);
  await expect(page.getByTestId("own-buy")).toHaveCount(0);
});
