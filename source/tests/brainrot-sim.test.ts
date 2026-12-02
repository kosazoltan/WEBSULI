import assert from "node:assert/strict";
import test from "node:test";

import { medianOf, runSim, runSimSeeds, simSeeds, SIM_AVERAGE, SIM_STRONG, SIM_WEAK, SIM_YOUNG, type SimGameFactory, type SimPlayer } from "./support/game-sim";
import { createSimGame } from "../client/src/lib/brainRot/sim";
import { ROUND_MS } from "../client/src/lib/brainRot/core";
import { MAX_RETURNS_PER_RUN } from "../client/src/game-engine/play/questionDirector";

/**
 * J5a — a „Lény-aréna” szimulációs elfogadása (végrehajtás J5a 4., K.6; terv 6.2, J2, J3, J4, J6, J7): 20 seed
 * (`seedFrom("sim", "brain-rot-steal", i)`), a menet végéig (90 mp-es valós óra), a közös harness botjával: a bot
 * a legközelebbi lényt üldözi, elkapja, és a reakcióidő után a választott ketrecbe FUT (a válasz a beállás — ha a
 * reakció + az út nem fér az ablakba, lejárat). A J9 (2–5 perces menet) a J5b három fordulójával mérhető (a J5a menete
 * 90 mp — végrehajtás J5a döntései 8.).
 */

const GAME = "brain-rot-steal" as const;
const factory = (extra: Record<string, unknown> = {}): SimGameFactory => (o) => createSimGame({ ...o, ...extra });

const avg = runSimSeeds(factory(), SIM_AVERAGE, { gameId: GAME, seconds: 400 });

// SPEC-VÁLTOZÁS 2026-11-17 (terv 2026-11-17-brainrot-valaszido D5): a menet-óra a nyitott kérdés alatt áll, így a menet
// kérdés-óra szerinti hossza = 90 mp + a nyitott kérdések ideje (régi elvárás: pontosan 90 mp).
test("a menet a 90 mp-es menet-órával ér véget; a kérdések ideje ezen felül (D5)", () => {
  for (const r of avg) {
    assert.ok(r.durationSec >= ROUND_MS / 1000 - 0.05, `${r.durationSec} mp`);
    assert.ok(r.durationSec > ROUND_MS / 1000 + 5, `a kérdések ideje hozzáadódik: ${r.durationSec} mp`);
  }
  const g = createSimGame({ seed: 4, grade: 7, questions: true });
  runSim(() => g, SIM_AVERAGE, { seed: 4, seconds: 400 });
  assert.equal(g.done(), true);
  assert.equal(g.driver.remainingMs(), 0, "a menet-óra lefutott");
});

test("J2: kérdés/perc (SIM_AVERAGE, 20 seed medián) ≥ 8 — minden elkapás egy ketrec-kérdés", () => {
  const perMin = medianOf(avg.map((r) => r.stats.perMinute));
  assert.ok(perMin >= 8, `medián ${perMin.toFixed(2)} / perc`);
  // a 3–4. évfolyamos (lassabb) és a gyengébb játékosnál is
  const young = runSimSeeds(factory(), SIM_YOUNG, { gameId: GAME, seconds: 400, grade: 4 });
  assert.ok(medianOf(young.map((r) => r.stats.perMinute)) >= 8, "SIM_YOUNG ≥ 8 / perc");
  const weak = runSimSeeds(factory(), SIM_WEAK, { gameId: GAME, seconds: 400 });
  assert.ok(medianOf(weak.map((r) => r.stats.perMinute)) >= 8, "SIM_WEAK ≥ 8 / perc");
});

test("J3: a menet első 10 mp-e után nincs 12 mp-nél hosszabb kérdés nélküli szakasz; két indítás között ≥ 1,5 mp", () => {
  for (const players of [SIM_AVERAGE, SIM_WEAK, SIM_YOUNG]) {
    for (const r of runSimSeeds(factory(), players, { gameId: GAME, seconds: 400, grade: players === SIM_YOUNG ? 4 : 7 })) {
      assert.ok(r.stats.maxGapSec <= 12, `maxGap ${r.stats.maxGapSec}`);
      assert.ok(r.stats.minGapSec >= 1.5, `minGap ${r.stats.minGapSec}`);
    }
  }
});

