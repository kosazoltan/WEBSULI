import { expect, test } from "@playwright/test";

/**
 * STUDIO-TERKEP-EVFOLYAM-JAVITAS (docs/specs/2026-12-07-studio-terkep-evfolyam.md): in the Studio map view the admin corrects the
 * knowledge map's grade („Évfolyam módosítása”) — real render, mocked API (the endpoint logic and admin guard are unit-tested in
 * tests/studio-map-classroom.test.ts).
 */
test.use({ serviceWorkers: "block" });

test("admin a térképnézetben átállítja a tananyagtérkép évfolyamát (jóváhagyott térképen is)", async ({ page }) => {
  const state = { classroom: 4 };
  const patches: unknown[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    let data: unknown = [];
    if (path === "/api/auth/user") data = { id: "fixture", isAdmin: true, firstName: "Teszt", classroom: 7, classrooms: [7] };
    if (path === "/api/csrf-token") data = { csrfToken: "test" };
    if (path === "/api/config") data = { baseUrl: "http://localhost", materialOrigin: "" };
    if (path === "/api/studio/maps") data = { maps: [{ id: "map-1", title: "Kristóf Matek – Geometria", subject: "Matematika", classroom: state.classroom, status: "approved" }] };
    if (path === "/api/studio/maps/map-1") {
      data = {
        map: { id: "map-1", title: "Kristóf Matek – Geometria", subject: "Matematika", classroom: state.classroom, status: "approved", sourceFiles: [{ name: "geometria.pdf", kind: "pdf" }], classification: null },
        concepts: [],
        approval: { ok: true },
      };
    }
    if (path === "/api/studio/maps/map-1/classroom" && req.method() === "PATCH") {
      const body = req.postDataJSON() as { classroom: number; expectedClassroom: number };
      patches.push(body);
      if (body.expectedClassroom !== state.classroom) {
        return route.fulfill({ status: 409, json: { message: "Közben más módosította az évfolyamot." } });
      }
      const previousClassroom = state.classroom;
      state.classroom = body.classroom;
      return route.fulfill({ json: { map: { id: "map-1", classroom: body.classroom, previousClassroom, status: "approved" } } });
    }
    await route.fulfill({ json: data });
  });

  await page.goto("/admin?tab=knowledge-maps");
  const advanced = page.getByTestId("studio-advanced-body");
  await expect(advanced).toBeVisible();
  await advanced.getByTestId("map-row-map-1").click();

  const header = page.getByTestId("map-classroom-badge");
  await expect(header).toHaveText("4. osztály");
  await page.getByRole("button", { name: "Évfolyam módosítása" }).click();
  await page.getByTestId("map-classroom-select").click();
  await page.getByRole("option", { name: "7. osztály" }).click();
  await page.getByTestId("map-classroom-save").click();

  await expect(header).toHaveText("7. osztály");
  expect(patches).toEqual([{ classroom: 7, expectedClassroom: 4 }]);
  await expect(page.getByRole("button", { name: "Évfolyam módosítása" })).toBeVisible();

  await page.getByTestId("map-classroom-edit").click();
  await page.getByTestId("map-classroom-select").click();
  await page.getByRole("option", { name: "8. osztály" }).click();
  state.classroom = 6; // A second admin saves before this draft reaches the server.
  await page.getByTestId("map-classroom-save").click();
  await expect(header).toHaveText("6. osztály");
  await expect(page.getByTestId("map-classroom-edit")).toBeVisible();
  expect(patches).toEqual([{ classroom: 7, expectedClassroom: 4 }, { classroom: 8, expectedClassroom: 7 }]);
});
