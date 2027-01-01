"use client";

import { useState, useTransition } from "react";
import { runAgentAction } from "@/app/actions";
import { Icon } from "@/components/ui/icons";

/** The page's main call to action. Lives on the gradient hero, so it is a white button. */
export function RunAgentButton({ hosted }: { hosted: boolean }) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState("");

  return (
    <div className="flex flex-col items-start gap-2 lg:items-end">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await runAgentAction();
            setMessage(r.message);
          })
        }
        className="inline-flex items-center gap-2.5 rounded-2xl bg-white px-6 py-3.5 text-sm font-semibold text-indigo-700 shadow-lg shadow-indigo-950/20 transition hover:bg-indigo-50 active:scale-[0.98] disabled:cursor-wait disabled:opacity-80"
      >
        {pending ? (
          <svg className="size-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
            <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
        ) : (
          <Icon name="play" className="size-4 fill-current" />
        )}
        {pending ? "Agent running…" : hosted ? "Discover jobs" : "Run agent now"}
      </button>
      <p role="status" className="max-w-xs text-xs text-white/80 lg:text-right">
        {message || (hosted ? "Find matches and review them in Jobs." : "Discover → prepare → submit or ask → verify → report")}
      </p>
    </div>
  );
}