test("J4: ismétlés — arány ≤ 30%, a hibázott tételek (medián) visszatérnek a 3.–6. kérdésként; a gyengébbnél ≤ 10 kérdésen belül", () => {
  for (const r of avg) assert.ok(r.stats.reviewShare <= 0.3 + 1e-9, `reviewShare ${r.stats.reviewShare}`);
  const within6 = medianOf(avg.map((r) => r.stats.reviewReturnWithin6));
  assert.ok(within6 >= 0.95, `3.–6. kérdésen belül: ${within6}`);
  const weak = runSimSeeds(factory(), SIM_WEAK, { gameId: GAME, seconds: 400 });
  assert.ok(medianOf(weak.map((r) => r.stats.reviewReturnWithin10)) >= 0.6);
});

test("J6: az új (nem ismétlő) kérdések bármely 40-es ablaka duplikátum nélküli (≥ 200 tételes forrás)", () => {
  for (const r of avg) {
    const fresh = r.stats.asked - r.stats.reviewsAsked;
    assert.equal(r.stats.freshWindow40Distinct, Math.min(40, fresh), `freshWindow40Distinct ${r.stats.freshWindow40Distinct} (${fresh} új)`);
  }
});

test("J7: elérhető tananyag-tételnél az első kérdés tananyag, utána a bank folytatja", () => {
  const material = [1, 2, 3].map((n) => ({ id: `m${n}`, prompt: `Tananyag ${n}?`, options: ["a", "b", "c", "d"], correctIndex: 0 }));
  const g = createSimGame({ seed: 5, grade: 7, questions: true, material });
  const r = runSim(() => g, SIM_STRONG, { seed: 5, seconds: 400 });
  const keys = g.askedKeys();
  assert.equal(r.stats.firstSource, "material");
  assert.deepEqual(keys.slice(0, 3), ["mat:m1", "mat:m2", "mat:m3"]);
  assert.ok(keys.slice(3).every((k) => k.startsWith("bank:")));
});

test("játszhatóság: a ketrec-kérdés nem büntet túl — az erős játékos szinte mindig, az átlagos a menetek többségében teljesíti a 10 lényt; a lejárat ritka", () => {
  const strong = runSimSeeds(factory(), SIM_STRONG, { gameId: GAME, seconds: 400 });
  assert.ok(strong.filter((r) => r.won).length >= 18, "az erős játékos szinte mindig nyer");
  const wins = avg.filter((r) => r.won).length / avg.length;
  assert.ok(wins >= 0.5, `átlagos nyerési arány ${wins}`);
  // A válasz = futás a ketrecig: az átlagos játékosnál a kérdések legfeljebb ~15%-a fut ki az időből.
  const timeoutShare = medianOf(avg.map((r) => r.stats.timeouts / Math.max(1, r.stats.asked)));
  assert.ok(timeoutShare <= 0.15, `lejárati arány medián ${timeoutShare.toFixed(2)}`);
});

