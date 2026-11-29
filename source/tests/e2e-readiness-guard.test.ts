/**
 * E2E készenléti őr (docs/specs/2026-11-29-lanc-gyokerok.md, 3. kategória; a vezérlő mérése 2026-11-29): a lesson-design
 * „billentyűs fókusz” teszt a teljes, soros UI-futásban (terhelés alatt) bukott — a hibakép a lusta „Betöltés…” képernyőt
 * mutatta: a Tab-ciklus a megjelenés ELŐTT futott (egyedül 16/16 zöld). A `document.fonts.ready` NEM készenléti jel.
 * Szabály: `page.goto(...)` után az első billentyű- / egérművelet vagy `document.activeElement` / `getComputedStyle` /
 * `getBoundingClientRect` mérés előtt kell egy auto-váró készenléti lépés (`toBeVisible`, `toHaveCount`, `waitFor…`,
 * `expect.poll`, `.click()` …). Új találat → a teszt bukik: a javítás a készenléti várakozás, nem a lista bővítése.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const READY = /toBeVisible|toBeHidden|waitFor|toHaveAttribute|toHaveCount|toContainText|toHaveText|toHaveCSS|toHaveValue|toBeEnabled|toBeChecked|toHaveURL|toBeAttached|expect\.poll|\.click\(|\.fill\(|\.check\(|\.hover\(|\.tap\(|\.focus\(|\.press\(/;
const ACT = /page\.keyboard\.|page\.mouse\.|activeElement|getComputedStyle|getBoundingClientRect/;
/** Ismert, máshol (külön PR-ban) javított helyek — a beolvadás után törlendő. */
const PENDING: Record<string, string> = {
  "lesson-design.spec.ts": "PR #683 (feat/admin-dizajn) várakozik a .fusion-tabs kijelölt fülére a Tab-ciklus előtt",
};

export function readinessViolations(src: string): { goto: number; line: number; text: string }[] {
  const out: { goto: number; line: number; text: string }[] = [];
  let open: number | null = null;
  src.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trim();
    if (l.startsWith("//") || l.startsWith("*")) return;
    if (/page\.goto\(/.test(l)) { open = i + 1; return; }
    if (open === null) return;
    // függvény- / tesztblokk-határ: a goto hatóköre véget ért (pl. segédfüggvény végén álló goto)
    if (/^(\}|\}\);|test(\.\w+)?\(|it\(|async function |function |const \w+ = async)/.test(l)) { open = null; return; }
    // a lokátor `.evaluate` auto-vár az elemre — az készenléti jel
    const l2 = l.replace(/(?:locator|getBy\w+)\([^)]*\)(?:\.\w+\([^)]*\))*\.evaluate\(/g, "READY_LOCATOR_EVALUATE(");
    const a = ACT.exec(l2.replace(/READY_LOCATOR_EVALUATE\([^;]*$/, "")); const r = READY.exec(l2) ?? /READY_LOCATOR_EVALUATE/.exec(l2);
    if (a && (!r || a.index < r.index)) { out.push({ goto: open, line: i + 1, text: l.slice(0, 120) }); open = null; return; }
    if (r) open = null;
  });
  return out;
}

describe("e2e készenléti őr", () => {
  it("a detektor: goto → Tab-ciklus készenlét nélkül bukik; toBeVisible / fonts.ready-t követő toHaveCount után nem", () => {
    assert.equal(readinessViolations('await page.goto("/x");\nawait page.evaluate(() => document.fonts.ready);\nawait page.keyboard.press("Tab");').length, 1);
    assert.equal(readinessViolations('await page.goto("/x");\nawait expect(page.locator(".t")).toBeVisible();\nawait page.keyboard.press("Tab");').length, 0);
    assert.equal(readinessViolations('await page.goto("/x");\nawait page.evaluate(() => localStorage.clear());\nawait page.mouse.wheel(0, 3);').length, 1);
    assert.equal(readinessViolations('await page.goto("/x");\nconst c = await page.locator("[data-x]").evaluate(e => getComputedStyle(e).color);').length, 0);
    assert.equal(readinessViolations('  await page.goto("/x");\n}\nconst press = async (page) => { await page.keyboard.press("Tab"); };').length, 0);
  });
  it("minden *.spec.ts: goto után az első interakció / mérés előtt készenléti várakozás", () => {
    const bad: string[] = [];
    for (const f of readdirSync(DIR).filter((n) => n.endsWith(".spec.ts")).sort()) {
      if (PENDING[f]) continue;
      for (const v of readinessViolations(readFileSync(DIR + f, "utf8"))) bad.push(`${f}:${v.line} (goto: ${v.goto}) ${v.text}`);
    }
    assert.deepEqual(bad, []);
  });
});
