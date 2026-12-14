import { expect, test, type Page } from "@playwright/test";

import blockCraftQuiz from "./game-win-cases/block-craft-quiz";
import brainRotSteal from "./game-win-cases/brain-rot-steal";
import spaceAsteroidQuiz from "./game-win-cases/space-asteroid-quiz";
import speedQuizMath from "./game-win-cases/speed-quiz-math";
import tornadoHunter200 from "./game-win-cases/tornado-hunter-200";
import tsunamiEnglish from "./game-win-cases/tsunami-english";
import type { GameWinCase } from "./game-win-cases/types";
import type { DailyGameId } from "../client/src/lib/dailyChallenge";
import wordLadderHuEn from "./game-win-cases/word-ladder-hu-en";
import { dailyChallengeNoon } from "./support/game-daily-day";
import { waitForStable } from "./support/game-mobile-quality";

/**
 * D1 — determinisztikus győzelmi / szintlezárási utak a test hookokkal.
 * Csak build:e2e (VITE_ENABLE_GAME_TEST_HOOKS=1) alatt él.
 *
 * J0c (végrehajtás K.1/7): az esetek játékonként a `tests/game-win-cases/<id>.ts` fájlokban állnak (tiszta átrendezés,
 * az értékek és az elvárások változatlanok); a játékszeletek csak a saját esetfájljukat módosítják.
 */

test.use({ serviceWorkers: "block" });

const GAMES: GameWinCase[] = [
  speedQuizMath,
  wordLadderHuEn,
  tsunamiEnglish,
  brainRotSteal,
  blockCraftQuiz,
  spaceAsteroidQuiz,
  tornadoHunter200,
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("websuli.classroomGrade", "4");
    localStorage.setItem("websuli.spaceQuiz.grade", "4");
  });
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (p === "/api/auth/user") {
      data = { id: "fixture", isAdmin: true, firstName: "Teszt", classroom: 4, classrooms: [4] };
    }
    if (p.includes("quiz-bank") || p.includes("material-quizzes")) data = { items: [], materials: [] };
    if (p.includes("sync-eligibility")) data = { eligible: false };
    if (p.includes("leaderboard") || p.includes("/api/game/score")) data = { ok: true };
    await route.fulfill({ json: data });
  });
});

async function pageOverflowY(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
}

async function forceWin(page: Page, path: string, force: Record<string, unknown>) {
  await page.goto(`${path}?seed=42`);
  await expect
    .poll(
      async () =>
        page.evaluate(() =>
          Boolean(
            (window as unknown as { __websuliGame?: { forceState: unknown } }).__websuliGame?.forceState,
          ),
        ),
      { timeout: 15_000 },
    )
    .toBe(true);
  await page.evaluate((patch) => {
    (window as unknown as { __websuliGame: { forceState: (p: Record<string, unknown>) => void } }).__websuliGame.forceState(
      patch,
    );
  }, force);
}

for (const g of GAMES) {
  test(`${g.path}: győzelmi/lezáró képernyő viewporton, gombok ≥44px`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // E2E-GWP-ASTEROID: the daily challenge adds a `daily_1` badge on the game's own day (mért 12-04: aszteroida 7 → 8 jelvény,
    // gomb alja 827 → 862 px). The clock is pinned to that day: deterministic, and the longest result content is measured.
    await page.clock.setFixedTime(dailyChallengeNoon(g.path.replace("/games/", "") as DailyGameId));
    await forceWin(page, g.path, g.force);
    const result = page.getByTestId(g.resultTestId);
    await expect(result).toBeVisible({ timeout: 10_000 });
    // E2E-ingadozók 3. kör (kanban #76): a közös eredményképernyő párbeszéde rugós belépővel nő (`ResultScreen`: scale 0,9 → 1);
    // animáció közben mérve a 48 px-es gomb 43,96 px volt (0,916-os skála). A mérés a gombok BEÁLLT dobozára vár (4 egymást
    // követő, animációmentes, azonos dobozú képkocka — C-33: végállapotú elem); a 44 px-es mérce változatlan.
    await waitForStable(page, `[data-testid="${g.resultTestId}"] button`);
    expect(await pageOverflowY(page)).toBeLessThanOrEqual(2);

    const buttons = result.getByRole("button");
    const count = await buttons.count();
    expect(count, "legalább egy gomb a jutalomképernyőn").toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const box = await buttons.nth(i).boundingBox();
      expect(box, `gomb ${i}`).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height + 2);
    }
  });
}

