# KISFILM-NYELVI-SZEGMENS-OSSZEVONAS — fewer, tighter voice fragments in language clips

Owner decision 2026-12-12 (form): merge the fragments and cut the silence between them; first 3 samples to listen to (~0.3 USD).

## Problem (measured 2026-12-12)

The native-segment narration (`nativeSegmentSpeech`) voices every Hungarian and every foreign piece separately and joins them.
Clip b665ee1e:1: 9 steps → 96 voice calls, 75 of them at most 9 characters, each 0.7–1.0 s of audio because every TTS answer
carries its own leading/trailing silence. This made language clips 75–104 s long (root cause of the 75/76 s failures).

## Design

1. Merge: two foreign segments of the same language separated only by punctuation/whitespace (`[en]he[/en], [en]she[/en]`) are
   one native call (`he, she.`) — one articulation pause instead of two.
2. Trim: every part of a joined step loses its leading/trailing silence (ffmpeg `silenceremove` at both ends, −45 dB, 40 ms kept);
   the foreign parts keep the owner-approved 0.3 s pause before/after (`gapMs`) and their tempo.
3. Unmarked (non-language) narration is untouched (single call, no join).

## Acceptance

- [ ] RED: merged foreign call for punctuation-only gaps; `MP3_CONCAT_ARGS` trims a `trim: true` part; the joined parts are trimmed.
- [ ] 3 local samples (`kisfilm-nyelvi-ujrahang.mts --local`) for the owner to listen to before any re-voice of stored clips.
