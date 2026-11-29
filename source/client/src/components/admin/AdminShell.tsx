import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, X, type LucideIcon } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ADMIN_TAB_GROUPS } from "@/lib/admin-tabs";
import { useAuth } from "@/hooks/useAuth";
import { queryClient } from "@/lib/queryClient";
import "@/pages/admin.css";

/**
 * Admin layout shell (docs/specs/2026-11-29-admin-dizajn.md): sticky, collapsible left sidebar with the grouped tab menu
 * (single source: lib/admin-tabs.ts), a minimal header (page title + current user + logout) and the content area.
 * Below 1024 px the same sidebar element becomes an off-canvas drawer behind a hamburger button, so every `tab-<value>`
 * test id exists exactly once in the DOM.
 */

const COLLAPSED_KEY = "websuli.admin.nav.collapsed";
const DESKTOP_QUERY = "(min-width: 1024px)";
export const ADMIN_SIDEBAR_ID = "admin-sidebar";

function readCollapsed(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function useIsDesktop(): boolean {
  const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DESKTOP_QUERY).matches;
  const [desktop, setDesktop] = useState(read);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(DESKTOP_QUERY);
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return desktop;
}

/** Label and group label of an admin tab (the header title mirrors the menu item). */
export function adminTabMeta(value: string): { label: string; group: string } {
  for (const g of ADMIN_TAB_GROUPS) {
    const t = g.tabs.find((tab) => tab.value === value);
    if (t) return { label: t.label, group: g.label };
  }
  return { label: "Admin", group: "Websuli" };
}

/** Current user + logout (same logout flow as AuthStatus). */
function AdminUserMenu() {
  const { user } = useAuth();
  const firstName = user && "firstName" in user && typeof user.firstName === "string" ? user.firstName.trim() : "";
  const email = user && "email" in user && typeof user.email === "string" ? user.email.trim() : "";
  const name = firstName || email || "Admin";
  const logout = async () => {
    queryClient.setQueryData(["/api/auth/user"], null);
    await fetch("/api/logout", { method: "POST" });
    window.location.reload();
  };
  return (
    <div className="ws-admin-user" data-testid="admin-user">
      <span className="ws-admin-avatar" title={name} aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
      <span className="ws-admin-user-name" title={email || name}>{name}</span>
      <button type="button" className="ws-admin-logout" onClick={logout} aria-label="Kijelentkezés" title="Kijelentkezés" data-testid="button-logout">
        <LogOut aria-hidden="true" />
        <span className="ws-admin-logout-text">Kilépés</span>
      </button>
    </div>
  );
}

type NavActionProps = { icon: LucideIcon; label: string; testId: string } & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

/** A sidebar footer action (back to home, source download, help) — a link or a button styled like a menu item. */
export function AdminNavAction({ icon: Icon, label, testId, href, onClick }: NavActionProps) {
  const inner = (
    <>
      <Icon className="ws-admin-nav-icon" aria-hidden="true" />
      <span className="ws-admin-nav-label">{label}</span>
    </>
  );
  return href ? (
    <Link href={href} className="ws-admin-nav-item" title={label} aria-label={label} data-testid={testId}>{inner}</Link>
  ) : (
    <button type="button" className="ws-admin-nav-item" onClick={onClick} title={label} aria-label={label} data-testid={testId}>{inner}</button>
  );
}

type AdminShellProps = {
  value: string;
  onValueChange: (value: string) => void;
  /** Sidebar footer actions (AdminNavAction elements). */
  footer?: ReactNode;
  /** Optional header title override (defaults to the active tab label). */
  title?: string;
  children: ReactNode;
};

