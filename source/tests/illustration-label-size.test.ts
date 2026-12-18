import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeIllustration } from "../shared/illustration-svg";

function render(content: string, display: boolean) {
  const result = sanitizeIllustration(`<svg viewBox="0 0 800 520">${content}</svg>`, { display });
  assert.ok(result.ok);
  return result.svg;
}

test("A mobilon éppen túl kicsi felirat csak megjelenítéskor nő, helyben marad", () => {
  const label = '<text x="485" y="188" font-size="30" fill="#0f172a">Olümposz</text>';
  assert.match(render(label, false), /font-size="30"/);
  const shown = render(label, true);
  assert.match(shown, /x="485" y="188" font-size="32"/);
  assert.match(shown, />Olümposz<\/text>/);
  const second = sanitizeIllustration(shown, { display: true });
  assert.ok(second.ok);
  assert.equal(second.svg, shown);
});

test("Az osztás számjegyei közt marad hely, az oszlopok és az értékek nem mozdulnak", () => {
  const row = [3, 0, 4].map((n, i) => `<text x="${320 + 50 * i}" y="305" font-size="80" fill="#1d4ed8">${n}</text>`).join("");
  assert.equal(render(row, false).match(/font-size="80"/g)?.length, 3);
  const shown = render(row, true);
  const values = [...shown.matchAll(/<text x="(\d+)" y="305" font-size="(\d+)"[^>]*>(\d)<\/text>/g)];
  assert.deepEqual(values.map((m) => [Number(m[1]), Number(m[3])]), [[320, 3], [370, 0], [420, 4]]);
  for (const m of values) assert.ok(Number(m[2]) >= 32 && Number(m[2]) * 0.72 < 50);
  const second = sanitizeIllustration(shown, { display: true });
  assert.ok(second.ok);
  assert.equal(second.svg, shown);
});

test("Az eltérő sor, tág térköz, transzformáció és összetett felirat érintetlen", () => {
  const content = '<text x="100" y="200" font-size="80">1</text><text x="150" y="300" font-size="80">2</text>' +
    '<text x="400" y="200" font-size="80">3</text><text x="50" y="100" transform="translate(1 1)" font-size="30">A</text>' +
    '<text x="50" y="400" font-size="30"><tspan>B</tspan></text>';
  assert.equal(render(content, true), render(content, false));
});
