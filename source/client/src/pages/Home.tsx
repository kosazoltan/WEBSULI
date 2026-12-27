import { useEffect } from "react";
import { ChildOwnMaterials } from "@/components/ChildOwnMaterials";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import UserFileList from "@/components/UserFileList";
import CosmicBackground from "@/components/CosmicBackground";
import { homeFilesQueryOptions } from "@/lib/home-files-query";

interface HtmlFileApi {
  id: string;
  userId: string | null;
  title: string;
  content: string;
  description: string | null;
  classroom: number;
  contentType?: string;
  createdAt: string;
}

export default function Home() {
  const [, setLocation] = useLocation();
  const { isAdmin } = useAuth();

  const { data: files = [], isLoading, isError, isFetching, refetch } = useQuery<HtmlFileApi[]>(homeFilesQueryOptions());

  // Spec 2026-09-20: böngésző-visszalépés (bfcache) után is friss listát mutatunk.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) void refetch(); };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [refetch]);

  useEffect(() => {
    if (isLoading) return;
    if (window.location.hash !== "#gyakorlo-jatekok") return;
    const id = window.setTimeout(() => {
      document.getElementById("gyakorlo-jatekok")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    return () => window.clearTimeout(id);
  }, [isLoading, files.length]);

  const handleViewFile = (file: HtmlFileApi) => {
    if (file.contentType === "pdf") {
      setLocation(`/materials/pdf/${file.id}`);
    } else {
      setLocation(`/preview/${file.id}`);
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden" style={{ backgroundColor: "#0A0E27" }}>
      {/* Kopernikuszi naprendszer háttér */}
      <CosmicBackground />
      
      <main className="relative z-10">
        <ChildOwnMaterials />
        <UserFileList
          files={files}
          isLoading={isLoading}
          isError={isError}
          isRetrying={isFetching}
          onRetry={() => { void refetch(); }}
          onRefresh={() => { void refetch(); }}
          onViewFile={handleViewFile}
          onToggleView={isAdmin ? () => setLocation("/admin") : undefined}
        />
      </main>
    </div>
  );
}
