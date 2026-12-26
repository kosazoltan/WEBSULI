/**
 * Előfizetés F1 (docs/specs/2026-12-26-elofizetes-f1-tartalomzar.md) Z8 és a 4.7 döntés a böngészőben. A kapcsoló az e2e-ben KI marad, ezért
 * az anyag válasza helyettesített; a szerver döntéseit a content-paywall-db.integration.ts méri.
 */
import { expect, test, type Page } from "@playwright/test";

// A szolgáltató-munkás átvenné a kéréseket, és a helyettesített válaszok nem érvényesülnének.
test.use({ serviceWorkers: "block" });

const LEARNER = "abcdefgh-1234.1.AAAAAAAAAAAAAAAAAAAAAA";
const base = { id: "f1", title: "Törtek összeadása egyszerűen és érthetően", description: "Közös nevező lépésről lépésre", classroom: 5, contentType: "html", content: "", displayOrder: 0, tracks: [], createdAt: "2026-12-01T00:00:00Z" };

async function open(page: Page, material: () => Record<string, unknown>, path = "/preview/f1") {
  const seen = { tokens: [] as (string | undefined)[], frames: [] as string[], pdfs: [] as string[], views: 0 };
  await page.route("**/api/auth/user", (r) => r.fulfill({ json: null }));
  await page.route("**/api/html-files", (r) => r.fulfill({ json: [] }));
  await page.route("**/api/html-files/f1", (r) => { seen.tokens.push(r.request().headers()["x-learner-token"]); return r.fulfill({ json: material() }); });
  await page.route("**/api/lessons/by-file/f1", (r) => r.fulfill({ status: 402, json: { message: "Ez a tananyag előfizetéssel nyitható meg.", code: "SUBSCRIPTION_REQUIRED" } }));
  await page.route("**/api/learner/me", (r) => r.fulfill({ json: { firstName: "Villám", grade: 5 } }));
  await page.route("**/api/learner/view/f1", (r) => { seen.views++; return r.fulfill({ status: 204 }); });
  await page.route("**/dev/f1**", (r) => { seen.frames.push(new URL(r.request().url()).searchParams.get("jegy") ?? ""); return r.fulfill({ contentType: "text/html", body: "<p>Anyag</p><input aria-label='munka'>" }); });
  await page.route("**/api/pdf/f1**", (r) => { seen.pdfs.push(new URL(r.request().url()).searchParams.get("jegy") ?? ""); return r.fulfill({ status: 404 }); });
  await page.addInitScript((t) => localStorage.setItem("websuli.learnerToken", t), LEARNER);
  await page.goto(path);
  return seen;
}

for (const [width, height] of [[360, 740], [1440, 900]] as const) {
  test(`Z8: zárt anyag ${width} képpontnál: cím, magyarázat, ár és továbblépés, tartalom nélkül`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const seen = await open(page, () => ({ ...base, locked: true }));
    const box = page.getByTestId("locked-material");
    await expect(box.getByRole("heading", { level: 1, name: base.title })).toBeVisible();
    await expect(box).toContainText("Ez a tananyag előfizetéssel nyitható meg.");
    await expect(box).toContainText(/2\s?990 Ft havonta, vagy 24\s?900 Ft évente/);
    for (const id of ["link-locked-parent", "link-locked-child", "link-locked-home"]) {
      const size = (await page.getByTestId(id).boundingBox())!;
      expect(size.height).toBeGreaterThanOrEqual(44);
      expect(size.x + size.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.locator("iframe")).toHaveCount(0);
    expect(new Set(seen.tokens)).toEqual(new Set([LEARNER]));
    expect([seen.frames, seen.views]).toEqual([[], 0]);
  });
}

test("A megnyitott fizetős anyag a jegy megújulásától nem töltődik újra; az Újratöltés gomb új jeggyel tölti", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.install();
  let n = 0;
  const seen = await open(page, () => ({ ...base, content: "x", ticket: `jegy-${++n}` }));
  const field = page.frameLocator("iframe").getByLabel("munka");
  await field.fill("félkész válasz");
  const first = seen.frames.at(-1);
  // Hálózat-visszatérés 6 perc múlva: az adat a háttérben frissül (új jegy a válaszban), a keret és a beírt munka marad.
  const before = n;
  await page.clock.fastForward(6 * 60_000);
  await context.setOffline(true);
  await context.setOffline(false);
  await expect.poll(() => n).toBeGreaterThan(before);
  await page.clock.runFor(1_000);
  expect(seen.frames.at(-1)).toBe(first);
  await expect(field).toHaveValue("félkész válasz");
  await page.getByTestId("button-reload-iframe").click();
  await expect.poll(() => seen.frames.at(-1)).not.toBe(first);
  expect(seen.frames.every(Boolean)).toBe(true);
  await expect(page.frameLocator("iframe").getByLabel("munka")).toHaveValue("");
});

test("PDF: a zárt anyag oldala magyaráz, a jogosult PDF-je a jeggyel töltődik", async ({ page }) => {
  const locked = await open(page, () => ({ ...base, contentType: "pdf", locked: true }), "/materials/pdf/f1");
  await expect(page.getByTestId("locked-material")).toBeVisible();
  expect(locked.pdfs).toEqual([]);
  await page.unrouteAll();
  const paid = await open(page, () => ({ ...base, contentType: "pdf", content: "x", ticket: "jegy-p" }), "/materials/pdf/f1");
  await expect.poll(() => paid.pdfs[0]).toBe("jegy-p");
});
