# Terv: kisfilm — a szereplők ne mutatkozzanak be minden kisfilm elején

Tulajdonosi kérés 2026-11-29 (a gyerekek kérték): a kisfilmekben a szereplők (Bodza, Zsófi és Marci) ne mutatkozzanak be minden
kisfilm elején. Csak előre: a meglévő kisfilmeket NEM gyártjuk újra (`CLIP_PROMPT_VERSION` változatlan).

## Megoldás

- Forgatókönyv-prompt (`server/lesson-clips.ts`, közös szabályok): a szereplők ne mutatkozzanak be, a mesélő se mutassa be őket.
- Kapu (`shared/lesson-clip.ts`, `clipDraftProblems`): `CLIP_SELF_INTRO` minta — bemutatkozó mondat („én … vagyok”, „a nevem”,
  „Ő itt …”, „bemutatom”) hibának számít, a meglévő javító kör kijavíttatja.

## Elfogadás

- Teszt: 4 bemutatkozó mondat bukik, 4 sima mondat („Nagyon ügyes vagy!”, „Bodza rácsodálkozik…”) átmegy; a régi kódon a teszt bukik.
