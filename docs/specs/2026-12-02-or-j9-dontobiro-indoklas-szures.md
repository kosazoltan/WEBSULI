# P-054 J9 — döntőbíró-indoklás szűrése a gyereknek mutatás előtt

Feladat-DB: P-054, terv: `docs/specs/2026-11-19-websuli-potlasok-terv.md` I-5. Tulajdonosi döntés (2026-12-02, űrlap): „Indítsd:
a futás előtt száraz próbát csinálsz, és az éles adathoz csak olvasásra nyúlsz, ahol lehet”.

## Probléma (mérve)
- A döntőbíró (`server/arbiter`) modellválaszának `reason` mezője változtatás nélkül (csak `trim` + 200 karakter) jut a
  gyerekhez, és a gyorsítótárból (`arbiter_verdicts`) más gyerekekhez is. A bemenet a gyerek szabad szövege → prompt-injekció
  vagy modellhiba esetén az indoklásban URL, HTML, e-mail/telefon, rendszer-utasítás visszhangja, vagy RÉSZPONTNÁL a mintamegoldás
  szó szerinti szövege jelenhet meg (a gyerek kimásolja a megoldást, a pont emelkedik).
- Élő adat (csak olvasva, 2026-12-02): 61 tárolt ítélet, ebből 30 részpontos; URL / HTML / e-mail / prompt-szó / „kitakarva” 0 —
  az őr megelőző, a mai adatot nem változtatja.

## Termék-belépő
`judgeOpenAnswer` (`source/server/arbiter/service.ts`) — friss és gyorsítótárból jövő ítélet egyaránt.

## Megoldás — `source/server/arbiter/reason-filter.ts`
- `sanitizeArbiterReason(reason, { state, sample })`:
  - eltávolítja: vezérlőkaraktereket, HTML-címkéket, markdown-linket (a szövege marad), URL-t (`http(s)://`, `www.`), e-mail-címet,
    telefonszámot (a `redactAnswer` mintáival); szóközök összevonva, ≤ 200 karakter;
  - elutasítja (üres eredmény), ha: rendszer-/prompt-visszhang (`system prompt`, `rendszerprompt`, `JSON`, `ignore previous`,
    `utasítás… figyelmen kívül`), `[kitakarva]` visszhang, vagy — nem `ok` ítéletnél — a mintamegoldás ≥ 6 egymást követő szavát
    tartalmazza (kisbetűsítve, írásjelek nélkül).
- `judgeOpenAnswer`: a szűrt indoklás megy tovább; üres eredménynél állapotfüggő semleges szöveg (`ok`: „Jó válasz — a lényeg
  benne van.”, `partial`: „Részben jó — nézd át még egyszer a feladatot!”). A gyorsítótárba is a szűrt indoklás kerül; a régi,
  tárolt indoklás olvasáskor szűrődik.

## Szintetikus szerződéses teszt
`source/tests/arbiter-reason-filter.test.ts`: a tisztítási és elutasítási esetek egyenként; a mintamegoldás-szivárgás csak nem `ok`
ítéletnél; `judgeOpenAnswer` hamis modellel: injekciós / szivárgó indoklás → semleges szöveg, a pontszám változatlan, a
gyorsítótárban a szűrt indoklás; a régi gyorsítótár-bejegyzés is szűrve jut ki.
