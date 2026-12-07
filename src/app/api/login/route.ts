import { NextResponse, type NextRequest } from "next/server";
import { LoginLimiter, SESSION_COOKIE, SESSION_TTL_SECONDS, authSecret, createSession, passwordMatches } from "@/lib/auth/session";

const g = globalThis as unknown as { __jpLoginLimiter?: LoginLimiter };
const limiter = (g.__jpLoginLimiter ??= new LoginLimiter());

const redirect = (to: string) => new NextResponse(null, { status: 303, headers: { Location: to } });

export async function POST(request: NextRequest) {
  const expected = process.env.APP_PASSWORD;
  if (!expected) return redirect("/"); // auth disabled (development)
  if (limiter.locked()) return redirect("/login?error=locked");

  const form = await request.formData().catch(() => null);
  const input = String(form?.get("password") ?? "");
  if (!(await passwordMatches(input, expected))) {
    limiter.fail();
    await new Promise((r) => setTimeout(r, 750));
    return redirect("/login?error=invalid");
  }
  limiter.reset();
  const res = redirect("/");
  res.cookies.set(SESSION_COOKIE, await createSession(authSecret() ?? expected), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return res;
}
