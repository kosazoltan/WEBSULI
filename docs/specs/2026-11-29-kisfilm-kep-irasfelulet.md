# Terv: kisfilm — írásfelület / szám a kezdőkép leírásában hiba (KISFILM-MATEK-KEP)

## Mért tény (2026-11-29)

- A 16950f8f matek-lecke („Összeadás és kivonás 10 000-ig”) helyi gyártása: 12 fejezetből 9 bukott, 8 a kezdőkép-kapun
  (`text:true` / `matches:false`). Képkapu-megjegyzések: „Chalkboard shows 4726”, „Two children write 6 above 3”, „Children present with 1 tags”.
- A képkapu minden írást/számjegyet elvet (helyes szabály), de a forgatókönyv a matekfejezetekben táblára írt számot tervez.

## Megoldás

- Prompt: a kép írásfelületet se mutasson (tábla, füzet, plakát, címke, számkártya, számológép); mennyiség tárgyakkal, számok az ábrán.
- Kapu: `CLIP_IMAGE_WRITING` a jelenet `image` leírásán — találat esetén forgatókönyv-hiba, a meglévő javító kör átíratja (olcsó szöveghívás a drága képhívások előtt).

## Elfogadás

- Teszt: 4 írásfelületes leírás bukik, 4 tárgyas (könyv olvasása is) átmegy; a régi kódon bukik.
