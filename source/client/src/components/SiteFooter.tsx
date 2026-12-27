/** Előfizetés F9 — a jogi oldalak elérése. Leckében, játékban és az admin felületen nem jelenik meg, hogy ne zavarja a munkát. */
import { Link, useLocation } from "wouter";
import { LEGAL_DOCUMENTS, PROVIDER } from "@shared/legal";

const SHOWN_ON = ["/", "/games", "/login", "/belepes", "/fiok", "/profile", "/csalad", "/gyerek", "/feliratkozas", "/leiratkozas", ...LEGAL_DOCUMENTS.map((d) => d.path)];
const SHORT: Record<string, string> = { "/adatvedelem": "Adatkezelés", "/sutik": "Sütik", "/aszf": "ÁSZF", "/elallas": "Elállás" };

export function SiteFooter() {
  const [location] = useLocation();
  if (!SHOWN_ON.includes(location)) return null;
  return (
    <footer className="relative z-10 border-t border-slate-700 bg-slate-950 px-3 py-5 text-slate-100" data-testid="site-footer">
      <nav aria-label="Jogi oldalak" className="mx-auto max-w-5xl">
        <ul className="flex flex-wrap justify-center">
          {LEGAL_DOCUMENTS.map((d) => <li key={d.path}><Link href={d.path} className="inline-flex min-h-11 items-center rounded px-2 text-sm sm:px-4 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">{SHORT[d.path] ?? d.title}</Link></li>)}
        </ul>
        <p className="mt-2 text-center text-sm text-slate-300">Üzemelteti: {PROVIDER.short}</p>
      </nav>
    </footer>
  );
}

/** Nyilatkozat mellé: új lapon nyílik, hogy a kitöltött űrlap ne vesszen el. */
export const LegalLink = ({ to, children }: { to: string; children: string }) => (
  <a href={to} target="_blank" rel="noopener" className="font-medium underline underline-offset-4" onClick={(e) => e.stopPropagation()}>{children}</a>
);
