import type { CodeClip, CodeClipStep } from "@shared/clip-scene";
import type { ClipFamily } from "@shared/clip-variants";
import { drawExpansion, fractionFrame } from "./fraction-drawing";
// This storyboard is timed to the approved eight Csaba recordings. A revised
// narration must not inherit the captions or examples of a different lesson.
export const expansionRecording = [
    {
        "audio": "1c35ac3556273659297e8acd5920352f",
        "say": "Miért ugyanaz a 2/3 és a 4/6? Erre keressük a választ: ez a tört bővítése."
    },
    {
        "audio": "fdb2f06dd860eaf4a319473f9343c1e2",
        "say": "A tört bővítése azt jelenti, hogy a számlálót és a nevezőt ugyanazzal a számmal szorozzuk. Ez az egyszerűsítés ellentéte."
    },
    {
        "audio": "849b9d0368ecf60ba7ea2ceb8e525d67",
        "say": "Általában: a per b törtet bővítjük c-vel úgy, hogy a számlálót és a nevezőt is megszorozzuk c-vel."
    },
    {
        "audio": "5fad43f86889c50ca16f12efad9396bb",
        "say": "Miért nem változik az érték? Mert a részek száma és a kivett részek is ugyanannyiszor nőnek, ugyanaz az egész marad."
    },
    {
        "audio": "a23a61e17ed4197657881644d1400fc9",
        "say": "A 2/3 törtet 2-vel bővítve 4/6, 3-mal bővítve 6/9 lesz. Mindhárom tört ugyanazt az értéket jelenti."
    },
    {
        "audio": "a001c74aaa07740e66c426415fdc45c2",
        "say": "Bővítsük a 3/5 törtet 4-gyel. A számlálót szorozzuk 4-gyel: 3 szorozva 4 egyenlő 12. A nevezőt is: 5 szorozva 4 egyenlő 20."
    },
    {
        "audio": "1b399a0d51eb407a25ef031ade69dca2",
        "say": "Gyakori hiba, hogy csak a számlálót szorozzuk meg. Helyesen a nevezőt is szorozzuk, így lesz 12/20."
    },
    {
        "audio": "0d1a1b61a3ca7e6e082362e35a572143",
        "say": "Összefoglalva: a tört bővítésekor a számlálót és a nevezőt ugyanazzal a számmal szorozzuk, így az érték ugyanaz marad."
    }
] as const;
export function isExpansionFilm(clip: CodeClip) {
    return clip.steps.length === expansionRecording.length && clip.steps.every((s, i) => s.audio === expansionRecording[i].audio && s.say === expansionRecording[i].say);
}
const captions: readonly (readonly [
    number,
    string
][])[] = [
    [[0, 'Miért ugyanaz a 2/3 és a 4/6?'], [3695, 'Erre keressük a választ.'], [5410, 'Ez a tört bővítése.']],
    [[0, 'A tört bővítése azt jelenti, hogy'], [2019, 'a számlálót és a nevezőt'], [3562, 'ugyanazzal a számmal szorozzuk.'], [5695, 'Ez az egyszerűsítés ellentéte.']],
    [[0, 'Általában az a/b törtet bővítjük c-vel úgy,'], [4057, 'hogy a számlálót és a nevezőt is'], [5790, 'megszorozzuk c-vel.']],
    [[0, 'Miért nem változik az érték?'], [2076, 'Mert a részek száma és a kivett részek is'], [4362, 'ugyanannyiszor nőnek,'], [5829, 'ugyanaz az egész marad.']],
    [[0, 'A 2/3 törtet 2-vel bővítve'], [2686, '4/6,'], [4000, '3-mal bővítve'], [4952, '6/9 lesz.'], [6876, 'Mindhárom tört ugyanazt az értéket jelenti.']],
    [[0, 'Bővítsük a 3/5 törtet 4-gyel.'], [3219, 'A számlálót szorozzuk 4-gyel.'], [5676, '3 szorozva 4 egyenlő'], [7333, '3 szorozva 4 egyenlő 12.'], [8667, 'A nevezőt is.'], [9905, '5 szorozva 4 egyenlő'], [11543, '5 szorozva 4 egyenlő 20.']],
    [[0, 'Gyakori hiba, hogy csak a számlálót szorozzuk meg.'], [3067, 'Helyesen a nevezőt is szorozzuk,'], [5086, 'így lesz'], [5429, 'így lesz 12/20.']],
    [[0, 'Összefoglalva, a tört bővítésekor'], [2571, 'a számlálót és a nevezőt'], [4190, 'ugyanazzal a számmal szorozzuk,'], [6057, 'így az érték ugyanaz marad.']]
];
export function expansionCaption(i: number, t: number) {
    const rows = captions[i];
    let line = rows[0][1];
    for (const [at, value] of rows)
        if (t >= at)
            line = value;
    return line;
}
// Only a complete, exact, numeric expansion of a proper fraction. A common
// number line is valid without assuming that two real objects have equal size.
export function expansionPair(step: CodeClipStep) {
    const v = step.visual;
    if (v.kind !== "equation" || !v.result || step.role === "mistake")
        return null;
    const m = /^\s*(\d{1,2})\s*\/\s*([1-9]\d?)\s*=\s*(\d{1,2})\s*\/\s*([1-9]\d?)\s*$/.exec(v.result);
    if (!m)
        return null;
    const [a, b, n, d] = m.slice(1).map(Number);
    if (a <= 0 || a >= b || d > 24 || d <= b || d % b !== 0 || a * d !== n * b)
        return null;
    // Keep other worked derivations on the existing board.
    const canonical = v.lines.map(l => l.replace(/\s/g, "").replace(/[·*]/g, "×"));
    if (canonical.length !== 2 || canonical[0] !== a + "×" + d / b + "=" + n || canonical[1] !== b + "×" + d / b + "=" + d)
        return null;
    return { a, b, n, d };
}
type Pair = NonNullable<ReturnType<typeof expansionPair>>;
function drawPair(c: CanvasRenderingContext2D, p: Pair, band: ClipFamily, portrait: boolean, t: number, ms: number, reduce: boolean) {
    const { a, b, n, d } = p, w = portrait ? 760 : 1280, h = portrait ? 944 : 720;
    const x = 70, width = w - 2 * x, y = h * .34, end = x + width * a / b;
    const bg = band === "play" ? "#fff1d2" : band === "studio" ? "#113445" : "#101b2c";
    const ink = band === "play" ? "#153447" : "#f2fcff";
    const color = band === "play" ? "#168272" : "#61dfc1";
    const phase = Math.min(1, Math.max(0, (t / ms - .22) / .34));
    function text(s: string, yy: number, size: number) {
        c.font = "700 " + size + "px " + (band === "play" ? "Nunito" : "Inter") + ", sans-serif";
        c.fillStyle = ink;
        c.textBaseline = "middle";
        c.textAlign = "center";
        c.fillText(s, w / 2, yy, width);
    }
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    text("A tört bővítése", h * .13, 48);
    c.fillStyle = band === "play" ? "#ead8b1" : "#456176";
    c.fillRect(x, y, width, 125);
    c.fillStyle = color;
    c.fillRect(x, y, end - x, 125);
    c.fillStyle = bg;
    for (let k = 1; k < d; k++)
        c.fillRect(x + k * width / d - 2, y, 4, 125 * (k % (d / b) === 0 ? 1 : reduce ? Number(phase === 1) : phase));
    c.fillStyle = ink;
    c.fillRect(x, y + 156, width, 3);
    c.fillRect(end - 2, y - 32, 4, 205);
    text(t >= ms * .8 ? a + "/" + b + "  =  " + n + "/" + d : a + "/" + b, h * .73, 65);
    text(t >= ms * .8 ? a + " × " + d / b + " = " + n + "      " + b + " × " + d / b + " = " + d : "Közös szorzó  × " + (d / b), h * .89, 36);
}
export function fractionStage(canvas: HTMLCanvasElement, clip: CodeClip, approved: boolean, pair: Pair | null, onCaption: (value: string) => void) {
    const ctx = canvas.getContext("2d");
    if (!ctx)
        return null;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let portrait = false, prev = -1, last = -1;
    return {
        resize(w: number, h: number) {
            portrait = w / h < 1.17;
            canvas.width = portrait ? 760 : 1280;
            canvas.height = portrait ? 944 : 720;
            last = -1;
        },
        render(i: number, t: number, ms: number) {
            if (approved)
                onCaption(expansionCaption(i, t));
            if (last === t && prev === i)
                return;
            last = t;
            prev = i;
            if (approved) {
                const f = fractionFrame(i, t, motion.matches);
                drawExpansion(ctx, f, clip.family, portrait);
            }
            else if (pair)
                drawPair(ctx, pair, clip.family, portrait, t, Math.max(1, ms), motion.matches);
        },
        info: () => ({ tier: "high" as const, quality: 1, downgraded: false }),
        dispose() { }
    };
}
