"use client";

import { useState, useTransition } from "react";
import { approveApplicationAction } from "@/app/actions";
import { Button } from "@/components/ui";

export function ApproveButton({ id }: { id: number }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  return (
    <div className="flex items-center gap-2">
      <Button variant="primary" disabled={pending} onClick={() => start(async () => setMsg((await approveApplicationAction(id)).message))}>
        {pending ? "Submitting…" : "Approve & submit"}
      </Button>
      {msg && <span className="text-xs text-muted">{msg}</span>}
    </div>
  );
}
