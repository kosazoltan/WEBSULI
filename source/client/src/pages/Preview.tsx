import { useRoute, useLocation } from "wouter";
import { ArrowLeft, Share2, Copy, Check, ExternalLink, RotateCw, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Suspense, lazy, useEffect, useMemo, useState, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LockedMaterial } from "@/components/LockedMaterial";
import { useMaterialTicket, withTicket, type MaterialResponse } from "@/lib/material-ticket";
import { useConfig } from "@/lib/useConfig";
import { LessonView } from "@/lesson-runtime/LessonView";
import { LessonLoading } from "@/lesson-runtime/LessonLoading";
import { lessonByFileQuery } from "@/lesson-runtime/lesson-query";
import { homeFilesQueryOptions, lessonNeighbours } from "@/lib/home-files-query";
import { curriculumSort, todayPosition, type CurriculumHint } from "@/lib/curriculum-order";
import { useAuth } from "@/hooks/useAuth";
import { LessonRepairPanel } from "@/components/LessonRepairPanel";
import { getLearnerToken, useRecordLearnerView } from "@/lib/learnerProfile";
import { useSpeechBridgeHost } from "@/lib/speech-bridge-host";
import { materialHref, pickNextLesson } from "@/lib/next-lesson";
import { LessonNextContext, type LessonNext } from "@/lesson-runtime/lessonNext";
import { pdfPreviewRedirect } from "@/lib/preview-redirect";
import { TAP_CONTENT_TYPE } from "@shared/tap-lesson";

// F18: a koppintós lecke csak annak töltődik le, aki megnyitja.
const TapLessonView = lazy(() => import("@/tap-lesson/TapLessonView").then((m) => ({ default: m.TapLessonView })));

