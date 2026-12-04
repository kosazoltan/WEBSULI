import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// GH-COST-GUARD v2 (docs/specs/2026-12-02-gh-cost-guard-ci.md, R5.7): Windows-futó csak írásos indoklással és csak main-en —
// a fejlesztő gép maga Windows x64, a natív próbát a helyi gate:push végzi (doctor:arch, C-38 kivétel). A CI-ben nincs Windows.
const ci = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r', '');
const prePush = readFileSync(new URL('./pre-push-gate.mjs', import.meta.url), 'utf8');
test('a CI-ben nincs Windows / macOS futó és nincs natív-arch job', () => {
  assert.doesNotMatch(ci, /runs-on:\s*(?:windows|macos)/);
  assert.doesNotMatch(ci, /\n  native-arch:\n/);
});
test('a natív x64 próba helyben fut: a pre-push kapu a native-arch tesztet és a doctor:arch-ot kezeli', () => {
  assert.match(prePush, /NATIVE_ARCH_TEST = 'native-arch\.test\.ts'/);
  assert.match(prePush, /'doctor:arch'/);
});
