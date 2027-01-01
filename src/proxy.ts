import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { verifySession } from "@/lib/auth/session";


const PUBLIC_PATHS = ["/demo", "/login", "/register", "/api/login", "/api/logout", "/api/health", "/api/cron/discovery", "/favicon.ico"];
const PUBLIC_PREFIXES = ["/_next", "/static", "/images"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow public paths
  if (PUBLIC_PATHS.includes(pathname) || PUBLIC_PREFIXES.some(p => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // Check session
  const token = request.cookies.get("jp_session")?.value;
  const payload = await verifySession(token);

  if (!payload?.userId) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.png$).*)",
  ],
};
