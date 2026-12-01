import { Fragment, type CSSProperties } from "react";

import { fractionLayout, fractionNumberText, sentencePartsView, spreadMapSpots, wordBuilderView, type VarietyTone } from "@shared/variety-visual-layout";

/**
 * TGM S6c-2a (docs/specs/2026-11-29-tgm-s6c2a-sav-abrak.md): a négy leíratlan ábrafajta — tört, térkép, szóépítés, mondatrészek —
 * sávszínű megjelenítője. Szín KIZÁRÓLAG CSS-osztályból: `.vv-*` (lesson-design.css) és a forrás-ábrák kontraszttal mért
 * `sv-tone-a|b|c` tónusai (az évfolyamsáv tokenjei) — kódba írt szín nincs. Az elrendezés tiszta logikája (áltört, jelölő-
 * széttolás, összeolvasás tilalma, szerep-tónus) a `shared/variety-visual-layout.ts`-ben, teszttel.
 */

type Props = { params: Record<string, unknown>; caption: string };

const FRAME = "vv-figure motion-safe:animate-draw border rounded-lg bg-card p-4 motion-reduce:animate-none";
const toneClass = (tone: VarietyTone) => `sv-tone-${tone}`;
const TONE_ORDER: readonly VarietyTone[] = ["a", "b", "c"];

function Caption({ text, fallback }: { text: string; fallback: string }) {
  return <figcaption className="vv-caption">{text.trim() || fallback}</figcaption>;
}

