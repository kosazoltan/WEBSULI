# Szökőár — elrendezési időmérés a 909-es PR-ban

A játék képkockánként legfeljebb 250 ms-ot számol, a tesztben jelentett elrendezési idő viszont egy korábbi, öt lépéses határt használ. Lassabb eszközön ezért 8 × 125 ms alatt 667 ms látszik.

## Elfogadás

A képkocka idejét egyszer korlátozzuk. Ugyanazt az értéket kapja az aktív elrendezésmérő és a meghajtó. A szünet alatt a mérés is áll. A nyolc képkocka eredménye 1000 ms, hosszú kihagyásból legfeljebb 250 ms számít. A 600 ms-os elrendezési követelmény, a legalább 15 másodperces válaszidő és a játék irányítása változatlan.
