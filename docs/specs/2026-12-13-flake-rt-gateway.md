# FLAKE-RT-GATEWAY — a valós idejű párbaj-átjáró tesztje terhelés alatt ingadozik

## Tünet

A `source/tests/rt-gateway.test.ts` a láncok gyors kapujában (teljes egységteszt, párhuzamos nehéz lépés mellett) olyan ágon
is bukik, amely az átjáróhoz nem nyúl:

- 12-06 #858 gate:push — 1 bukás;
- 12-13 12:10 mobilerintes gate:gyors (csak kliens-CSS) — `Ú1/Ú2 … ROOM_NOT_FOUND` és `2 kliens … answer ack ROUND_CLOSED`;
  ugyanaz a HEAD újra beengedve terhelés nélkül zöld.

## Gyökérok

1. **Ú1/Ú2 (mérve):** a teszt a tartalék token (t5) határidejét a t6 kiadásához képest a falióra-alapú `offsetMs`-sel méri
   (`GRACE/2`, `GRACE − 2000`, `GRACE + 1000`). A t6 és a `GRACE − 2000`-es próba között négy-öt valódi kézfogás fut le;
   ha ez terhelés alatt 2 s-nál tovább tart, a próba már a határidőn túl esik → `ROOM_NOT_FOUND`. Bizonyíték: a t6 után
   mesterségesen beszúrt 2,5 s várakozással a teszt determinisztikusan ugyanígy bukik, 0 ms-mal zöld.
2. **Végigjátszott meccs (`playMatch`), `ROUND_CLOSED`:** a szerver a választ a falióra szerint ítéli (`now − openedAtMs >
   windowMs + answerGraceMs`). A tesztek 2–3 s-os ablakot adnak, pedig a vizsgált viselkedés (séma, körszám, győztes) nem
   függ az ablaktól: minden ülő játékos minden körben válaszol, és a kör a korai felfedéssel (`maybeEarlyReveal`) azonnal
   zárul. Egy 3 s-nál hosszabb eseményhurok-állás (terhelt gép, GC) a választ az ablakon kívülre tolja.

## Javítás (tesztgyengítés nélkül)

1. A teszt-harness órája kap egy befagyasztható alapot (`clock.fixedMs`, alapból `null` = falióra; az `offsetMs` mindkettőhöz
   hozzáadódik). Az Ú1/Ú2 teszt a t6 kiadása előtt befagyasztja az alapot, így az eltolások pontosan a t6 kiadásától
   számítanak, függetlenül a kézfogások idejétől. Az állítások változatlanok.
2. A `playMatch`-ot használó, minden játékost végigjátszató tesztek ablaka egy nevesített állandó (`ALL_ANSWER_WINDOW_MS`,
   30 s): a futásidő nem nő (korai felfedés), az állítások nem változnak. Ahol nem minden ülő játékos válaszol (az ablak
   kivárása a vizsgált viselkedés része), az ablak marad.

## Elfogadás

- RED: a régi tesztben a t6 utáni 2,5 s-os beszúrt várakozás `ROOM_NOT_FOUND`; GREEN: ugyanez a javított teszten zöld.
- Mérés: a tesztfájl 8 futása 20 szálas CPU-terhelés alatt a main-en és a javított ágon (`D:/tmp/rtgw-meres.sh`) — a
  javított ágon 0 bukás.
- typecheck, a teljes `rt-*` tesztcsoport zöld.