function Frac({ top, bottom }: { top: number; bottom: number }) {
  return (
    <span className="vv-frac">
      <span className="vv-frac-num">{fractionNumberText(top)}</span>
      <span className="vv-frac-line" aria-hidden="true" />
      <span className="vv-frac-den">{fractionNumberText(bottom)}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ tört */

function slicePath(i: number, n: number): string {
  const a0 = (i / n) * 2 * Math.PI - Math.PI / 2;
  const a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2;
  const p = (a: number) => `${(50 + 44 * Math.cos(a)).toFixed(2)} ${(50 + 44 * Math.sin(a)).toFixed(2)}`;
  return `M50 50 L${p(a0)} A44 44 0 0 1 ${p(a1)} Z`;
}

function arcPath(share: number): string {
  const a1 = share * 2 * Math.PI - Math.PI / 2;
  const end = `${(50 + 44 * Math.cos(a1)).toFixed(2)} ${(50 + 44 * Math.sin(a1)).toFixed(2)}`;
  return `M50 50 L50 6 A44 44 0 ${share > 0.5 ? 1 : 0} 1 ${end} Z`;
}

export function FractionVisual({ params, caption }: Props) {
  const f = fractionLayout(params.numerator, params.denominator);
  const sign = f.numerator < 0 ? "\u2212" : "";
  const hasRest = f.remainder > 1e-9;
  const mixed = f.improper ? `${sign}${f.wholes} egész${hasRest ? ` ${fractionNumberText(f.remainder)}/${fractionNumberText(f.denominator)}` : ""}` : "";
  return (
    <figure className={`${FRAME} sv-tone-a`} data-anim="fraction">
      <div className="vv-fraction">
        <svg viewBox="0 0 100 100" className="vv-pie" role="img" aria-label={`${fractionNumberText(f.numerator)}/${fractionNumberText(f.denominator)}${mixed ? ` = ${mixed}` : ""}`}>
          {f.cells === 1
            ? <circle cx="50" cy="50" r="44" className={f.pieFilled >= 1 ? "vv-slice vv-slice-on" : "vv-slice"} />
            : f.cells > 0
            ? Array.from({ length: f.cells }, (_, i) => (
              <path key={i} d={slicePath(i, f.cells)} className={i < f.pieFilled ? "vv-slice vv-slice-on" : "vv-slice"} />
            ))
            : (
              // Nagy nevező (> FRACTION_MAX_DENOMINATOR): arányos körcikk, a tört értéke változatlan (a 701-es PR review-ja).
              <>
                <circle cx="50" cy="50" r="44" className="vv-slice" />
                {f.pieFilled >= f.denominator
                  ? <circle cx="50" cy="50" r="44" className="vv-slice vv-slice-on" />
                  : f.pieFilled > 0 && <path d={arcPath(f.pieFilled / f.denominator)} className="vv-slice vv-slice-on" />}
              </>
            )}
        </svg>
        <div className="vv-fraction-number" aria-hidden="true">
          <Frac top={f.numerator} bottom={f.denominator} />
          {f.improper && (
            <>
              <span className="vv-eq">=</span>
              <span className="vv-mixed">
                <span className="vv-whole">{sign}{f.wholes}</span>
                {hasRest && <Frac top={f.remainder} bottom={f.denominator} />}
              </span>
            </>
          )}
        </div>
      </div>
      <div className="vv-bars">
        {f.bars.map((filled, b) => (
          <Fragment key={b}>
            {/* A sávként meg nem jelenített egészek a teljes sávok UTÁN, a maradék sávja előtt — a sorrend a vegyes szám olvasata. */}
            {b === f.wholes - f.hiddenWholes && f.hiddenWholes > 0 && <span className="vv-more">… és még {f.hiddenWholes} egész</span>}
            {f.cells > 0
              ? (
                <div className="vv-bar" style={{ "--vv-cells": f.cells } as CSSProperties}>
                  {Array.from({ length: f.cells }, (_, i) => <span key={i} className={i < filled ? "vv-cell vv-cell-on" : "vv-cell"} />)}
                </div>
              )
              : (
                <div className="vv-bar vv-bar-solid">
                  <span className="vv-cell vv-cell-on" style={{ width: `${Math.round((filled / f.denominator) * 1000) / 10}%` }} />
                </div>
              )}
          </Fragment>
        ))}
        {f.hiddenWholes > 0 && !hasRest && <span className="vv-more">… és még {f.hiddenWholes} egész</span>}
      </div>
      <Caption text={caption} fallback="Tört" />
    </figure>
  );
}

/* ------------------------------------------------------------------ térkép */

export function MapVisual({ params, caption }: Props) {
  const spots = spreadMapSpots(params.spots);
  return (
    <figure className={FRAME} data-anim="map">
      <div className="vv-map" role="img" aria-label={spots.length ? spots.map((s, i) => `${i + 1}. ${s.label}`).join(", ") : "Térkép megadott pont nélkül"}>
        {spots.map((s, i) => (
          <span key={i} className={`vv-marker ${toneClass(TONE_ORDER[i % 3])}`} style={{ left: `${s.x}%`, top: `${s.y}%` }} aria-hidden="true">{i + 1}</span>
        ))}
      </div>
      {spots.length > 0 && (
        <ol className="vv-legend">
          {spots.map((s, i) => (
            <li key={i}><span className={`vv-legend-dot ${toneClass(TONE_ORDER[i % 3])}`} aria-hidden="true">{i + 1}</span>{s.label}</li>
          ))}
        </ol>
      )}
      <Caption text={caption} fallback="Térkép" />
    </figure>
  );
}

/* ------------------------------------------------------------------ szóépítés */

export function WordBuilderVisual({ params, caption }: Props) {
  const { parts, result } = wordBuilderView(params);
  return (
    <figure className={FRAME} data-anim="wordBuilder">
      <div className="vv-word">
        {parts.map((part, i) => (
          <span key={i} className="vv-word-item">
            <span className={`vv-chip ${toneClass(TONE_ORDER[i % 3])}`}>{part}</span>
            {i < parts.length - 1 && <span className="vv-op" aria-hidden="true">+</span>}
          </span>
        ))}
        {result && (
          <span className="vv-word-item">
            <span className="vv-op" aria-hidden="true">=</span>
            <span className="vv-chip vv-chip-result">{result}</span>
          </span>
        )}
      </div>
      <Caption text={caption} fallback="Szóépítés" />
    </figure>
  );
}

/* ------------------------------------------------------------------ mondatrészek */

export function SentencePartsVisual({ params, caption }: Props) {
  const parts = sentencePartsView(params);
  return (
    <figure className={FRAME} data-anim="sentenceParts">
      <div className="vv-sentence">
        {parts.map((p, i) => (
          <span key={i} className={`vv-part ${toneClass(p.tone)}`}>
            {p.role && <span className="vv-role">{p.role}</span>}
            <span className="vv-part-text">{p.text}</span>
          </span>
        ))}
      </div>
      <Caption text={caption} fallback="Mondatrészek" />
    </figure>
  );
}

/* ------------------------------------------------------------------ folyamat és idővonal (csak jelölt leckén — S6c-2c) */

/** S6c-2c: a modell paraméteréből csak a nem üres szövegek (tűrő olvasás); 2-nél kevesebb elemnél nincs ábra. */
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : []);
/** ≤ 5 lépés széles tárolóban egy sorban fér el; több lépés mindig egymás alatt (a CSS tárolólekérdezése dönt). */
const PROCESS_ROW_MAX = 5;
/** „1848: forradalom” — a kettőspont előtti, legfeljebb ennyi karakteres rész az időpont. */
const TIMELINE_WHEN_MAX = 24;

export function ProcessVisual({ params, caption }: Props) {
  const steps = texts(params.steps);
  if (steps.length < 2) return null;
  return (
    <figure className={FRAME} data-anim="process" data-style="v2">
      <div className="vv-flow">
        <ol className="vv-steps" data-layout={steps.length <= PROCESS_ROW_MAX ? "row" : "column"}>
          {steps.map((step, i) => (
            <li key={i} className={`vv-step ${toneClass(TONE_ORDER[i % 3])}`}>
              <span className="vv-step-num" aria-hidden="true">{i + 1}</span><span className="vv-step-text">{step}</span>
            </li>
          ))}
        </ol>
      </div>
      <Caption text={caption} fallback="Folyamat" />
    </figure>
  );
}

export function TimelineVisual({ params, caption }: Props) {
  const events = texts(params.events).map((e) => {
    const at = e.indexOf(": ");
    return at > 0 && at <= TIMELINE_WHEN_MAX ? { when: e.slice(0, at), what: e.slice(at + 2) } : { when: "", what: e };
  });
  if (events.length < 2) return null;
  return (
    <figure className={FRAME} data-anim="timeline" data-style="v2">
      <ol className="vv-timeline">
        {events.map((e, i) => (
          <li key={i} className={`vv-event ${toneClass(TONE_ORDER[i % 3])}`}>
            <span className="vv-event-dot" aria-hidden="true" />
            {e.when && <span className="vv-event-when">{e.when}</span>}<span className="vv-event-what">{e.what}</span>
          </li>
        ))}
      </ol>
      <Caption text={caption} fallback="Idővonal" />
    </figure>
  );
}
