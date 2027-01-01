"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "@/lib/automation";
import { Icon, type IconName } from "@/components/ui/icons";

const ICONS: Record<string, IconName> = {
  "/": "dashboard",
  "/market": "globe",
  "/insights": "insights",
  "/network": "network",
  "/jobs": "search",
  "/applications": "mail",
  "/cv-builder": "file",
  "/review-queue": "alert",
  "/audit-log": "list",
  "/settings": "settings",
};

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-3 px-2">
      <span className="bg-brand grid size-10 place-items-center rounded-xl text-white shadow-md">
        <Icon name="plane" className="size-5" />
      </span>
      <span className="leading-tight">
        <span className="block text-base font-bold tracking-tight">
          JobPilot <span className="text-gradient">AI</span>
        </span>
        <span className="block text-[11px] text-muted">Your careful job agent</span>
      </span>
    </Link>
  );
}

export function Sidebar() {
  const pathname = usePathname();
  if (pathname === "/login") return null;
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col overflow-y-auto border-r border-border bg-surface/80 p-5 backdrop-blur lg:flex">
      <Brand />
      <nav className="mt-8 flex flex-col gap-1" aria-label="Main">
        {NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                active ? "bg-primary/10 text-primary" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              {active && <span className="bg-brand absolute inset-y-2 -left-5 w-1 rounded-r-full" />}
              <Icon name={ICONS[item.href] ?? "dashboard"} className="size-4.5" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto space-y-3">
        <div className="rounded-2xl border border-border bg-surface-2/70 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <span className="text-success">
              <Icon name="shield" className="size-4" />
            </span>
            Safe by design
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            Never bypasses CAPTCHAs or logins, never invents answers, and logs every action.
          </p>
        </div>
        <form method="post" action="/api/logout">
          <button
            type="submit"
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-muted transition hover:bg-surface-2 hover:text-foreground"
          >
            <Icon name="logout" className="size-4.5" />
            Sign out
          </button>
        </form>
      </div>
    </aside>
  );
}

/** Compact top bar for screens below `lg`, where the sidebar is hidden. */
export function MobileNav() {
  const pathname = usePathname();
  if (pathname === "/login") return null;
  return (
    <div className="sticky top-0 z-20 border-b border-border bg-surface/85 backdrop-blur lg:hidden">
      <div className="flex items-center justify-between px-4 py-3">
        <Brand />
        <form method="post" action="/api/logout">
          <button type="submit" aria-label="Sign out" className="rounded-lg p-2 text-muted hover:bg-surface-2">
            <Icon name="logout" className="size-5" />
          </button>
        </form>
      </div>
      <nav className="flex gap-1 overflow-x-auto px-3 pb-2" aria-label="Main">
        {NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium ${
                active ? "bg-primary/10 text-primary" : "text-muted"
              }`}
            >
              <Icon name={ICONS[item.href] ?? "dashboard"} className="size-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
