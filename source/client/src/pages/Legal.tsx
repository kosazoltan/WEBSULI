/** Előfizetés F9 (docs/specs/2026-12-27-elofizetes-f9-jogi-oldalak.md) — impresszum, adatkezelés, sütik, ÁSZF, elállás. A szöveg: shared/legal.ts. */
import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import NotFound from "@/pages/not-found";
import { LEGAL_DOCUMENTS, LEGAL_UPDATED, type Block } from "@shared/legal";

function LegalBlock({ block }: { block: Block }) {
  if (typeof block === "string") return <p>{block}</p>;
  if ("link" in block) return <p><Link href={block.link} className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4">{block.text}</Link></p>;
  if ("list" in block) return <ul className="list-disc space-y-1.5 pl-6">{block.list.map((item) => <li key={item}>{item}</li>)}</ul>;
  return (
    <div className="divide-y rounded-md border">
      {block.rows.map((row) => (
        <div key={row.title} className="p-4">
          <h3 className="mb-1.5 font-bold">{row.title}</h3>
          <dl className="space-y-1.5">
            {row.items.map(([label, value]) => <div key={label} className="sm:grid sm:grid-cols-[10rem_1fr] sm:gap-3"><dt className="text-sm text-muted-foreground sm:pt-0.5">{label}</dt><dd className="break-words">{value}</dd></div>)}
          </dl>
        </div>
      ))}
    </div>
  );
}

export default function Legal() {
  const [location] = useLocation();
  const page = LEGAL_DOCUMENTS.find((d) => d.path === location.replace(/\/$/, ""));
  useEffect(() => {
    if (!page) return;
    const before = document.title;
    document.title = `${page.title} – WebSuli`;
    window.scrollTo(0, 0);
    return () => { document.title = before; };
  }, [page]);
  if (!page) return <NotFound />;
  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="page-legal">
      <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-4 text-base leading-relaxed sm:pt-8">
        <Button asChild variant="ghost" className="-ml-3 min-h-11 gap-1.5"><Link href="/"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Főoldal</Link></Button>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">{page.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Utolsó módosítás: {LEGAL_UPDATED}</p>
        {page.draft && <p className="mt-4 rounded-md border border-amber-500/60 bg-amber-50 p-3 text-sm text-amber-950" data-testid="legal-draft">Tervezet: a végleges szöveg jogi ellenőrzés után lép életbe. Addig előfizetni nem lehet.</p>}
        <p className="mt-4 text-lg">{page.intro}</p>
        {page.sections.map((section) => (
          <section key={section.title} className="mt-8 space-y-3">
            <h2 className="text-xl font-bold">{section.title}</h2>
            {section.blocks.map((block, i) => <LegalBlock key={i} block={block} />)}
          </section>
        ))}
      </main>
    </div>
  );
}
