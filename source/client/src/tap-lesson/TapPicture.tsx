/** A koppintós lecke képei: saját, egyszerű rajzok. Számláláskor a csoportok egymás után kiemelődnek, alattuk az addigi összeg. */
import { useEffect, useState } from "react";
import type { TapItem, TapPictureData } from "@shared/tap-lesson";

const ITEM: Record<TapItem, JSX.Element> = {
  cseresznye: <><path d="M12 14C12 8 15 4 19 2" fill="none" stroke="#3f7d2c" strokeWidth="2" strokeLinecap="round" /><path d="M18 3c-4-1-6 1-7 3 3 1 6 0 7-3Z" fill="#58a83f" /><circle cx="11" cy="16" r="6.5" fill="#d3263c" /><circle cx="8.8" cy="13.8" r="1.6" fill="#ff9aa6" /></>,
  alma: <><path d="M12 8c-4-3-9-1-9 5 0 5 4 9 6 9 1 0 2-.6 3-.6s2 .6 3 .6c2 0 6-4 6-9 0-6-5-8-9-5Z" fill="#e2502f" /><path d="M12 8c0-3 1-5 3-6" fill="none" stroke="#6b4423" strokeWidth="2" strokeLinecap="round" /><path d="M13 5c2-2 5-2 6-1-1 2-4 3-6 1Z" fill="#58a83f" /></>,
  ceruza: <><path d="M9 7h6v14H9z" fill="#f4b51e" /><path d="M9 7l3-6 3 6z" fill="#f3d9b1" /><path d="M11 3l1-2 1 2z" fill="#333" /><path d="M9 19h6v3H9z" fill="#e8768a" /><path d="M12 7v12" stroke="#c98a07" strokeWidth="1" /></>,
  cipo: <><path d="M3 9c3 1 5 0 6-2 2 4 5 6 9 6 3 0 4 2 4 5H3Z" fill="#3b73c8" /><path d="M2.5 17.5h20v2.5h-20z" fill="#1f3f73" /><path d="M10 10l2-1.4M12.5 12l1.6-1.6" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" /></>,
  ujj: <><rect x="7.5" y="3" width="9" height="19" rx="4.5" fill="#f2bd95" /><path d="M9.5 8.5c0-2 1-3 2.5-3s2.5 1 2.5 3z" fill="#fbe3d3" /><path d="M9.5 14h5" stroke="#d2946a" strokeWidth="1.2" strokeLinecap="round" /></>,
  erme: <><circle cx="12" cy="12" r="10" fill="#e0a21b" /><circle cx="12" cy="12" r="7.5" fill="#f7cb56" /><path d="M12 8v8" stroke="#a87208" strokeWidth="2" strokeLinecap="round" /></>,
  gomb: <circle cx="12" cy="12" r="9" fill="#3567c4" />,
};
const NAMES: Record<TapItem, string> = { cseresznye: "cseresznye", alma: "alma", ceruza: "ceruza", cipo: "cipő", ujj: "ujj", erme: "érme", gomb: "pötty" };
const BOXES: Record<TapPictureData["box"], string> = { tanyer: "tányér", doboz: "doboz", lap: "csoport" };

export function pictureText(p: TapPictureData): string {
  const [size] = p.groups, same = p.groups.every((n) => n === size);
  return same ? `${p.groups.length} ${BOXES[p.box]}, mindegyiken ${size} ${NAMES[p.item]}` : `${p.groups.length} ${BOXES[p.box]}: ${p.groups.join(", ")} ${NAMES[p.item]}`;
}

/** Oszlopok a csoportok száma szerint, hogy ne maradjon árva csoport a sor végén. */
const COLUMNS = [0, 1, 2, 3, 2, 3, 3, 5, 5, 5, 5];
const STEP_MS = 900;
const calm = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

export function TapPicture({ picture, count, small = false }: { picture: TapPictureData; count?: "darab" | "csoport" | "egy"; small?: boolean }) {
  const all = count === "egy" ? 1 : picture.groups.length;
  const [lit, setLit] = useState(() => (count && !calm() ? 1 : all));
  useEffect(() => {
    if (!count || lit >= all) return;
    const id = window.setTimeout(() => setLit((n) => n + 1), STEP_MS);
    return () => window.clearTimeout(id);
  }, [count, lit, all]);
  const sums = picture.groups.map((_, i) => picture.groups.slice(0, i + 1).reduce((a, b) => a + b, 0));
  return (
    <div className={`tap-picture${small ? " tap-picture--small" : ""}`} data-many={picture.groups.length > 6 || undefined} data-cols={small ? undefined : COLUMNS[picture.groups.length]} role="img" aria-label={pictureText(picture)} data-testid={small ? undefined : "tap-picture"}>
      {picture.groups.map((n, i) => (
        <div key={i} className={`tap-group tap-group--${picture.box}`} data-lit={(count && i < lit) || undefined}>
          <div className="tap-items" data-wide={n > 6 || undefined}>
            {Array.from({ length: n }, (_, k) => <svg key={k} viewBox="0 0 24 24" aria-hidden="true">{ITEM[picture.item]}</svg>)}
          </div>
          {count ? <span className="tap-sum">{i < lit ? (count === "csoport" ? i + 1 : sums[i]) : ""}</span> : null}
        </div>
      ))}
    </div>
  );
}
