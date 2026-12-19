import { useEffect, useId, useMemo } from "react";
import { logger } from "@/lib/logger";

import { parseVisualParams } from "@shared/lesson-visual-params";
import { sanitizeIllustration } from "@shared/illustration-svg";
import { decisionTreeLayout, normalizeVisualText, type DecisionTreeVisualNode, type VisualTone } from "@shared/source-visual-render";

/**
 * Spec docs/specs/2026-11-22-tgm-s2b1-dontesi-fa-kepes-kartya.md (S2b-1): a forrás döntési fájának és képes kártyáinak
 * újrarajzolása. Csak érvényes paraméterből rajzolunk (`shared/lesson-visual-params.ts` szigorú sémája); a szöveg React
 * szövegcsomópont. A kártya rajza a meglévő illusztráció-tisztító allowlistjén átment SVG (nincs script, esemény, hivatkozás, stílus) —
 * ugyanaz az út, mint az `illustration` ábráé (`explanatory-visuals.tsx`). Szín a sáv tokenjeiből (`lesson-design.css`, `.sv-tree*`,
 * `.sv-pcard*` — a compareCards `.sv-card` osztályától elkülönítve), és a levél tónusát alakjel is jelzi.
 */
type AnimProps = { params: Record<string, unknown>; caption: string };

const FRAME = "motion-safe:animate-draw border rounded-lg bg-card p-4 motion-reduce:animate-none sv-figure";
const TONES: VisualTone[] = ["a", "b", "c"];
const TONE_MARK: Record<VisualTone, string> = { a: "●", b: "▲", c: "■", neutral: "" };

function Caption({ caption, shown }: { caption: string; shown: ReadonlyArray<string | undefined> }) {
  const own = normalizeVisualText(caption);
  if (!own || shown.some((s) => s && normalizeVisualText(s) === own)) return null;
  return <figcaption className="text-sm text-muted-foreground mt-2">{caption}</figcaption>;
}

/** Egymásba ágyazott lista: a gyerekek ugyanannak a szülőnek a listaelemei; az ág felirata a listaelem szövegének része. */
function TreeNode({ node, branch, tone }: { node: DecisionTreeVisualNode; branch?: string; tone?: VisualTone }) {
  const leaf = !node.branches?.length;
  return (
    <>
      <div className={`sv-tree-node${leaf ? ` sv-tree-leaf sv-tone-${tone ?? "a"}` : ""}`}>
        {branch && <span className="sv-tree-branch">{branch}</span>}
        {branch && <span className="sr-only">: </span>}
        {leaf && tone && TONE_MARK[tone] && <span className="sv-tone-mark" aria-hidden="true">{TONE_MARK[tone]}</span>}
        <span className="sv-tree-text">{node.text}</span>
      </div>
      {!leaf && (
        <ul className="sv-tree-children">
          {node.branches!.map((b, i) => (
            <li key={i} className="sv-tree-item"><TreeNode node={b.node} branch={b.label} tone={TONES[i % TONES.length]} /></li>
          ))}
        </ul>
      )}
    </>
  );
}

export function DecisionTreeAnim({ params, caption }: AnimProps) {
  const p = parseVisualParams("decisionTree", params);
  if (!p) return null;
  return (
    <figure className={FRAME} data-anim="decisionTree">
      <div className={`sv-tree sv-tree--${decisionTreeLayout(p.root)}`}>
        <TreeNode node={p.root} />
      </div>
      <Caption caption={caption} shown={[p.root.text]} />
    </figure>
  );
}

function CardArt({ svg, label }: { svg: string; label: string }) {
  // Vak kör 1–2 (L2, L6): a rajz saját azonosítói kártyánként névterezve (a tisztító DOM-ján, csak attribútumokon) — két rajz azonos
  // helyi azonosítója (színátmenet, vágóalak) nem ütközik, a rajz felirata érintetlen.
  const uid = useId();
  // ILLUSZTRACIO-KONTRASZT-REJTES: display mode — a label under 4.5:1 gets a hue-keeping colour instead of hiding the drawing.
  const check = useMemo(() => sanitizeIllustration(svg, { idPrefix: `svp${uid}`, display: true }), [svg, uid]);
  useEffect(() => { if (!check.ok) logger.warn("[illustration] hidden:", check.problems.join("; ")); }, [check]);
  if (!check.ok) return null;
  const html = check.svg;
  return (
    <div
      className="sv-pcard-art lesson-figure-paper"
      role="img"
      aria-label={label}
      // A tartalom a shared/illustration-svg.ts allowlistjén átment SVG (nincs script, esemény, link, stílus).
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function PictureCardsAnim({ params, caption }: AnimProps) {
  const p = parseVisualParams("pictureCards", params);
  if (!p) return null;
  return (
    <figure className={FRAME} data-anim="pictureCards">
      <ul className="sv-pcards-grid">
        {p.cards.map((c, i) => (
          <li key={i} className={`sv-pcard sv-tone-${TONES[i % TONES.length]}`}>
            <CardArt svg={c.svg} label={c.label} />
            <span className="sv-pcard-label">{c.label}</span>
            {c.caption && <span className="sv-pcard-caption">{c.caption}</span>}
            {c.example && <span className="sv-pcard-example">{c.example}</span>}
          </li>
        ))}
      </ul>
      <Caption caption={caption} shown={[]} />
    </figure>
  );
}