test("K.6 kérdés nélkül (questions: false): a menet végigjátszható, és van vesztési feltétel (kevés lény a 90 mp végén)", () => {
  const noQ = runSimSeeds(factory(), SIM_AVERAGE, { gameId: GAME, seconds: 400, questions: false });
  assert.ok(noQ.every((r) => Math.abs(r.durationSec - 90) < 0.05), "minden menet a 90 mp végén zárul");
  assert.ok(noQ.every((r) => r.stats.asked === 0));
  // J5a 13. (review #485 K1/K2): a kérdés nélküli megtartás pontot ad, de győzelmet nem — a kérdés így sosem ront az esélyen.
  assert.ok(noQ.every((r) => !r.won), "kérdés nélkül nincs győzelem (a megtartás csak pont)");
  // Ügyetlen játékos (alig kormányoz): a 10 lény nem jön össze → vereség lehetséges.
  const clumsy: SimPlayer = { accuracy: 0.5, reactionMedianMs: 3000, skill: 0.03 };
  const lose = runSimSeeds(factory(), clumsy, { gameId: GAME, seconds: 400, questions: false });
  assert.ok(lose.some((r) => !r.won), "elveszíthető");
  // Üres kérdésforrás (terv 8.1): az elkapás közvetlenül számít, a játék megy.
  const empty = runSim(factory({ bankSize: 0 }), SIM_AVERAGE, { seed: 3, seconds: 400 });
  assert.equal(empty.stats.asked, 0);
  assert.ok(empty.won || empty.durationSec >= 89.9);
});

test("arany visszajátszás: fix seed + bot-bemenet → azonos végállapot és statisztika", () => {
  const a = createSimGame({ seed: 42, grade: 7, questions: true });
  const b = createSimGame({ seed: 42, grade: 7, questions: true });
  const ra = runSim(() => a, SIM_AVERAGE, { seed: 42, seconds: 400 });
  const rb = runSim(() => b, SIM_AVERAGE, { seed: 42, seconds: 400 });
  assert.deepEqual(ra, rb);
  assert.equal(a.hash(), b.hash());
});

test("C-56 / review #485: a mindig a jó ketrecet választó bot egyetlen kérdést sem ront el (átfutás nem választ)", () => {
  const perfect: SimPlayer = { accuracy: 1, reactionMedianMs: 2000, skill: 0.9 };
  const runs = runSimSeeds(factory(), perfect, { gameId: GAME, seconds: 400 });
  for (const r of runs) assert.equal(r.stats.wrong, 0, `téves válasz: ${r.stats.wrong}`);
});

test("review #485 B1: a döntés ELŐTT regisztrált (véletlen) válasz 0 — minden modellnél, emberi elengedéssel (150–500 ms), joystickkal és böködéssel", () => {
  for (const [player, grade] of [[SIM_AVERAGE, 7], [SIM_YOUNG, 4], [SIM_WEAK, 7], [SIM_STRONG, 7]] as const) {
    for (const input of ["stick", "tap"] as const) {
      for (const releaseMs of ["human", 500] as const) {
        let premature = 0;
        let asked = 0;
        for (const seed of simSeeds(GAME)) {
          const g = createSimGame({ seed, grade, questions: true, input, releaseMs });
          const r = runSim(() => g, player, { seed, seconds: 400 });
          premature += g.prematureAnswers();
          asked += r.stats.asked;
        }
        assert.ok(asked > 200, "érdemi minta");
        assert.equal(premature, 0, `${input}, elengedés ${releaseMs}: ${premature}/${asked} véletlen válasz`);
      }
    }
  }
});

test("review #485 Ú1: húzásos mód (az ujj a nyitáskor lent marad és mozdul) — a döntés előtti válasz 0, az ujj a lényen és 0,15 egységgel előtte", () => {
  for (const [player, grade] of [[SIM_AVERAGE, 7], [SIM_YOUNG, 4]] as const) {
    for (const dragLead of [0, 0.15]) {
      let premature = 0;
      let asked = 0;
      for (const seed of simSeeds(GAME)) {
        const g = createSimGame({ seed, grade, questions: true, input: "drag", dragLead });
        const r = runSim(() => g, player, { seed, seconds: 400 });
        premature += g.prematureAnswers();
        asked += r.stats.asked;
      }
      assert.ok(asked > 200, `érdemi minta (${asked})`);
      assert.equal(premature, 0, `húzás, előny ${dragLead}: ${premature}/${asked} véletlen válasz`);
    }
  }
});

