/**
 * Előfizetés S2b (docs/specs/2026-12-26-elofizetes-s2b-szuloi-oldal.md) — a szülői oldal a böngészőben. A szerver kapcsolói az e2e-ben KI
 * maradnak, ezért a B1 a valódi szerverrel fut, a többi a /api/player/* válaszait helyettesíti (a szerveroldalt a
 * family-accounts-db.integration.ts méri). A B1–B7 a terv elfogadási kritériumaira utal.
 */
import { expect, test, type Page } from "@playwright/test";

type Child = { id: string; name: string; grade: number };
type Reply = { status: number; json: unknown };
const XSS = "<img src=x onerror=window.__xss=1>";
const VERSIONS = { terms: "tervezet", privacy: "tervezet", guardian: "tervezet" };
const FAMILY = "**/api/player/family";

async function mock(page: Page, start: Child[] | null, opts: { signedIn?: boolean; refuse?: Reply } = {}) {
  const state = { signedIn: opts.signedIn ?? true, children: start, writes: [] as Array<[string, string, unknown]>, refuse: opts.refuse ?? null as Reply | null, resultEmails: true };
  await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
  await page.route("**/api/player/status", (r) => r.fulfill({ json: { enabled: true } }));
  await page.route("**/api/player/me", (r) => r.fulfill({ json: state.signedIn ? { id: "p-1", nickname: "Szülő", needsProfile: false } : null }));
  await page.route("**/api/player/auth/start", (r) => r.fulfill({ status: 202, json: { ok: true } }));
  await page.route("**/api/player/auth/verify", (r) => { state.signedIn = true; return r.fulfill({ json: { ok: true, player: { id: "p-1", nickname: null, needsProfile: true } } }); });
  await page.route(FAMILY, (r) => {
    if (!state.signedIn) return r.fulfill({ status: 401, json: { message: "Unauthorized" } });
    if (r.request().method() === "POST") { state.writes.push(["POST", "", r.request().postDataJSON()]); state.children = []; return r.fulfill({ json: { ok: true, family: { children: [] } } }); }
    if (r.request().method() === "PATCH") {
      state.writes.push(["PATCH", "", r.request().postDataJSON()]);
      if (state.refuse) return r.fulfill(state.refuse);
      state.resultEmails = (r.request().postDataJSON() as { resultEmails: boolean }).resultEmails;
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: { family: state.children && { children: state.children, resultEmails: state.resultEmails }, maxChildren: 4, consentVersions: VERSIONS } });
  });
  await page.route(`${FAMILY}/children**`, routeChildren);
  await page.route(`${FAMILY}/children/*`, routeChildren);
  async function routeChildren(r: import("@playwright/test").Route) {
    const method = r.request().method(), body = r.request().postDataJSON() as { name: string; grade: number };
    const id = new URL(r.request().url()).pathname.split("/children/")[1] ?? "";
    state.writes.push([method, id, body]);
    if (state.refuse) return r.fulfill(state.refuse);
    if (method === "POST") state.children!.push({ id: `c-${state.children!.length + 1}`, ...body });
    if (method === "PATCH") state.children = state.children!.map((c) => (c.id === id ? { ...c, ...body } : c));
    if (method === "DELETE") state.children = state.children!.filter((c) => c.id !== id);
    return r.fulfill({ status: method === "POST" ? 201 : 200, json: { ok: true } });
  }
  return state;
}
const kids = (n: number): Child[] => ["Panni", "Bence", "Lilla", "Marci"].slice(0, n).map((name, i) => ({ id: `c-${i + 1}`, name, grade: i + 2 }));
const newForm = (page: Page) => page.getByTestId("form-child-new");

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => { await page.route("**/api/auth/user", (r) => r.fulfill({ json: null })); });

test("B1: kikapcsolva (valódi szerver) a /csalad a „nem található” oldal", async ({ page }) => {
  await page.goto("/csalad");
  await expect(page.getByTestId("page-family")).toHaveCount(0);
  await expect(page.getByText("404")).toBeVisible();
});

test("B1: bekapcsolt belépés mellett, kikapcsolt családi fióknál (404) sincs oldal", async ({ page }) => {
  await mock(page, null);
  await page.route(FAMILY, (r) => r.fulfill({ status: 404, json: { message: "Not found" } }));
  await page.goto("/csalad");
  await expect(page.getByText("404")).toBeVisible();
});

test("B2, B3: vendég → szülői belépés → családi oldal; a család csak mindhárom nyilatkozattal nyílik", async ({ page }) => {
  const state = await mock(page, null, { signedIn: false });
  await page.goto("/csalad");
  await page.getByTestId("link-family-login").click();
  await expect(page.getByText("Szülői belépés")).toBeVisible();
  await expect(page.getByTestId("button-player-google")).toHaveAttribute("href", "/auth/player/google?returnTo=/csalad");
  await page.getByTestId("input-player-email").fill("szulo@example.com");
  await page.getByTestId("button-player-request-code").click();
  await page.getByTestId("input-player-code").fill("12345678");
  await page.getByTestId("button-player-verify").click();
  await expect(page).toHaveURL(/\/csalad$/);
  const open = page.getByTestId("button-open-family");
  await expect(page.getByTestId("family-draft-note")).toBeVisible();
  for (const kind of ["terms", "privacy", "guardian"]) { await expect(open).toBeDisabled(); await page.getByTestId(`consent-${kind}`).click(); }
  await open.click();
  await expect(newForm(page)).toBeVisible();
  expect(state.writes).toEqual([["POST", "", { terms: true, privacy: true, guardian: true }]]);
});

