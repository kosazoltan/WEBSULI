import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ADMIN_TAB_GROUPS, ADMIN_TAB_VALUES } from "../client/src/lib/admin-tabs";
import { mockAdmin } from "./admin-responsive-helpers";

/**
 * Admin design (docs/specs/2026-11-29-admin-dizajn.md): every admin tab rendered for real with mocked API data (admin role, no
 * login). Screenshots go to test-results/admin-dizajn/ and, when ADMIN_SHOTS_DIR is set, also there (before/after review).
 */
test.use({ serviceWorkers: "block" });

const SHOTS = process.env.ADMIN_SHOTS_DIR;
const now = new Date().toISOString();
const users = [
  { id: "admin-fixture", email: "admin@example.test", firstName: "Kósa", lastName: "Zoltán", isAdmin: true, isBanned: false, createdAt: now, lastLoginAt: now },
  { id: "u-2", email: "tanar@example.test", firstName: "Anna", lastName: "Tanár", isAdmin: false, isBanned: false, createdAt: now, lastLoginAt: null },
];

async function mockAll(page: Page) {
  await mockAdmin(page);
  // Registered later = consulted first (Playwright); everything else falls back to mockAdmin.
  const json: Record<string, unknown> = {
    "/api/admin/users": users,
    "/api/admin/daily-reminders/preview": { day: "2026-11-30", schoolDay: true, items: [] },
    "/api/admin/email-diagnostics": { resend: { ok: true, fromEmail: "noreply@example.test" }, classroomBreakdown: [{ classroom: 4, subscriptions: 3, extras: 1 }],
      totalActiveSubscriptions: 3, totalActiveExtras: 1, recentLogs: [], recentUploads: [] },
    "/api/admin/parent-dashboard": { days: 7, cutoff: now, students: [], totalStudents: 0, totalXp: 0, totalGames: 0, gamesCatalog: [] },
    "/api/admin/game-accounts": { players: [] },
    "/api/admin/game-accounts/deleted-bans": { entries: [] },
    "/api/admin/game-accounts/email-collisions": { groups: [] },
    "/api/admin/database/info": { materials: 2, users: 2, tables: ["html_files", "users"], databaseType: "PostgreSQL" },
  };
  await page.route("**/api/admin/**", (route) => {
    const body = json[new URL(route.request().url()).pathname];
    return body === undefined ? route.fallback() : route.fulfill({ json: body });
  });
}

async function openTab(page: Page, tab: string, errors: string[] = []) {
  await page.goto(`/admin?tab=${tab}`);
  try {
    await expect(page.getByTestId("admin-panel")).toBeVisible();
  } catch {
    throw new Error(`${tab}: the admin page does not render (error boundary): ${errors.join(" ; ")}`);
  }
  await page.waitForTimeout(700);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }));
}

function shot(name: string) {
  const out = [`test-results/admin-dizajn/${name}.png`];
  if (SHOTS) out.push(path.join(SHOTS, `${name}.png`));
  for (const p of out) fs.mkdirSync(path.dirname(p), { recursive: true });
  return out;
}

async function save(page: Page, name: string) {
  const [first, ...rest] = shot(name);
  await page.screenshot({ path: first });
  for (const p of rest) fs.copyFileSync(first, p);
}

for (const vp of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  test(`képek: minden admin fül ${vp.width}`, async ({ page }) => {
    test.setTimeout(240_000);
    await mockAll(page);
    await page.setViewportSize(vp);
    await page.emulateMedia({ colorScheme: "light" });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`${e.message} @ ${(e.stack ?? "").split("\n").slice(1, 3).join(" | ")}`));
    for (const tab of ADMIN_TAB_VALUES) {
      await openTab(page, tab, errors);
      await save(page, `${vp.width}-${tab}`);
    }
    expect(errors.filter((m) => !/serviceWorker.*sandboxed/.test(m)), "browser errors").toEqual([]);
    expect(ADMIN_TAB_GROUPS.flatMap((g) => g.tabs).length).toBe(ADMIN_TAB_VALUES.length);
  });
}

const ALL_WIDTHS = [360, 390, 768, 1024, 1366, 1920] as const;
const LABEL = new Map(ADMIN_TAB_GROUPS.flatMap((g) => g.tabs.map((t) => [t.value, { label: t.label, group: g.label }] as const)));

