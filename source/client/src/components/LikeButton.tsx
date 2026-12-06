import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Heart } from "lucide-react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { getFingerprint } from "@/lib/fingerprintCache";

interface LikeButtonProps {
  materialId: string;
  className?: string;
  initialLikeStatus?: { liked: boolean; totalLikes: number };
  /**
   * Ha true, a gomb NEM indít egyedi /likes/check kérést (pl. amíg a szülő
   * batch lekérdezése folyamatban van). Enélkül listanézetben minden kártya
   * külön POST-ot lőne (N+1 kérés-vihar), mielőtt a batch adat beérne.
   */
  suppressCheck?: boolean;
}

interface LikeStatus {
  liked: boolean;
  totalLikes: number;
}

export default function LikeButton({ materialId, className, initialLikeStatus, suppressCheck = false }: LikeButtonProps) {
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const { toast } = useToast();

  // Get fingerprint on mount (cached)
  useEffect(() => {
    getFingerprint().then(setFingerprint).catch(() => setFingerprint("anonymous"));
  }, []);

  // Check like status - only if not provided via batch
  const { data: likeStatus, isLoading } = useQuery<LikeStatus>({
    queryKey: ["/api/materials", materialId, "likes", fingerprint],
    queryFn: async () => {
      // Use the check endpoint which accepts fingerprint in body
      return await apiRequest<LikeStatus>("POST", `/api/materials/${materialId}/likes/check`, { fingerprint });
    },
    enabled: !!fingerprint && !initialLikeStatus && !suppressCheck,
    initialData: initialLikeStatus,
    staleTime: 60000, // Don't refetch for 1 minute (batch data is fresh)
  });

  // Use batch data if available, otherwise use query data
  const currentLikeStatus = initialLikeStatus || likeStatus;

  // Toggle like mutation
  const likeMutation = useMutation({
    mutationFn: async (): Promise<LikeStatus> => {
      if (!fingerprint) throw new Error("No fingerprint available");
      
      // Backend now has toggle logic - always POST
      const result = await apiRequest<LikeStatus>("POST", `/api/materials/${materialId}/likes`, { fingerprint });
      return result;
    },
    onSuccess: (data: LikeStatus) => {
      // Immediately update cache with response data
      queryClient.setQueryData(["/api/materials", materialId, "likes", fingerprint], data);
      
      // Update batch cache if it exists
      const batchQueryKey = ["/api/materials/likes/batch"];
      queryClient.setQueriesData(
        { queryKey: batchQueryKey },
        (oldData: Record<string, { liked: boolean; totalLikes: number }> | undefined) => {
          if (oldData && typeof oldData === 'object') {
            return {
              ...oldData,
              [materialId]: data,
            };
          }
          return oldData;
        }
      );
      
      // Invalidate material list to refresh like counts everywhere
      queryClient.invalidateQueries({ queryKey: ["/api/html-files"] });
      
      toast({
        title: data.liked ? "Kedvelve!" : "Kedvelés törölve",
        description: data.liked ? "Köszönjük a visszajelzést!" : "Eltávolítottad a kedvelést."
      });
    },
    onError: (error: unknown) => {
      toast({
        variant: "destructive",
        title: "Hiba történt",
        description: error instanceof Error ? error.message : "Nem sikerült a kedvelés."
      });
    }
  });

  if (!fingerprint || (isLoading && !initialLikeStatus) || (suppressCheck && !currentLikeStatus)) {
    return (
      <Button
        variant="outline"
        size="sm"
        disabled
        className={`touch-target h-6 px-1.5 text-[10px] ${className}`}
        data-testid={`button-like-loading-${materialId}`}
      >
        <Heart className="w-3 h-3 mr-1" />
        <span>-</span>
      </Button>
    );
  }

  const likeCount = currentLikeStatus?.totalLikes || 0;
  const isLiked = currentLikeStatus?.liked;

  return (
    <Button
      variant={isLiked ? "default" : "outline"}
      size="sm"
      onClick={(e) => {
        e.stopPropagation();
        likeMutation.mutate();
      }}
      disabled={likeMutation.isPending}
      aria-label={isLiked ? `Kedvelés visszavonása (${likeCount} kedvelés)` : `Kedvelés (${likeCount} kedvelés)`}
      aria-pressed={isLiked}
      className={`touch-target h-6 px-1.5 text-[10px] ${className}`}
      data-testid={`button-like-${materialId}`}
    >
      <Heart
        className={`w-3 h-3 mr-1 ${isLiked ? "fill-current" : ""}`}
      />
      <span>{likeCount}</span>
    </Button>
  );
}
