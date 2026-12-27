/**
 * Előfizetés F4 (docs/specs/2026-12-26-elofizetes-f4-f5-szuloi-fizetes.md) S1–S6 és F7 E9: a szülői fizetési oldal a böngészőben. A kapcsolók az e2e-ben KI
 * vannak, a /api/player/* válaszai helyettesítettek; a szerveroldalt a billing-stripe-db.integration.ts méri.
 */
import { expect, test, type Page } from "@playwright/test";

const ORDER = "5b0f3c1e-0000-4000-8000-000000000001";
type Sub = { product: string; state: string; periodEnd: string; graceUntil: string | null; cancelAtPeriodEnd: boolean };
const active: Sub = { product: "alap_ho", state: "active", periodEnd: "2027-01-26T10:00:00Z", graceUntil: null, cancelAtPeriodEnd: false };

async function open(page: Page, opts: { enabled?: boolean; subscription?: Sub | null; path?: string; order?: () => { status: string; access: boolean }; checkout?: () => { status: number; json: unknown }; withdrawUntil?: string; withdraw?: () => { status: number; json: unknown } } = {}) {
  const state = { subscription: opts.subscription ?? null, bodies: [] as Record<string, unknown>[], cancels: [] as unknown[], withdrawal: null as Record<string, unknown> | null, withdraws: [] as unknown[] };
  await page.route("**/api/auth/user", (r) => r.fulfill({ json: null }));
  await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
  await page.route("**/api/player/status", (r) => r.fulfill({ json: { enabled: true } }));
  await page.route("**/api/player/me", (r) => r.fulfill({ json: { id: "p-1", nickname: "Szülő", needsProfile: false } }));
  await page.route("**/api/player/family", (r) => r.fulfill({ json: { family: { children: [{ id: "c-1", name: "Panni", grade: 4 }], resultEmails: true }, maxChildren: 4, consentVersions: { terms: "t", privacy: "t", guardian: "t" } } }));
  await page.route("**/api/player/billing", (r) => r.fulfill({ json: { enabled: opts.enabled ?? true, termsVersion: "tervezet", subscription: state.subscription, withdrawUntil: state.withdrawal ? null : opts.withdrawUntil ?? null, withdrawal: state.withdrawal, address: null, payments: state.subscription ? [{ amountHuf: 2990, paidAt: "2026-12-26T10:00:00Z", invoiceNumber: "WS-1", stornoNumber: null }] : [] } }));
  await page.route("**/api/player/billing/orders/*", (r) => { const o = opts.order!(); if (o.access) state.subscription = active; return r.fulfill({ json: o }); });
  await page.route("**/api/player/billing/checkout", (r) => { state.bodies.push(r.request().postDataJSON() as Record<string, unknown>); return r.fulfill(opts.checkout?.() ?? { status: 200, json: { ok: true, url: "https://checkout.stripe.com/c/x", orderId: ORDER } }); });
  await page.route("**/api/player/billing/cancel", (r) => { const { cancel } = r.request().postDataJSON() as { cancel: boolean }; state.cancels.push(cancel); state.subscription = { ...state.subscription!, cancelAtPeriodEnd: cancel }; return r.fulfill({ json: { ok: true } }); });
  await page.route("**/api/player/billing/withdraw", (r) => {
    state.withdraws.push(r.request().postDataJSON());
    const reply = opts.withdraw?.() ?? { status: 200, json: { ok: true } };
    if (reply.status === 200) state.withdrawal = { receivedAt: "2026-12-27T09:05:07Z", refundBy: "2027-01-10T09:05:07Z", refundedAt: null, stopped: false };
    return r.fulfill(reply);
  });
  await page.route("https://checkout.stripe.com/**", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: "<h1>Fizetőoldal</h1>" }));
  await page.goto(opts.path ?? "/csalad");
  await expect(page.getByTestId("family-child")).toBeVisible();
  return state;
}
async function fill(page: Page) {
  for (const [key, value] of [["name", "Minta Szülő"], ["postalCode", "1011"], ["city", "Budapest"], ["address", "Minta utca 1."]]) await page.getByTestId(`billing-${key}`).fill(value!);
  for (const key of ["terms", "immediateStart", "withdrawalNotice"]) await page.getByTestId(`billing-consent-${key}`).click();
}
test.use({ serviceWorkers: "block" });

test("S1: kikapcsolt fizetésnél az oldal a mai; élő előfizetés kikapcsolva is kezelhető", async ({ page }) => {
  await open(page, { enabled: false });
  await expect(page.getByTestId("switch-result-emails")).toBeVisible();
  await expect(page.getByTestId("family-billing")).toHaveCount(0);
  await page.unrouteAll();
  await open(page, { enabled: false, subscription: active });
  await expect(page.getByTestId("button-cancel")).toBeVisible();
  await expect(page.getByTestId("form-billing")).toHaveCount(0);
});

