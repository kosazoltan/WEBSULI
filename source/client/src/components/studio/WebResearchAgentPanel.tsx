import { withLessonTypography } from "@shared/lesson-typography";
import { useEffect, useRef, useState } from "react";
import { Globe, Loader2, CheckCircle2, Eye, Link2, AlertTriangle, RotateCcw, Paperclip, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ChatInterface, { type ChatMessage } from "@/components/ChatInterface";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { CLASSROOMS, DEFAULT_CLASSROOM } from "@shared/classrooms";
import { webReviewWarningLabel, type WebResearchJob } from "@shared/web-research-job";
import { type WebSource } from "@shared/web-research-stream";
import { ATTACHMENT_LIMITS, webResearchAttachmentsSchema, type WebResearchAttachments } from "@shared/web-research-attachments";
import { logger } from "@/lib/logger";
import { WorkflowMonitor } from "./WorkflowMonitor";
import { downscaleImage } from "./SourceUploadForm";

/** `hasAttachments`: the start carried attachments (their contents are memory-only) — a reload must not restart without them. */
type PendingResearch = { id: string; message: string; classroom: number; title?: string; conversationHistory?: ChatMessage[]; hasAttachments?: boolean };
const STORAGE_KEY = "websuli:web-research:pending";
/* WEB-GYARTAS-MELLEKLET (docs/specs/2026-12-11-web-gyartas-melleklet.md, R5): the attached photos / documents are read like the
   upload form does (text files as text, the rest as a data URL); their contents stay in memory only — never in localStorage. */
type AttachedFile = NonNullable<WebResearchAttachments["files"]>[number];
const ATTACH_MAX_BYTES = 8 * 1024 * 1024;
const ATTACH_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const ATTACH_ACCEPT = "image/jpeg,image/png,image/gif,image/webp,.pdf,.docx,.txt,.md,.mht,.mhtml";
function attachmentKind(file: File): AttachedFile["kind"] | null {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  // Only the types the search model and the Studio reader both accept (others would fail the run).
  if (file.type.startsWith("image/")) return ATTACH_IMAGE_TYPES.has(file.type) ? "image" : null;
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "mht" || ext === "mhtml") return "mht";
  if (ext === "txt" || ext === "md" || file.type.startsWith("text/")) return "text";
  return null;
}
function readAttachment(file: File, kind: AttachedFile["kind"]): Promise<AttachedFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("read"));
    // Photos are downscaled like the upload form does (longest edge 1600 px, JPEG).
    reader.onload = () => {
      const content = String(reader.result ?? "");
      if (kind !== "image" || file.type === "image/gif") return resolve({ name: file.name, kind, content });
      void downscaleImage(content).then((scaled) => resolve({ name: file.name, kind, content: scaled }));
    };
    if (kind === "text") reader.readAsText(file); else reader.readAsDataURL(file);
  });
}
const linksOf = (text: string) => text.split(/\s+/).map((l) => l.trim()).filter(Boolean);
function storedResearch(): PendingResearch | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    return value && typeof value.id === "string" && typeof value.message === "string" && typeof value.classroom === "number" ? value : null;
  } catch { return null; }
}
function rememberResearch(value: PendingResearch | null) {
  try { if (value) localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); else localStorage.removeItem(STORAGE_KEY); }
  catch { logger.warn("A készítés követése ebben a böngészőben nem őrizhető meg újratöltéshez."); }
}
/** Review #317: csak a SAJÁT futást felejti el — egy másik lap közben eltárolt, újabb futását nem törli. */
function forgetResearch(id: string | undefined) {
  if (id && storedResearch()?.id === id) rememberResearch(null);
}