test("review #485 K2: a gyengébb játékos kérdéssel is nyerhet néha (≥ 3/20), a 3–4. évfolyamos ≥ 12/20", () => {
  const weak = runSimSeeds(factory(), SIM_WEAK, { gameId: GAME, seconds: 400 });
  assert.ok(weak.filter((r) => r.won).length >= 3, `gyengébb: ${weak.filter((r) => r.won).length}/20`);
  const young = runSimSeeds(factory(), SIM_YOUNG, { gameId: GAME, seconds: 400, grade: 4 });
  assert.ok(young.filter((r) => r.won).length >= 12, `3–4. évf.: ${young.filter((r) => r.won).length}/20`);
});

test("review #485 Ú4: a győzelem a pontossággal monoton nem csökken (20 / 45 / 75 / 95%) minden évfolyamsávban (tűrés 1/20)", () => {
  // A reviewer `mono.ts` modelljei: évfolyamsávonként reakcióidő és ügyesség, csak a pontosság változik.
  for (const [grade, reactionMedianMs, skill] of [[4, 3500, 0.7], [7, 2800, 0.8], [11, 2400, 0.85]] as const) {
    const wins = [0.2, 0.45, 0.75, 0.95].map(
      (accuracy) => runSimSeeds(factory(), { accuracy, reactionMedianMs, skill }, { gameId: GAME, seconds: 400, grade }).filter((r) => r.won).length,
    );
    for (let i = 1; i < wins.length; i++) {
      assert.ok(wins[i]! >= wins[i - 1]! - 1, `${grade}. évf.: győzelem a pontossággal ${wins.join(" / ")} (nem csökkenhet)`);
    }
    assert.ok(wins[3]! > wins[0]!, `${grade}. évf.: a pontosság számít (${wins.join(" / ")})`);
  }
});

/**
 * Review #485 K1 + J5a 23. (kanban #95): kupon módban a kimerülést és az ismétlést a közös director kupon-ága kezeli
 * (D-J1a-10 / D-J1a-16). A kivett lapi tartalék (`couponRepeat.ts`) és a `brainrot-coupon-repeat.test.ts` elvárásai
 * ide kerültek (a megfeleltetés a végrehajtási fájl J5a 23. pontjában és a jelentésben).
 */
/**
 * A hibázott tétel elérte-e a közös menetközi visszatérési plafont (csak a VALÓDI ismétlések — `isReview` — számítanak).
 * Csak KUPON módban érvényes (kanban #141, review #485 L9): a kupon-menet elvárásainak kivétele — kupon nélküli szimuláció
 * elvárásaként ne használd.
 */
function returnCapReached(out: readonly { key: string; isReview: boolean }[], i: number): boolean {
  const key = out[i]!.key;
  return out.slice(0, i + 1).filter((x) => x.key === key && x.isReview).length >= MAX_RETURNS_PER_RUN;
}

test("J5a 23. kivétel: csak a valódi ismétlés számít a plafonba — a kupon-körbeforgás 3. előfordulása még ellenőrzött hiba", () => {
  // 3 tételes körbeforgás: a „b” harmadszor jön elő ismétlés NÉLKÜL (a „legrégebben feltett” körben), és hibás.
  const rotation = [
    { key: "mat:a", isReview: false }, { key: "mat:b", isReview: false }, { key: "mat:c", isReview: false },
    { key: "mat:a", isReview: false }, { key: "mat:b", isReview: false }, { key: "mat:c", isReview: false },
    { key: "mat:a", isReview: false }, { key: "mat:b", isReview: false },
  ];
  assert.equal(returnCapReached(rotation, 7), false, "a 3. előfordulás ismétlés nélkül: a hiba ellenőrzött (nem kivétel)");
  // Két valódi menetközi ismétlés után a plafon elérve.
  const capped = [
    { key: "mat:x", isReview: false }, { key: "mat:y", isReview: false }, { key: "mat:x", isReview: true },
    { key: "mat:y", isReview: false }, { key: "mat:x", isReview: true },
  ];
  assert.equal(returnCapReached(capped, 4), true, "két valódi ismétlés után kivétel");
});

