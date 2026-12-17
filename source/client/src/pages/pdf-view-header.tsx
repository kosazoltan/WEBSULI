import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * A PDF-néző fejléce (docs/specs/2026-11-29-pdf-fejlec.md). A szöveg színe a kártyaháttérhez tartozik
 * (`text-card-foreground`): a `body` a sötét téma világos színét adja tovább, ami a fehér kártyán láthatatlan.
 * Mobilon a Vissza + cím teljes sort kap, a jobb oldali elemek a következő sorba törnek; `sm` felett egy sor.
 */
export function PdfViewHeader({ title, description, onBack, actions }: {
  title: string;
  description?: string | null;
  onBack: () => void;
  actions: ReactNode;
}) {
  return (
    <div className="shrink-0 border-b bg-card text-card-foreground sticky top-0 z-10" data-testid="pdf-header">
      <div className="max-w-full mx-auto px-2 sm:px-4 tablet:px-6 xl:px-8 py-2 sm:py-3">
        <div className="flex items-center justify-between gap-x-4 gap-y-2 flex-wrap" data-testid="pdf-header-row">
          <div className="flex items-center gap-3 min-w-0 basis-full sm:basis-0 sm:flex-1" data-testid="pdf-header-title-block">
            <Button variant="ghost" size="sm" onClick={onBack} className="touch-target" data-testid="button-back">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Vissza
            </Button>

            <div className="flex-1 min-w-0">
              <h1 className="text-lg sm:text-xl font-bold truncate" title={title} data-testid="text-pdf-title">
                {title}
              </h1>
              {description ? (
                <p className="text-sm text-muted-foreground truncate" data-testid="text-pdf-description">
                  {description}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto" data-testid="pdf-header-actions">
            {actions}
          </div>
        </div>
      </div>
    </div>
  );
}
