# Közös motor: a flow / intensity a burkolt kérdés-ablakot lássa (G-5, kanban #134, P-016) — 2026-12-01

Terv-forrás: `docs/specs/2026-11-19-websuli-potlasok-terv.md` G-5 („WHEN a director burkolt ablakot ad THEN a flow / intensity a
burkoltat látja”).

## Mért hiba
- `questionDirector.ts` `finish()`: a flow-jel `responseMs`-e a director NYERS kezdetétől (`p.startedAtSimMs`), az ablaka a nyers
  `p.windowMs`. A Brain Rot (`lib/brainRot/pacing.ts` `paceBrainRotDirector`) és a Szólétra (`lib/wordladder/pacing.ts`
  `paceDirector`) burkolója az órát az előjelzés után indítja (`+ BR_LEAD_IN_MS` / `+ LEAD_IN_MS`) és hosszabb ablakot ad
  (Brain Rot ≥ 9000 ms). A gyerek a LÁTOTT ablak első felében adott jó válasza így „lassú”-nak számít (intenzitás-cél 0,6 az
  1 helyett) — a nehézség-hangolás a gyorsan és jól válaszolót is lassúnak látja.

## EARS
- WHEN a burkoló a presentation kezdetét / ablakát módosítja THEN a director flow-jele a burkolt kezdettől mért válaszidőt és a
  burkolt ablakot kapja (a gyors-küszöb a látott ablak fele).
- Burkoló nélkül (a többi játék) a viselkedés változatlan.
- A kimenet (`QuestionOutcome.responseMs`, statisztika) változatlan — csak a flow-jel.

## Megoldás
- `QuestionDirector.pace?(id, startedAtSimMs, windowMs)`: a burkoló jelzi a ténylegesen mutatott órát; a `finish()` a flow-jelhez
  ezt használja (ha van az aktív kérdésre), különben a nyerset. Mindkét burkoló hívja.

## Ellenőrzés
- `tests/game-flow-paced-window.test.ts`: valódi director + Brain Rot és Szólétra burkoló; jó válasz a burkolt ablak első
  negyedében (a nyers ablakhoz mérve lassú) → az intenzitás a „gyors” cél felé lép (0,5 → 0,575), nem a lassú felé (0,515).
