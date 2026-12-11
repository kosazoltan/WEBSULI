import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Search, Eye, Trash2, Mail, FolderOpen, Upload, Download, Save, GripVertical } from "lucide-react";
import { Input } from "@/components/ui/input";
import FileCard from "@/components/FileCard";
import EmptyState from "@/components/EmptyState";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { CLASSROOM_VALUES, classroomDisplayLabel, getClassroomLabel, MIN_CLASSROOM, MAX_CLASSROOM, normalizeClassroom } from "@shared/classrooms";
import { filterMaterialsBySearch, prepareMaterialSearch } from "@shared/material-title";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { logger } from "../lib/logger";

export interface HtmlFileApi {
  id: string;
  userId: string | null;
  title: string;
  content: string;
  description: string | null;
  classroom: number;
  /** #1986: külön tananyagcsoport-tagság (shared/tracks.ts). */
  tracks?: string[];
  contentType?: string;
  createdAt: string;
  displayOrder?: number;
  /** ADMIN-TARGY-FELULIRAS: the card subject from /api/html-files (null = „Egyéb”) and the stored admin override. */
  subject?: string | null;
  subjectOverride?: string | null;
}

interface AdminFileDashboardProps {
  files: HtmlFileApi[];
  isLoading: boolean;
  currentUserId?: string;
  onViewFile: (file: HtmlFileApi) => void;
  onEditFile: (file: HtmlFileApi) => void;
  onDeleteFile: (id: string) => void;
  onToggleView: () => void;
  onSendEmail?: (file: HtmlFileApi) => void;
  onUploadClick?: () => void;
}

interface SortableItemProps {
  file: HtmlFileApi;
  currentUserId?: string;
  isSelected: boolean;
  onToggleSelection: () => void;
  onViewFile: () => void;
  onEditFile: () => void;
  onDeleteFile: () => void;
  onSendEmail?: () => void;
}

function SortableItem({
  file,
  currentUserId,
  isSelected,
  onToggleSelection,
  onViewFile,
  onEditFile,
  onDeleteFile,
  onSendEmail,
}: SortableItemProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: file.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="relative"
      data-testid={`file-wrapper-${file.id}`}
    >
      <FileCard
        id={file.id}
        userId={file.userId}
        title={file.title}
        description={file.description || undefined}
        createdAt={new Date(file.createdAt)}
        contentType={file.contentType || 'html'}
        classroom={file.classroom}
        currentUserId={currentUserId}
        isAdmin={true}
        onView={onViewFile}
        onEdit={onEditFile}
        onDelete={onDeleteFile}
        onSendEmail={onSendEmail}
        toolbar={
          <>
            <Checkbox
              checked={isSelected}
              onCheckedChange={onToggleSelection}
              className="h-5 w-5"
              data-testid={`checkbox-file-${file.id}`}
            />
            <div
              {...attributes}
              {...listeners}
              className="cursor-move rounded-md p-1 text-muted-foreground hover:bg-muted"
              data-testid={`drag-handle-${file.id}`}
            >
              <GripVertical className="w-4 h-4 text-muted-foreground" />
            </div>
          </>
        }
      />
    </div>
  );
}

