/**
 * HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): label geometry of rendered lesson figures.
 *
 * Shared by the live audit (tests/visual-label-audit.audit.ts) and the targeted E2E specs. `measureFigureLabels` runs INSIDE the
 * page (`page.evaluate(measureFigureLabels, options)`), so it must stay self-contained: no imports, no outer references.
 *
 * Text is measured per glyph run, not per <text> element: a <text> with several positioned <tspan>s (a column header row, a
 * two-line label) is one element but several visual runs, and its element box would report false overlaps. A run is a sequence of
 * characters on one baseline without a gap wider than half an em; its box is the union of `getExtentOfChar` boxes in screen
 * pixels, shrunk vertically by 15 % (the extent spans ascent + descent, the inked glyphs do not).
 */
export type FigureLabelOptions = { minPx: number; minContrast: number; sectionSelector?: string };

export type FigureLabelReport = {
  section: number;
  kind: string | null;
  rendered: boolean;
  svgTexts: number;
  overlaps: string[];
  clipped: string[];
  small: string[];
  lowContrast: string[];
  htmlOverflow: string[];
  minPx: number | null;
  width: number;
};

export function figureLabelAuditStatus(report: FigureLabelReport): "missing" | "defect" | "ok" {
  if (!report.rendered) return "missing";
  const problems = [report.overlaps, report.clipped, report.small, report.lowContrast, report.htmlOverflow];
  return problems.some((labels) => labels.length > 0) ? "defect" : "ok";
}