const couponLesson = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `lecke-${i}`, prompt: `Lecke-kérdés ${i}?`, options: [`jó${i}`, `b${i}`, `c${i}`, `d${i}`], correctIndex: i % 4 }));

test("review #485 K1: kupon módban 8 / 5 / 3 tételes leckével sem fogy el a kérdés (nincs kérdés nélküli megtartás), és a győzelmi arány nem rosszabb a kupon nélkülinél", () => {
  for (const [player, grade] of [[SIM_AVERAGE, 7], [SIM_YOUNG, 4]] as const) {
    const plain = runSimSeeds(factory(), player, { gameId: GAME, seconds: 400, grade }).filter((r) => r.won).length;
    for (const n of [8, 5, 3]) {
      let wins = 0;
      for (const seed of simSeeds(GAME)) {
        const g = createSimGame({ seed, grade, questions: true, coupon: true, material: couponLesson(n) });
        const r = runSim(() => g, player, { seed, seconds: 400, grade });
        if (r.won) wins += 1;
        assert.equal(g.state().direct, 0, `${n} tétel, seed ${seed}: kérdés nélküli megtartás`);
        const keys = g.askedKeys();
        assert.ok(keys.length >= 10, `${n} tétel: ${keys.length} kérdés`);
        // SPEC-VÁLTOZÁS 2026-11-17 (J5a 23.): az ismétlés az EREDETI kulcs (`mat:lecke-<i>`, a régi tartalék `…#ism<n>`-t adott)
        // — szigorúbb: a közvetlen ismétlést a pontos kulcs méri.
        assert.ok(keys.every((k) => /^mat:lecke-\d+$/.test(k)), "csak a lecke anyaga, eredeti kulccsal");
        for (let i = 1; i < keys.length; i++) {
          assert.notEqual(keys[i], keys[i - 1], `${n} tétel, seed ${seed}: közvetlen ismétlés (${keys.slice(Math.max(0, i - 2), i + 1).join(" | ")})`);
        }
      }
      assert.ok(wins >= plain, `${n} tétel: kuponnal ${wins}/20, kupon nélkül ${plain}/20`);
    }
  }
});

