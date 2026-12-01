# Kisfilm: üres lap / tábla az írásos jelenetekben (2026-11-28)

## Mért hiba

Élő DB (lesson_clips, 2026-11-28): 14 bukott fejezet, ebből 11 a `bytedance/seedance-2.0-mini` modellel (2 kör után). A Render-napló
oka minden mintában: „a kezdőkép kétszer megbukott a minőségkapun ({"text":true …})” — írás / nyelvtan témájú jelenet (füzet,
munkalap, íróasztalnál író gyerek), ahol a képmodell a közös tiltás („Absolutely no text…”) ellenére írást rajzol a lapra.
Forrás (újra lefuttatható, csak olvasás): `select model, status, count(*) from lesson_clips group by 1,2` az élő DB-n, és a Render-napló
`[lesson-clips]` hibasorai (`srv-d6h9oq9drdic73cied30`, 2026-11-26–28). A számok a 2026-11-28-i lekérdezés pillanatképei.

## Követelmény

- WHEN a jelenet képleírása írásos tárgyat említ (füzet, munkalap, könyv, lap, tábla, kártya, tábla, képernyő, írás…) THEN a képmodell
  utasítása kifejezetten előírja, hogy minden ilyen felület üres (vagy hátulról látszik), az írás csak ceruzaként egy üres lapon.
- Más jelenetnél az utasítás változatlan (szóhatáros felismerés: „booth” ≠ „book”).
- A minőségkapu szigora változatlan (szöveg a képen továbbra is bukás).
