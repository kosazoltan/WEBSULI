/** Előfizetés F1 (docs/specs/2026-12-26-elofizetes-f1-tartalomzar.md): a zárt tananyag oldala. Vásárlás itt nincs (F4). */
import { Lock } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getClassroomLabel } from "@shared/classrooms";
import { PRODUCTS } from "@shared/billing";
import { FRONTEND_FAMILY_PATH } from "@shared/family";

const huf = (amount: number) => `${amount.toLocaleString("hu-HU")} Ft`;

export function LockedMaterial({ title, description, classroom }: { title: string; description?: string | null; classroom: number }) {
  return (
    <main className="flex min-h-[70dvh] items-center justify-center bg-background p-4 text-foreground" data-testid="locked-material">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <Lock className="h-8 w-8 text-primary" aria-hidden="true" />
          <CardDescription className="text-base">{getClassroomLabel(classroom)}</CardDescription>
          <CardTitle className="break-words text-2xl font-extrabold"><h1>{title}</h1></CardTitle>
          {description ? <CardDescription className="break-words text-base">{description}</CardDescription> : null}
        </CardHeader>
        <CardContent className="space-y-4 text-base">
          <p>Ez a tananyag előfizetéssel nyitható meg.</p>
          <p>Az Alap csomagban minden kész tananyag benne van: {huf(PRODUCTS.alap_ho.huf)} havonta, vagy {huf(PRODUCTS.alap_ev.huf)} évente.</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild className="min-h-12 flex-1 text-base"><Link href={FRONTEND_FAMILY_PATH} data-testid="link-locked-parent">Szülői oldal</Link></Button>
            <Button asChild variant="outline" className="min-h-12 flex-1 text-base"><Link href="/gyerek" data-testid="link-locked-child">Belépés gyerekként</Link></Button>
          </div>
          <Button asChild variant="ghost" className="min-h-12 w-full text-base"><Link href="/" data-testid="link-locked-home">Vissza a tananyagokhoz</Link></Button>
        </CardContent>
      </Card>
    </main>
  );
}
