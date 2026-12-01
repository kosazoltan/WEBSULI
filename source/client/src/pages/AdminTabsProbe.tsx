import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { AdminShell } from "@/components/admin/AdminShell";

/**
 * Admin menu and file-search probe page (specs 2026-10-18-admin-korszerusites, 2026-11-29-admin-dizajn). Test build only
 * (VITE_ENABLE_RUNTIME_PROBE=1); renders the real admin shell (sidebar / drawer + header) without login and data.
 */
export default function AdminTabsProbe() {
  const [tab, setTab] = useState("files");
  return (
    <AdminShell value={tab} onValueChange={setTab}>
      {/* #1985: the content panel next to the menu — tall filler to measure the sticky menu. */}
      <div role="tabpanel" data-testid="probe-panel">
        <div className="relative max-w-xl">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input data-testid="probe-admin-search" placeholder="Keresés..." className="pl-8 w-full" />
        </div>
        <p data-testid="probe-active-tab">{tab}</p>
        <div aria-hidden="true" style={{ height: 3000 }} />
      </div>
    </AdminShell>
  );
}