// RESULT-RAGADOS-SOR-KIS-KEPERNYO: the sticky action row (#849) covered in-body buttons on small phones (measured on main
// 126e4dc1: Space Asteroid "Menü" 525–573 px under the row 461–607 px at 360×640; Tornado "Tovább" under "Újra" at 390×600).
// Every result button must be on screen and hit-testable at its centre WITHOUT scrolling (elementFromPoint = the button).
const SMALL_PHONES = [
  { width: 360, height: 640 },
  { width: 390, height: 600 },
  { width: 375, height: 667 },
];

for (const g of GAMES) {
  test(`${g.path}: kis telefonon minden eredménygomb látszik és nincs eltakarva`, async ({ page }) => {
    test.setTimeout(90_000);
    for (const vp of SMALL_PHONES) {
      await page.setViewportSize(vp);
      await page.clock.setFixedTime(dailyChallengeNoon(g.path.replace("/games/", "") as DailyGameId));
      await forceWin(page, g.path, g.force);
      await expect(page.getByTestId(g.resultTestId)).toBeVisible({ timeout: 10_000 });
      await waitForStable(page, `[data-testid="${g.resultTestId}"] button`);
      const report = await page.evaluate((sel) => {
        const root = document.querySelector(sel);
        if (!root) return [{ label: "missing result root", ok: false }];
        const pageOverflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const rows = Array.from(root.querySelectorAll("button")).map((b) => {
          const r = b.getBoundingClientRect();
          const inView = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight + 2 && r.right <= innerWidth + 2;
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          // Label clipping: the button's own content must fit its box (no cut-off text).
          const clipped = b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1;
          const ok = inView && !clipped && hit != null && (hit === b || b.contains(hit));
          const hitLabel = hit ? `${hit.tagName.toLowerCase()} "${(hit.textContent ?? "").trim().slice(0, 24)}"` : "null";
          return {
            label: `"${(b.textContent ?? "").trim().slice(0, 24)}" y=${Math.round(r.top)}–${Math.round(r.bottom)} → ${hitLabel}`,
            ok,
          };
        });
        if (pageOverflowX > 1) rows.push({ label: `page horizontal overflow ${pageOverflowX}px`, ok: false });
        return rows;
      }, `[data-testid="${g.resultTestId}"]`);
      if (g.path === "/games/tornado-hunter-200") {
        // The forced win must show "Tovább" (next level); otherwise retry/back alone would pass the hit tests.
        await expect(page.getByTestId("tornado-next-level"), `${vp.width}×${vp.height}: Tovább gomb`).toBeVisible();
      }
      expect(report.length, `${vp.width}×${vp.height}: legalább egy gomb`).toBeGreaterThan(0);
      const covered = report.filter((r) => !r.ok).map((r) => r.label);
      expect(covered, `${vp.width}×${vp.height}: takart vagy képernyőn kívüli gomb`).toEqual([]);
    }
  });
}

test("Szólétra: data-correct attribútum a hook alatt", async ({ page }) => {
  await page.goto("/games/word-ladder-hu-en?seed=7");
  await page.getByTestId("wl-start").click();
  const correct = page.locator('[data-testid^="wl-option-"][data-correct="true"]');
  await expect(correct).toHaveCount(1);
  await correct.click();
});