test("J5a 23. (a kivett `couponRepeat` elvárásai a közös szabállyal): a hibázott tétel visszajön, minden lecke-tétel sorra kerül, a forrás `coupon`", () => {
  for (const [player, grade] of [[SIM_AVERAGE, 7], [SIM_YOUNG, 4], [SIM_WEAK, 7]] as const) {
    for (const n of [8, 5, 3]) {
      let missed = 0;
      for (const seed of simSeeds(GAME)) {
        const g = createSimGame({ seed, grade, questions: true, coupon: true, material: couponLesson(n) });
        runSim(() => g, player, { seed, seconds: 400, grade });
        const out = g.outcomes();
        // (régi: „kimerüléskor előbb a hibázott”, „a hibázott a következő körben jön”) — a közös szabály a hibázott tételt
        // menet közben (3.–6. kérdésként, ≤ 30% ismétléssel) vagy a kimerülés utáni körben hozza vissza: legfeljebb
        // min(2n, 10) kérdés múlva (mérve, 20 seed × 3 modell: 3 tételnél ≤ 3, 5 tételnél ≤ 6, 8 tételnél ≤ 10).
        // Kimondott kivétel („nem volt rá ideje visszajönni”): ha a hiba után a menetből kevesebb mint `within` MEGVÁLASZOLT
        // kérdés maradt — a menet végén megszakított (aborted) kérdés nem számít bele (review, 80 új seeden: a régi ablak
        // ezt beszámította, és 3 esetben hamisan bukott; a javított ablakkal 80 seed × 7 modell × 3 / 5 / 8 tétel: 0 bukás).
        // Ami a menetben visszajöhetett volna, annak vissza kell jönnie.
        const within = Math.min(2 * n, 10);
        out.forEach((o, i) => {
          if (o.result !== "wrong" && o.result !== "timeout") return;
          if (out.slice(i + 1).filter((x) => x.result !== "aborted").length < within) return;
          // Második kimondott kivétel (a közös szabály szerint): a tétel menetenként legfeljebb `MAX_RETURNS_PER_RUN` (2)-szer
          // tér vissza ismétlésként (questionDirector.ts) — ha a hiba előtt már ennyiszer visszajött, a garancia nem él (a
          // tétel a „legrégebben feltett” körben jön újra). Mérve: a válaszidő-javítás + #483 után seed 2111097167, 8 tétel:
          // a 3. hiba után 12 kérdés múlva. A plafon alatt a ≤ min(2n, 10) mérce változatlan.
          // Csak a VALÓDI menetközi ismétlések számítanak (a director `returns`-e, questionDirector.ts) — a kupon-körbeforgás
          // („legrégebben feltett”) előfordulása nem (review: a tág, összes-előfordulásos feltétel gyengítés volt).
          if (returnCapReached(out, i)) return;
          missed += 1;
          const back = out.slice(i + 1).findIndex((x) => x.key === o.key);
          assert.ok(back >= 0 && back + 1 <= within, `${n} tétel, seed ${seed}: a hibázott ${o.key} (${i + 1}.) ${back < 0 ? "nem jött vissza" : `${back + 1} kérdés múlva jött`}`);
        });
        // (régi: „utána a legrégebben látott”) — körforgás. SPEC-VÁLTOZÁS 2026-11-17 (J5a 23.) — LAZÍTÁS, nem egyenértékű: a
        // régi tartalék ≥ 2n kérdésnél minden tételt kétszer adott; a közös szabály ismétlési helyei (≤ 30%) a HIBÁZOTT
        // tételekre mennek, ezért a jól megválaszolt tétel később kerül újra sorra. Az új állítás: minden tétel sorra kerül
        // (≥ n kérdésnél), ≥ 3n kérdésnél kétszer, és egy tétel két feltevése között ≤ 2n kérdés (mérve, 20 seed × 3 modell:
        // 3 tételnél ≤ 3, 5 tételnél ≤ 7, 8 tételnél ≤ 12). 8 tételnél a „≥ 3n = 24 kérdés” egy 13–20 kérdéses menetben sosem
        // jön össze, ott ez a rész üres — a két feltevés közti ≤ 2n rés viszont ott is mér.
        const keys = g.askedKeys();
        for (let i = 0; i < n; i++) {
          const at = keys.flatMap((k, j) => (k === `mat:lecke-${i}` ? [j] : []));
          if (keys.length >= n) assert.ok(at.length >= 1, `${n} tétel, seed ${seed}: a ${i}. tétel nem került sorra`);
          if (keys.length >= 3 * n) assert.ok(at.length >= 2, `${n} tétel, seed ${seed}: a ${i}. tétel csak egyszer`);
          for (let j = 1; j < at.length; j++) assert.ok(at[j]! - at[j - 1]! <= 2 * n, `${n} tétel, seed ${seed}: a ${i}. tétel ${at[j]! - at[j - 1]!} kérdés múlva jött újra`);
        }
        // D-J1a-16: az ismétlés is kupon-forrású tétel (a tartalék `material`-ra eshetett vissza).
        assert.ok(g.director.stats(g.simTimeMs()).firstSource === "coupon", `${n} tétel: első forrás`);
      }
      assert.ok(missed > 0, `${n} tétel: érdemi minta (hibázott tétel)`);
    }
  }
});

