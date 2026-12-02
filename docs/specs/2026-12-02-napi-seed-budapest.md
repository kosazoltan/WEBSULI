# Játékok napi seedje Budapest szerinti nap (P-021 / G-15a „napi seed Budapest szerint”, kanban #85 K.4)

Dátum: 2026-12-02. Szülő: P-021 (Aszteroida utómunka) — a G-15a egyik pontja; a többi pont (pool, InstancedMesh, 4× CPU,
kétujjas teszt, jelvényszöveg) és a G-15b (egyujjas mód) külön szelet.

## Mért hiba
Az öt seedelt játék (Aszteroida, Brain Rot, Gyorsszámolás, Tornádó, Szökőár) napi alap-seedje
`new Date().toISOString().slice(0, 10)` — UTC-nap. Budapesten télen 00:00–01:00, nyáron 00:00–02:00 között ez még az ELŐZŐ nap,
így éjfél után a gyerek a tegnapi pályát kapja, és a „napi” pálya nem a magyar naptári napon vált (a potlások terve:
„minden napváltás Europe/Budapest … napi seed, óraátállás-teszttel”).

## Megoldás
`shared/game-rng.ts`: `gameDayKey(now)` — az Europe/Budapest szerinti naptári nap `ÉÉÉÉ-HH-NN` alakban (Intl, a téli / nyári
időt a zóna adja). Az öt lap ezt használja a seedhez.

## Elfogadás
- `tests/game-day-key.test.ts`: téli éjfél után (UTC 23:30 → budapesti másnap), nyári éjfél után (UTC 22:30 → másnap), az
  óraátállás napjain (március / október utolsó vasárnapja) helyes nap; forrás-őr: egyik játéklap sem számol seedet UTC-napból.
