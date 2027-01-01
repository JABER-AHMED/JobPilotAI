"use client";

import { useTransition } from "react";
import { deleteCvDocAction, duplicateCvDocAction } from "@/app/actions";

export function DocActions({ id, name }: { id: number; name: string }) {
  const [pending, start] = useTransition();
  const cls = "rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted transition hover:bg-surface-2 hover:text-foreground disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-1">
      <a href={`/api/cv/${id}/pdf`} className={cls}>
        PDF
      </a>
      <button type="button" className={cls} disabled={pending} onClick={() => start(() => duplicateCvDocAction(id))}>
        Duplicate
      </button>
      <button
        type="button"
        className={`${cls} hover:bg-danger/10! hover:text-danger!`}
        disabled={pending}
        onClick={() => {
          if (confirm(`Delete “${name}”? This cannot be undone.`)) start(() => deleteCvDocAction(id));
        }}
      >
        Delete
      </button>
    </div>
  );
}
