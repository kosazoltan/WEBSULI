import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { QueryClient } from "@tanstack/query-core";

import * as bankLib from "../client/src/lib/quizBankUrl";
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
  assert.match(code, /queryKey: \[bankUrl\],[\s\S]{0,200}fetchQuizBank<QuizBankApi>\(bankUrl, signal\),[\s\S]{0,200}staleTime: 10 \* 60 \* 1000/);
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

/**
 * R5 (review PRRT_kwDOQlQ6gc6-i8QR): egy nem-ok válasz NEM kerülhet sikeres, üres bankként a 10 perces gyorsítótárba — a
 * lekérő dob, így a következő lekérés (visszanavigálás) a már helyreállt szerverhez fordul. Valódi QueryClient, a lapok opcióival.
 */
test("R5: HTTP 500/429 → a lekérő dob, nincs gyorsítótárazott adat, a következő lekérés újra a hálózathoz fordul", async () => {
  const realFetch = globalThis.fetch;
  const calls: { url: string; signal: unknown }[] = [];
  let status = 500;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), signal: init?.signal });
    const body = status === 200 ? { items: [{ id: 1 }] } : { error: "temporary" };
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    for (const failing of [500, 429]) {
      status = failing;
      const url = quizBankUrl("block-craft-quiz", 3);
      const opts = {
        queryKey: [url, failing],
        queryFn: ({ signal }: { signal: AbortSignal }) => bankLib.fetchQuizBank<{ items: { id: number }[] }>(url, signal),
        staleTime: 10 * 60 * 1000,
        gcTime: Infinity,
      };
      await assert.rejects(qc.fetchQuery(opts), new RegExp(String(failing)), `${failing}: a lekérő dob`);
      assert.equal(qc.getQueryData(opts.queryKey), undefined, `${failing}: nincs sikeres (üres) adat a gyorsítótárban`);
      status = 200;
      const before = calls.length;
      assert.deepEqual(await qc.fetchQuery(opts), { items: [{ id: 1 }] }, `${failing}: a helyreállt szerver bankja megjön`);
      assert.equal(calls.length, before + 1, `${failing}: a második lekérés a hálózathoz fordult`);
    }
    assert.ok(calls.every((c) => c.signal instanceof AbortSignal), "R6: a query signal-ja a fetch-hez jut");
    assert.ok(calls.every((c) => c.url === "/api/games/quiz-bank/block-craft-quiz?classroom=3"));
  } finally {
    qc.clear();
    globalThis.fetch = realFetch;
  }
});

test("R5/R6: mindkét lap a közös, hibára dobó lekérőt hívja a query signal-jával (nincs `{ items: [] }` hibaág)", () => {
  for (const page of ["../client/src/pages/BlockCraftQuiz.tsx", "../client/src/pages/TsunamiEscapeEnglish.tsx"]) {
    const code = read(page);
    assert.ok(/queryFn: \(\{ signal \}\) => fetchQuizBank<\w+>\(bankUrl, signal\),/.test(code), `${page}: közös lekérő + signal`);
    assert.ok(!/if \(!\w+\.ok\) return \{[^}]*items: \[\]/.test(code), `${page}: a HTTP-hiba nem üres bank`);
  }
});