export function AdminShell({ value, onValueChange, footer, title, children }: AdminShellProps) {
  const desktop = useIsDesktop();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const burgerRef = useRef<HTMLButtonElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const meta = adminTabMeta(value);

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      /* private mode: the state lasts for the session only */
    }
  }, [collapsed]);

  // Leaving the mobile layout closes the drawer (no stale backdrop on desktop).
  useEffect(() => {
    if (desktop) setDrawerOpen(false);
  }, [desktop]);

  // The open mobile drawer is modal (review #683): the page behind it is inert, so Tab cannot reach the dimmed header / content.
  // Layout effect: the inert flag must be gone before closeDrawer's rAF returns focus to the hamburger in the header.
  useLayoutEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    if (!desktop && drawerOpen) main.setAttribute("inert", "");
    else main.removeAttribute("inert");
  }, [desktop, drawerOpen]);

  const closeDrawer = useCallback((returnFocus: boolean) => {
    setDrawerOpen(false);
    if (returnFocus) requestAnimationFrame(() => burgerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    // Move focus into the drawer: the active menu item, else the first focusable element. Chrome refuses focus while the
    // off-canvas panel is still becoming visible (measured: the first rAF after opening), so retry once after the slide-in.
    let retry = 0;
    const tryFocus = () => {
      const root = sideRef.current;
      const target = root?.querySelector<HTMLElement>('[role="tab"][data-state="active"]') ?? root?.querySelector<HTMLElement>("button, a[href]");
      target?.focus();
      return !!root && root.contains(document.activeElement);
    };
    const id = requestAnimationFrame(() => {
      if (!tryFocus()) retry = window.setTimeout(tryFocus, 250);
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeDrawer(true);
        return;
      }
      if (e.key !== "Tab") return;
      // Focus trap: Tab / Shift+Tab cycle inside the drawer (the roving tab list exposes one tabbable item).
      const root = sideRef.current;
      if (!root) return;
      const items = [...root.querySelectorAll<HTMLElement>('button, a[href], [tabindex]')].filter((el) => el.tabIndex >= 0 && !el.hasAttribute("disabled"));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !root.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(id);
      window.clearTimeout(retry);
      document.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen, closeDrawer]);

  const change = (next: string) => {
    onValueChange(next);
    if (!desktop) closeDrawer(false);
  };

  const isCollapsed = desktop && collapsed;

  return (
    <Tabs
      value={value}
      onValueChange={change}
      orientation="vertical"
      // Review #683: in the mobile drawer the arrow keys only move focus (Enter / Space / tap selects) — automatic activation
      // would switch the tab and close the drawer on the first arrow press.
      activationMode={desktop ? "automatic" : "manual"}
      className="ws-admin"
      data-collapsed={isCollapsed ? "true" : "false"}
      data-drawer={drawerOpen ? "open" : "closed"}
      data-testid="admin-panel"
    >
      {!desktop && drawerOpen && <div className="ws-admin-backdrop" onClick={() => closeDrawer(false)} aria-hidden="true" data-testid="admin-drawer-backdrop" />}
      <aside
        ref={sideRef}
        id={ADMIN_SIDEBAR_ID}
        className="ws-admin-sidebar"
        aria-label="Admin menü"
        role={desktop ? undefined : "dialog"}
        aria-modal={!desktop && drawerOpen ? true : undefined}
        data-testid="admin-side-nav"
        data-collapsed={isCollapsed ? "true" : "false"}
        // Off-canvas and closed (< 1024 px): admin.css hides it with visibility — not focusable, not announced.
        data-open={drawerOpen ? "true" : "false"}
      >
        <div className="ws-admin-brand">
          <span className="ws-admin-logo" aria-hidden="true">W</span>
          <span className="ws-admin-brand-text">Websuli <strong>Admin</strong></span>
          {desktop ? (
            <button
              type="button"
              className="ws-admin-icon-btn ws-admin-collapse"
              onClick={() => setCollapsed((c) => !c)}
              aria-expanded={!collapsed}
              aria-controls="admin-tab-groups"
              aria-label={collapsed ? "Menü kinyitása" : "Menü összecsukása"}
              title={collapsed ? "Menü kinyitása" : "Menü összecsukása"}
              data-testid="admin-nav-toggle"
            >
              {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
            </button>
          ) : (
            <button type="button" className="ws-admin-icon-btn" onClick={() => closeDrawer(true)} aria-label="Menü bezárása" title="Menü bezárása" data-testid="admin-drawer-close">
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <TabsList id="admin-tab-groups" className="ws-admin-nav" data-testid="admin-tab-groups">
          {ADMIN_TAB_GROUPS.map((group) => (
            <div key={group.id} role="presentation" className="ws-admin-nav-group" data-testid={`admin-tab-group-${group.id}`}>
              <span className="ws-admin-nav-heading">{group.label}</span>
              {group.tabs.map(({ value: v, label, icon: Icon }) => (
                <TabsTrigger key={v} value={v} title={label} className="ws-admin-nav-item" data-testid={`tab-${v}`}>
                  <Icon className="ws-admin-nav-icon" aria-hidden="true" />
                  <span className="ws-admin-nav-label">{label}</span>
                </TabsTrigger>
              ))}
            </div>
          ))}
        </TabsList>
        {footer && <div className="ws-admin-sidebar-footer">{footer}</div>}
      </aside>
      <div className="ws-admin-main" ref={mainRef}>
        <header className="ws-admin-header" data-testid="admin-header">
          {!desktop && (
            <button
              ref={burgerRef}
              type="button"
              className="ws-admin-icon-btn ws-admin-burger"
              onClick={() => setDrawerOpen(true)}
              aria-expanded={drawerOpen}
              aria-controls={ADMIN_SIDEBAR_ID}
              aria-label="Menü megnyitása"
              title="Menü"
              data-testid="admin-drawer-toggle"
            >
              <Menu aria-hidden="true" />
            </button>
          )}
          <div className="ws-admin-titles">
            <p className="ws-admin-eyebrow">{meta.group}</p>
            <h1 className="ws-admin-title" data-testid="admin-page-title">{title ?? meta.label}</h1>
          </div>
          <AdminUserMenu />
        </header>
        <main className="ws-admin-content" data-testid="admin-content">
          {children}
        </main>
      </div>
    </Tabs>
  );
}