export default function Preview() {
  const [, params] = useRoute("/preview/:id");
  const [, setLocation] = useLocation();
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const queryClient = useQueryClient();
  const { isAdmin } = useAuth();
  
  // Get correct base URL from backend (CUSTOM_DOMAIN in prod, localhost in dev)
  const { baseUrl, materialOrigin, isLoading: configLoading } = useConfig();
  
  // Fetch full material data (including content for inline rendering)
  const { data: material, isLoading: materialLoading, dataUpdatedAt, refetch } = useQuery<MaterialResponse>({
    queryKey: [`/api/html-files/${params?.id}`],
    enabled: !!params?.id,
  });
  
  // Előfizetés F1: a fizetős HTML-anyag kerete rövid életű jeggyel töltődik; a jegy a megnyitáskor rögzül.
  const ticket = useMaterialTicket(params?.id, material, dataUpdatedAt, refetch);

  // Full URL for sharing/copying (absolute URL with baseUrl)
  const fullUrl = `${baseUrl}/preview/${params?.id}`;
  
  // Spec 2026-09-20: előző/következő tananyag a lista sorrendje szerint — könnyű váltás mobilon is.
  const { data: allFiles = [] } = useQuery<Array<{ id: string; contentType?: string; title?: string; classroom?: number | null; subject?: string | null; createdAt?: string; curriculum?: CurriculumHint }>>(homeFilesQueryOptions());
  // Lecke megnyitása (docs/specs/2026-10-17-lecke-betoltes.md): a lista már tudja a típust és az évfolyamot.
  const listed = params?.id ? allFiles.find((f) => f.id === params.id) : undefined;

  // Determine content type
  const isPdf = material?.contentType === 'pdf';
  // LS-2: a strukturált lecke saját futtatót kap az iframe helyett.
  const isLesson = material?.contentType === 'lesson';
  const isTap = material?.contentType === TAP_CONTENT_TYPE;
  const lessonExpected = isLesson || isTap || (!material && listed?.contentType === 'lesson');
  // Review #275 (P1): hideg, közvetlen megnyitáskor a típus még ismeretlen — ilyenkor is a közös (semleges) lecke-töltő látszik,
  // nem a régi „Betöltés…”; csak az ismerten nem lecke anyag (HTML/PDF) kapja a régi töltőt.
  const showLessonLoader = isLesson || (!material && (!listed?.contentType || listed.contentType === 'lesson'));
  // MOBIL-PDF-PREVIEW: a PDF never renders in the sandboxed iframe (mobile browsers block the PDF plugin there → blank page);
  // a direct /preview/<pdf-id> link switches to the PDF.js viewer route, replacing the history entry.
  const pdfRedirect = pdfPreviewRedirect(params?.id, material?.contentType, listed?.contentType);
  useEffect(() => {
    if (pdfRedirect) setLocation(pdfRedirect, { replace: true });
  }, [pdfRedirect, setLocation]);

  // A lecke kérése az anyag-metaadattal PÁRHUZAMOSAN indul (nem utána); ismeretlen típusnál is, mert a lecke a gyakori eset.
  // Nem lecke anyagnál a 404 csendes: a lejátszó nem jelenik meg, az eredményt senki sem olvassa.
  useEffect(() => {
    if (!params?.id || (listed?.contentType && listed.contentType !== 'lesson') || (material && !isLesson)) return;
    // Review #275: az újrapróbálás a lekérdezésé (átmeneti hibára 2×, a 404-re nem) — a LessonView ehhez a kéréshez csatlakozik.
    void queryClient.prefetchQuery(lessonByFileQuery(params.id));
  }, [params?.id, listed?.contentType, material, isLesson, queryClient]);

  // Combined loading state — a leckéhez a config nem kell (az csak a megosztási linkhez és az iframe-hez).
  const isLoading = materialLoading || (!lessonExpected && ticket.waiting) || (!lessonExpected && configLoading);
  // Tanmenet-rendezés (docs/specs/2026-10-17-tanmenet-rendezes.md): az előző/következő az évfolyam listájának sorrendjében.
  const today = todayPosition();
  const ordered = useMemo(() => {
    const sameGrade = listed?.classroom != null ? allFiles.filter((f) => f.classroom === listed.classroom) : allFiles;
    return curriculumSort(sameGrade, today);
  }, [allFiles, listed?.classroom, today]);
  const neighbours = params?.id ? lessonNeighbours(ordered, params.id) : { prev: null, next: null };
  // MOBIL-EREDMENY-UTJA: the result card's "Következő lecke" — same grade AND subject, same curriculum order as the home list.
  const nextLesson = useMemo<LessonNext>(() => {
    const next = params?.id ? pickNextLesson(allFiles, params.id, today) : null;
    return { next: next ? { href: materialHref(next), title: next.title } : null };
  }, [allFiles, params?.id, today]);
  const openFile = (file: { id: string; contentType?: string }) => setLocation(file.contentType === "pdf" ? `/materials/pdf/${file.id}` : `/preview/${file.id}`);
  
  // BACKLOG T4 (2026-09-02): a tananyag a saját, elszigetelt originjéről töltődik
  // (prod: a Render szolgáltatás URL-je; dev: same-origin). Így az iframe
  // `allow-same-origin`-ja a tananyag originjét adja, nem az appét — a feltöltött HTML
  // scriptje nem éri el a websuli.vip sütijeit/localStorage-át/API-session-jét.
  // Tanulói profil (docs/specs/2026-10-18-tanuloi-profil.md, S2): a párosított eszköz tokenje a keretnek (más eredetű, nem látja a localStorage-ot).
  const learnerToken = getLearnerToken();
  // Review #302: a megnyitás jelzése (a Stúdió-lecke nem a /dev/:id-n át nyílik); a szerver tanuló + anyag szerint óránként egyszer ír.
  useRecordLearnerView(material && !material.locked && !pdfRedirect ? params?.id : null);
  const renderUrl = withTicket(`${materialOrigin}/dev/${params?.id}${learnerToken ? `?lt=${encodeURIComponent(learnerToken)}` : ""}`, ticket.ticket);
  // Spec 2026-10-21-diktalas-hid: a kereszt-domaines tananyag-keret diktálását (beszédfelismerés) a főoldal futtatja.
  useSpeechBridgeHost(iframeRef, materialOrigin);
  
  const handleReloadIframe = () => {
    if (isLesson) {
      void queryClient.invalidateQueries({ queryKey: ["/api/lessons/by-file", material?.id] });
    }
    if (ticket.ticket) {
      void ticket.renew(); // az új jegy új címet ad a keretnek: ettől töltődik újra
    } else if (iframeRef.current) {
      // Force reload iframe by changing src to empty and back
      const currentSrc = iframeRef.current.src;
      iframeRef.current.src = 'about:blank';
      setTimeout(() => {
        if (iframeRef.current) {
          iframeRef.current.src = currentSrc;
        }
      }, 50);
    }
    
    toast({
      title: "Újratöltés…",
      description: "Az anyag újratöltődik.",
    });
  };

  const handleCopyUrl = async () => {
    try {
      // Cross-browser clipboard support: Safari requires user gesture
      // Try modern Clipboard API first, fallback to older methods
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(fullUrl);
      } else {
        // Fallback for older Safari/iOS browsers
        const textArea = document.createElement('textarea');
        textArea.value = fullUrl;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        textArea.style.top = '-999999px';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        
        try {
          document.execCommand('copy');
          textArea.remove();
        } catch (copyError) {
          textArea.remove();
          throw new Error('Clipboard not supported', { cause: copyError });
        }
      }
      
      setCopied(true);
      toast({
        title: "URL másolva!",
        description: "Az anyag linkje a vágólapra került.",
      });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Safari-specific: Try native share as fallback
      if (navigator.share) {
        try {
          await navigator.share({
            title: 'Anyagok Profiknak',
            url: fullUrl,
          });
          toast({
            title: "Megosztva!",
            description: "Az anyag linkje megosztva.",
          });
          return;
        } catch {
          // User cancelled share dialog
        }
      }
      
      toast({
        title: "Hiba",
        description: "Nem sikerült másolni az URL-t. Kérlek, másold ki manuálisan.",
        variant: "destructive",
      });
    }
  };

  if (!params?.id) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p>Fájl nem található</p>
      </div>
    );
  }

  // MOBIL-PDF-PREVIEW: neutral loader until the redirect lands — never the blank PDF iframe.
  if (pdfRedirect) return <LessonLoading fullScreen />;

  if (material?.locked) return <LockedMaterial title={material.title} description={material.description} classroom={material.classroom} />;

  return (
    <div className={isLesson || isTap ? "min-h-screen bg-background" : "h-screen supports-[height:100dvh]:h-dvh flex flex-col overflow-hidden bg-background"}>
      {/* The lesson owns sticky navigation; a fixed preview toolbar would cover its tabs. */}
      <div className="relative shrink-0 z-50 border-b bg-card/95 backdrop-blur">
        <div className="max-w-full mx-auto px-2 sm:px-4 tablet:px-6 xl:px-8 py-2 flex flex-wrap items-center justify-between gap-2 min-w-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setLocation("/")}
            className="touch-target"
            data-testid="button-back"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Vissza
          </Button>
          <div className="flex items-center gap-1 shrink-0" data-testid="lesson-switcher">
            <Button variant="outline" size="sm" className="touch-target min-h-11 sm:min-h-9 px-2" disabled={!neighbours.prev} onClick={() => neighbours.prev && openFile(neighbours.prev)} title={neighbours.prev?.title ? `Előző: ${neighbours.prev.title}` : "Nincs előző tananyag"} aria-label="Előző tananyag" data-testid="button-prev-lesson">
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden md:inline ml-1">Előző</span>
            </Button>
            <Button variant="outline" size="sm" className="touch-target min-h-11 sm:min-h-9 px-2" disabled={!neighbours.next} onClick={() => neighbours.next && openFile(neighbours.next)} title={neighbours.next?.title ? `Következő: ${neighbours.next.title}` : "Nincs következő tananyag"} aria-label="Következő tananyag" data-testid="button-next-lesson">
              <span className="hidden md:inline mr-1">Következő</span>
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
          
          {/* URL Display + Action Buttons. Nincs `min-w-0`: ha a gombok nem férnek ki, a csoport új sorba törik (nem lóg ki a lapról). */}
          <div className="hidden sm:flex items-center gap-2 flex-1 max-w-xl">
            <div className="flex-1 bg-muted/50 px-3 py-1.5 rounded-md text-xs font-mono text-muted-foreground truncate border">
              {fullUrl}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleReloadIframe}
              data-testid="button-reload-iframe"
              className="shrink-0"
              title="Anyag újratöltése"
            >
              <RotateCw className="w-3.5 h-3.5 mr-1.5" />
              Újratöltés
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.open(isLesson || isTap || ticket.ticket ? fullUrl : renderUrl, '_blank', 'noopener,noreferrer')}
              data-testid="button-open-new-tab"
              className="shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
              Új tab
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyUrl}
              data-testid="button-copy-url"
              className="shrink-0"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 mr-1.5" />
                  Másolva
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 mr-1.5" />
                  Másol
                </>
              )}
            </Button>
          </div>
          
          {/* Mobile: Only Share icon */}
          <Button
            variant="outline"
            size="sm"
            onClick={handleCopyUrl}
            className="sm:hidden touch-target"
            // MOBIL-ERINTESI-CEL: icon-only button → explicit accessible name for screen readers.
            aria-label="Link megosztása"
            title="Link megosztása"
            data-testid="button-share-mobile"
          >
            {copied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
          </Button>
        </div>
      </div>
      {/* Responsive container - optimized for all screen sizes including Samsung Z Fold */}
      <div className={isLesson || isTap ? "w-full" : "w-full flex-1 min-h-0"}>
        {isLoading ? (
          showLessonLoader ? <LessonLoading classroom={listed?.classroom} /> : (
          <div className="w-full h-full flex items-center justify-center py-20">
            <p className="text-muted-foreground">Betöltés…</p>
          </div>
          )
        ) : isTap ? (
          <Suspense fallback={<LessonLoading classroom={material?.classroom} />}><TapLessonView material={material!} /></Suspense>
        ) : isLesson ? (
          // LS-2: a strukturált lecke NEM iframe-ben fut. A tartalom a saját sémánk
          // szerinti JSON, amit a saját futtatónk renderel — így nincs idegen script,
          // egységes a mobil/érintés-viselkedés, és a /dev CSP-lazítás sem kell ide.
          <>
            {/* Spec 2026-09-23: a kész lecke alatt az admin javítási utasítást adhat a készítő ügynöknek. Lecke megnyitása (2026-10-17):
                a LessonView láblécében, csak a lezárult betöltés után (hibás leckénél is), csukott gombként — betöltés közben ne
                látsszon „javításnak”. */}
            <LessonNextContext.Provider value={nextLesson}><LessonView material={material} footer={isAdmin && material?.id ? <LessonRepairPanel fileId={material.id} isLesson collapsed /> : null} /></LessonNextContext.Provider>
          </>
        ) : (
          // Unified iframe rendering for both HTML and PDF
          // Sandbox: allow-scripts (JS runs), allow-forms (forms work), allow-same-origin (Web APIs)
          // CRITICAL: allow-same-origin is REQUIRED for speech-to-text (dictation). Without it the
          // framed material runs in an opaque origin, and browsers block microphone access (both
          // getUserMedia and the Web Speech API) regardless of the allow="microphone" attribute.
          // The /dev/:id endpoint is served from the same origin, so this restores the real origin
          // that the delegated microphone permission can be granted to.
          <iframe
            ref={iframeRef}
            src={renderUrl}
            className="block w-full h-full border-0"
            title={isPdf ? 'PDF Preview' : 'HTML Preview'}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
            allow="autoplay; fullscreen; clipboard-write; microphone"
            data-testid="iframe-preview"
          />
        )}
      </div>
    </div>
  );
}
