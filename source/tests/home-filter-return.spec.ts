import { expect, test, type Page } from "@playwright/test";

/**
 * Mobil: a főoldali évfolyamszűrő megmarad, amikor a tanuló egy leckéből visszatér (böngésző-vissza és fejléc „Vissza”),
 * új lapon viszont a mai alapviselkedés él (docs/specs/2026-12-06-mobil-szuro-megorzes.md; élő lelet K1, MOBIL-TANULOUT-ELO).
 */
test.use({ serviceWorkers: "block", viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });

const now = new Date().toISOString();
const lesson = (id: string, classroom: number) => ({ id, title: `Lecke ${id}`, content: "", description: null, classroom, tracks: [], contentType: "lesson", createdAt: now, subject: "matematika" });
const FILES = [lesson("g5-a", 5), lesson("g5-b", 5), lesson("g9-a", 9), lesson("g9-b", 9), lesson("g9-c", 9), lesson("g4-a", 4)];

async function mock(page: Page) {
  await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
  await page.route("**/api/auth/user", (route) => route.fulfill({ json: null }));
  await page.route("**/api/html-files", (route) => route.fulfill({ json: FILES }));
}
const shown = (page: Page) => page.locator('[data-testid^="link-file-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!.replace("link-file-", "")).sort());
async function expectGrade9(page: Page, label: string) {
  await expect(page.getByTestId("button-filter-classroom-9"), `${label}: a 9. chip aktív`).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("button-filter-all"), `${label}: a „Mind” nem aktív`).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => shown(page), { message: `${label}: csak 9. osztályos kártyák` }).toEqual(["g9-a", "g9-b", "g9-c"]);
}

test("az évfolyamszűrő megmarad leckéből visszatérve; új lapon nem", async ({ page, context }) => {
  await mock(page);
  await page.goto("/");
  await page.getByTestId("button-filter-classroom-9").tap();
  await expectGrade9(page, "választás után");

  // Böngésző-/Android-vissza.
  await page.getByTestId("link-file-g9-b").tap();
  await expect(page).toHaveURL(/\/preview\/g9-b$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expectGrade9(page, "böngésző-vissza után");

  // Fejléc „Vissza” (SPA-navigáció a főoldalra).
  await page.getByTestId("link-file-g9-c").tap();
  await expect(page).toHaveURL(/\/preview\/g9-c$/);
  await page.getByTestId("button-back").tap();
  await expect(page).toHaveURL(/\/$/);
  await expectGrade9(page, "„Vissza” után");

  // „Mind” választása is megmarad.
  await page.getByTestId("button-filter-all").tap();
  await page.getByTestId("link-file-g4-a").tap();
  await expect(page).toHaveURL(/\/preview\/g4-a$/);
  await page.goBack();
  await expect(page.getByTestId("button-filter-all")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => shown(page)).toHaveLength(FILES.length);

  // Új lap: nincs visszaállítás (sessionStorage lapszintű) — vendégnél „Mind”.
  await page.getByTestId("button-filter-classroom-9").tap();
  const fresh = await context.newPage();
  await mock(fresh);
  await fresh.goto("/");
  await expect(fresh.getByTestId("button-filter-all")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => shown(fresh)).toHaveLength(FILES.length);
});