test("J5a 23. (régi: „egy tételnél ugyanaz”, „üres készletnél nincs ismétlés”): 1 tételes kupon-lecke — mindig van kérdés (ugyanaz); 0 tétel és üres forrás — kérdés nélküli megtartás", () => {
  const one = createSimGame({ seed: 7, grade: 7, questions: true, coupon: true, material: couponLesson(1) });
  runSim(() => one, SIM_AVERAGE, { seed: 7, seconds: 400, grade: 7 });
  assert.equal(one.state().direct, 0, "1 tétel: nincs kérdés nélküli megtartás");
  assert.ok(one.askedKeys().length >= 10 && one.askedKeys().every((k) => k === "mat:lecke-0"), "1 tétel: ugyanaz ismétlődik");
  // Valódi forráshiány (0 lecke-tétel, üres bank): a játék kérdés nélkül megy, az elkapás közvetlenül megmarad.
  const none = createSimGame({ seed: 7, grade: 7, questions: true, coupon: true, material: [], bankSize: 0 });
  runSim(() => none, SIM_AVERAGE, { seed: 7, seconds: 400, grade: 7 });
  assert.equal(none.askedKeys().length, 0);
  assert.ok(none.state().direct > 0, "0 tétel: kérdés nélküli megtartás");
});

test("review #485 (Vercel 4597845275): ha a vadász a nyitáskor egy ketrec peremén áll, a bot így is válaszol (a lejárat nem nő), idő előtti válasz nincs", () => {
  for (const [player, grade] of [[SIM_AVERAGE, 7], [SIM_YOUNG, 4], [SIM_STRONG, 7]] as const) {
    for (const input of ["stick", "tap", "drag"] as const) {
      const run = (startInCageZone: boolean) => {
        let timeouts = 0;
        let premature = 0;
        let asked = 0;
        for (const seed of simSeeds(GAME)) {
          const g = createSimGame({ seed, grade, questions: true, input, startInCageZone });
          const r = runSim(() => g, player, { seed, seconds: 400, grade });
          timeouts += r.stats.timeouts;
          premature += g.prematureAnswers();
          asked += r.stats.asked;
        }
        return { timeouts, premature, asked };
      };
      const base = run(false);
      const edge = run(true);
      assert.equal(edge.premature, 0, `${input}: idő előtti válasz a peremről`);
      // A javítás nélkül (mérve): átlagos bökésnél 75 lejárat a 14 helyett.
      assert.ok(edge.timeouts <= base.timeouts + 3, `${input}: lejárat a peremről ${edge.timeouts}/${edge.asked}, alap ${base.timeouts}/${base.asked}`);
    }
  }
});

/* J5b-1 — rivális tolvaj (terv `docs/specs/2026-12-02-j5b1-brainrot-rivalis.md`, R4 / R7): a rivális mellett is nyerhető. */
type RivalRun = ReturnType<typeof createSimGame>;
function rivalRuns(player: SimPlayer, extra: Record<string, unknown> = {}) {
  const games: RivalRun[] = [];
  const f: SimGameFactory = (o) => {
    const g = createSimGame({ ...o, ...extra, rival: true });
    games.push(g);
    return g;
  };
  const runs = runSimSeeds(f, player, { gameId: GAME, seconds: 400, ...(extra.questions === false ? { questions: false } : {}) });
  return { runs, steals: games.map((g) => g.state().rival?.caught ?? -1) };
}

test("J5b-1 rivális: az erős játékos ≥ 17/20, az átlagos ≥ 50% győzelem; a rivális minden menetben lop", () => {
  const strong = rivalRuns(SIM_STRONG);
  const avgR = rivalRuns(SIM_AVERAGE);
  const sw = strong.runs.filter((r) => r.won).length;
  const aw = avgR.runs.filter((r) => r.won).length;
  assert.ok(sw >= 17, `erős: ${sw}/20 (rivális zsákmány: ${strong.steals.join(",")})`);
  assert.ok(aw >= 10, `átlagos: ${aw}/20 (rivális zsákmány: ${avgR.steals.join(",")})`);
  assert.ok(avgR.steals.every((n) => n >= 1), `a rivális minden menetben lop: ${avgR.steals.join(",")}`);
});

