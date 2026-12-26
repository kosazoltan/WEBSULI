/**
 * Szülői oldal: a gyerek belépőkódja QR-ként és betűzhetően (docs/specs/2026-12-26-elofizetes-s2c-gyerek-belepes.md). A link a kódot a `#`
 * után viszi, így nem jut el a szerver naplójába.
 */
import { useCallback, useEffect, useState } from "react";
import { QrImage } from "@/components/QrImage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createChildCode, signOutChild, type FamilyChild } from "@/hooks/useFamily";
import { PAIR_CODE_TTL_MINUTES, formatPairCode } from "@shared/family";

export function ChildLoginDialog({ child, onClose }: { child: FamilyChild; onClose: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);

  const request = useCallback(async () => {
    setBusy(true); setError(null); setSignedOut(false);
    const result = await createChildCode(child.id);
    setBusy(false);
    if ("problem" in result) { setCode(null); setError(result.problem); return; }
    setCode(result.code); setExpired(false);
  }, [child.id]);
  useEffect(() => { void request(); }, [request]);
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => setExpired(true), PAIR_CODE_TTL_MINUTES * 60_000);
    return () => clearTimeout(timer);
  }, [code]);

  const signOut = async () => {
    setBusy(true);
    const failed = await signOutChild(child.id);
    setBusy(false);
    setError(failed);
    if (!failed) { setCode(null); setSignedOut(true); }
  };
  const link = code ? `${window.location.origin}/gyerek#k=${code}` : "";
  const live = code !== null && !expired;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md text-foreground" data-testid="child-login-dialog">
        <DialogHeader>
          <DialogTitle className="pr-8">{child.name} belépése</DialogTitle>
          <DialogDescription>Olvasd be a képet a gyerek telefonjával, vagy nyisd meg rajta ezt a címet, és írd be a kódot: <strong className="whitespace-nowrap text-foreground">{window.location.host}/gyerek</strong></DialogDescription>
        </DialogHeader>
        {live ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <QrImage link={link} alt={`QR-kód ${child.name} belépéséhez`} size={208} fallback={<p className="text-sm">A QR-kód nem készült el, használd a lenti kódot!</p>} testId="child-login-qr" />
            <p className="font-mono text-3xl font-bold tracking-widest" data-testid="child-login-code">{formatPairCode(code)}</p>
            <p className="text-sm text-muted-foreground">{PAIR_CODE_TTL_MINUTES} percig érvényes, és egyszer használható.</p>
            <Button asChild variant="outline" className="min-h-11 w-full"><a href={link} data-testid="link-child-here">Ezen az eszközön lépjen be</a></Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p role="status" className="text-sm" data-testid="child-login-status">{busy ? "Egy pillanat…" : signedOut ? `${child.name} minden eszközön kilépett.` : expired ? "Ez a kód lejárt." : ""}</p>
            <Button className="min-h-11 w-full" disabled={busy} onClick={() => void request()} data-testid="button-child-new-code">Új kódot kérek</Button>
          </div>
        )}
        {error && <p role="alert" className="text-sm font-medium text-destructive" data-testid="child-login-error">{error}</p>}
        {!signedOut && <Button variant="ghost" className="min-h-11 text-destructive" disabled={busy} onClick={() => void signOut()} data-testid="button-child-sign-out">Kiléptetés minden eszközről</Button>}
      </DialogContent>
    </Dialog>
  );
}
