# KISFILM-KODBOL K3 — a kódos kisfilm szerveres gyártása (`LESSON_CLIP_MODE`)

Terv-forrás: `docs/specs/2026-11-30-kisfilm-kodbol.md` (3. szelet).

## Kapcsoló
`LESSON_CLIP_MODE=video|code|hybrid` — alap `video` (a próba sikeréig a mai viselkedés). `code`: minden új fejezet kódos kisfilmet kap;
`hybrid`: az ábrás tárgyak (matek, fizika, kémia, biológia, földrajz, informatika, nyelvtan, természetismeret) kódból, a többi videóval.

## Út
1. Forgatókönyv: a meglévő szövegmodell (claude-haiku-5.5) a tanító ívben (kérdés → fogalmak → szabály → miért → [bizonyítás] →
   példa → [egyszerűsítés] → gyakori hiba → összefoglaló) a jelenet-DSL JSON-t írja; `codeClipProblems` kapu, legfeljebb 2 javító kör.
2. Hang lépésenként: Gemini Aoede (tartalék Nova, egy kisfilm = egy hang: `unifyVoice`), hangkapu (`speakChecked`), a lépés hossza a
   hangé; szóidők whisper-1 szó-időbélyeggel (a v3 ismert gyengéje, a ±0,3 s becslés helyett); 73 s fölött ffmpeg `atempo` ≤ 1,18
   (a v3 demó ×1,12-vel készült), a szóidők skálázva; 75 s fölött a fejezet sikertelen.
3. Tárolás: a `lesson_clips` sorban a v3 JSON + a hangok a médiatárban (kép és MP4 nincs). A kész (videós vagy kódos) kisfilm soha nem
   íródik felül; a kódos bukás saját változatszámot kap (`codeVersion`), a videós bukás nem fogyasztja a kódos esélyt.
4. Költségnapló fejezetenként (`kódos kész: … ≈x USD`): szöveg, hang, hangkapu, szóidő hívásszámából (`CODE_CLIP_UNIT_USD`).
5. Kiszolgálás: `servableClips` a `servedClipSchema` (v2 | v3) szigorú szűrőjén át.

## Pótló / próba szkript
`scripts/kisfilm-kod-potlas.mts` — folytatható köteg (K4 próba, K5 pótlás): leckénként napló, halmozott költség, plafon, memóriaőr,
a szerver kisfilm-zárját használja, írás csak kifejezetten írható tranzakcióban (`CLIP_DB_READ_WRITE=1` → `SET TRANSACTION READ WRITE`).

## Mérés (valódi szolgáltatók, 6beb5fda 2. fejezet, 6. o. matek)
1. futás: 88 s hang → plafon fölött (a karakterplafon túl magas volt). Javítás: plafon 620 / 800 / 800 karakter + tempó.
2. futás: 8 lépés, 73,0 s (tempó ×1,032), ≈0,043 USD, 3 szöveghívás; Playwright-lejátszás valódi hanggal: a lépések a hang végén
   váltanak, az ábra a táblán belül, a felirat nem takar (vision, egyedi képkocka).
3. play (5097ff3f 2. fejezet, 3. o. matek): 8 lépés, 60,7 s, ≈0,05 USD (1 javító kör: 622 > 620 karakter).
4. cinema (323dc82e 2. fejezet, 9. o. kémia): 1. próba 75,x s (a tempó-plafon 1,18 sem volt elég) → a plafon 800 karakter (studio és
   cinema); 2. próba: 8 lépés, 73,1 s, ≈0,046 USD (2 javító kör). A studio fixture 9 sorra rövidült (800 karakter alatt).

## Mesélő-tempó (tulajdonosi döntés 2026-11-30)
A női mesélőhang (Aoede) ~5%-kal gyorsabb: `CLIP_NARRATION_TEMPO = 1.05` — a kész mp3-ra ffmpeg `atempo=1.05` (hangmagasság
változatlan); a lépéshossz a gyorsított hangé, a szóidők 1/1,05-tel skálázva (felirat és ábra szinkronban). A kódos kisfilmnél a
tényező max(1,05; hossz/73 s), legfeljebb 1,18. A videós kisfilm ÚJ hangjai (és az egységesített hang) ugyanígy gyorsulnak; a
meglévő kisfilmek nem gyártódnak újra. Tempó-szolgáltató / ffmpeg hiányában az eredeti hang marad (figyelmeztetéssel).

## Médiakeret (pótlás előtt mérve: video 712 MB + kép 73 MB + hang 164 MB ≈ 950 MB / 3072 MB)
A kódos kisfilm hangja 64 kbit/s mono (~0,55 MB / fejezet → ~2000 fejezet ≈ 1,1 GB), a tárba csak a végleges hang kerül (nincs árva köztes
hang), a bukott fejezet nem tárol; a pótló szkript a `LESSON_CLIP_MEDIA_MAX_MB` keretnél megáll.
