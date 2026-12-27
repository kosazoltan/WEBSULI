/** Előfizetés F8 — a gyerek saját leckéi a főoldal tetején. Párosított gyerek és átadott lecke nélkül nem látszik, és nem is kérdez. */
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { getLearnerToken, learnerHeaders } from "@/lib/learnerProfile";

type Lesson = { id: string; title: string; subject: string; grade: number };

export function ChildOwnMaterials() {
  const token = getLearnerToken();
  const { data: lessons = [] } = useQuery<Lesson[]>({
    queryKey: ["/api/learner/own-materials", token], enabled: token !== null, retry: false,
    queryFn: async () => {
      const res = await fetch("/api/learner/own-materials", { headers: { accept: "application/json", ...learnerHeaders() } });
      return res.ok ? ((await res.json()) as { lessons: Lesson[] }).lessons : []; // kikapcsolt családi fióknál 404
    },
  });
  if (!lessons.length) return null;
  return (
    <section aria-labelledby="child-own" className="container relative z-10 mx-auto px-4 pt-4" data-testid="child-own-materials">
      <h2 id="child-own" className="mb-2 text-lg font-bold text-white">Csak neked készült</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {lessons.map((l) => (
          <li key={l.id}>
            <Link href={`/preview/${l.id}`} className="block min-h-16 rounded-xl border-2 border-amber-300 bg-slate-900 p-4 text-white hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200" data-testid={`child-own-${l.id}`}>
              <span className="block break-words font-bold leading-snug">{l.title}</span>
              <span className="text-sm text-slate-200">{l.subject}, {l.grade}. osztály</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