export default function AdminFileDashboard({ 
  files, 
  isLoading, 
  currentUserId,
  onViewFile,
  onEditFile, 
  onDeleteFile,
  onToggleView,
  onSendEmail,
  onUploadClick 
}: AdminFileDashboardProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [classroomFilter, setClassroomFilter] = useState<number | "all">("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkOperating, setIsBulkOperating] = useState(false);
  const [localOrder, setLocalOrder] = useState<string[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const { toast } = useToast();

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // A közös illesztés az osztály-kifejezésekre is talál („5.o”, „ötödik”) — docs/specs/2026-11-17-tananyag-cim-osztaly.md. A kifejezés
  // elemzése egyszer történik; ha kifejezett osztály-alakkal a szűrőtől eltérő osztályt nevez meg (vagy a szűrt találat üres), a
  // keresés minden osztályban fut (K1, U2). Az érvényes osztályt a közös illesztés találja; a felirat-részszöveg csak a „Nincs
  // osztály” jelvényre kell (érvénytelen érték) — különben az „1. osztály” a „11. osztály” feliratot is hozná (review K2).
  // Hiányzó / érvénytelen évfolyam csak az „Összes” nézetben látszik („Nincs osztály” jelvénnyel), nem hamisan az 1.-ben.
  const search = useMemo(() => prepareMaterialSearch(searchQuery), [searchQuery]);
  const q = searchQuery.toLowerCase();
  const { files: filteredFiles, allClassrooms: searchAllClassrooms } = filterMaterialsBySearch(
    files,
    search,
    classroomFilter === "all" ? null : classroomFilter,
    (file) => normalizeClassroom(file.classroom) === null && classroomDisplayLabel(file.classroom).toLowerCase().includes(q),
  );

  // Initialize local order from filteredFiles.
  // Csak akkor írjuk felül a helyi (esetleg még nem mentett) sorrendet, ha nincs
  // el nem mentett módosítás — különben egy háttér-refetch elveszíthetné a
  // felhasználó folyamatban lévő drag&drop átrendezését.
  useEffect(() => {
    if (!isDirty) {
      setLocalOrder(filteredFiles.map(f => f.id));
    }
  }, [files, searchQuery, classroomFilter, isDirty]);

  // Szűrőváltáskor a kijelölésből távolítsuk el azokat az id-kat, amelyek már
  // nem szerepelnek a szűrt listában, hogy a "bulk" műveletek ne rejtett
  // elemekre is vonatkozzanak.
  useEffect(() => {
    setSelectedIds(prev => new Set([...prev].filter(id => filteredFiles.some(f => f.id === id))));
  }, [searchQuery, classroomFilter]);

  // Get ordered files based on localOrder
  const orderedFiles = localOrder
    .map(id => filteredFiles.find(f => f.id === id))
    .filter(Boolean) as HtmlFileApi[];

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      setLocalOrder((items) => {
        const oldIndex = items.indexOf(active.id as string);
        const newIndex = items.indexOf(over.id as string);
        return arrayMove(items, oldIndex, newIndex);
      });
      setIsDirty(true);
    }
  };

  const handleSaveOrder = async () => {
    if (!isDirty) return;

    setIsSaving(true);
    try {
      // Create items array with sequential displayOrder
      const items = localOrder.map((id, index) => ({
        id,
        displayOrder: index + 1,
      }));

      await apiRequest("POST", "/api/html-files/reorder", { items });
      await queryClient.invalidateQueries({ queryKey: ["/api/html-files"] });

      toast({
        title: "Sorrend mentve",
        description: "Az anyagok sorrendje sikeresen frissítve.",
      });

      setIsDirty(false);
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Hiba történt",
        description: error instanceof Error ? error.message : "Nem sikerült menteni a sorrendet.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const toggleSelection = (id: string) => {
    const newSelected = new Set(selectedIds);
    if (newSelected.has(id)) {
      newSelected.delete(id);
    } else {
      newSelected.add(id);
    }
    setSelectedIds(newSelected);
  };

  const toggleAllSelection = () => {
    if (selectedIds.size === orderedFiles.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(orderedFiles.map(f => f.id)));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    
    if (!confirm(`Biztosan törölni szeretnéd a kiválasztott ${selectedIds.size} anyagot?`)) {
      return;
    }

    setIsBulkOperating(true);
    try {
      await apiRequest("POST", "/api/admin/materials/bulk-delete", { 
        materialIds: Array.from(selectedIds) 
      });
      
      await queryClient.invalidateQueries({ queryKey: ["/api/html-files"] });
      
      toast({
        title: "Sikeres törlés",
        description: `${selectedIds.size} anyag sikeresen törölve.`
      });
      
      setSelectedIds(new Set());
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Hiba történt",
        description: error instanceof Error ? error.message : "Nem sikerült törölni az anyagokat."
      });
    } finally {
      setIsBulkOperating(false);
    }
  };

  const handleBulkEmail = async () => {
    if (selectedIds.size === 0) return;
    
    const customEmails = prompt("Add meg az email címeket vesszővel elválasztva (vagy hagyd üresen az alapértelmezett címzettekhez):");
    if (customEmails === null) return;

    setIsBulkOperating(true);
    try {
      // Nem 2xx válasznál (pl. 501, a küldés még nem érhető el) az apiRequest hibát dob,
      // így a siker-értesítés nem jelenik meg, hanem a catch ágban a szerver üzenete.
      await apiRequest("POST", "/api/admin/materials/bulk-email", {
        materialIds: Array.from(selectedIds),
        customEmails: customEmails ? customEmails.split(",").map(e => e.trim()).filter(e => e) : undefined
      });
      
      toast({
        title: "Email értesítések elküldve",
        description: `${selectedIds.size} anyagról küldtünk értesítést.`
      });
      
      setSelectedIds(new Set());
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Hiba történt",
        description: error instanceof Error ? error.message : "Nem sikerült elküldeni az emaileket."
      });
    } finally {
      setIsBulkOperating(false);
    }
  };

  const handleBulkMove = async () => {
    if (selectedIds.size === 0) return;
    
    const classroom = prompt(`Add meg az új osztályt (${MIN_CLASSROOM}-${MAX_CLASSROOM}):`);
    if (!classroom) return;

    const classroomNum = parseInt(classroom);
    if (isNaN(classroomNum) || classroomNum < MIN_CLASSROOM || classroomNum > MAX_CLASSROOM) {
      toast({
        variant: "destructive",
        title: "Érvénytelen osztály",
        description: `Az osztálynak ${MIN_CLASSROOM} és ${MAX_CLASSROOM} között kell lennie.`
      });
      return;
    }

    setIsBulkOperating(true);
    try {
      await apiRequest("POST", "/api/admin/materials/bulk-move", { 
        materialIds: Array.from(selectedIds),
        classroom: classroomNum
      });
      
      await queryClient.invalidateQueries({ queryKey: ["/api/html-files"] });
      
      toast({
        title: "Sikeres áthelyezés",
        description: `${selectedIds.size} anyag átmozgatva a(z) "${getClassroomLabel(classroomNum, false)}" osztályba.`
      });
      
      setSelectedIds(new Set());
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Hiba történt",
        description: error instanceof Error ? error.message : "Nem sikerült áthelyezni az anyagokat."
      });
    } finally {
      setIsBulkOperating(false);
    }
  };

  const handleDownloadSource = async () => {
    try {
      // Add timestamp to prevent browser caching
      const timestamp = Date.now();
      const response = await fetch(`/api/admin/download-source?t=${timestamp}`, {
        credentials: 'include', // Send session cookie for authentication
      });
      
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('Bejelentkezés szükséges');
        }
        throw new Error(`Letöltési hiba: ${response.status}`);
      }
      
      // Get the blob and create download link
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      
      // Generate filename with current timestamp
      const now = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
      a.download = `anyagok-profiknak-source-${now}.zip`;
      
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      
      toast({
        title: "✅ Forráskód letöltve",
        description: "A ZIP fájl letöltése megkezdődött",
      });
    } catch (error) {
      logger.error('Download error:', error);
      toast({
        variant: "destructive",
        title: "❌ Letöltési hiba",
        description: error instanceof Error ? error.message : "Nem sikerült letölteni a forráskódot",
      });
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-3 sm:px-4 tablet:px-6 xl:px-8 py-16 text-center">
        <p className="text-muted-foreground">Betöltés…</p>
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div data-ws="card" className="p-4 sm:p-5">
        <div className="mb-2">
          <h2 className="text-base font-semibold text-foreground">
            HTML Fájlok - Admin Nézet
          </h2>
          <p className="text-xs text-muted-foreground">
            0 fájl összesen
          </p>
        </div>

        <div className="flex flex-row flex-wrap items-center gap-2 mb-3">
          {onUploadClick && (
            <Button
              onClick={onUploadClick}
              size="sm"
              data-testid="button-upload-html"
            >
              <Upload className="w-3.5 h-3.5 mr-1.5" />
              Feltöltés
            </Button>
          )}
          <Button
            onClick={onToggleView}
            variant="outline"
            size="sm"
            data-testid="button-toggle-view"
          >
            <Eye className="w-3.5 h-3.5 mr-1.5" />
            Normál nézet
          </Button>
          <Button
            onClick={handleDownloadSource}
            variant="outline"
            size="sm"
            data-testid="button-download-source-empty"
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Forráskód
          </Button>
        </div>

        <EmptyState />
      </div>
    );
  }

  return (
    <div data-ws="card" className="p-4 sm:p-5">
      {/* Title and description */}
      <div className="mb-2">
        <h2 className="text-base font-semibold text-foreground">
          HTML Fájlok - Admin Nézet
        </h2>
        <p className="text-xs text-muted-foreground">
          {files.length} fájl összesen
        </p>
      </div>

      {/* Search and action buttons - ONE ROW */}
      <div className="flex flex-row flex-wrap items-center gap-2 mb-4">
        <div className="relative basis-full sm:basis-auto flex-1 min-w-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Keresés: cím, osztály…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8 w-full"
            data-testid="input-search"
          />
        </div>
        {onUploadClick && (
          <Button
            onClick={onUploadClick}
            size="sm"
            className="flex-shrink-0"
            data-testid="button-upload-html"
          >
            <Upload className="w-3.5 h-3.5 mr-1.5" />
            <span className="hidden sm:inline">Feltöltés</span>
            <span className="sm:hidden">Új</span>
          </Button>
        )}
        <Button
          onClick={onToggleView}
          variant="outline"
          size="sm"
          className="flex-shrink-0"
          data-testid="button-toggle-view"
        >
          <Eye className="w-3.5 h-3.5 mr-1.5" />
          Normál
        </Button>
        <Button
          onClick={handleDownloadSource}
          variant="outline"
          size="sm"
          className="flex-shrink-0"
          data-testid="button-download-source"
        >
          <Download className="w-3.5 h-3.5 mr-1.5" />
          <span className="hidden sm:inline">Forráskód</span>
          <span className="sm:hidden">ZIP</span>
        </Button>
      </div>

      {searchAllClassrooms && (
        <p className="mb-2 text-xs font-semibold text-foreground" role="status" data-testid="search-all-classrooms">
          Keresés minden osztályban — a keresett osztály nem a kiválasztott.
        </p>
      )}

      {/* Classroom filters — pill toggle buttons (docs/specs/2026-11-29-admin-dizajn.md V6) */}
      <div className="mb-4">
        <p className="text-xs font-medium text-muted-foreground mb-2" id="classroom-filter-label">Szűrés osztály szerint:</p>
        <div className="ws-chip-row" role="group" aria-labelledby="classroom-filter-label">
          <button
            type="button"
            className="ws-chip"
            aria-pressed={classroomFilter === "all"}
            onClick={() => setClassroomFilter("all")}
            data-testid="filter-classroom-all"
          >
            Összes
          </button>
          {CLASSROOM_VALUES.map((classroom) => (
            <button
              type="button"
              key={classroom}
              className="ws-chip"
              aria-pressed={classroomFilter === classroom}
              onClick={() => setClassroomFilter(classroom)}
              data-testid={`filter-classroom-${classroom}`}
            >
              <span className="hidden xs:inline">{getClassroomLabel(classroom, false)}</span>
              <span className="xs:hidden">{getClassroomLabel(classroom, true)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Bulk selection toolbar + Reorder save */}
      {orderedFiles.length > 0 && (
        <div className="mb-3 flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <Checkbox
              checked={selectedIds.size === orderedFiles.length && orderedFiles.length > 0}
              onCheckedChange={toggleAllSelection}
              data-testid="checkbox-select-all"
            />
            <span className="text-xs text-muted-foreground">
              {selectedIds.size === 0 ? "Összes" : `${selectedIds.size} db`}
            </span>
          </div>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                variant="destructive"
                size="sm"
                onClick={handleBulkDelete}
                disabled={isBulkOperating}
                data-testid="button-bulk-delete"
              >
                <Trash2 className="w-3 h-3 mr-1" />
                Törlés
              </Button>
              <Button
                size="sm"
                onClick={handleBulkEmail}
                disabled={isBulkOperating}
                data-testid="button-bulk-email"
              >
                <Mail className="w-3 h-3 mr-1" />
                Email
              </Button>
              <Button
                size="sm"
                onClick={handleBulkMove}
                disabled={isBulkOperating}
                data-testid="button-bulk-move"
              >
                <FolderOpen className="w-3 h-3 mr-1" />
                Áthelyezés
              </Button>
            </div>
          )}

          {isDirty && (
            <Button
              onClick={handleSaveOrder}
              disabled={isSaving}
              size="sm"
              className="ml-auto"
              data-testid="button-save-order"
            >
              <Save className="w-3.5 h-3.5 mr-1.5" />
              {isSaving ? "Mentés…" : "Sorrend mentése"}
            </Button>
          )}
        </div>
      )}

      {orderedFiles.length > 0 ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={localOrder} strategy={rectSortingStrategy}>
            <div className="grid gap-3 sm:gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,264px),1fr))]">
              {orderedFiles.map((file) => (
                <SortableItem
                  key={file.id}
                  file={file}
                  currentUserId={currentUserId}
                  isSelected={selectedIds.has(file.id)}
                  onToggleSelection={() => toggleSelection(file.id)}
                  onViewFile={() => onViewFile(file)}
                  onEditFile={() => onEditFile(file)}
                  onDeleteFile={() => onDeleteFile(file.id)}
                  onSendEmail={onSendEmail ? () => onSendEmail(file) : undefined}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        <div className="ws-empty py-16">
          <p className="text-muted-foreground">
            Nincs találat a keresésre: "{searchQuery}"
          </p>
        </div>
      )}
    </div>
  );
}
