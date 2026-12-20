import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";

import { lessonByFileQuery } from "./lesson-query";
import { LessonLoading } from "./LessonLoading";
import { dropUnknownBlocks, lessonSchema } from "@shared/lesson-schema";
import { tolerantLessonInput } from "@shared/lesson-experience";
import { nfcDeep } from "@shared/lesson-typography";
import { reloadIfNewerBuild } from "@/lib/app-version";
import { LessonRuntime } from "./LessonRuntime";

/**
 * Loads a stored lesson and hands it to the runtime — but only after re-validating it.
 *
 * The JSON in the database passed the gate when it was published; that does not make it
 * trustworthy at read time. A schema change, a hand-edited row or a partially written
 * record would otherwise render as a lesson that is quietly missing a third of itself.
 * Failing visibly is the correct behaviour for teaching material: a child cannot tell
 * that a section is absent, and a teacher can.
 */
type Material = { id: string; title?: string; classroom?: number | null };

/**
 * Lecke megnyitása (docs/specs/2026-10-17-lecke-betoltes.md): a lábléc (az admin-javítópanel) csak a lezárult betöltés után
 * jelenik meg — sikeres vagy hibás leckénél is, betöltés közben soha. Ugyanaz a gyorsítótár-bejegyzés, külön kérés nélkül.
 */
export function LessonView({ material, footer = null }: { material: Material; footer?: ReactNode }) {
  const { isLoading } = useQuery(lessonByFileQuery(material.id));
  return <>{<LessonViewBody material={material} />}{!isLoading && footer}</>;
}

function LessonViewBody({ material }: { material: Material }) {
  // Lecke megnyitása (2026-10-17): ugyanaz a lekérdezés, amit a Preview az anyag-metaadattal párhuzamosan már elindított.
  const { data, isLoading, error, refetch, isFetching } = useQuery(lessonByFileQuery(material.id));

  if (isLoading) return <LessonLoading classroom={material.classroom} />;

  if (error) {
    // Spec 2026-09-30 (U1, §C-V/1): a 409 a pontozó-verzió kapuja — a régi oldal nem pontozhat némán rosszul; a
    // felhasználó a kiszolgáló üzenetét és egy frissítő gombot kap, nem hálózati hibát (review #159).
    const status = (error as Error & { status?: number }).status;
    if (status === 404) {
      return (
        <div className="max-w-2xl mx-auto p-6 text-center">
          <p role="status">Ez a lecke jelenleg nem érhető el.</p>
          <a className="mt-3 inline-flex min-h-11 items-center underline" href="/">Vissza a tananyagokhoz</a>
        </div>
      );
    }
    const outdated = status === 409;
    return (
      <div className="max-w-2xl mx-auto p-6">
        <p className="flex items-start gap-2 text-sm text-red-700 dark:text-red-300" data-testid={outdated ? "lesson-outdated" : undefined}>
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          {outdated ? error.message : "A lecke nem tölthető be. Lehet, hogy most gyenge a hálózat."}
        </p>
        {outdated && (
          <button type="button" onClick={() => window.location.reload()} className="mt-3 mr-2 inline-flex items-center gap-2 min-h-11 px-4 rounded-lg border text-sm font-semibold" data-testid="lesson-refresh">
            <RotateCw className="w-4 h-4" /> Oldal frissítése
          </button>
        )}
        <button type="button" onClick={() => void refetch()} disabled={isFetching} className="mt-3 inline-flex items-center gap-2 min-h-11 px-4 rounded-lg border text-sm font-semibold" data-testid="lesson-retry">
          <RotateCw className={isFetching ? "w-4 h-4 animate-spin" : "w-4 h-4"} /> Újrapróbálás
        </button>
      </div>
    );
  }

  // Websuli Design (§2.4): NFC — minden ő/ű az előre összetett glifát kapja a lecke saját fontjából.
  const parsed = lessonSchema.safeParse(dropUnknownBlocks(tolerantLessonInput(nfcDeep(data?.lesson))));

  if (!parsed.success) {
    return (
      <div className="max-w-2xl mx-auto p-6 space-y-2">
        <p className="flex items-start gap-2 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          Ez a lecke sérült vagy hiányos, ezért nem jelenítjük meg. Szólj a
          tanárnak/adminnak — a hiba a leckében van, nem nálad.
        </p>
        <p className="text-xs text-muted-foreground">
          {parsed.error.issues.length} hibás mező (pl.{" "}
          {parsed.error.issues[0]?.path.join(".") || "ismeretlen"}).
        </p>
        <VersionSkewRecovery />
      </div>
    );
  }

  // The lesson id (not the html_files id) is what the Próba endpoint keys on.
  return <LessonRuntime lesson={parsed.data} lessonId={data?.lessonId} categoryClassroom={material.classroom} arbiterSource={{ kind: "lesson", htmlFileId: material.id }} />;
}

/** Spec 2026-09-24: egy olvashatatlan lecke gyakran csak régi, memóriában maradt alkalmazáskód — egyszer frissítünk. */
function VersionSkewRecovery() {
  const [checking, setChecking] = useState(true);
  useEffect(() => { let alive = true; void reloadIfNewerBuild().then((started) => { if (alive && !started) setChecking(false); }); return () => { alive = false; }; }, []);
  if (checking) return <p className="text-xs text-muted-foreground">Új verzió keresése…</p>;
  return (
    <button type="button" onClick={() => window.location.reload()} className="inline-flex items-center gap-2 min-h-11 px-4 rounded-lg border text-sm font-semibold" data-testid="lesson-refresh">
      <RotateCw className="w-4 h-4" /> Frissítés
    </button>
  );
}
