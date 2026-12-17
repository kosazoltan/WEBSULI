# E2E-GPU-FELSZABADITAS — a helyi Gemma kiürítése a `gate:e2e` idejére

Feladat-DB: E2E-GPU-FELSZABADITAS (szülő: JATEKTESZT-STABIL / GH-SPEC-AUDIT). Tulajdonosi döntés: 2026-12-03 űrlap.

## Cél
A helyi `npm run gate:e2e` induláskor kiüríti a helyi Ollama-modelleket (`gemma4:26b`, `mxbai-embed-large`) a GPU-ról,
hogy az E2E alatt a böngészők ne osztozzanak a VRAM-on a ~19,5 GB-os Gemmával. Visszatöltés nincs: az első modellhívás
betölti.

## Viselkedés
- A zárak megszerzése UTÁN fut (várakozás közben nem üríti a GPU-t egy másik futás elől).
- `ollama ps` → a betöltött modellek közül csak a listán szereplőket állítja le (`ollama stop <név>`); más modell érintetlen.
- Nincs Ollama / nem fut / a parancs hibázik → egy naplósor, a kapu NEM bukik (nem környezeti hiba).
- `GATE_E2E_KEEP_GPU=1` → kihagyja.
- Külön exportált függvény (`releaseGpu`) — a `gate-e2e.mjs` többi részéhez (repónkénti zár, E2E-REPO-ZAR, másik alügynök)
  csak egyetlen hívássor kapcsolódik, az ütközés minimális.

## Mért tény (2026-12-03, a feladat része)
A Playwright fej nélküli Chromiuma ezen a gépen alapból NEM az NVIDIA GPU-n renderel: a WebGL-renderer szövege
`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))`; `--enable-gpu` mellett is az Intel integrált GPU (D3D11).
A GPU-felszabadítás ezért a játékok WebGL-vesztésének NEM gyökéroka — azt a JATEKTESZT-STABIL WebGL-szelete javítja.
A felszabadítás a tulajdonosi döntés szerint ettől függetlenül része a kapunak (a többi GPU-fogyasztó helyi folyamat ellen).

## Elfogadás
- Egységteszt: betöltött Gemma + mxbai → mindkettőre `stop`; idegen modell érintetlen; `ps` hiba → nincs kivétel, üres lista;
  `stop` hiba → folytatja; `GATE_E2E_KEEP_GPU=1` → nincs hívás.
- A `main()` a zár után hívja (forrás-őr a tesztben).
