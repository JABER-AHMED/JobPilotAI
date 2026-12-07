import { Suspense, type ReactNode } from "react";
import { MobileNav, Sidebar } from "./sidebar";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen lg:flex">
      {/* usePathname() needs a Suspense boundary on dynamic routes such as /cv-builder/[id]. */}
      <Suspense fallback={null}>
        <Sidebar />
      </Suspense>
      <div className="min-w-0 flex-1">
        <Suspense fallback={null}>
          <MobileNav />
        </Suspense>
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">{children}</main>
      </div>
    </div>
  );
}
