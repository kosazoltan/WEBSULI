import type { ClipFamily } from "@shared/clip-variants";
// docs/specs/2026-12-21-kodolt-tortabra.md. Angles, slice edges and labels
// depend only on the current audio time. Never accumulate a frame delta.
const clamp = (x: number) => Math.max(0, Math.min(x, 1));
const ease = (x: number) => { x = clamp(x); return x * x * (3 - 2 * x); };
export function fractionFrame(i: number, t: number, reduce = false) {
    const progress = (a: number, b: number) => reduce ? +(t >= b) : ease((t - a) / (b - a));
    const split = i < 3 ? 0 : i === 3 ? progress(2324, 4200) : 1;
    const nine = i === 4 ? progress(4000, 4952) : 0;
    return { i, t, split, nine, end: 2 / 3, proof: i > 3 || i === 3 && t >= 5829, twenty: i === 5 && t >= 11543 || i === 6 && t >= 5429 || i === 7, progress };
}
const titles = ['Több lesz a tortából?', 'Két szám, egy szorzó', 'A bővítés szabálya', 'Figyeld a színes rész határát!', 'Egy hely, három tört', 'Új példa ötödökkel', 'Mi maradt ki?', 'A részek száma változik'];
const labels = ['Kérdés', 'Az ötlet', 'Általánosan', 'Kísérlet', 'Számegyenes', 'Gyakorlás', 'Gyakori hiba', 'Összegzés'];
export function drawExpansion(c: CanvasRenderingContext2D, s: ReturnType<typeof fractionFrame>, band: ClipFamily, portrait: boolean) {
    const { i, t, split, nine, proof, twenty, progress: p } = s;
    const junior = band === 'play', senior = band === 'cinema';
    const W = portrait ? 760 : 1280, H = portrait ? 944 : 720;
    const ink = junior ? '#183650' : '#f6fbff', muted = junior ? '#345d6d' : '#bbd2dd', accent = junior ? '#006a60' : '#63eed1', gold = junior ? '#9e4012' : '#ffce72', red = junior ? '#a4223b' : '#ff9b99';
    const face = junior ? 'Nunito' : 'Inter';
    function rect(x: number, y: number, w: number, h: number, r: number, col: string | CanvasGradient) { c.beginPath(); if (r && c.roundRect)
        c.roundRect(x, y, w, h, r);
    else
        c.rect(x, y, w, h); c.fillStyle = col; c.fill(); }
    function line(x: number, y: number, u: number, v: number, col: string, w = 2) { c.beginPath(); c.moveTo(x, y); c.lineTo(u, v); c.strokeStyle = col; c.lineWidth = w; c.stroke(); }
    function dot(x: number, y: number, r: number, col: string) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = col; c.fill(); }
    function text(str: string, x: number, y: number, size: number, color = ink, weight = 650, align: CanvasTextAlign = 'center', max = W - 65) { c.font = weight + ' ' + size + 'px ' + face + ',Arial'; c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(str, x, y, max); }
    const bg = c.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, junior ? '#ffefd0' : senior ? '#111928' : '#12394a');
    bg.addColorStop(1, junior ? '#fffaf1' : senior ? '#08101b' : '#091827');
    rect(0, 0, W, H, 0, bg);
    if (!junior)
        for (let y = 0; y < H; y += 32)
            for (let x = 0; x < W; x += 32)
                dot(x, y, 1.15, '#99c6e123');
    text('0' + (i + 1) + '   /   08     ' + labels[i].toUpperCase(), W / 2, portrait ? 52 : 47, portrait ? 27 : 23, accent, 720);
    text(titles[i], W / 2, portrait ? 119 : 108, portrait ? 46 : 54, ink, 770);
    const x = portrait ? 65 : 154, w = W - 2 * x, y = portrait ? 244 : 218, h = portrait ? 134 : 120, u = x + w * 2 / 3;
    if (senior) {
        for (let n = 0; n <= 36; n++)
            line(x + w * n / 36, y - 6, x + w * n / 36, y - (n % 6 === 0 ? 19 : 11), '#95c3db', 1.8);
        for (const z of [0, 1, 2]) {
            line(x + w * z / 3 + 9, y - 36, x + w * (z + 1) / 3 - 9, y - 36, '#799aaf', 1.5);
            text('⅓', x + w * (z + .5) / 3, y - 59, 25, muted);
        }
    }
    const sugar = c.createLinearGradient(0, y, 0, y + h);
    sugar.addColorStop(0, '#86f5da');
    sugar.addColorStop(.6, '#43d3b9');
    sugar.addColorStop(1, '#29af9c');
    if (!senior) {
        c.save();
        c.shadowColor = '#03161f56';
        c.shadowBlur = 26;
        c.shadowOffsetY = 12;
        rect(x - 24, y - 19, w + 48, h + 77, 28, junior ? '#e1bea1' : '#416177');
        c.restore();
        rect(x - 20, y - 16, w + 40, h + 66, 24, junior ? '#fff' : '#cbd7dc');
        rect(x, y + 24, w, h + 12, 7, '#6c372d');
        rect(x, y + 18, w, h + 11, 5, '#c58148');
        rect(x, y + 9, w, h + 12, 5, '#ffecb3');
        rect(x, y + 4, w, h + 8, 5, '#a85c37');
        for (let k = 0; k < 110; k++)
            dot(x + 5 + k * (w - 10) / 109, y + h + 24 + Math.sin(k * 57) * 3, 1.6, '#89402985');
    }
    rect(x, y, w, h, 0, senior ? '#324254' : '#ffe6b4');
    rect(x, y, w * 2 / 3, h, 0, senior ? '#31c7af' : sugar);
    if (senior) {
        for (let a = 0; a < w * 2 / 3; a += 18)
            line(x + a, y + h, x + Math.min(w * 2 / 3, a + 50), y + h - Math.min(1, (w * 2 / 3 - a) / 50) * h, '#13726765', 2);
    }
    else {
        for (let j = 0; j < 6; j++) {
            const k = x + (j + .5) * w / 6, v = y + h * .5;
            c.save();
            c.translate(k, v);
            c.rotate((j % 2 ? 1 : -1) * .2);
            for (let z = 0; z < 12; z++) {
                c.rotate(Math.PI / 6);
                dot(0, 17, 11, '#ffffff95');
            }
            dot(0, 1, 24, '#fff5d5');
            dot(1, 3, 18, '#8a273c');
            dot(0, -1, 17, '#e94358');
            dot(-5, -6, 9, '#ff6e75');
            dot(-7, -8, 4, '#ffddd3');
            c.fillStyle = '#26724b';
            c.beginPath();
            c.ellipse(12, -17, 14, 6, -.6, 0, 7);
            c.fill();
            line(3, -11, 19, -21, '#8cdc87', 2);
            c.restore();
        }
        for (let j = 0; j < 6; j++) {
            const k = x + j * w / 6;
            for (let z = 0; z < 9; z++) {
                const a = k + w / 6 * (.1 + .8 * ((z * 37) % 11) / 11), b = y + 10 + ((z * 91 + j * 37) % 97);
                if (Math.abs(a - k - w / 12) > 34)
                    line(a, b, a + 5, b + 3, j % 2 ? '#ffffffaa' : '#88452499', 3);
            }
        }
    }
    function cut(f: number, q: number, old = false) {
        if (q <= 0)
            return;
        const a = x + w * f, b = y + (h + (senior ? 0 : 34)) * q;
        line(a - 2, y, a - 2, b, '#ffffff95', 3);
        line(a, y, a, b, old ? '#123246' : '#15354e', old ? 5 : 3);
        if (q < 1 && !old) {
            dot(a, b, 10, gold);
            dot(a, b, 4, '#192e42');
        }
    }
    for (const a of [1, 2])
        cut(a / 3, 1, true);
    for (const a of [1, 3, 5])
        cut(a / 6, split * (1 - nine));
    if (nine > 0)
        for (const a of [1, 2, 4, 5, 7, 8])
            cut(a / 9, nine);
    // Permanent pointer and matched horizontal coordinate on the ruler.
    const arrow = junior ? '#b64215' : '#ffd170';
    c.fillStyle = arrow;
    c.beginPath();
    c.moveTo(u - 12, y - 27);
    c.lineTo(u + 12, y - 27);
    c.lineTo(u, y - 10);
    c.fill();
    text(i === 0 && t < 933 ? '?' : '2/3', u, y - 52, portrait ? 34 : 32, gold, 800);
    const axis = y + h + (portrait ? 90 : 78);
    line(x, axis, x + w, axis, muted, 3);
    for (let z = 0; z <= 18; z++) {
        if (z % 6 !== 0 && (z % 3 !== 0 || split < 1 || nine > .5) && (z % 2 !== 0 || nine <= .5))
            continue;
        const a = x + w * z / 18;
        line(a, axis - 9, a, axis + 9, muted, 3);
    }
    text('0', x, axis + 35, 28, muted);
    text('1', x + w, axis + 35, 28, muted);
    c.setLineDash([6, 5]);
    line(u, y + h + (senior ? 0 : 35), u, axis, arrow, 3);
    c.setLineDash([]);
    dot(u, axis, 12, arrow);
    dot(u, axis, 5, '#142d42');
    if (proof)
        text('4/6', u, axis + 34, 30, gold, 780);
    const a = portrait ? 602 : 519, b = portrait ? 732 : 604, fs = portrait ? 54 : 56;
    function frac(num: string, den: string, cx: number, cy: number, ss: number, color = ink) {
        text(num, cx, cy - ss * .59, ss, color, 740);
        text(den, cx, cy + ss * .59, ss, color, 740);
        const width = Math.max(('' + num).length, ('' + den).length) * ss * .35 + 11;
        line(cx - width, cy, cx + width, cy, color, 4);
    }
    const mid = W / 2, gap = portrait ? 147 : 176;
    let hint: string;
    if (i === 3 || i === 4 || i === 7) {
        const count = nine === 1 ? 9 : split === 1 && nine === 0 ? 6 : split === 0 ? 3 : 0;
        for (let z = 0; z < count; z++) {
            const k = x + w * (z + .5) / count;
            if (junior && count === 6) {
                dot(k, y + h / 2 + 5, 23, '#fff3d4');
                dot(k - 8, y + h / 2, 3.8, '#24363d');
                dot(k + 8, y + h / 2, 3.8, '#24363d');
                c.beginPath();
                c.arc(k, y + h / 2 + 5, 8, 0.2, Math.PI - .2);
                c.strokeStyle = '#24363d';
                c.lineWidth = 2.8;
                c.stroke();
            }
            if (z < count * 2 / 3 && (i !== 3 || t >= 3524) && i !== 7 && count !== 0) {
                const j = portrait ? 755 : 593, xx = mid + (z - (count * 2 / 3 - 1) / 2) * (portrait ? 72 : 62);
                dot(xx, j, portrait ? 25 : 22, junior ? '#007965' : '#54dfc5');
                text(String(z + 1), xx, j, 27, junior ? '#fff' : '#102636', 800);
            }
        }
    }
    if (i === 0) {
        text(t < 2362 ? 'Hány harmad színes?' : '2/3  és  4/6', mid, a, fs);
        hint = t < 2362 ? 'A torta az egész.' : 'Hogyan lehet ugyanannyi?';
    }
    else if (i === 1 || i === 2) {
        const base = i === 1, part = base ? 2210 : 4267, den = base ? 3105 : 5200, mul = base ? 3562 : 2876;
        frac(base ? '2' : 'a', base ? '3' : 'b', mid - gap, a + 25, 48);
        if (t >= mul) {
            text('×', mid - gap / 2, a + 25, 43, muted);
            frac(base ? '2' : 'c', base ? '2' : 'c', mid, a + 25, 48, gold);
        }
        if (t >= (base ? 4629 : 6381)) {
            text('=', mid + gap / 2, a + 25, 43, muted);
            frac(base ? '2·2' : 'a·c', base ? '3·2' : 'b·c', mid + gap + 24, a + 25, 44, accent);
        }
        hint = t < part ? (base ? 'A tört két része' : 'c pozitív egész szám') : t < den ? 'Felül a számláló' : t < (base ? 3562 : 6381) ? 'Alul a nevező' : 'Mindkettőt ugyanazzal szorozzuk.';
    }
    else if (i === 3) {
        text(proof ? '2/3  =  4/6' : split === 1 ? 'Hány rész lett színes?' : '3 egyenlő rész', mid, a, fs, proof ? accent : ink);
        hint = split === 0 ? 'Ugyanazt az egészet nézzük.' : split < 1 ? 'Minden harmadot megfelezünk.' : 'A színes rész határa nem mozdult.';
    }
    else if (i === 4) {
        text(t < 2686 ? (t < 1581 ? '2/3' : '2/3  ×  2/2') : t < 4952 ? '2/3  =  4/6' : '2/3  =  4/6  =  6/9', mid, a, fs, ink);
        hint = t < 1581 ? 'Ugyanaz az egész.' : t < 2686 ? 'Minden harmadot kettéosztunk.' : t < 4000 ? '2 × 2 = 4      és      3 × 2 = 6' : t < 4952 ? 'Minden harmadot háromfelé osztunk.' : t < 6876 ? '2 × 3 = 6      és      3 × 3 = 9' : 'Mindhárom tört ugyanaz a pont.';
    }
    else if (i === 5 || i === 6) {
        const top = a - (portrait ? 52 : 31), width = portrait ? 540 : 580, l = mid - width / 2, hh = portrait ? 82 : 57;
        rect(l, top, width, hh, 0, junior ? '#ead6b2' : '#394e60');
        rect(l, top, width * .6, hh, 0, '#ffb95a');
        for (let z = 1; z < 5; z++)
            line(l + width * z / 5, top, l + width * z / 5, top + hh, '#15253d', 4);
        const q = i === 5 ? p(1829, 3200) : 1;
        for (let z = 1; z <= 3; z++)
            line(l, top + hh * z / 4, l + width * q, top + hh * z / 4, '#15253d', 2);
        const formula = i === 6 && t < 3067 ? 'Hibás, ha csak felül szorzunk' : twenty ? '3/5  =  12/20' : i === 6 ? 'Alul is szorozz!' : t < 743 ? 'Öt egyenlő rész' : t < 1829 ? '3/5' : t < 7333 ? '(3 × 4) / (5 × 4)' : t < 8724 ? '3 × 4 = 12' : '5 × 4 = ?';
        text(formula, mid, b - 1, portrait ? 40 : 43, i === 6 && t < 3067 ? red : ink, 750);
        hint = i === 6 ? (t < 3067 ? 'Így megváltozna az érték.' : 'A nevezőt is négyszerezzük.') : t < 1829 ? 'Az alsó ábra egy másik egész.' : twenty ? '20 kis részből 12 színes.' : 'Minden ötödből négy kis rész lesz.';
    }
    else {
        text('2/3  =  4/6  =  6/9', mid, a, fs, accent);
        hint = t < 4190 ? 'Változik a felosztás.' : 'A tört értéke ugyanaz marad.';
    }
    text(hint, mid, portrait ? 855 : 670, portrait ? 33 : 32, muted, 560);
    return { x, y, w, h, u, axis, W, H, proof, twenty };
}
