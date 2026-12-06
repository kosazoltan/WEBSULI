import { createContext, useContext } from "react";

/**
 * MOBIL-EREDMENY-UTJA (docs/specs/2026-12-06-mobil-eredmeny-utja.md): the page that hosts the lesson (Preview) knows the home list
 * and tells the result card where "Következő lecke" goes. Without a provider (probe pages) the button opens the lesson list.
 */
export type LessonNext = { next: { href: string; title?: string } | null };

export const LessonNextContext = createContext<LessonNext>({ next: null });

export const useLessonNext = () => useContext(LessonNextContext);
