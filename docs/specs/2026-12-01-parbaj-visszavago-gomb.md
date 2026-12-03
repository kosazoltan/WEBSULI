# Párbaj: a Visszavágó gomb ne tűnjön el a koppintás pillanatában (kanban #111 második fele) — 2026-12-01

## Mért hiba
- `source/client/src/pages/DuelOnline.tsx` eredményképernyő: a „Visszavágó” gomb feltétele `canRematch && !ui`. Online
  meccsben a koppintás után a szerver `rematch` mezője „waiting / byMe” állapotot ad (`rematchUi`), így a gomb az ujj alól
  azonnal eltűnik, a gombsor átrendeződik (az „Új szoba” a helyére ugrik — mellékoppintás veszélye), a visszajelzés pedig a
  képernyő tetején jelenik meg (fekvő nézetben távol az ujjtól). Kanban #111: „a Visszavágó gomb eltűnik a koppintás
  pillanatában (UX)”.

## EARS
- WHEN a játékos online meccs után a Visszavágóra koppint, és a kérése a társ válaszára vár THEN a gomb a helyén marad,
  letiltva, „Kérés elküldve…” felirattal (a gombsor nem ugrik), a felső tájékoztató sáv változatlan.
- WHEN a kérés lejár („expired”) vagy a társ kilép („gone”) THEN a régi viselkedés marad (a sáv saját gombja / üzenete).
- Gép elleni meccsben a viselkedés változatlan (a koppintás azonnal visszaszámlálást indít).

## Megoldás
- A gombsor feltétele: `(canRematch && !ui) || (!closed && ui?.mode === "waiting" && ui.byMe)` (a kérés alatt a szoba már
  `lobby` fázisban van, ezért a `canRematch` itt hamis — mérve a RED-ből: az első változat így sem mutatta); várakozás alatt `disabled`, felirat
  „Kérés elküldve…”, `aria-disabled`, `data-state="sent"`.

## Ellenőrzés
- `tests/duel-online.spec.ts`: B koppintása után a `duel-rematch` látható, letiltott, „elküldve” feliratú (RED a javítás előtt).
