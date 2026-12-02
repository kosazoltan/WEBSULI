import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { quizBankUrl } from "../client/src/lib/quizBankUrl";

/**
 * Kérdésbank S2 (terv `docs/specs/2026-12-02-kerdesbank-s2.md`): a lapok az évfolyam-változatot kérik (`?classroom=N`), a
 * szerver 400-at adna minden nem 0–12 egész értékre — ilyenkor a teljes bank megy.
 */

test("R1: érvényes évfolyam → ?classroom=N; minden más → a paraméter nélküli teljes bank", () => {
  assert.equal(quizBankUrl("block-craft-quiz", 3), "/api/games/quiz-bank/block-craft-quiz?classroom=3");
  assert.equal(quizBankUrl("tsunami-english", 0), "/api/games/quiz-bank/tsunami-english?classroom=0");
  assert.equal(quizBankUrl("tsunami-english", 12), "/api/games/quiz-bank/tsunami-english?classroom=12");
  for (const bad of [null, undefined, Number.NaN, -1, 13, 1.5, Infinity]) {
    assert.equal(quizBankUrl("block-craft-quiz", bad as number | null), "/api/games/quiz-bank/block-craft-quiz", String(bad));
  }
  assert.equal(quizBankUrl("a b/c", 3), "/api/games/quiz-bank/a%20b%2Fc?classroom=3", "a játék-azonosító kódolva");
});

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("R2/R4: a Kockavadász az URL-képzőt kéri (kulcs = URL, 10 perc staleTime), a távoli ág nem szűr újra", () => {
  const code = read("../client/src/pages/BlockCraftQuiz.tsx");
  assert.match(code, /const bankUrl = quizBankUrl\("block-craft-quiz", userGrade\);/);
  assert.match(code, /queryKey: \[bankUrl\],[\s\S]{0,200}fetch\(bankUrl,[\s\S]{0,200}staleTime: 10 \* 60 \* 1000/);
  const remote = code.slice(code.indexOf("const remote = useMemo"), code.indexOf("const bank = useMemo"));
  assert.ok(remote.length > 0, "külön remote memo");
  assert.doesNotMatch(remote, /isPlayableQuestion/, "a szerver már szűrt");
  assert.match(remote, /\}, \[bankData\]\);/);
});

test("R3: a Szökőár az URL-képzőt kéri, a bank-bontás külön memo a válaszra", () => {
  const code = read("../client/src/pages/TsunamiEscapeEnglish.tsx");
  assert.match(code, /const bankUrl = quizBankUrl\("tsunami-english", userGrade\);/);
  assert.match(code, /queryKey: \[bankUrl\],/);
  assert.match(code, /const bankTiers = useMemo\(\(\) => splitBankItemsByTier\(quizBankResponse\?\.items\), \[quizBankResponse\]\);/);
});
