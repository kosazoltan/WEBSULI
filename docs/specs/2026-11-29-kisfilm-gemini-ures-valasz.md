# Kisfilm — Gemini-hang: hang nélküli válasz újrapróbája

Feladat: KISFILM-SAJAT-HANG (a 2026-11-29-kisfilm-gemini-hang folytatása, #691 után).

## Mért ok

Az éles kulccsal futtatott első hangpótlásnál (1 kisfilm, 4 jelenet, 11 Gemini-kérés) 3 kérés HTTP 200-zal, de hang nélkül tért
vissza (`finishReason: "OTHER"`, üres `parts`); egy külön mérésen 12-ből 2. A hangsor ilyenkor azonnal az OpenAI nova hangra lépett,
így egy kisfilmen belül vegyesen szólt Aoede és nova.

## Viselkedés

- A Gemini hang nélküli válasza (nincs `inlineData`) átmeneti hiba: a Gemini-lépés legfeljebb háromszor kéri újra ugyanazt a mondatot
  (a közös Gemini-sorban), és csak utána lép a következő szolgáltatóra. HTTP-hibánál a meglévő újrapróba (429/5xx) marad.
- Napló: az újrapróba `[lesson-clips] a gemini-hang üres választ adott (finishReason: OTHER), újrapróba n/3`.

## Elfogadás

- Teszt (befecskendezett fetch): az első hang nélküli, a második hangos Gemini-válasznál Gemini-hang jön, OpenAI-hívás nincs;
  háromszor hang nélküli válasznál OpenAI nova.
