# Terv: kisfilm — a kezdőkép-kapu üres / csonka válasza nem bukás

## Mért tény (2026-11-28, élő DB + Render-napló)

- `lesson_clips`: ready 145, failed 10; félbemaradt (nem `ready`/`failed`) sor nincs.
- A 2026-11-28-i 5 bukás (2. kör, `promptVersion: 2`) Render-napló szerinti oka: 3× `matches:false` (a kép nem illik a jelenethez),
  1× `unsafe:true` (fegyveres katonák), 1× **„nincs válasz”** — a kapumodell válasza nem volt olvasható JSON (a 500 tokenes
  keret a hosszabb `note` mellett csonkolhat). Ez nem a kép hibája, mégis a fejezet végleges bukását okozta.

## Cél

- Olvashatatlan kapuválasznál a kérdés egyszer ismétlődik; a válaszkeret 900 token. Olvasható, de bukó ítéletnél nincs ismétlés.

## Nem cél

- A `matches:false` / `unsafe` ítéletek lazítása (a kapu helyesen működik).
- A leállítási határidő ága (`fix/kisfilm-leallitas-hatarido`): a mérés szerint nincs félbemaradt sor → nem kell.

## Elfogadás

- `frameQaVerdict` teszt: csonka → ismétlés → siker; két üres → bukás „nincs válasz”; bukó olvasható ítélet → 1 hívás.
