import { expect, test, type Locator, type Page } from "@playwright/test";

// MOBIL-ERINTESI-CEL (docs/specs/2026-12-06-mobil-erintesi-cel.md): on a phone (360×640) the home page's grade chips,
// search, refresh and like buttons and the lesson header's buttons are at least 44×44 px, and every button has an
// accessible name. Live walkthrough 2026-12-06 measured 33×24 chips and an unnamed share button.
test.use({ serviceWorkers: "block" });

const PHONE = { width: 360, height: 640 };
const base = { userId: null, content: "", description: "", curriculum: null };
const FILES = [
  { ...base, id: "t-3a", title: "Kivonás 10-es átlépéssel", classroom: 3, contentType: "html", createdAt: "2026-12-01T10:00:00Z" },
  { ...base, id: "t-3b", title: "Szorzótábla", classroom: 3, contentType: "html", createdAt: "2026-12-02T10:00:00Z" },
  { ...base, id: "t-3c", title: "Mértékegységek", classroom: 3, contentType: "html", createdAt: "2026-12-03T10:00:00Z" },
  { ...base, id: "t-5a", title: "Mesék és mondák", classroom: 5, contentType: "html", createdAt: "2026-12-04T10:00:00Z" },
  { ...base, id: "t-8a", title: "Abigél", classroom: 8, contentType: "html", createdAt: "2026-12-05T10:00:00Z" },
];

async function mockApi(page: Page) {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/user") return route.fulfill({ json: null });
    if (path === "/api/config") return route.fulfill({ json: { baseUrl: "http://localhost", materialOrigin: "" } });
    if (path === "/api/html-files") return route.fulfill({ json: FILES });
    const one = FILES.find((f) => path === `/api/html-files/${f.id}`);
    if (one) return route.fulfill({ json: one });
    return route.fulfill({ json: {} });
  });
}

// Entry animations (cards fading / scaling in after a filter click) report a transient sub-pixel box
// (measured 2026-12-07: 43.99994 px during the scale-in, 44 px once settled). Measure the SETTLED box:
// read until two consecutive reads agree. A genuinely small target never grows, so the assertion stays strict.
async function settledBox(el: Locator) {
  let prev = await el.boundingBox();
  for (let k = 0; k < 40; k++) {
    await el.page().waitForTimeout(50);
    const cur = await el.boundingBox();
    if (prev && cur && cur.width === prev.width && cur.height === prev.height && cur.x === prev.x && cur.y === prev.y) return cur;
    prev = cur;
  }
  return prev;
}

async function expectTouchTargets(controls: Locator, label: string, min = 44) {
  const n = await controls.count();
  expect(n, `${label}: no controls found`).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const el = controls.nth(i);
    if (!(await el.isVisible())) continue;
    const box = await settledBox(el);
    const name = (await el.getAttribute("aria-label")) ?? (await el.getAttribute("data-testid")) ?? (await el.innerText());
    expect(box, `${label} #${i} (${name}) box`).not.toBeNull();
    expect(box!.width, `${label} #${i} (${name}) width`).toBeGreaterThanOrEqual(min);
    expect(box!.height, `${label} #${i} (${name}) height`).toBeGreaterThanOrEqual(min);
  }
}

async function expectNamedButtons(page: Page, label: string) {
  const buttons = page.getByRole("button");
  const n = await buttons.count();
  for (let i = 0; i < n; i++) {
    const b = buttons.nth(i);
    if (!(await b.isVisible())) continue;
    await expect(b, `${label}: button #${i} (${await b.getAttribute("data-testid")}) has no accessible name`)
      .toHaveAccessibleName(/\S/);
  }
}

test("home (360×640): grade chips, Mind, search, refresh and like buttons are ≥ 44×44 px; every button is named", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await mockApi(page);
  await page.goto("/");
  const filter = page.getByTestId("home-classroom-filter");
  await expect(page.getByTestId("button-filter-classroom-3")).toBeVisible({ timeout: 15_000 });
  await expectTouchTargets(filter.locator('button, [role="button"]'), "grade filter");
  await expectTouchTargets(page.getByTestId("input-search"), "search");
  await expectTouchTargets(page.getByTestId("button-refresh-files"), "refresh");
  await page.getByTestId("button-filter-classroom-3").click();
  await expect(page.locator('[data-testid^="button-like"]').first()).toBeVisible({ timeout: 15_000 });
  await expectTouchTargets(page.locator('[data-testid^="button-like"]'), "like");
  await expectNamedButtons(page, "home");
});

test("lesson header (360×640): Vissza, previous / next and share are ≥ 44×44 px and named", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await mockApi(page);
  await page.goto("/preview/t-3b");
  await expect(page.getByTestId("button-back")).toBeVisible({ timeout: 15_000 });
  for (const id of ["button-back", "button-prev-lesson", "button-next-lesson", "button-share-mobile"]) {
    const el = page.getByTestId(id);
    await expectTouchTargets(el, id);
    await expect(el, `${id} accessible name`).toHaveAccessibleName(/\S/);
  }
  await expect(page.getByTestId("button-share-mobile")).toHaveAccessibleName("Link megosztása");
  await expectNamedButtons(page, "lesson header");
});

test("desktop (1366×768): the dense chip row is unchanged", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page);
  await page.goto("/");
  const chip = page.getByTestId("button-filter-classroom-3");
  await expect(chip).toBeVisible({ timeout: 15_000 });
  expect((await chip.boundingBox())!.height).toBeLessThanOrEqual(32);
  expect((await page.getByTestId("button-filter-all").boundingBox())!.height).toBeLessThanOrEqual(32);
  expect((await page.getByTestId("input-search").boundingBox())!.height).toBeLessThanOrEqual(36);
});