/** Text contrast inside the admin root (V10.1): every visible own-text element against its composited background. */
async function contrastProblems(page: Page) {
  return page.evaluate(() => {
    const parse = (c: string) => { const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const f = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const over = (top: { r: number; g: number; b: number; a: number }, bottom: { r: number; g: number; b: number }) => ({
      r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a) });
    const root = document.querySelector(".ws-admin") ?? document.querySelector('[data-testid="admin-panel"]');
    if (!root) return ["no admin root"];
    const out: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>("*")) {
      if (!el.childNodes.length || el.closest("svg, iframe, [aria-hidden=true], button:disabled, [aria-disabled=true], fieldset:disabled, .sr-only")) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim().length > 0);
      if (!own) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      const st = getComputedStyle(el);
      if (st.visibility === "hidden" || st.display === "none") continue;
      // composite the background chain; a gradient / image under the text cannot be measured here
      const layers: { r: number; g: number; b: number; a: number }[] = [];
      let opacity = 1; let unmeasurable = false;
      for (let n: Element | null = el; n; n = n.parentElement) {
        const s = getComputedStyle(n);
        opacity *= Number(s.opacity);
        if (s.backgroundImage !== "none") { unmeasurable = true; break; }
        const c = parse(s.backgroundColor);
        if (c.a > 0) { layers.push(c); if (c.a >= 1) break; }
      }
      if (unmeasurable || opacity === 0) continue;
      let bg = { r: 255, g: 255, b: 255 };
      for (const l of layers.reverse()) bg = over(l, bg);
      const fgc = parse(st.color);
      const fg = over({ ...fgc, a: fgc.a * opacity }, bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      const size = parseFloat(st.fontSize); const bold = Number(st.fontWeight) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      if (ratio < need - 0.01) out.push(`${el.tagName.toLowerCase()} „${el.textContent!.trim().replace(/\s+/g, " ").slice(0, 30)}” ${ratio.toFixed(2)} < ${need} (${st.color} / rgb(${bg.r | 0},${bg.g | 0},${bg.b | 0}))`);
    }
    return [...new Set(out)];
  });
}