test("B4, B5: felvétel, módosítás, törlés megerősítéssel; 4 gyereknél nincs felvételi űrlap", async ({ page }) => {
  const state = await mock(page, kids(3));
  await page.goto("/csalad");
  await expect(page.getByTestId("family-count")).toHaveText("3 / 4");
  await newForm(page).getByLabel("Becenév").fill("  Marci ");
  await newForm(page).getByLabel("Évfolyam").selectOption("7");
  await newForm(page).getByRole("button", { name: "Gyerek felvétele" }).click();
  await expect(page.getByTestId("family-notice")).toHaveText("Marci profilja elkészült.");
  await expect(page.getByTestId("family-child")).toHaveCount(4);
  await expect(newForm(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Bence módosítása" }).click();
  await page.getByTestId("form-child-edit").getByLabel("Évfolyam").selectOption("12");
  await page.getByTestId("form-child-edit").getByRole("button", { name: "Mentés" }).click();
  await expect(page.getByTestId("family-child").nth(1)).toContainText("12. osztály");

  await page.getByRole("button", { name: "Panni törlése" }).click();
  const title = page.getByRole("heading", { name: "Törlöd Panni profilját?" });
  await expect(title).toBeVisible();
  // A párbeszéd alapszíne fehér volt fehér alapon (képernyőképen derült ki): a cím a lap szövegszínét kapja.
  expect(await title.evaluate((e) => getComputedStyle(e).color)).toBe(await page.getByRole("heading", { name: "Családom", includeHidden: true }).evaluate((e) => getComputedStyle(e).color));
  await page.getByRole("button", { name: "Mégse" }).click();
  await expect(page.getByTestId("family-child")).toHaveCount(4);
  await page.getByRole("button", { name: "Panni törlése" }).click();
  await page.getByTestId("button-child-remove-confirm").click();
  await expect(page.getByTestId("family-child")).toHaveCount(3);
  await expect(newForm(page)).toBeVisible();
  expect(state.writes).toEqual([["POST", "", { name: "Marci", grade: 7 }], ["PATCH", "c-2", { name: "Bence", grade: 12 }], ["DELETE", "c-1", { confirm: true }]]);
});

test("B4: a szerver elutasítása érthető üzenet, a beírt adat megmarad", async ({ page }) => {
  const state = await mock(page, kids(1), { refuse: { status: 409, json: { ok: false, code: "NAME_TAKEN" } } });
  await page.goto("/csalad");
  await newForm(page).getByLabel("Becenév").fill("Panni");
  await newForm(page).getByLabel("Évfolyam").selectOption("3");
  await newForm(page).getByRole("button", { name: "Gyerek felvétele" }).click();
  await expect(page.getByTestId("family-error")).toHaveText("Ilyen becenevű gyerek már van a családban. Válassz másikat!");
  await expect(newForm(page).getByLabel("Becenév")).toHaveValue("Panni");
  state.refuse = { status: 400, json: { ok: false, code: "BAD_NAME", messages: ["Legalább 3 karakter legyen."] } };
  await newForm(page).getByRole("button", { name: "Gyerek felvétele" }).click();
  await expect(page.getByTestId("family-error")).toHaveText("Legalább 3 karakter legyen.");
});

test("B6, B7: 360 px-en nincs vízszintes görgetés, a célok ≥ 44 px, a becenév szövegként jelenik meg", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await mock(page, [{ id: "c-1", name: XSS, grade: 1 }, { id: "c-2", name: "Wwwwwwwwwwwwwwww", grade: 12 }]);
  await page.goto("/csalad");
  await expect(page.getByText(XSS)).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  const layout = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    small: [...document.querySelectorAll("[data-testid=page-family] :is(a, button, input, select)")].map((e) => [e.textContent, e.getBoundingClientRect().height] as const).filter(([, h]) => h < 44),
  }));
  expect(layout).toEqual({ overflow: 0, small: [] });
});

test("/fiok: a családi kártya csak bekapcsolva látszik, és a szülői oldalra visz", async ({ page }) => {
  await mock(page, kids(2));
  await page.route("**/api/player/account", (r) => r.fulfill({ json: { id: "p-1", nickname: "Szülő", avatar: null, needsProfile: false, maskedEmail: "s***@e***.com", googleLinked: false, learnerLinked: false, createdAt: "2026-12-26T10:00:00.000Z" } }));
  await page.goto("/fiok");
  await expect(page.getByTestId("player-family")).toContainText("2 gyerekprofil");
  await page.getByTestId("button-delete-account").click();
  await expect(page.getByRole("alertdialog")).toContainText("a gyerekprofilok és az eredményeik is törlődnek");
  await page.getByRole("button", { name: "Mégse" }).click();
  await page.route(FAMILY, (r) => r.fulfill({ status: 404, json: { message: "Not found" } }));
  await page.reload();
  await expect(page.getByTestId("player-account-actions")).toBeVisible();
  await expect(page.getByTestId("player-family")).toHaveCount(0);
});

test("S2d D6: a szülő ki- és bekapcsolja az eredményleveleket; hibánál a kapcsoló nem változik", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const state = await mock(page, kids(1));
  await page.goto("/csalad");
  const toggle = page.getByRole("switch", { name: "Levél a gyerekek eredményeiről" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByTestId("family-notice")).toHaveText("Az eredményleveleket kikapcsoltuk.");
  expect(state.writes).toEqual([["PATCH", "", { resultEmails: false }]]);
  state.refuse = { status: 500, json: { ok: false, code: "SERVER_ERROR" } };
  await toggle.click();
  await expect(page.getByTestId("family-error")).toBeVisible();
  await expect(toggle).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("S2d: gyerekprofil nélkül nincs levélkapcsoló", async ({ page }) => {
  await mock(page, []);
  await page.goto("/csalad");
  await expect(page.getByTestId("form-child-new")).toBeVisible();
  await expect(page.getByTestId("switch-result-emails")).toHaveCount(0);
});
