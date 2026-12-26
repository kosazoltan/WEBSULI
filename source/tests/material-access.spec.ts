/** Előfizetés F9a (docs/specs/2026-12-26-elofizetes-f9a-ingyenes-jeloles.md) J4: az ingyenes tananyagok kijelölése az admin felületen. */
import { expect, test } from "@playwright/test";

test.use({ serviceWorkers: "block" });

for (const width of [360, 1280]) {
  test(`J4: ${width} képpontnál keresés, kijelölés, és a mentés előtt látszik az arány`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const state = { materials: [["a", "A Naprendszer bolygói", 5], ["b", "Oszthatóság 3-mal és 9-cel", 6], ["c", "Kivonás 10-es átlépéssel", 3]].map(([id, title, classroom]) => ({ id, title, classroom, free: true })), writes: [] as unknown[] };
    await page.route("**/api/**", (r) => r.fulfill({ json: [] }));
    await page.route("**/api/auth/user", (r) => r.fulfill({ json: { id: "fixture", isAdmin: true, firstName: "Teszt" } }));
    await page.route("**/api/csrf-token", (r) => r.fulfill({ json: { csrfToken: "t" } }));
    await page.route("**/api/admin/material-access", (r) => {
      const method = r.request().method();
      if (method !== "GET") {
        const { freeIds } = (r.request().postDataJSON() ?? {}) as { freeIds?: string[] };
        state.writes.push([method, freeIds]);
        state.materials = state.materials.map((m) => ({ ...m, free: !freeIds || freeIds.includes(m.id as string) }));
      }
      return r.fulfill({ json: { paywall: false, materials: state.materials } });
    });
    await page.goto("/admin");
    const panel = page.getByTestId("material-access-panel");
    await panel.locator("summary").click();
    await expect(page.getByTestId("material-access-state")).toHaveText("Most minden tananyag ingyenes. A zár ki van kapcsolva: a jelölésnek még nincs hatása a látogatókra.");
    await expect(page.getByTestId("button-material-access-save")).toBeDisabled();
    await page.getByTestId("input-material-access").fill("5. napr");
    await page.getByTestId("material-free-a").check();
    await expect(page.getByTestId("material-free-b")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByTestId("button-material-access-save").click();
    await expect(page.getByRole("alertdialog")).toContainText("1 ingyenes, 2 fizetős");
    expect(state.writes).toEqual([]);
    await page.getByTestId("button-material-access-confirm").click();
    await expect(page.getByTestId("material-access-state")).toContainText("Most 1 ingyenes és 2 fizetős tananyag van.");
    await page.getByTestId("button-material-access-open").click();
    await page.getByTestId("button-material-access-confirm").click();
    await expect(page.getByTestId("material-access-state")).toContainText("Most minden tananyag ingyenes.");
    expect(state.writes).toEqual([["PUT", ["a"]], ["DELETE", undefined]]);
  });
}