/** Touch target size under 1024 px (V10.2). */
async function touchProblems(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector(".ws-admin");
    if (!root) return ["no .ws-admin root"];
    const out: string[] = [];
    const sel = 'button, a[href], [role="tab"], select, textarea, [role="combobox"], input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"])';
    for (const el of root.querySelectorAll<HTMLElement>(sel)) {
      if (el.matches('[role="checkbox"], [role="switch"], [role="radio"]') || el.closest("[aria-hidden=true], p, li > p")) continue;
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || st.visibility === "hidden" || st.display === "none" || Number(st.opacity) === 0) continue;
      if (r.width < 43.5 || r.height < 43.5) out.push(`${el.tagName.toLowerCase()}[${el.getAttribute("data-testid") ?? el.getAttribute("aria-label") ?? (el.textContent ?? "").trim().slice(0, 24)}] ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return [...new Set(out)];
  });
}

/** One button system (V7.2): no gradient, no transform, 8 px radius on every visible `Button`. */
async function buttonProblems(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(".ws-admin button[data-variant], .ws-admin a[data-variant]")) {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width < 1 || st.visibility === "hidden") continue;
      const name = el.getAttribute("data-testid") ?? (el.textContent ?? "").trim().slice(0, 24);
      if (st.backgroundImage !== "none") out.push(`${name}: gradient`);
      if (st.transform !== "none") out.push(`${name}: transform ${st.transform}`);
      if (st.borderTopLeftRadius !== "8px") out.push(`${name}: radius ${st.borderTopLeftRadius}`);
    }
    return [...new Set(out)];
  });
}

const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("V1–V3 asztal 1366", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test("V1 fejléc: csak cím + felhasználó + kijelentkezés, ragadós; V10.4 egyszínű háttér", async ({ page }) => {
    await mockAll(page);
    await openTab(page, "users");
    const header = page.getByTestId("admin-header");
    await expect(header).toBeVisible();
    await expect(header.getByTestId("admin-page-title")).toHaveText("Felhasználók");
    await expect(header.getByRole("heading", { level: 1 })).toHaveText("Felhasználók");
    await expect(header).toContainText("Rendszer és mentések");
    await expect(header.getByTestId("admin-user")).toContainText("Kósa");
    await expect(header.getByTestId("button-logout")).toBeVisible();
    const buttons = await header.locator("button:visible, a[href]:visible").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(buttons, "a fejlécben csak a kijelentkezés").toEqual(["button-logout"]);
    const t = await header.getByTestId("admin-page-title").evaluate((el) => { const s = getComputedStyle(el); return { size: parseFloat(s.fontSize), weight: Number(s.fontWeight), color: s.color }; });
    expect(t.size).toBeGreaterThanOrEqual(18);
    expect(t.weight).toBeGreaterThanOrEqual(600);
    expect(t.color).toBe("rgb(20, 59, 98)");
    const h = (await header.boundingBox())!;
    expect(h.height).toBeGreaterThanOrEqual(56);
    expect(h.height).toBeLessThanOrEqual(72);
    await page.mouse.wheel(0, 1500);
    await page.waitForTimeout(200);
    expect(Math.abs((await header.boundingBox())!.y), "ragadós fejléc").toBeLessThanOrEqual(1);
    const bg = await page.locator(".ws-admin").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe("rgb(244, 247, 250)");
    await expect(page.locator(".fixed.bg-gradient-to-br")).toHaveCount(0);
  });

  test("V2/V3 oldalmenü: bal oldali, ragadós, márkajel + lábléc-műveletek; összecsukva ikonsáv, állapot megmarad", async ({ page }) => {
    await mockAll(page);
    await openTab(page, "files");
    await page.evaluate(() => localStorage.removeItem("websuli.admin.nav.collapsed"));
    await page.reload();
    const side = page.getByTestId("admin-side-nav");
    await expect(side).toBeVisible();
    const s = (await side.boundingBox())!;
    expect(s.x).toBeLessThanOrEqual(1);
    expect(s.width).toBeGreaterThanOrEqual(232);
    expect(s.width).toBeLessThanOrEqual(288);
    await expect(side).toContainText("Websuli");
    for (const id of ["button-back-to-home", "button-download-source", "button-help"]) await expect(side.getByTestId(id)).toBeVisible();
    const active = side.getByTestId("tab-files");
    const a = await active.evaluate((el) => { const s = getComputedStyle(el); return { bg: s.backgroundColor, color: s.color, h: el.getBoundingClientRect().height }; });
    expect(a.bg).toBe("rgb(230, 243, 252)");
    expect(a.h).toBeGreaterThanOrEqual(36);
    const content = page.getByTestId("admin-content");
    const before = (await content.boundingBox())!;
    expect(before.x).toBeGreaterThanOrEqual(s.x + s.width - 1);
    await page.mouse.wheel(0, 1500);
    await page.waitForTimeout(200);
    const stuck = (await side.boundingBox())!;
    expect(Math.abs(stuck.y), "ragadós oldalmenü").toBeLessThanOrEqual(1);
    expect(stuck.height, "a menü a nézet magasságában, saját görgetéssel").toBeLessThanOrEqual(768 + 1);
    await side.getByTestId("tab-database").scrollIntoViewIfNeeded();
    await expect(side.getByTestId("tab-database")).toBeInViewport();
    await expect(side.getByTestId("button-help")).toBeInViewport();

    const toggle = page.getByTestId("admin-nav-toggle");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.poll(async () => (await side.boundingBox())!.width).toBeLessThanOrEqual(72);
    await expect.poll(async () => (await content.boundingBox())!.width).toBeGreaterThanOrEqual(before.width + 140);
    await expect(side.getByRole("tab", { name: "Adatbázis" })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("admin-nav-toggle")).toHaveAttribute("aria-expanded", "false");
    await save(page, "1366-osszecsukva");
    await page.getByTestId("admin-nav-toggle").click();
  });

  test("V5–V8 kártya, chip, gomb, mező, tábla", async ({ page }) => {
    await mockAll(page);
    await openTab(page, "files");
    const card = page.locator('[data-testid^="card-file-"]').first();
    const c = await card.evaluate((el) => { const s = getComputedStyle(el); return { shadow: s.boxShadow, radius: s.borderTopLeftRadius, border: s.borderTopWidth, bg: s.backgroundColor }; });
    expect(c.shadow).not.toBe("none");
    expect(c.radius).toBe("12px");
    expect(c.border).toBe("1px");
    expect(c.bg).toBe("rgb(255, 255, 255)");
    const chip = page.getByTestId("filter-classroom-all");
    expect(await chip.evaluate((el) => el.tagName)).toBe("BUTTON");
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("filter-classroom-5")).toHaveAttribute("aria-pressed", "false");
    const ch = await chip.evaluate((el) => { const s = getComputedStyle(el); return { h: el.getBoundingClientRect().height, radius: parseFloat(s.borderTopLeftRadius), bg: s.backgroundColor }; });
    expect(ch.h).toBeGreaterThanOrEqual(32);
    expect(ch.radius).toBeGreaterThanOrEqual(ch.h / 2 - 1);
    expect(ch.bg).toBe("rgb(34, 100, 147)");
    await page.getByTestId("filter-classroom-4").click();
    await expect(page.getByTestId("filter-classroom-4")).toHaveAttribute("aria-pressed", "true");
    const input = await page.getByTestId("input-search").evaluate((el) => { const s = getComputedStyle(el); return { h: el.getBoundingClientRect().height, radius: s.borderTopLeftRadius }; });
    expect(input.h).toBeGreaterThanOrEqual(36);
    expect(input.radius).toBe("8px");
    expect(await buttonProblems(page), "egy gombrendszer").toEqual([]);
    await openTab(page, "users");
    const th = page.locator(".ws-admin table th").first();
    const t = await th.evaluate((el) => { const s = getComputedStyle(el); return { bg: s.backgroundColor, size: s.fontSize, tt: s.textTransform }; });
    expect(t).toEqual({ bg: "rgb(244, 247, 250)", size: "12px", tt: "uppercase" });
  });
});

for (const vp of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
  test(`V4 mobil fiók ${vp.width}: hamburger, becsúszó menü, fülválasztás / háttér / Escape zár`, async ({ page }) => {
    await page.setViewportSize(vp);
    await mockAll(page);
    await openTab(page, "files");
    const side = page.getByTestId("admin-side-nav");
    await expect(side).not.toBeInViewport();
    await expect(page.locator('nav[aria-label="Admin navigáció"]')).toHaveCount(0);
    const burger = page.getByTestId("admin-drawer-toggle");
    await expect(burger).toBeVisible();
    await expect(burger).toHaveAttribute("aria-expanded", "false");
    await expect(burger).toHaveAttribute("aria-controls", (await side.getAttribute("id"))!);
    const b = (await burger.boundingBox())!;
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    const content = (await page.getByTestId("admin-content").boundingBox())!;
    expect(content.x, "a menü nem foglal helyet").toBeLessThanOrEqual(24);

    await burger.click();
    await expect(burger).toHaveAttribute("aria-expanded", "true");
    await expect(side).toBeInViewport({ ratio: 0.9 });
    await expect(page.getByTestId("admin-drawer-backdrop")).toBeVisible();
    expect((await side.boundingBox())!.width).toBeLessThanOrEqual(Math.min(320, vp.width * 0.88) + 1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="admin-side-nav"]'))).toBe(true);
    await save(page, `${vp.width}-fiok-nyitva`);
    // review #683: arrow keys only move focus in the drawer (it stays open); Tab cycles inside it, the page behind is inert
    await page.keyboard.press("ArrowDown");
    await expect(burger).toHaveAttribute("aria-expanded", "true");
    await expect(side.getByTestId("tab-pdf-upload")).toBeFocused();
    await expect(page.getByTestId("admin-page-title")).toHaveText("Fájlok");
    for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="admin-side-nav"]')), "Tab a fiókban marad").toBe(true);
    for (let i = 0; i < 8; i++) await page.keyboard.press("Shift+Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="admin-side-nav"]')), "Shift+Tab a fiókban marad").toBe(true);
    expect(await page.evaluate(() => document.querySelector(".ws-admin-main")!.hasAttribute("inert")), "a háttér inert").toBe(true);
    await side.getByTestId("tab-users").click();
    await expect(burger).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("admin-page-title")).toHaveText("Felhasználók");
    await expect(side).not.toBeInViewport();

    await burger.click();
    await expect(side).toBeInViewport({ ratio: 0.9 });
    await page.keyboard.press("Escape");
    await expect(burger).toHaveAttribute("aria-expanded", "false");
    await expect(burger).toBeFocused();
    await burger.click();
    await page.getByTestId("admin-drawer-backdrop").click({ position: { x: vp.width - 10, y: vp.height / 2 } });
    await expect(burger).toHaveAttribute("aria-expanded", "false");
    expect(await overflowX(page)).toBeLessThanOrEqual(1);
  });
}

test("V6.3 / V5.4 390: a chipsor saját dobozában görgethető, a kártya ikon-gombjai ≥ 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAll(page);
  await openTab(page, "files");
  const chip = page.getByTestId("filter-classroom-all");
  expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const row = await chip.evaluate((el) => { const p = el.parentElement!; return { sw: p.scrollWidth, cw: p.clientWidth, ox: getComputedStyle(p).overflowX }; });
  expect(row.ox).toBe("auto");
  expect(await overflowX(page)).toBeLessThanOrEqual(1);
  expect(await touchProblems(page), "érintési célpontok a Fájlok fülön").toEqual([]);
});

/**
 * V5.4 (docs/specs/2026-12-01-admin-dizajn-kedveles.md): the like toggle on an admin file card is one of the quiet icon buttons —
 * no frame, no fill, same height as the edit button; liked it is still not a second solid primary (only Megnyitás is).
 */
test("V5.4 kedvelés-gomb: keret nélküli ikon-gomb, a szerkesztés-gombbal azonos magas, kedvelve sem tömör kék (1366 + 390)", async ({ page }) => {
  test.setTimeout(120_000);
  await mockAll(page);
  await page.route("**/api/materials/f-html/likes/check", (r) => r.fulfill({ json: { liked: true, totalLikes: 3 } }));
  await page.route("**/api/materials/f-lesson/likes/check", (r) => r.fulfill({ json: { liked: false, totalLikes: 0 } }));
  for (const vp of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(vp);
    await openTab(page, "files");
    for (const [id, liked] of [["f-lesson", "false"], ["f-html", "true"]] as const) {
      const like = page.getByTestId(`button-like-${id}`);
      await expect(like).toHaveAttribute("aria-pressed", liked);
      const m = await like.evaluate((el) => {
        const s = getComputedStyle(el);
        const edit = el.closest('[data-testid^="card-file-"]')!.querySelector<HTMLElement>('[data-testid="button-edit-file"]')!;
        const open = el.closest('[data-testid^="card-file-"]')!.querySelector<HTMLElement>('[data-testid="button-view-file"]')!;
        return { bg: s.backgroundColor, frame: s.borderTopWidth === "0px" || s.borderTopColor === "rgba(0, 0, 0, 0)", color: s.color,
          h: el.getBoundingClientRect().height, editH: edit.getBoundingClientRect().height,
          // same footer row as "Megnyitás" (the icon buttons may wrap to the next row on a narrow card)
          dy: Math.abs((el.getBoundingClientRect().top + el.getBoundingClientRect().bottom) / 2 - (open.getBoundingClientRect().top + open.getBoundingClientRect().bottom) / 2) };
      });
      const where = `${vp.width} ${id} liked=${liked}`;
      expect(m.bg, `${where}: háttér nélküli`).toBe("rgba(0, 0, 0, 0)");
      expect(m.frame, `${where}: keret nélküli`).toBe(true);
      expect(Math.abs(m.h - m.editH), `${where}: magasság ${m.h} = szerkesztés ${m.editH}`).toBeLessThanOrEqual(0.5);
      expect(m.dy, `${where}: függőlegesen egy vonalban a Megnyitás gombbal`).toBeLessThanOrEqual(1);
      if (vp.width < 1024) expect(m.h, `${where}: ≥ 44 px`).toBeGreaterThanOrEqual(44);
      expect(m.color, `${where}: felirat`).toBe(liked === "true" ? "rgb(34, 100, 147)" : "rgb(36, 67, 93)");
    }
  }
});

for (const w of [1366, 390]) {
  test(`V10.1 kontraszt + V7 gombrendszer${w < 1024 ? " + V10.2 érintés" : ""}: minden fül ${w}`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: w, height: w < 1024 ? 844 : 768 });
    await page.emulateMedia({ colorScheme: "light" });
    await mockAll(page);
    const report: Record<string, string[]> = {};
    for (const tab of ADMIN_TAB_VALUES) {
      await openTab(page, tab);
      await expect(page.getByTestId("admin-page-title")).toHaveText(LABEL.get(tab)!.label);
      const problems = [...(await contrastProblems(page)), ...(await buttonProblems(page)), ...(w < 1024 ? await touchProblems(page) : [])];
      if (problems.length) report[tab] = problems.slice(0, 12);
    }
    expect(report, JSON.stringify(report, null, 1)).toEqual({});
  });
}

test("V10.3 nincs vízszintes kilógás 360 / 390 / 768 / 1024 / 1366 / 1920 px-en, egyik fülön sem", async ({ page }) => {
  test.setTimeout(300_000);
  await mockAll(page);
  const bad: string[] = [];
  for (const w of ALL_WIDTHS) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const tab of ADMIN_TAB_VALUES) {
      await openTab(page, tab);
      const ox = await overflowX(page);
      if (ox > 1) bad.push(`${w} ${tab}: ${ox}px`);
    }
  }
  expect(bad).toEqual([]);
});

/**
 * V9.1 (docs/specs/2026-12-01-admin-dizajn-ures.md): every visible empty-list sentence ("Még nincs…", "Nincs …") sits in the shared
 * `.ws-empty` block, centred and muted. --muted-foreground is the HSL mapping of --wa-muted (off by ≤ 2/255), both accepted.
 */
test("V9.1 üres állapot: minden fülön .ws-empty, középre igazított, halk", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.emulateMedia({ colorScheme: "light" });
  await mockAll(page);
  // Review #747: empty lists here (registered later = consulted first), so the file list, the improver and the backups render
  // their empty state too — the other tests keep the filled fixtures.
  for (const api of ["/api/html-files", "/api/admin/improved-files", "/api/admin/improvement-backups"]) {
    await page.route(`**${api}`, (route) => route.fulfill({ json: [] }));
  }
  const bad: string[] = [];
  const perTab = new Map<string, number>();
  let seen = 0;
  for (const tab of ADMIN_TAB_VALUES) {
    await openTab(page, tab);
    const r = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="admin-content"]') ?? document.body;
      const out: { text: string; inEmpty: boolean; align: string; color: string }[] = [];
      for (const el of root.querySelectorAll<HTMLElement>("p, div, h2, h3, h4")) {
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!.trim()).join(" ").trim();
        if (!/^(Még nincs|Nincs)/.test(own) || own.length > 160 || el.getBoundingClientRect().width === 0) continue;
        const s = getComputedStyle(el);
        out.push({ text: own.slice(0, 40), inEmpty: !!el.closest(".ws-empty"), align: s.textAlign, color: s.color });
      }
      return out;
    });
    seen += r.length;
    perTab.set(tab, r.length);
    for (const x of r) {
      if (!x.inEmpty || x.align !== "center" || !["rgb(61, 88, 115)", "rgb(62, 89, 117)"].includes(x.color)) {
        bad.push(`${tab}: „${x.text}” ws-empty=${x.inEmpty} align=${x.align} color=${x.color}`);
      }
    }
  }
  expect(seen, "legalább 8 üres állapot mérve (ne legyen üres mérés)").toBeGreaterThanOrEqual(8);
  // every tab whose list is empty under this fixture must actually be measured (a dropped .ws-empty cannot hide behind the total)
  const expected = ["files", "tags", "material-views", "workflows", "lesson-repair", "improve-materials", "improvement-backups",
    "emails", "email-debug", "parent-dashboard", "learners", "players"];
  expect(expected.filter((t) => !perTab.get(t)), "üres állapot nélküli fül a mérésben").toEqual([]);
  expect(bad, bad.join("\n")).toEqual([]);
});
