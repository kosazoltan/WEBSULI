import { expect, test, type Page } from "@playwright/test";

/**
 * ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md): on a 360 px phone the admin file editor has a subject
 * picker („Automatikus (számított)”, „Egyéb”, the catalog subjects); every touch target is ≥ 44 px; saving the subject goes to
 * PUT /api/html-files/:id/subject only (no PATCH for unchanged fields).
 */
test.use({ serviceWorkers: "block", viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

type Call = { method: string; path: string; body: unknown };
async function openEditor(page: Page, file: Record<string, unknown>): Promise<Call[]> {
  const now = new Date().toISOString();
  const files = [{ userId: null, content: "", description: null, tracks: [], contentType: "lesson", createdAt: now, ...file }];
  const calls: Call[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== "GET") { calls.push({ method: req.method(), path, body: req.postDataJSON() }); return route.fulfill({ json: { ok: true } }); }
    if (path === "/api/auth/user") return route.fulfill({ json: { id: "admin-fixture", isAdmin: true, firstName: "Kósa", email: "admin@example.test" } });
    if (path === "/api/csrf-token") return route.fulfill({ json: { csrfToken: "probe" } });
    if (path === "/api/html-files") return route.fulfill({ json: files });
    return route.fulfill({ json: [] });
  });
  await page.goto("/admin?tab=files");
  await page.getByTestId("button-edit-file").first().click();
  await expect(page.getByTestId("select-edit-subject")).toBeVisible();
  return calls;
}
const writes = (calls: Call[]) => calls.filter((c) => c.path.startsWith("/api/html-files/"));

async function expectTouchTarget(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  expect(box, testId).not.toBeNull();
  expect(box!.height, `${testId} height`).toBeGreaterThanOrEqual(44);
  expect(box!.x + box!.width, `${testId} fits the 360 px screen`).toBeLessThanOrEqual(360);
}

test("360 px: a Bolyai card (computed Biológia) is overridden to Természettudomány — PUT …/subject only, targets ≥ 44 px", async ({ page }) => {
  const calls = await openEditor(page, { id: "c6b4656c", title: "8. osztály - Bolyai Természettudományi Felkészítő", classroom: 8, subject: "biologia", subjectOverride: null });
  const picker = page.getByTestId("select-edit-subject");
  await expect(picker).toContainText("Automatikus");
  await expect(page.getByTestId("text-edit-subject-current")).toContainText("Biológia");
  for (const id of ["select-edit-subject", "select-edit-classroom", "button-save-edit", "button-cancel-edit-footer"]) await expectTouchTarget(page, id);
  await expect(page.getByTestId("button-save-edit")).toBeDisabled();
  await picker.click();
  const option = page.getByRole("option", { name: "Természettudomány" });
  // The list opens with a zoom-in-95 animation: measure the settled size (mid-animation the 44 px item reads 42 px).
  await expect.poll(async () => (await option.boundingBox())?.height ?? 0, { message: "option height" }).toBeGreaterThanOrEqual(44);
  await option.click();
  await expect(picker).toContainText("Természettudomány");
  await page.getByTestId("button-save-edit").click();
  await expect.poll(() => writes(calls).length).toBeGreaterThan(0);
  expect(writes(calls)).toEqual([{ method: "PUT", path: "/api/html-files/c6b4656c/subject", body: { subjectOverride: "termeszetismeret" } }]);
});

test("360 px: explicit „Egyéb”, then back to automatic (null)", async ({ page }) => {
  const calls = await openEditor(page, { id: "2b4e9607", title: "5. osztályos kompetenciamérés felkészítő", classroom: 5, subject: "angol", subjectOverride: null });
  const picker = page.getByTestId("select-edit-subject");
  await picker.click();
  await page.getByRole("option", { name: "Egyéb", exact: true }).click();
  await page.getByTestId("button-save-edit").click();
  await expect.poll(() => writes(calls).length).toBeGreaterThan(0);
  expect(writes(calls)).toEqual([{ method: "PUT", path: "/api/html-files/2b4e9607/subject", body: { subjectOverride: "egyeb" } }]);
});

test("360 px: a stored override is preselected; „Automatikus” clears it with null", async ({ page }) => {
  const calls = await openEditor(page, { id: "a417e7b0", title: "Dominik útja a pilótafülkéig", classroom: 4, subject: null, subjectOverride: "egyeb" });
  const picker = page.getByTestId("select-edit-subject");
  await expect(picker).toContainText("Egyéb");
  await picker.click();
  await page.getByRole("option", { name: /^Automatikus/ }).click();
  await page.getByTestId("button-save-edit").click();
  await expect.poll(() => writes(calls).length).toBeGreaterThan(0);
  expect(writes(calls)).toEqual([{ method: "PUT", path: "/api/html-files/a417e7b0/subject", body: { subjectOverride: null } }]);
});
