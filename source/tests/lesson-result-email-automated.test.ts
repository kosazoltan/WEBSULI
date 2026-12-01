import { test } from "node:test";
import assert from "node:assert/strict";
import { isAutomatedClient } from "../shared/automated-client";

// EMAIL-FELBESZAKADT (docs/specs/2026-11-29-eredmeny-email-felbeszakadt.md 3. pont): a gépi kliens (saját Playwright-QA, botok,
// link-előnézet) „félbehagyva” pillanatképe nem indíthat levelet. A minták az élő Render-naplóból (2026-11-24–29) valók.
test("EMAIL-FELBESZAKADT: valódi böngészők NEM gépi kliensek", () => {
  for (const ua of [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  ]) assert.equal(isAutomatedClient(ua), false, ua);
});

test("EMAIL-FELBESZAKADT: HeadlessChrome, Playwright, botok, link-előnézetek gépi kliensek; hiányzó UA nem", () => {
  for (const ua of [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.7499.4 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) Playwright/1.50 Chrome/131.0",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 Chrome-Lighthouse",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
  ]) assert.equal(isAutomatedClient(ua), true, ua);
  assert.equal(isAutomatedClient(undefined), false);
  assert.equal(isAutomatedClient(""), false);
});