export function measureFigureLabels(options: FigureLabelOptions): FigureLabelReport[] {
  type Run = { owner: number; text: string; l: number; t: number; r: number; b: number; cx: number; cy: number };
  const parseColor = (value: string | null): [number, number, number, number] | null => {
    if (!value) return null;
    const m = value.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const resolveCss = (raw: string): [number, number, number, number] | null => {
    const probe = document.createElement("span");
    probe.style.color = raw;
    document.body.appendChild(probe);
    const c = parseColor(getComputedStyle(probe).color);
    probe.remove();
    return c;
  };
  const lum = ([r, g, b]: number[]) => {
    const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrast = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const blend = (top: [number, number, number, number], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const htmlBackground = (el: Element | null): number[] => {
    for (let e = el; e; e = e.parentElement) {
      const c = parseColor(getComputedStyle(e).backgroundColor);
      if (c && c[3] > 0.5) return c.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const paintOf = (shape: Element): [number, number, number, number] | null => {
    const cs = getComputedStyle(shape);
    if (cs.fill === "none" || cs.visibility === "hidden") return null;
    const opacity = Number(cs.fillOpacity || 1) * Number(cs.opacity || 1);
    const url = cs.fill.match(/url\("?#([^")]+)"?\)/);
    if (url) {
      const stops = [...((shape as SVGElement).ownerSVGElement?.querySelectorAll(`[id="${url[1]}"] stop`) ?? [])].map((s) => resolveCss(getComputedStyle(s).stopColor)).filter((c): c is [number, number, number, number] => !!c);
      if (!stops.length) return null;
      const avg = [0, 1, 2].map((i) => stops.reduce((a, s) => a + s[i], 0) / stops.length);
      return [avg[0], avg[1], avg[2], opacity];
    }
    const c = parseColor(cs.fill);
    return c ? [c[0], c[1], c[2], c[3] * opacity] : null;
  };
  const sections = [...document.querySelectorAll<HTMLElement>(options.sectionSelector ?? '[data-testid^="lesson-section-"]')];
  return sections.map((sec, fallback) => {
    const idx = Number((sec.getAttribute("data-testid") ?? "").replace(/^lesson-section-/, "")) || fallback;
    const block = sec.querySelector<HTMLElement>('[data-block="animate"]') ?? sec;
    const kind = block.querySelector("[data-anim]")?.getAttribute("data-anim") ?? null;
    const report: FigureLabelReport = { section: idx, kind, rendered: !!block.querySelector("figure, [data-anim]"), svgTexts: 0, overlaps: [], clipped: [], small: [], lowContrast: [], htmlOverflow: [], minPx: null, width: Math.round(block.getBoundingClientRect().width) };
    if (!report.rendered) return report;
    block.scrollIntoView({ block: "start" });
    const svgs = [...block.querySelectorAll<SVGSVGElement>("svg")].filter((svg) => svg.querySelector("text") && !svg.parentElement?.closest("svg"));
    const runs: Run[] = [];
    let owner = 0;
    for (const svg of svgs) {
      const view = svg.getBoundingClientRect();
      const svgRuns: Run[] = [];
      for (const text of svg.querySelectorAll<SVGTextElement>("text")) {
        const cs = getComputedStyle(text);
        if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0 || !(text.textContent ?? "").trim()) continue;
        const m = text.getScreenCTM();
        if (!m) continue;
        const scale = Math.hypot(m.a, m.b);
        // Rendered font size of every element that directly holds characters.
        for (const el of [text, ...text.querySelectorAll<SVGTSpanElement>("tspan")]) {
          const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim());
          if (!own) continue;
          const px = parseFloat(getComputedStyle(el).fontSize) * scale;
          report.minPx = report.minPx === null ? px : Math.min(report.minPx, px);
          if (px < options.minPx - 0.05) report.small.push(`${(el.textContent ?? "").trim().slice(0, 40)} (${px.toFixed(1)} px)`);
        }
        const n = text.getNumberOfChars();
        const content = text.textContent ?? "";
        let run: Run | null = null;
        const em = parseFloat(cs.fontSize) * scale;
        const flush = () => { if (run && run.text.trim()) { svgRuns.push(run); runs.push(run); } run = null; };
        for (let i = 0; i < n; i++) {
          let box: DOMRect;
          try { box = text.getExtentOfChar(i); } catch { continue; }
          const p1 = new DOMPoint(box.x, box.y).matrixTransform(m), p2 = new DOMPoint(box.x + box.width, box.y + box.height).matrixTransform(m);
          const l = Math.min(p1.x, p2.x), r = Math.max(p1.x, p2.x), t = Math.min(p1.y, p2.y), b = Math.max(p1.y, p2.y);
          if (r - l <= 0 && b - t <= 0) continue;
          const ch = content[i] ?? "";
          const cur = run as Run | null;
          if (cur && Math.abs((cur.t + cur.b) / 2 - (t + b) / 2) < em * 0.3 && l - cur.r < em * 0.5 && l >= cur.l - 1) {
            cur.r = Math.max(cur.r, r); cur.t = Math.min(cur.t, t); cur.b = Math.max(cur.b, b); cur.text += ch;
          } else {
            flush();
            run = { owner, text: ch, l, t, r, b, cx: 0, cy: 0 };
          }
        }
        flush();
        owner++;
        report.svgTexts++;
        // A parent may have no ink of its own. Sample each painted text node at its actual position.
        for (const el of [text, ...text.querySelectorAll<SVGTSpanElement>("tspan")]) {
          const fill = paintOf(el);
          if (!fill) continue;
          for (const node of el.childNodes) {
            const label = node.textContent?.trim();
            if (node.nodeType !== Node.TEXT_NODE || !label) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const box = range.getBoundingClientRect();
            if (!box.width || !box.height) continue;
            const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
            const under = document.elementsFromPoint(cx, cy).filter((e) => e !== text && !text.contains(e) && e.namespaceURI === "http://www.w3.org/2000/svg" && /^(rect|circle|ellipse|path|polygon)$/.test(e.localName) && svg.contains(e));
            let base = htmlBackground(svg);
            for (const shape of under.reverse()) { const pnt = paintOf(shape); if (pnt) base = blend(pnt, base); }
            const ratio = contrast(blend(fill, base), base);
            if (ratio < options.minContrast) report.lowContrast.push(`${label.slice(0, 40)} (${ratio.toFixed(2)})`);
          }
        }
      }
      for (const r of svgRuns) {
        const h = r.b - r.t;
        r.t += h * 0.15; r.b -= h * 0.15;
        r.cx = (r.l + r.r) / 2; r.cy = (r.t + r.b) / 2;
        if (r.l < view.left - 1 || r.r > view.right + 1 || r.t < view.top - 1 || r.b > view.bottom + 1) report.clipped.push(r.text.trim().slice(0, 40));
      }
      for (let i = 0; i < svgRuns.length; i++) for (let j = i + 1; j < svgRuns.length; j++) {
        const a = svgRuns[i], b = svgRuns[j];
        const ix = Math.min(a.r, b.r) - Math.max(a.l, b.l), iy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
        if (ix > 1 && iy > 1) report.overlaps.push(`${a.text.trim().slice(0, 30)} × ${b.text.trim().slice(0, 30)}`);
      }
    }
    // HTML figures (process, timeline, cards): text that leaves the figure or is cut by its own box.
    const fig = block.querySelector<HTMLElement>("figure, [data-anim]");
    if (fig) {
      const fr = fig.getBoundingClientRect();
      const scrollable = (el: HTMLElement) => {
        for (let e: HTMLElement | null = el.parentElement; e && e !== fig.parentElement; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
        return false;
      };
      for (const el of fig.querySelectorAll<HTMLElement>("*")) {
        if (el.closest("svg") || !(el.textContent ?? "").trim() || el.children.length) continue;
        const r = el.getBoundingClientRect();
        // Visually hidden text (sr-only: 1 px box, clipped) is for screen readers; a horizontally scrollable table is reachable.
        if (r.width <= 1 || r.height <= 1 || scrollable(el)) continue;
        if (r.left < fr.left - 1 || r.right > fr.right + 1) report.htmlOverflow.push(`${(el.textContent ?? "").trim().slice(0, 40)} (kilóg)`);
        else if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(getComputedStyle(el).overflowX)) report.htmlOverflow.push(`${(el.textContent ?? "").trim().slice(0, 40)} (levágva)`);
      }
    }
    return report;
  });
}
