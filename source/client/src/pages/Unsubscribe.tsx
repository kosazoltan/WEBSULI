/**
 * Leiratkozás az értesítő levelekről (`/leiratkozas#t=…`, docs/specs/2026-12-27-leiratkozas.md). Leiratkozni gombnyomás kell, így a levelezők
 * link-ellenőrzője senkit nem iratkoztat le.
 */
import { useState } from "react";
import { Link } from "wouter";
import { PROVIDER } from "@shared/legal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { takeLinkToken } from "@/lib/link-token";
import { apiRequest } from "@/lib/queryClient";

const TEXT = {
  ready: ["Leiratkozol a levelekről?", "Erre az e-mail-címre nem küldünk több értesítést: új tananyagot, emlékeztetőt, összefoglalót és eredményt sem. A belépéshez és a fizetéshez szükséges leveleket továbbra is megkapod."],
  done: ["Kész, leiratkoztál!", `Nem küldünk több értesítést erre a címre. Ha mégis kérnéd, írj nekünk: ${PROVIDER.email}. A szülői eredményleveleket a Családom oldalon is visszakapcsolhatod.`],
  failed: ["Ez a link hibás", `Nyisd meg újra a levélből, vagy írj nekünk: ${PROVIDER.email}, és leállítjuk a leveleket.`],
} as const;

export default function Unsubscribe() {
  const [token] = useState(takeLinkToken);
  const [state, setState] = useState<keyof typeof TEXT>(token ? "ready" : "failed");
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);

  const unsubscribe = async () => {
    setBusy(true); setOffline(false);
    try { await apiRequest("POST", "/api/email/unsubscribe", { token }); setState("done"); }
    catch (error) { if ((error as { status?: number }).status === 400) setState("failed"); else setOffline(true); }
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground" data-testid="page-unsubscribe">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center" role="status">
          <CardTitle className="text-2xl font-extrabold">{TEXT[state][0]}</CardTitle>
          <CardDescription className="break-words text-base">{TEXT[state][1]}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {offline && <p role="alert" className="text-sm font-medium text-destructive">Most nem sikerült. Nézd meg, van-e internet, és próbáld újra!</p>}
          {state === "ready" && <Button className="min-h-12 w-full text-base" disabled={busy} onClick={() => void unsubscribe()} data-testid="button-unsubscribe">{busy ? "Leiratkozás…" : "Leiratkozom"}</Button>}
          <Button asChild variant={state === "ready" ? "outline" : "default"} className="min-h-12 w-full text-base"><Link href="/">{state === "ready" ? "Mégsem, maradok" : "Főoldal"}</Link></Button>
        </CardContent>
      </Card>
    </div>
  );
}
