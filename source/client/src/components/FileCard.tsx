import { Eye, Trash2, Calendar, Edit, Send, Sparkles } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getFileIcon } from "@/lib/iconUtils";
import LikeButton from "./LikeButton";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import ClassroomBadge from "./ClassroomBadge";
import { materialDisplayTitle } from "@shared/material-title";

interface FileCardProps {
  id: string;
  userId: string | null;
  title: string;
  description?: string;
  createdAt: Date;
  contentType?: string;
  /** A tananyag évfolyama (html_files.classroom) — a kártyán jelvényként (docs/specs/2026-11-16-tananyag-evfolyam-jeloles.md). */
  classroom?: unknown;
  currentUserId?: string;
  isAdmin?: boolean;
  onView: () => void;
  onEdit?: () => void;
  onDelete: () => void;
  onSendEmail?: () => void;
  /** Selection / drag controls rendered in a row above the title (admin list). */
  toolbar?: ReactNode;
}

export default function FileCard({
  id,
  userId,
  title,
  description,
  createdAt,
  contentType = 'html',
  classroom,
  currentUserId,
  isAdmin = false,
  onView,
  onEdit,
  onDelete,
  onSendEmail,
  toolbar,
}: FileCardProps) {
  const { toast } = useToast();
  const [generating, setGenerating] = useState(false);

  /**
   * AI-vel kvíz-tételeket generál a tananyagból (Claude). A háttérben az
   * /api/admin/materials/:id/generate-quiz endpoint-ot hívja, és a végén
   * toast-tal jelez. A generált tételek a `gameQuizItems` táblába kerülnek
   * `sourceMaterialId = id` köteléssel — minden játék automatikusan elérheti
   * az osztály-szűrt `material-quizzes` endpoint-on keresztül.
   */
  const handleGenerateQuiz = async () => {
    if (generating) return;
    setGenerating(true);
    try {
      // apiRequest: a CSRF-tokent ez teszi rá (SEC-107).
      const data = await apiRequest<{ inserted: number; skipped: number; errors?: string[]; canonical?: { lessonId: string; items: number } }>(
        "POST",
        `/api/admin/materials/${id}/generate-quiz`,
        { count: 10 },
        // Review #634: az első válasz + egy célzott pótlás két modellhívás — a 60 s alapkeret lejárhat, mielőtt a szerver végez.
        { timeout: 180_000 },
      );
      // A material-quizzes cache invalidálása — a játékok a friss tételeket
      // kapják, nem kell manuális oldal-frissítés.
      void queryClient.invalidateQueries({ queryKey: ["/api/games/material-quizzes"] });
      // TG-P5a: hiányos / tanítható tartalom nélküli anyagnál a régi készlet marad — ezt hibaként mutatjuk, nem „0 tétel mentve”-ként.
      // TG-P5b: Stúdió-leckénél a játékok a lecke saját bankját használják — nincs külön generálás.
      if (data.canonical) {
        toast({ title: "Stúdió-lecke: saját kvízbank", description: `A játékok a lecke ellenőrzött bankját használják (${data.canonical.items} tétel) — külön generálás nem kell.` });
        return;
      }
      if (data.inserted === 0 && data.errors?.length) {
        toast({ variant: "destructive", title: "Kvíz-generálás: nincs csere", description: data.errors[0] });
        return;
      }
      toast({
        title: "Kvíz-tételek generálva",
        description: `${data.inserted} tétel mentve. ${data.skipped > 0 ? `Kihagyva: ${data.skipped}.` : ""}`,
      });
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Kvíz-generálás hiba",
        description: e instanceof Error ? e.message : "Ismeretlen hiba.",
      });
    } finally {
      setGenerating(false);
    }
  };
  const formatDate = (date: Date) => {
    return new Intl.DateTimeFormat('hu-HU', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date);
  };

  const FileIcon = getFileIcon(title, description);
  
  // Show delete button if:
  // 1. User is admin (can delete any file including legacy files)
  // 2. User is the owner of the file (excluding legacy files)
  const canDelete = isAdmin || (userId !== null && userId === currentUserId);

  return (
    <Card className="ws-file-card flex flex-col" data-testid={`card-file-${title}`}>
      <CardHeader className="p-3 sm:p-4 pb-2 sm:pb-2 space-y-0 gap-3">
        {/* docs/specs/2026-11-29-admin-dizajn.md V5: selection / drag controls sit in their own row above the title (they used to
            float over the icon), so the title start is never covered (spec 2026-11-17-tananyag-cim-osztaly). */}
        {toolbar && <div className="flex items-center gap-1.5">{toolbar}</div>}
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 bg-accent rounded-lg flex items-center justify-center flex-shrink-0" aria-hidden="true">
            <FileIcon className="w-5 h-5 text-primary" />
          </div>
          <h3 className="min-w-0 flex-1 font-semibold text-sm text-foreground break-words leading-snug">{materialDisplayTitle(title, classroom)}</h3>
        </div>
        {/* Tags use the full card width (in the title column a long label such as „Programozás” overflowed a narrow card). */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <ClassroomBadge classroom={classroom} warnMissing={isAdmin} className="max-w-full" />
          {/* V5.3: a soft type tag (was saturated red / maroon). */}
          <Badge variant={contentType === 'pdf' ? 'secondary' : 'default'} className="text-xs font-semibold">
            {contentType === 'pdf' ? 'PDF' : contentType === 'kezdo' ? 'Koppintós' : 'HTML'}
          </Badge>
        </div>
      </CardHeader>

      {description && (
        <CardContent className="px-3 sm:px-4 pb-2">
          <p className="text-xs text-muted-foreground line-clamp-2">
            {description}
          </p>
        </CardContent>
      )}

      <CardFooter className="mt-auto p-3 sm:p-4 flex flex-col xs:flex-row xs:items-center gap-2 pt-3 sm:pt-3 border-t border-border">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
          <Calendar className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
          <span className="truncate">{formatDate(createdAt)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1 xs:justify-end xs:ml-auto">
          <LikeButton materialId={id} className="flex-shrink-0" />

          <Button
            size="sm"
            onClick={onView}
            aria-label="Megnyitás"
            className="flex-1 xs:flex-none"
            data-testid="button-view-file"
          >
            <Eye aria-hidden="true" />
            <span className="hidden xs:inline">Megnyitás</span>
          </Button>
          {isAdmin && onEdit && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Szerkesztés"
              onClick={onEdit}
              className="flex-shrink-0"
              data-testid="button-edit-file"
            >
              <Edit aria-hidden="true" />
            </Button>
          )}
          {isAdmin && contentType !== "pdf" && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Kvíz generálása"
              onClick={handleGenerateQuiz}
              disabled={generating}
              title="AI-vel 10 kvíz-tétel generálása ehhez a tananyaghoz (Claude)"
              className="flex-shrink-0"
              data-testid="button-generate-quiz"
            >
              <Sparkles aria-hidden="true" className={generating ? "animate-spin" : ""} />
            </Button>
          )}
          {isAdmin && onSendEmail && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Küldés e-mailben"
              onClick={onSendEmail}
              className="flex-shrink-0"
              data-testid="button-send-email"
            >
              <Send aria-hidden="true" />
            </Button>
          )}
          {canDelete && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Törlés"
              onClick={onDelete}
              className="flex-shrink-0 ws-danger"
              data-testid="button-delete-file"
            >
              <Trash2 aria-hidden="true" />
            </Button>
          )}
        </div>
      </CardFooter>
    </Card>
  );
}
