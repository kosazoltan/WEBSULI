# KISFILM-HOSSZ-UTOLAGOS-ROVIDITES — post-voice shortening of a code clip that exceeds 75 s

Owner decision 2026-12-12 (form): "ha a natív hanggal hosszabb lesz, a narráció automatikusan rövidüljön, és utána újra próbáljuk
ezt a 25-öt" — then the kisfilm backfill round 3 runs with a 10 USD cap.

## Problem (measured)

- Native re-voice 2026-12-12 (`kisfilm-nyelvi-ujrahang.mts --write`): 229 clips done, **25 failed**, every one with
  `steps: A kisfilm legfeljebb 75 mp lehet (most 76–104 mp)` — AFTER the paid voice. The native foreign segments are slower than
  the narrator, so the pre-voice estimate (`estimateNarrationMs`, Hungarian narrator model) under-predicts, and the re-voice path
  runs with `fitNarration: false` (the stored script is never shortened).
- Backfill analysis 12-02: 38 of 164 failed chapters were `> 75 s` as well.

## Decision / design

1. `makeChapterCodeClip` measures the final (tempo-adjusted) total. If it is above `CODE_CLIP_LIMITS.totalMs` and the length retry
   is allowed, the narration is shortened ONCE with the existing `shortenCodeSays` (same validator, language marks kept, never
   longer) to a per-step character budget scaled by `CODE_CLIP_TARGET_MS / measured` (with a 0.95 safety factor), and the chapter is
   voiced again from the shortened script (one retry, no recursion).
2. The shortening chat is `opts.shortenChat` (the re-voice passes the real text model, its `deps.chat` is the stored-answer stub),
   otherwise `deps.chat`.
3. Cost: one cheap text call + one more voice of the chapter, only for a chapter that would otherwise fail after a paid voice.
   The stats of both passes are summed (`speeches`, `ttsUsd`, `chats`, …) so the caller books the real spend.
4. When the shortening is rejected (null) or the retry is still too long, the original failure stands (no silent truncation).

## Acceptance

- [ ] RED unit test: a stubbed chapter whose first voice is 90 s gets shortened and re-voiced to ≤ 75 s; the clip is returned
      and the stats count both voice passes.
- [ ] The retry happens at most once; a rejected shortening keeps the 75 s problem.
- [ ] Re-voice of the 25 failed clips (owner: ~4–5 USD, within the 40 USD cap), then backfill round 3 (10 USD cap).

## Kiegészítés — nyelvi kisfilm 90 s (tulajdonosi döntés 2026-12-12 20:1x, űrlap)

Mért: a rövidítés és a visszajelzéses 2. próba után 7 nyelvi kisfilm maradt 75–104 s-on (a natív szegmensek lassabbak).
Döntés: a nyelvi kisfilm (legalább egy lépésében natív szegmens, `langSpans`) hosszkorlátja **90 s**; a többi kisfilmé marad 75 s.
`CODE_CLIP_LIMITS.totalMsLang = 90_000`, `codeClipMaxMs(clip)`; a séma-kapu és az utólagos rövidítés küszöbe ezt használja.
Utána a 7 maradék újrapróbája (~1 USD, a 40 USD-s kereten belül).

## Kiegészítés 2 — minden kisfilm legfeljebb 110 s (tulajdonosi utasítás 2026-12-12 #394, felülírja a 90/75 s-os bontást)

- Az alaplogika: a kódos kisfilm hosszkorlátja **110 s** minden kisfilmre (`CODE_CLIP_LIMITS.totalMs = 110_000`); a nyelvi/nem nyelvi
  bontás megszűnik. A mesélő-tempó célja (73 s) és a hang előtti rövidítési küszöb (84 s becslés) változatlan: a szokásos kisfilm
  továbbra is ~75 s körül marad, a 110 s csak a bukást szünteti meg.
- Gyökérok (75/76 s-os két kisfilm, mérve a naplókból): (1) a natív szegmenses hang minden magyar/idegen darabot külön szintetizál
  (b665ee1e:1 — 9 lépés, 96 hanghívás, ebből 75 legfeljebb 9 karakteres, darabonként ~0,7–1,0 s hang a szünetekkel), a hosszbecslés
  ezt nem számolja; (2) a rövidítést elutasította a kód (d1c9241f:6: a rövidített szövegből kimaradt a nyelvi jelölés, nyelvkapu 0 → 4;
  b665ee1e:1: az ok akkor még nem volt naplózva); (3) a későbbi körök el sem jutottak hozzájuk: a költségelőszűrés (legrosszabb eset
  2 × 3 × becslés) a plafonnál megállította a futást, miután minden kör elején a mindig bukó 104 s-os 1e0ad2ee:0 próbálkozott.
