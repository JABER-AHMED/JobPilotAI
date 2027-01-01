import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, createSession, verifyPassword, getSession } from "@/lib/auth/session";
import { z } from "zod";
import { pool } from "@/server/pg";
import { configured, registerAccount, registrationMode, reserveAttempt, resetAttempts } from "@/server/access";

const redirect = (to: string) => new NextResponse(null, {status:303,headers:{Location:to,"Cache-Control":"no-store"}});

export async function POST(request: NextRequest) {
  if (!configured()) return new NextResponse("Account service unavailable", {status:503});
  if (request.headers.get("sec-fetch-site") === "cross-site") return new NextResponse(null,{status:403});
  if (await getSession()) return redirect("/");

  const form = await request.formData().catch(() => null);
  const email = String(form?.get("email") ?? "").trim().toLowerCase();
  const password = String(form?.get("password") ?? "");
  const register = form?.get("register") === "true";
  const page = register ? "/register" : "/login";
  if (!email || !password) return redirect(page + "?error=missing_credentials");
  if (register && registrationMode() === "closed") return redirect("/register");
  if (register && (!z.email().max(254).safeParse(email).success || password.length < 12 || Buffer.byteLength(password) > 72))
    return redirect("/register?error=invalid_registration");

  try {
    if (!await reserveAttempt(email,register)) return redirect(page + "?error=locked");
    let user;
    if (register) {
      user = await registerAccount(email,password,String(form?.get("invitation") ?? ""));
      if (!user) return redirect(registrationMode() === "invite" ? "/register?error=invitation" : "/login?error=exists");
    } else {
      const [account] = await pool()`SELECT id, email, password_hash FROM users WHERE email = ${email}`;
      const valid = await verifyPassword(password,account?.password_hash ?? "$2b$12$" + ".".repeat(53));
      if (!account || !valid) return redirect("/login?error=invalid");
      user = account;
    }
    await resetAttempts(email,register);
    const token = await createSession(user.id,user.email);
    const res = redirect("/");
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly:true, sameSite:"lax", path:"/", maxAge:SESSION_TTL_SECONDS,
      secure:process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    });
    return res;
  } catch {
    return new NextResponse("Account service unavailable. Check database access and migrations.",{status:503});
  }
}
