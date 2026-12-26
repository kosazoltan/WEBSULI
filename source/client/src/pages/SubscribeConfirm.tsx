/**
 * A feliratkozás megerősítése (`/feliratkozas#t=…`, SEC-06b). A link csak megnyitja az oldalt: feliratkozni gombnyomás kell, így a levelezők
 * link-előnézete nem iratkoztat fel senkit. A token a címsorból azonnal eltűnik.
 */
import { useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiRequest } from "@/lib/queryClient";

function takeToken(): string | null {
  const token = /^#t=([\w.-]{1,1000})$/.exec(window.location.hash)?.[1] ?? null;
  if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
  return token;
}

const TEXT = {
  ready: ["Megerősíted a feliratkozást?", "Értesítést küldünk erre az e-mail-címre, ha új tananyag készül a választott osztályoknak."],
  done: ["Kész, feliratkoztál!", "Írunk, amint új tananyag készül."],
  failed: ["Ez a link hibás vagy lejárt", "A megerősítő link 48 óráig él. A főoldalon az „Értesítés” gombbal újra feliratkozhatsz."],
} as const;

export default function SubscribeConfirm() {
  const [token] = useState(takeToken);
  const [state, setState] = useState<keyof typeof TEXT>(token ? "ready" : "failed");
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);

  const confirm = async () => {
    setBusy(true); setOffline(false);
    try { await apiRequest("POST", "/api/subscribe-email/confirm", { token }); setState("done"); }
    catch (error) { if ((error as { status?: number }).status === 400) setState("failed"); else setOffline(true); }
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground" data-testid="page-subscribe-confirm">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center" role="status">
          <CardTitle className="text-2xl font-extrabold">{TEXT[state][0]}</CardTitle>
          <CardDescription className="text-base">{TEXT[state][1]}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {offline && <p role="alert" className="text-sm font-medium text-destructive">Most nem sikerült. Nézd meg, van-e internet, és próbáld újra!</p>}
          {state === "ready" ? <Button className="min-h-12 w-full text-base" disabled={busy} onClick={() => void confirm()} data-testid="button-subscribe-confirm">{busy ? "Feliratkozás…" : "Igen, feliratkozom"}</Button>
            : <Button asChild className="min-h-12 w-full text-base"><Link href="/">Főoldal</Link></Button>}
        </CardContent>
      </Card>
    </div>
  );
}
