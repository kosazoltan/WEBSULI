# KISFILM-KODBOL K5b — a forgatókönyv-modell gondolkodási kerete (végrehajtás)

Terv: docs/specs/2026-11-30-kisfilm-kodbol.md

## Mért hiba
A teljes pótlás első 22 fejezetéből 9 bukott; ebből a leggyakoribb a „válasz: Expected object, received null”. Diagnosztika
(nyers OpenRouter-hívás, 9f1ac30d 2. fejezet): `finish_reason=length`, `native_finish_reason=max_tokens`, 5000 kimeneti tokenből
4556 gondolkodási token (claude-haiku-5.5) — a JSON a közepén csonkolódik, a három kör mindegyike ugyanígy.

## Javítás
- `server/lesson-clips-providers.ts`: a forgatókönyv-hívás `reasoning: { max_tokens: 1500 }` kerettel és 8000-es `max_tokens`-szel
  megy (mérve ugyanarra a fejezetre: `finish_reason=stop`, teljes JSON, 0,0035 USD).
- A videós kisfilm forgatókönyve ugyanezt a hívást használja — ott is megszűnik a csonkolás (Spec 9e: korábban 2500 → 5000).

## Ellenőrzés
- `node --import tsx --test tests/lesson-clips-providers-chat.test.ts` (a kérés törzse: reasoning-keret + max_tokens).
