import { connection } from "next/server";
import { registrationMode } from "@/server/access";
import { Suspense } from "react";
import { Icon } from "@/components/ui/icons";

async function Notice({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!error) return null;
  const messages: Record<string, string> = {
    missing_credentials: "Email and password are required.",
    invitation: "Check the invited email and code. The invitation may have expired or already been used.",
    invalid_registration: "Use a valid email address and a password of at least 12 characters and at most 72 bytes.",
    invalid: "Incorrect email or password.",
    locked: "Too many attempts. Try again in 15 minutes.",
    exists: "An account with this email already exists.",
  };
  return (
    <p role="alert" className="mb-5 rounded-xl bg-danger/10 px-4 py-2.5 text-sm text-danger">
      {messages[error] || "An error occurred."}
    </p>
  );
}

async function Registration({ searchParams }: PageProps<"/register">) {
  await connection();
  const mode = registrationMode();
  return (
    <div className="mx-auto mt-16 max-w-md sm:mt-28">
      <div className="mb-8 text-center">
        <span className="bg-brand mx-auto grid size-14 place-items-center rounded-2xl text-white shadow-lg">
          <Icon name="plane" className="size-7" />
        </span>
        <h1 className="mt-5 text-2xl font-bold tracking-tight">
          JobPilot <span className="text-gradient">AI</span>
        </h1>
        <p className="mt-1.5 text-sm text-muted">{mode === "closed" ? "Registration is closed." : mode === "invite" ? "Create your account with an invitation." : "Create your account."}</p>
      </div>
      <div className="card-shadow rounded-3xl border border-border bg-surface p-6 sm:p-8">
        <Suspense fallback={null}>
          <Notice searchParams={searchParams} />
        </Suspense>
        {mode !== "closed" && <form method="post" action="/api/login" className="space-y-5">
          <input type="hidden" name="register" value="true" />
          <div>
            <label className="mb-1.5 block text-sm font-medium" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoFocus
              autoComplete="email"
              className="w-full rounded-xl border border-border bg-background px-4 py-2.5 outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              required
              minLength={12}
              placeholder="At least 12 characters"
              autoComplete="new-password"
              className="w-full rounded-xl border border-border bg-background px-4 py-2.5 outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15"
            />
          </div>
          {mode === "invite" && <div>
            <label htmlFor="invitation" className="mb-1.5 block text-sm font-medium">Invitation code</label>
            <input id="invitation" name="invitation" type="password" autoComplete="one-time-code" required maxLength={100}
              className="w-full rounded-xl border border-border bg-background px-4 py-2.5 outline-none focus:border-primary focus:ring-4 focus:ring-primary/15" />
            <p className="mt-1 text-xs text-muted">Use the email your host invited. Codes expire in 48 hours.</p>
          </div>}
          <button type="submit" className="bg-brand w-full rounded-xl px-4 py-2.5 font-semibold text-white shadow-sm transition hover:brightness-110">
            Create account
          </button>
        </form>}
        <p className="mt-6 text-center text-sm text-muted">
          Already have an account?{" "}
          <a href="/login" className="text-primary hover:underline font-medium">
            Sign in
          </a>
        </p>
      </div>
    </div>
  );
}

export default function RegisterPage(props: PageProps<"/register">) {
  return <Suspense fallback={<p>Loading registration…</p>}><Registration {...props} /></Suspense>;
}