export function WebResearchAgentPanel() {
  const { toast } = useToast();
  const [classroom, setClassroom] = useState<number>(DEFAULT_CLASSROOM);
  const [title, setTitle] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [sources, setSources] = useState<WebSource[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [generatedHtml, setGeneratedHtml] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [canResume, setCanResume] = useState(false);

  const [pending, setPending] = useState<PendingResearch | null>(storedResearch);
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [linksText, setLinksText] = useState("");
  // Number of file picks still being read / resized: starting the run is blocked meanwhile, so no attachment is silently dropped.
  const [readingCount, setReadingCount] = useState(0);
  // Mirror of `attachedFiles` for async reads: every change is applied to the latest list, never to a captured snapshot.
  const attachedRef = useRef<AttachedFile[]>([]);
  const updateAttached = (next: AttachedFile[]) => { attachedRef.current = next; setAttachedFiles(next); };
  // The start request (and its same-key retry) carries the attachments of THIS page session; a reload follows the run by id.
  const attachmentsRef = useRef<{ id: string; attachments: WebResearchAttachments } | null>(null);

  useEffect(() => {
    if (!pending) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setIsLoading(true);
    setTitle(pending.title || "");
    setClassroom(pending.classroom);
    setStatus("A szerveren futó készítés követése… Az oldalt nyugodtan újratöltheted.");
    const follow = async () => {
      try {
        let job: WebResearchJob;
        try { job = await apiRequest<WebResearchJob>("GET", `/api/studio/web-research/jobs/${pending.id}`, undefined, { timeout: 15_000 }); }
        catch (error) {
          if ((error as { status?: number }).status !== 404) throw error;
          // Review #317: az elengedett futás („Új készítés”) indítását a válasz után sem küldjük el.
          if (disposed) return;
          // A lost start response is retried with the SAME key and input, never a new AI run.
          const held = attachmentsRef.current?.id === pending.id ? attachmentsRef.current.attachments : undefined;
          // The attachment contents are memory-only: after a reload the run is NOT restarted without them.
          if (pending.hasAttachments && !held) {
            forgetResearch(pending.id);
            setFailure("A csatolmányok az újratöltéssel elvesztek, ezért a készítés nem indult el. Csatold újra a fájlokat / linkeket, és indítsd újra.");
            setIsLoading(false);
            return;
          }
          const { hasAttachments: _flag, ...body } = pending;
          job = await apiRequest<WebResearchJob>("POST", "/api/studio/web-research/jobs", { ...body, ...(held ? { attachments: held } : {}) }, { timeout: 30_000 });
        }
        if (disposed) return;
        if (job.state === "ready" && !job.error) {
          // Also recovers a server restart between durable generation and publication.
          try { job = await apiRequest<WebResearchJob>("POST", `/api/studio/web-research/jobs/${pending.id}/publish`, {}, { timeout: 20_000 }); }
          catch (error) {
            if ((error as { status?: number }).status !== 409) throw error;
            // The worker owns publication until its lease expires; keep following it.
            setStatus("A szerver az ellenőrzött tananyag mentését végzi…");
            if (!disposed) timer = setTimeout(() => void follow(), 2500);
            return;
          }
          if (disposed) return;
        }
        setSources(job.sources);
        setWarnings(job.warnings ?? []);
        setStatus(job.stage);
        setFailure(job.error || null);
        setCanResume(job.canResume === true);
        setMessages([{ role: "user", content: job.message }, { role: "assistant", content: job.state === "done" ? "A tananyag elkészült és elmentve. A Megnyitás gombbal elérhető." : job.content || job.stage }]);
        // Spec 2026-09-25: a Studio lesson made from the downloaded pages has no inline HTML — the saved material is the result.
        // Spec 2026-10-19-webes-keszites-uj-inditas: végállapot után a böngésző elfelejti a futást (újratöltéskor üres panel);
        // a mentésre váró (`ready`) és a folytatható hibás futás megmarad.
        if (job.state === "done" || (job.state === "error" && job.canResume !== true)) forgetResearch(pending.id);
        if (job.state === "done" && job.materialId && !job.html) {
          setGeneratedHtml("");
          setTitle(job.title);
          setClassroom(job.classroom ?? pending.classroom);
          setSavedId(job.materialId);
          setIsLoading(false);
          void queryClient.invalidateQueries({ queryKey: ["/api/html-files"] }).catch(error => logger.error("[WebResearchAgent] list refresh", error));
          return;
        }
        if (job.state === "done" || job.state === "ready") {
          if (!job.html || (job.state === "done" && !job.materialId)) {
            setFailure("A szerver nem igazolta vissza a teljes tananyagot és a mentését.");
            setIsLoading(false);
            return;
          }
          setGeneratedHtml(job.html);
          setTitle(job.title);
          setClassroom(job.classroom ?? pending.classroom);
          setSavedId(job.materialId || null);
          if (job.state === "done") {
            setIsLoading(false);
            void queryClient.invalidateQueries({ queryKey: ["/api/html-files"] }).catch(error => logger.error("[WebResearchAgent] list refresh", error));
            return;
          }
          // Ready is durable even if publication failed or the worker restarted here.
          setIsLoading(false);
          setStatus(null);
          return;
        }
        if (job.state === "error") { setIsLoading(false); return; }
      } catch (error) {
        if (disposed) return;
        const code = (error as { status?: number }).status;
        if (code && [400, 401, 403, 409].includes(code)) {
          setFailure(error instanceof Error ? error.message : "A futás nem követhető ezzel a hozzáféréssel.");
          setIsLoading(false);
          forgetResearch(pending.id);
          return;
        }
        setStatus("A kapcsolat átmenetileg megszakadt. A készítés a szerveren folytatódik; újracsatlakozás…");
      }
      if (!disposed) timer = setTimeout(() => void follow(), 2500);
    };
    void follow();
    return () => { disposed = true; if (timer) clearTimeout(timer); };
  }, [pending]);

  const handleSend = async (message: string) => {
    if (isLoading || isSaving || readingCount > 0) return;
    setFailure(null); setSavedId(null); setGeneratedHtml(""); setSources([]); setWarnings([]); setCanResume(false);
    const links = linksOf(linksText);
    const attachments: WebResearchAttachments = { ...(links.length ? { links } : {}), ...(attachedFiles.length ? { files: attachedFiles } : {}) };
    const checked = webResearchAttachmentsSchema.safeParse(attachments);
    if (!checked.success) {
      setFailure(`A csatolmány nem küldhető: ${checked.error.issues[0]?.message ?? "érvénytelen"} (legfeljebb ${ATTACHMENT_LIMITS.links} http(s) link és ${ATTACHMENT_LIMITS.files} fájl).`);
      return;
    }
    const request: PendingResearch = { id: crypto.randomUUID(), message, classroom, ...(title.trim() ? { title: title.trim() } : {}),
      ...(messages.length ? { conversationHistory: messages.slice(-50) } : {}), ...(links.length || attachedFiles.length ? { hasAttachments: true } : {}) };
    attachmentsRef.current = links.length || attachedFiles.length ? { id: request.id, attachments } : null;
    rememberResearch(request);
    setIsLoading(true);
    setPending(request);
  };

  /**
   * Spec 2026-10-19-webes-keszites-uj-inditas: a panel elengedi a követett futást, és alaphelyzetbe áll. A szerveren futó munka
   * nem áll le (a kész anyag a tananyagok közé kerül); folyamatban lévő futásnál ezért előbb megerősítést kér.
   */
  const startOver = () => {
    if (isSaving) return;
    if (isLoading && !window.confirm("A mostani készítés a szerveren tovább fut, és ha elkészül, a tananyagok közé kerül. A panel elengedi, és új készítést indíthatsz. Folytatod?")) return;
    forgetResearch(pending?.id);
    setPending(null);
    setMessages([]); setGeneratedHtml(""); setSavedId(null); setFailure(null); setCanResume(false);
    setSources([]); setWarnings([]); setStatus(null); setIsLoading(false); setTitle("");
    updateAttached([]); setLinksText(""); attachmentsRef.current = null;
  };

  const addAttachments = async (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    const skipped: string[] = [];
    setReadingCount((n) => n + 1);
    try {
      for (const file of picked) {
        const kind = attachmentKind(file);
        const current = attachedRef.current;
        if (!kind || file.size > ATTACH_MAX_BYTES || current.length >= ATTACHMENT_LIMITS.files || current.some((f) => f.name === file.name)) { skipped.push(file.name); continue; }
        try {
          const read = await readAttachment(file, kind);
          // Applied to the LATEST list (another pick / a removal may have happened while this read was pending).
          const latest = attachedRef.current;
          if (latest.length >= ATTACHMENT_LIMITS.files || latest.some((f) => f.name === read.name)) { skipped.push(file.name); continue; }
          updateAttached([...latest, read]);
        } catch { skipped.push(file.name); }
      }
    } finally { setReadingCount((n) => n - 1); }
    if (skipped.length) toast({ title: "Kimaradt csatolmány", description: `${skipped.join(", ")} — fénykép, PDF, DOCX, TXT/MD vagy MHT, legfeljebb 8 MB és ${ATTACHMENT_LIMITS.files} fájl.`, variant: "destructive" });
  };

  const handleSave = async () => {
    if (!pending || (!generatedHtml && !canResume) || isSaving || isLoading || savedId) return;
    setIsSaving(true); setFailure(null);
    try {
      const job = await apiRequest<WebResearchJob>("POST", `/api/studio/web-research/jobs/${pending.id}/publish`, {}, { timeout: 20_000 });
      // Spec 2026-09-25: a resumed run continues on the server in the background — follow it again by polling.
      if (job.state === "running") {
        setCanResume(false); setStatus(job.stage); setIsLoading(true);
        setPending({ ...pending });
        return;
      }
      if (job.state !== "done" || !job.materialId) throw new Error("A szerver nem igazolta vissza a mentést.");
      // Review #317: a kézi mentés befejezése után is elfelejti a (saját) futást.
      forgetResearch(pending.id);
      setSavedId(job.materialId);
      setGeneratedHtml(job.html || ""); setCanResume(false);
      void queryClient.invalidateQueries({ queryKey: ["/api/studio/workflows"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/html-files"] }).catch(error => logger.error("[WebResearchAgent] list refresh", error));
      setMessages(prev => [...prev.slice(0, -1), { role: "assistant", content: "A tananyag elkészült és elmentve. A Megnyitás gombbal elérhető." }]);
      toast({ title: "Elmentve a tananyagok közé" });
    } catch (error) { setFailure(error instanceof Error ? error.message : "Nem sikerült menteni; a kész tananyag a szerveren megmaradt."); }
    finally { setIsSaving(false); }
  };

  return (
    <Card data-testid="web-research-agent-panel">
      <CardHeader className="py-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Globe className="w-4 h-4 text-emerald-600" />
          Internetes keresés — tananyag-ügynök
        </CardTitle>
        <CardDescription className="text-xs">
          Írd le, milyen tananyagot keressen. A program forrásokat keres, majd négyoldalas tananyagot készít. Az évfolyamot az elkészült tartalom alapján állapítja meg.
          Az ellenőrzött tananyagot automatikusan elmenti a tananyagok közé.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <WorkflowMonitor id={pending?.id ?? savedId} />
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="web-research-classroom">Keresési korosztály (támpont)</Label>
            <Select
              disabled={isLoading || isSaving}
              value={String(classroom)}
              onValueChange={(v) => setClassroom(parseInt(v, 10))}
            >
              <SelectTrigger id="web-research-classroom" className="min-h-11" data-testid="web-research-classroom">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="ws-studio-portal">
                {CLASSROOMS.map((c) => (
                  <SelectItem key={c.value} value={String(c.value)}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="web-research-title">Cím a mentéshez</Label>
            <Input
              id="web-research-title"
              disabled={isLoading || isSaving}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="pl. Törtek — 5. osztály"
              data-testid="web-research-title"
            />
          </div>
        </div>
        <div className="space-y-2 rounded-md border p-3" data-testid="web-research-attachments">
          <Label htmlFor="web-research-attach-files" className="flex items-center gap-1"><Paperclip className="w-4 h-4" />Fénykép, dokumentum, link a kereséshez (nem kötelező)</Label>
          <Input
            id="web-research-attach-files"
            type="file"
            multiple
            accept={ATTACH_ACCEPT}
            disabled={isLoading || isSaving || attachedFiles.length >= ATTACHMENT_LIMITS.files}
            onChange={(e) => { void addAttachments(e.target.files); e.target.value = ""; }}
            className="min-h-11"
            data-testid="web-research-attach-files"
          />
          {attachedFiles.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Csatolt fájlok">
              {attachedFiles.map((f) => (
                <li key={f.name}>
                  <Badge variant="secondary" className="gap-1">
                    {f.name}
                    <button type="button" aria-label={`${f.name} eltávolítása`} disabled={isLoading || isSaving}
                      onClick={() => updateAttached(attachedRef.current.filter((x) => x.name !== f.name))}><X className="w-3 h-3" /></button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <Label htmlFor="web-research-links">Linkek (soronként egy)</Label>
          <Textarea
            id="web-research-links"
            rows={2}
            disabled={isLoading || isSaving}
            value={linksText}
            onChange={(e) => setLinksText(e.target.value)}
            placeholder="https://… (a program ezeket is letölti, és ezekből indulva keres)"
            data-testid="web-research-links"
          />
        </div>
        <Badge variant="outline" className="text-xs">Tananyag · Módszerek · Feladatok · Kvíz</Badge>
        {/* min-h: fekvő telefonon (844×390) a dvh-alapú magasság nem fér el a fejléc és az 5 soros mező mellett (review #390). */}
        <div className="h-[min(560px,72dvh)] min-h-[460px] sm:h-[min(480px,62dvh)]">
          <ChatInterface
            title="Tananyagkészítő ügynök"
            description="Pl.: Keress 5. osztályos törtes tananyagot, és készíts belőle interaktív HTML-t"
            messages={messages}
            onSendMessage={handleSend}
            isLoading={isLoading || isSaving || readingCount > 0}
            placeholder="Pl.: Keress tananyagot 5. osztályos törtekhez, és készítsd el"
            aiName="Tananyagkészítő"
            aiIcon={<Globe className="w-5 h-5 text-primary" />}
          />
        </div>
        {failure && <div role="alert" data-testid="web-research-error" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive break-words">{failure}</div>}
        {isLoading && status && (
          <div
            className="flex items-center gap-2 text-xs text-muted-foreground"
            data-testid="web-research-status"
            aria-live="polite"
          >
            <Loader2 className="w-3 h-3 animate-spin" />
            {status}
          </div>
        )}
        {sources.length > 0 && (
          <div className="border rounded-lg p-2" data-testid="web-research-sources">
            <div className="flex items-center gap-1 text-xs font-medium mb-1">
              <Link2 className="w-3 h-3" />
              Felhasznált források ({sources.length})
            </div>
            <ul className="text-xs space-y-0.5 max-h-24 overflow-y-auto">
              {sources.map((s) => (
                <li key={s.url} className="truncate">
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">
                    {s.title || s.url}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        {warnings.length > 0 && (
          <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="web-research-warnings">
            <div className="flex items-center gap-1 font-medium mb-1">
              <AlertTriangle className="w-3 h-3" />
              A tananyag elkészült; a lektor pedagógiai megjegyzései ({warnings.length})
            </div>
            <ul className="list-disc pl-4 space-y-0.5">
              {warnings.map((criterion) => (
                <li key={criterion} data-warning={criterion}>{webReviewWarningLabel(criterion)}</li>
              ))}
            </ul>
            <p className="mt-1 text-muted-foreground">A tényszerűség, a forrásfedettség és a kérdések megalapozása ellenőrizve; ezek a megjegyzések utólagos Okosítással pótolhatók.</p>
          </div>
        )}
        {generatedHtml && !isLoading && (
          <div className="border rounded-lg overflow-hidden">
            <div className="bg-muted px-3 py-2 border-b flex items-center gap-2">
              <Eye className="w-4 h-4" />
              <span className="text-sm">Előnézet</span>
            </div>
            <iframe
              srcDoc={withLessonTypography(generatedHtml, classroom, title)}
              className="w-full h-[min(320px,40dvh)]"
              title="Webes tananyag előnézet"
              sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"
              data-testid="web-research-preview"
            />
          </div>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <Button
          onClick={() => void handleSave()}
          disabled={(!generatedHtml && !canResume) || isSaving || isLoading || !!savedId}
          className="w-full min-h-11 whitespace-normal sm:w-auto sm:flex-1"
          data-testid="web-research-save"
        >
          {isSaving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
          {savedId ? "Elmentve a tananyagok közé" : canResume ? "Folytatás a mentett eredményből" : "Mentés a tananyagok közé"}
        </Button>
        {savedId && (
          <Button asChild variant="outline" className="min-h-11 flex-1 !whitespace-nowrap sm:flex-none" data-testid="web-research-open-saved">
            <a href={`/preview/${savedId}`}>Megnyitás</a>
          </Button>
        )}
        {(pending || savedId || failure || messages.length > 0) && (
          <Button variant="outline" className="min-h-11 flex-1 !whitespace-nowrap sm:flex-none" onClick={startOver} disabled={isSaving} data-testid="web-research-new">
            <RotateCcw className="w-4 h-4 mr-2" /> Új készítés
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
