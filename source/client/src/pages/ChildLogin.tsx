/**
 * A gyerek belépése (`/gyerek`, docs/specs/2026-12-26-elofizetes-s2c-gyerek-belepes.md): a szülőtől kapott egyszeri kód. A QR-link (`#k=`)
 * csak kitölti a mezőt — beléptetni gombnyomás kell. A profil tokenje a meglévő tanulói párosításé (lib/learnerProfile.ts).
 */
import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { pairChildDevice } from "@/hooks/useFamily";
import { usePlayerStatus } from "@/hooks/usePlayer";
import { clearLearnerName } from "@/lib/learner";
import { clearLearnerToken, storeLearnerToken, useLearnerProfile } from "@/lib/learnerProfile";
import NotFound from "@/pages/not-found";
import { PAIR_CODE_LENGTH, formatPairCode, normalizePairCode } from "@shared/family";

/** A QR-link kódja; a címsorból és az előzményből azonnal eltűnik. */
function takeCodeFromHash(): string {
  const raw = /^#k=([A-Za-z0-9-]{1,16})$/.exec(window.location.hash)?.[1];
  if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
  const code = normalizePairCode(raw);
  return code ? formatPairCode(code) : "";
}

export default function ChildLogin() {
  const { family, isLoading } = usePlayerStatus();
  const current = useLearnerProfile();
  const [code, setCode] = useState(takeCodeFromHash);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [welcome, setWelcome] = useState<string | null>(null);

  if (isLoading) return <div className="min-h-screen bg-background" data-testid="child-login-loading" />;
  if (!family) return <NotFound />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizePairCode(code);
    if (!clean) { setError(`A kód ${PAIR_CODE_LENGTH} jelből áll. Nézd meg, jól írtad-e be!`); return; }
    setBusy(true); setError(null);
    const result = await pairChildDevice(clean);
    setBusy(false);
    if ("problem" in result) { setError(result.problem); return; }
    if (!storeLearnerToken(result.token)) { setError("Ez a böngésző nem engedi megjegyezni a belépést. Kapcsold ki a privát módot, és kérj új kódot!"); return; }
    setWelcome(result.name);
  };
  const leave = () => { clearLearnerToken(); clearLearnerName(); setWelcome(null); setCode(""); };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground" data-testid="page-child-login">
      <Card className="w-full max-w-sm border-orange-500/20 shadow-xl">
        {welcome ? (
          <>
            <CardHeader className="text-center"><CardTitle className="break-words text-3xl font-extrabold" data-testid="child-welcome">Szia, {welcome}!</CardTitle><CardDescription className="text-base">Sikerült, beléptél.</CardDescription></CardHeader>
            <CardContent><Button asChild className="min-h-12 w-full text-base"><Link href="/" data-testid="link-child-start">Kezdjünk tanulni!</Link></Button></CardContent>
          </>
        ) : (
          <>
            <CardHeader className="text-center"><CardTitle className="text-2xl font-extrabold">Belépés kóddal</CardTitle><CardDescription className="text-base">A kódot a szülődtől kapod.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              {current && (
                <div className="rounded-md border bg-muted/50 p-3 text-sm" data-testid="child-current">
                  <p>Most <strong className="break-words">{current.firstName}</strong> profilja van ezen az eszközön. Ha új kóddal lépsz be, az a profil váltja fel.</p>
                  <Button variant="outline" className="mt-2 min-h-11" onClick={leave} data-testid="button-child-leave">Kilépés</Button>
                </div>
              )}
              <form onSubmit={(e) => void submit(e)} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="child-code">Kód</Label>
                  <Input id="child-code" className="h-14 text-center font-mono text-2xl uppercase tracking-widest md:text-2xl" value={code} onChange={(e) => setCode(e.target.value)} maxLength={PAIR_CODE_LENGTH + 3}
                    autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="ABCD-2345" required data-testid="input-child-code" />
                </div>
                {error && <p role="alert" className="text-sm font-medium text-destructive" data-testid="child-login-error">{error}</p>}
                <Button type="submit" className="min-h-12 w-full text-base" disabled={busy || !code.trim()} data-testid="button-child-enter">{busy ? "Belépés…" : "Belépek"}</Button>
              </form>
            </CardContent>
          </>
        )}
      </Card>
    </div>
  );
}
