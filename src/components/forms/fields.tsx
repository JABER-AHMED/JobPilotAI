import type { ReactNode } from "react";
import type { FormState } from "@/lib/form-state";

export const inputClass =
  "w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-sm shadow-xs outline-none transition placeholder:text-muted/70 focus:border-primary focus:ring-4 focus:ring-primary/15";

export function Field({
  label,
  name,
  help,
  error,
  children,
}: {
  label: string;
  name: string;
  help?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children}
      {help && !error && <p className="mt-1 text-xs text-muted">{help}</p>}
      {error && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function FormStatus({ state, pending }: { state: FormState; pending: boolean }) {
  if (pending) return <span className="text-sm text-muted">Saving…</span>;
  if (!state.message) return null;
  return (
    <span role="status" className={`text-sm ${state.ok ? "text-success" : "text-danger"}`}>
      {state.message}
    </span>
  );
}
