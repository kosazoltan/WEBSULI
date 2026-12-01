/**
 * EMAIL-FELBESZAKADT (docs/specs/2026-11-29-eredmeny-email-felbeszakadt.md 3. pont): gépi kliens felismerése a user-agentből —
 * fej nélküli böngésző (saját Playwright-QA: `HeadlessChrome`), automatizáló keretrendszer, keresőrobot, link-előnézet, mérőeszköz.
 * A „félbehagyva” pillanatkép ilyen kliensről nem indít levelet (mért: 2026-11-29-én 2 levél a saját QA-futásból). Hiányzó UA nem
 * számít gépinek (a régi / szigorú adatvédelmű kliens eredménye nem veszhet el).
 */
const AUTOMATED_UA = /HeadlessChrome|Playwright|Puppeteer|PhantomJS|Selenium|WebDriver|Lighthouse|externalhit|bot\b|bot\/|crawler|spider/i;

export function isAutomatedClient(userAgent: string | undefined | null): boolean {
  return !!userAgent && AUTOMATED_UA.test(userAgent);
}