test("J5b-1 rivális: a gyengébb játékos ellen a rivális néha nyer (vereség a rivális miatt), kérdés nélkül is lop", () => {
  const weak = rivalRuns(SIM_WEAK);
  assert.ok(weak.runs.some((r) => !r.won), "elveszíthető a rivális ellen");
  // Review #485 K2 a rivális mellett is: a gyengébb néha nyer (≥ 3/20), a 3–4. évfolyamos ≥ 12/20.
  const ww = weak.runs.filter((r) => r.won).length;
  assert.ok(ww >= 3, `gyengébb rivális mellett: ${ww}/20 (zsákmány: ${weak.steals.join(",")})`);
  const young = rivalRuns(SIM_YOUNG, { grade: 4 });
  const yw = young.runs.filter((r) => r.won).length;
  assert.ok(yw >= 12, `3–4. évf. rivális mellett: ${yw}/20`);
  const noQ = rivalRuns(SIM_AVERAGE, { questions: false });
  assert.ok(noQ.runs.every((r) => Math.abs(r.durationSec - 90) < 0.05), "a kérdés nélküli menet a 90 mp végén zárul");
  assert.ok(noQ.steals.every((n) => n >= 1), `kérdés nélkül is lop: ${noQ.steals.join(",")}`);
});

test("J5b-1 rivális: arany visszajátszás (fix seed) — azonos végállapot", () => {
  const a = createSimGame({ seed: 42, grade: 7, questions: true, rival: true });
  const b = createSimGame({ seed: 42, grade: 7, questions: true, rival: true });
  const ra = runSim(() => a, SIM_AVERAGE, { seed: 42, seconds: 400 });
  const rb = runSim(() => b, SIM_AVERAGE, { seed: 42, seconds: 400 });
  assert.deepEqual(ra, rb);
  assert.equal(a.hash(), b.hash());
});

/* J5b-2 — Visszalopás-párbaj (terv `docs/specs/2026-12-02-j5b2-brainrot-visszalopas.md`): a rivális mellett a párbaj
 * előfordul és megnyerhető (mért 2026-12-02, STEAL_BACK_RANGE 0,5: erős 6/20 menet, 8 párbaj, 8 nyert; átlagos 4/20, 3 nyert). */
test("J5b-2 visszalopás: az erős és az átlagos játékos menetei közt van párbaj, és a jó válasz visszaszerzi a lényt", () => {
  for (const [player, minRuns, minWon] of [[SIM_STRONG, 4, 2], [SIM_AVERAGE, 2, 1]] as const) {
    const games: ReturnType<typeof createSimGame>[] = [];
    runSimSeeds((o) => {
      const g = createSimGame({ ...o, rival: true });
      games.push(g);
      return g;
    }, player, { gameId: GAME, seconds: 400 });
    const d = games.map((g) => g.stealBacks());
    const runsWithDuel = d.filter((x) => x.duels > 0).length;
    const won = d.reduce((a, x) => a + x.won, 0);
    assert.ok(runsWithDuel >= minRuns, `párbajos menetek: ${runsWithDuel}/20 (${d.map((x) => x.duels).join(",")})`);
    assert.ok(won >= minWon, `visszaszerzett lények: ${won}`);
  }
});

/* J5b-3 — Arany lény (terv `docs/specs/2026-12-02-j5b3-brainrot-arany-leny.md`): rivális mellett menetenként ≥ 3 születik
 * (20 s világidő-ritmus, a kérdés alatti lassítással a 90 s menetben 3–4), és a kérdése a megemelt sávból jön. */
test("J5b-3 Arany lény: menetenként ≥ 3 születik, és van hozzá megemelt sávú kérdés", () => {
  const games: ReturnType<typeof createSimGame>[] = [];
  runSimSeeds((o) => {
    const g = createSimGame({ ...o, rival: true });
    games.push(g);
    return g;
  }, SIM_AVERAGE, { gameId: GAME, seconds: 400 });
  const gs = games.map((g) => g.golden());
  assert.ok(gs.every((x) => x.spawned >= 3), `születések: ${gs.map((x) => x.spawned).join(",")}`);
  assert.ok(gs.filter((x) => x.asked > 0).length >= 10, `megemelt sávú kérdés: ${gs.map((x) => x.asked).join(",")}`);
});
