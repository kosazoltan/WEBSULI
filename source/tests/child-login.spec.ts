/**
 * Előfizetés S2c (docs/specs/2026-12-26-elofizetes-s2c-gyerek-belepes.md) — a gyerek belépése és a szülő kód-ablaka a böngészőben. A szerver
 * kapcsolói az e2e-ben KI maradnak, a válaszok helyettesítettek (a szerveroldalt a family-accounts-db.integration.ts méri).
 */
import { expect, test, type Page } from "@playwright/test";

const token = (id: string) => `${id}.1.${"a".repeat(22)}`;
const KEY = "websuli.learnerToken";
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);

async function mock(page: Page, reply: { status: number; json: unknown } = { status: 200, json: { ok: true, token: token("gyerek-0001"), name: "Villám Róka", grade: 4 } }) {
  const calls: Array<{ url: string; body: unknown }> = [];
  await page.route("**/api/auth/user", (r) => r.fulfill({ json: null }));
  await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
  await page.route("**/api/player/status", (r) => r.fulfill({ json: { enabled: true, family: true } }));
  await page.route("**/api/player/me", (r) => r.fulfill({ json: { id: "p-1", nickname: "Szülő", needsProfile: false } }));
  await page.route("**/api/player/family", (r) => r.fulfill({ json: { family: { children: [{ id: "c-1", name: "Panni", grade: 2 }] }, maxChildren: 4, consentVersions: {} } }));
  let n = 0;
  await page.route("**/api/player/family/children/c-1/*", (r) => {
    calls.push({ url: new URL(r.request().url()).pathname, body: r.request().postDataJSON() });
    return r.request().url().endsWith("/code") ? r.fulfill({ status: 201, json: { ok: true, code: ["ABCD2345", "WXYZ6789"][n++ % 2], expiresAt: "2026-12-26T12:00:00Z" } }) : r.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/learner/pair", (r) => { calls.push({ url: "/api/learner/pair", body: r.request().postDataJSON() }); return r.fulfill(reply); });
  await page.route("**/api/learner/me", (r) => r.fulfill({ json: { firstName: r.request().headers()["x-learner-token"]!.startsWith("regi") ? "Panni" : "Villám Róka", grade: 4 } }));
  return calls;
}

test.use({ serviceWorkers: "block" });

test("C5: kikapcsolva (valódi szerver) a /gyerek a „nem található” oldal", async ({ page }) => {
  await page.goto("/gyerek");
  await expect(page.getByText("404")).toBeVisible();
});

test("C8: a QR-link kitölti a kódot és eltűnik a címsorból, de csak gombnyomás léptet be", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const calls = await mock(page);
  await page.goto("/gyerek#k=ABCD2345");
  await expect(page.getByTestId("input-child-code")).toHaveValue("ABCD-2345");
  expect(new URL(page.url()).hash).toBe("");
  expect(calls).toEqual([]);
  expect(await stored(page)).toBeNull();
  const layout = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    small: [...document.querySelectorAll("[data-testid=page-child-login] :is(a, button, input)")].filter((e) => e.getBoundingClientRect().height < 44).length,
  }));
  expect(layout).toEqual({ overflow: 0, small: 0 });
  await page.getByTestId("button-child-enter").click();
  await expect(page.getByTestId("child-welcome")).toHaveText("Szia, Villám Róka!");
  expect(calls).toEqual([{ url: "/api/learner/pair", body: { code: "ABCD2345" } }]);
  expect(await stored(page)).toBe(token("gyerek-0001"));
  await page.getByTestId("link-child-start").click();
  await expect(page).toHaveURL(/\/$/);
});

test("hibás kód: érthető üzenet, és a korábbi profil megmarad; kilépéskor eltűnik", async ({ page }) => {
  const calls = await mock(page, { status: 400, json: { ok: false, code: "CODE_INVALID" } });
  await page.addInitScript(([k, t]) => { if (!sessionStorage.getItem("x")) { sessionStorage.setItem("x", "1"); localStorage.setItem(k!, t!); } }, [KEY, token("regi-00001")]);
  await page.goto("/gyerek");
  await expect(page.getByTestId("child-current")).toContainText("Most Panni profilja van ezen az eszközön");
  await page.getByTestId("input-child-code").fill("abc");
  await page.getByTestId("button-child-enter").click();
  await expect(page.getByTestId("child-login-error")).toContainText("8 jelből áll");
  expect(calls).toEqual([]);
  await page.getByTestId("input-child-code").fill("abcd 2345");
  await page.getByTestId("button-child-enter").click();
  await expect(page.getByTestId("child-login-error")).toHaveText("Ez a kód nem jó, vagy már lejárt. Kérj újat a szülődtől!");
  expect(await stored(page)).toBe(token("regi-00001"));
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).includes("Panni"))).toBe(true);
  await page.getByTestId("button-child-leave").click();
  await expect(page.getByTestId("child-current")).toHaveCount(0);
  expect(await stored(page)).toBeNull();
  expect(await page.evaluate(() => Object.values(localStorage).includes("Panni")), "a név sem marad az eszközön").toBe(false);
});

test("szülő: QR és kód, lejárat után új kód, kiléptetés minden eszközről", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.clock.install();
  const calls = await mock(page);
  await page.goto("/csalad");
  await page.getByRole("button", { name: "Panni belépése" }).click();
  await expect(page.getByTestId("child-login-code")).toHaveText("ABCD-2345");
  await expect(page.getByTestId("child-login-qr")).toBeVisible();
  await expect(page.getByTestId("link-child-here")).toHaveAttribute("href", /\/gyerek#k=ABCD2345$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  await page.clock.fastForward(10 * 60_000 + 1000);
  await expect(page.getByTestId("child-login-status")).toHaveText("Ez a kód lejárt.");
  await page.getByTestId("button-child-new-code").click();
  await expect(page.getByTestId("child-login-code")).toHaveText("WXYZ-6789");
  await page.getByTestId("button-child-sign-out").click();
  await expect(page.getByTestId("child-login-status")).toHaveText("Panni minden eszközön kilépett.");
  await expect(page.getByTestId("child-login-code")).toHaveCount(0);
  expect(calls.map((c) => c.url.split("/").pop())).toEqual(["code", "code", "sign-out"]);
});
