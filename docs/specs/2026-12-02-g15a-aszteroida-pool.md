# G-15a POOL — Aszteroida: sziklák és lövedékek poolból + InstancedMesh (P021-G15A-POOL, kanban #85 K.4/4–5)

Dátum: 2026-12-02. Szülő: P-021 (`docs/specs/2026-11-19-websuli-potlasok-terv.md` G-15a), a J6a végrehajtási jegyzet
NOT DONE pontja (`docs/specs/2026-11-16-jatekok-jatekelmeny-vegrehajtas.md` „K.4/4–5”).

## Cél
- A sziklák (`kind === "rock"`) nem kapnak spawnonként új geometriát + anyagot: méretenként néhány előre gyártott
  sziklaváltozat egy-egy `THREE.InstancedMesh`-ben él, a szikla egy példány-hely (slot) benne.
- A lövedékek (lézertest + udvar-sprite) poolból jönnek: a kilőtt lövedék a szabadlistáról vesz objektumot, a megszűnt
  visszakerül (`visible = false`), új `Mesh` / `Sprite` csak a pool bővülésekor épül.
- A halott elemek keresése képkockánként halmazzal (O(n)), nem `some()`-mal (O(n²)).

## Nem cél
- A szimuláció / játékszabály változása (ütközés, hasadás, pontozás változatlan).
- Más ellenfél-fajták (kristály, ufó, vadász, főellenfél) és a pickupok instancingja (ritkák, egyediek).
- A 4×-es CPU-lassításon mért hosszú feladatok teljes megszüntetése — az a P021-G15A-CPU szelet (külön PR).

## EARS
- WHEN egy szikla megjelenik THEN nem jön létre új `BufferGeometry` / `Material`; a szikla egy InstancedMesh-slotot kap.
- WHEN egy szikla megszűnik THEN a slotja felszabadul, a látható példányszám csökken, és a helyére az utolsó slot kerül
  (tömör tartomány, `mesh.count` = élő sziklák száma a vödörben).
- IF a vödör megtelt THEN a szikla a régi úton (egyedi mesh) jelenik meg — nincs láthatatlan szikla.
- WHEN egy lövedék megszűnik THEN az objektuma a poolba kerül és rejtett; a következő lövés ezt veszi újra.
- WHEN a szikla találatot kap (flash) THEN a példány-színe rövid ideig kivilágosodik (a közös anyag nem villan együtt).

## Mérés (elfogadás)
`source/scripts/perf/measure-game-frames.mjs --game space-asteroid-quiz` (új forgatókönyv: 40 s játék, tűz nyomva,
balra-jobbra söprés), `--cpu 4 --view laptop --local <dist/public>`, előtte (origin/main build) ↔ utána, ugyanazon a gépen,
váltakozva. Mért: játékfázis hosszú feladat db / ms, `drawCallsMedian`, JS-heap.

## Kockázat
- InstancedMesh frustum-culling a bázis-geometria gömbjén → `frustumCulled = false`.
- A shader-előmelegítésnek az instancing-változatot is fordítania kell (az InstancedMesh-ek a jelenet részei induláskor).