test("S2, S3: megrendelés — nyilatkozatok nélkül nem indul; ár nincs a kérésben; ismétlésnél azonos, módosításnál új kulcs", async ({ page }) => {
  let down = true;
  const state = await open(page, { checkout: () => (down ? { status: 502, json: { ok: false, code: "PROVIDER_UNAVAILABLE" } } : { status: 200, json: { ok: true, url: "https://checkout.stripe.com/c/x", orderId: ORDER } }) });
  const button = page.getByTestId("button-order");
  await expect(button).toHaveText("Fizetési kötelezettséggel járó megrendelés");
  for (const key of ["terms", "immediateStart", "withdrawalNotice"]) await expect(page.getByTestId(`billing-consent-${key}`)).not.toBeChecked();
  await expect(button).toBeDisabled();
  await fill(page);
  await page.getByTestId("billing-consent-withdrawalNotice").click();
  await expect(button).toBeDisabled();
  await page.getByTestId("billing-consent-withdrawalNotice").click();
  await expect(page.getByTestId("billing-summary")).toContainText(/Alap csomag, 2\s?990 Ft havonta.*teljes, fizetendő ár.*Automatikusan megújul.*lemondhatod/);
  await button.click();
  await expect(page.getByTestId("billing-error")).toContainText("Nem terheltünk semmit");
  await button.click();
  await expect.poll(() => state.bodies.length).toBe(2);
  await expect(button).toBeEnabled();
  await page.getByTestId("product-alap_ev").check();
  await expect(page.getByTestId("billing-summary")).toContainText(/24\s?900 Ft évente/);
  down = false;
  await button.click();
  await expect(page.getByText("Fizetőoldal")).toBeVisible();
  const keys = state.bodies.map((b) => b.idempotencyKey);
  expect(keys[0]).toBe(keys[1]);
  expect(keys[2]).not.toBe(keys[1]);
  expect(Object.keys(state.bodies[2]!).sort()).toEqual(["address", "idempotencyKey", "immediateStart", "product", "terms", "withdrawalNotice"]);
  expect(state.bodies[2]!.product).toBe("alap_ev");
});

test("S2: idegen címre nem irányít át", async ({ page }) => {
  await open(page, { checkout: () => ({ status: 200, json: { ok: true, url: "https://checkout.stripe.com.gonosz.example/x", orderId: ORDER } }) });
  await fill(page);
  await page.getByTestId("button-order").click();
  await expect(page.getByTestId("billing-error")).toBeVisible();
  await expect(page).toHaveURL(/\/csalad$/);
});

test("S4: visszatérés után feldolgozás alatt, majd az élő előfizetés; a címsor kitisztul", async ({ page }) => {
  let paid = false;
  await open(page, { path: `/csalad?fizetes=${ORDER}`, order: () => ({ status: paid ? "paid" : "pending", access: paid }) });
  await expect(page.getByTestId("billing-waiting")).toBeVisible();
  await expect(page.getByTestId("form-billing")).toHaveCount(0);
  await expect(page).toHaveURL(/\/csalad$/);
  paid = true;
  await expect(page.getByTestId("billing-thanks")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("billing-period")).toContainText("2027. január 26.");
});

test("S4: megszakított fizetés — nincs terhelés, az űrlap újra ott van", async ({ page }) => {
  await open(page, { path: "/csalad?fizetes=megszakitva" });
  await expect(page.getByTestId("billing-aborted")).toContainText("Nem terheltünk semmit");
  await expect(page.getByTestId("form-billing")).toBeVisible();
});

test("S5: lemondás két kattintással, visszavonással", async ({ page }) => {
  const state = await open(page, { subscription: active });
  await page.getByTestId("button-cancel").click();
  await page.getByTestId("button-cancel-confirm").click();
  await expect(page.getByTestId("billing-period")).toContainText(/Lemondtad.*2027\. január 26\./);
  await page.getByTestId("button-resume").click();
  await expect(page.getByTestId("billing-period")).toContainText("A következő terhelés napja");
  expect(state.cancels).toEqual([true, false]);
});

test("F6 B7, V1: a fizetésnél a számla száma látszik; vitatott fizetésnél a zárás oka", async ({ page }) => {
  await open(page, { subscription: active });
  await page.getByTestId("billing-payments").click();
  await expect(page.getByTestId("family-billing")).toContainText("Számla: WS-1");
  await page.unrouteAll();
  await open(page, { subscription: { ...active, state: "suspended" } });
  await expect(page.getByTestId("billing-inactive")).toContainText("A bankodnál vitatott fizetés miatt");
  await expect(page.getByTestId("button-cancel")).toHaveCount(0);
});

