import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, authSecret, verifySession } from "@/lib/auth/session";

const redirect = (request: NextRequest, to: string) => NextResponse.redirect(new URL(to, request.url), 303);

/**
 * Login gate. Everything requires a valid session except: GET /login, POST /api/login, and /api/health (excluded by matcher).
 * Unauthenticated server-action POSTs are rejected too, because actions are only reachable through this proxy.
 * Production without APP_PASSWORD fails closed; development without it is open (localhost use).
 */
export async function proxy(request: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) {
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    return new NextResponse("APP_PASSWORD is not configured. Set it in the environment and restart.", { status: 503 });
  }
  const { pathname } = request.nextUrl;
  if (request.method === "GET" && pathname === "/login") return NextResponse.next();
  if (request.method === "POST" && pathname === "/api/login") return NextResponse.next();

  if (await verifySession(request.cookies.get(SESSION_COOKIE)?.value, authSecret() ?? password)) return NextResponse.next();

  if (request.method === "GET" && !pathname.startsWith("/api/")) return redirect(request, "/login");
  return new NextResponse("Unauthorized", { status: 401 });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/health).*)"],
};