test("Sikertelen terhelésnél határidő és kártyacsere látszik", async ({ page }) => {
  await open(page, { subscription: { ...active, state: "past_due", graceUntil: "2027-02-09T10:00:00Z" } });
  await expect(page.getByTestId("billing-past-due")).toContainText("2027. február 9.");
  await expect(page.getByTestId("button-card")).toBeVisible();
});

for (const width of [360, 1280]) {
  test(`F7 E9: ${width} képpontnál külön elállás gomb, két lépés, beérkezés ideje és visszatérítési határidő`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    let late = true;
    const state = await open(page, { subscription: active, withdrawUntil: "2027-01-11T23:00:00Z", withdraw: () => (late ? { status: 409, json: { ok: false, code: "WITHDRAWAL_EXPIRED" } } : { status: 200, json: { ok: true } }) });
    await expect(page.getByTestId("button-cancel")).toBeVisible();
    await expect(page.getByTestId("billing-withdraw-until")).toContainText("2027. január 11. végéig indoklás nélkül elállhatsz");
    await expect(page.getByTestId("button-withdraw")).toHaveText("Elállás a szerződéstől");
    await page.getByTestId("button-withdraw").click();
    const confirm = page.getByTestId("button-withdraw-confirm");
    await expect(confirm).toHaveText("Elállás megerősítése");
    await expect(confirm).toBeDisabled();
    await page.getByTestId("input-withdraw-name").fill("Minta Szülő");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await confirm.click();
    await expect(page.getByTestId("billing-error")).toContainText("határideje lejárt");
    late = false;
    await confirm.click();
    await expect(page.getByTestId("billing-withdrawal")).toContainText(/Megkaptuk az elállásodat.*2026\. december 27\. 10:05.*2027\. január 10\. napjáig/s);
    await expect(page.getByTestId("button-cancel")).toHaveCount(0);
    await expect(page.getByTestId("form-billing")).toHaveCount(0);
    expect(state.withdraws).toEqual([{ name: "Minta Szülő", confirm: true }, { name: "Minta Szülő", confirm: true }]);
    // A leállítás után újra előfizethet; az oldal magától frissül.
    state.subscription = null;
    Object.assign(state.withdrawal!, { stopped: true, refundedAt: "2026-12-28T10:00:00Z" });
    await expect(page.getByTestId("form-billing")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("billing-withdrawal")).toContainText("Visszautaltuk a pénzed");
  });
}

test("F7 E8: kikapcsolt vásárlásnál is látszik az elállás állapota; határidőn túl nincs elállás gomb", async ({ page }) => {
  const state = await open(page, { enabled: false, subscription: active, withdrawUntil: "2027-01-11T23:00:00Z" });
  await page.getByTestId("button-withdraw").click();
  await page.getByTestId("input-withdraw-name").fill("Minta Szülő");
  await page.getByTestId("button-withdraw-confirm").click();
  await expect(page.getByTestId("billing-withdrawal")).toBeVisible();
  state.subscription = null;
  Object.assign(state.withdrawal!, { stopped: true });
  await page.reload();
  await expect(page.getByTestId("billing-withdrawal")).toBeVisible();
  await expect(page.getByTestId("form-billing")).toHaveCount(0);
  await page.unrouteAll();
  await open(page, { subscription: active });
  await expect(page.getByTestId("button-cancel")).toBeVisible();
  await expect(page.getByTestId("button-withdraw")).toHaveCount(0);
});

for (const [width, height] of [[360, 740], [1440, 900]] as const) {
  test(`S6: ${width} képpontnál nincs vízszintes görgetés, a vezérlők elég nagyok, billentyűzettel is kitölthető`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const small = await page.getByTestId("family-billing").evaluate((root) => [...root.querySelectorAll("button:not([role=checkbox]), input:not([type=radio]):not([type=checkbox]), label:has([role=checkbox]), label:has([type=radio])")]
      .map((el) => [el.textContent, el.getBoundingClientRect().height] as const).filter(([, h]) => h < 44));
    expect(small).toEqual([]);
    await page.getByTestId("product-alap_ho").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("product-alap_ev")).toBeChecked();
    for (const text of ["Minta Szülő", "1011", "Budapest", "Minta utca 1."]) { await page.keyboard.press("Tab"); await page.keyboard.type(text); }
    // F9: a nyilatkozat után a benne hivatkozott jogi szöveg következik a sorrendben (új lapon nyílik).
    for (const [consent, links] of [["terms", ["/aszf", "/adatvedelem"]], ["immediateStart", []], ["withdrawalNotice", ["/elallas"]]] as const) {
      await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      await expect(page.getByTestId(`billing-consent-${consent}`)).toBeChecked();
      for (const href of links) { await page.keyboard.press("Tab"); await expect(page.locator(`[data-testid="family-billing"] a[href="${href}"]`)).toBeFocused(); }
    }
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("button-order")).toBeFocused();

  });
}
