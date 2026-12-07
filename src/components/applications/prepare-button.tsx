"use client";

import { useState, useTransition } from "react";
import { prepareApplicationsAction } from "@/app/actions";
import { Button } from "@/components/ui";

export function PrepareButton() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  return (
    <div className="flex items-center gap-3">
      <Button
        variant="primary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await prepareApplicationsAction();
            setMsg(`Prepared ${r.prepared}, manual review ${r.review}, already prepared ${r.existing}.`);
          })
        }
      >
        {pending ? "Preparing…" : "Prepare qualified jobs"}
      </Button>
      {msg && <span role="status" className="text-sm text-muted">{msg}</span>}
    </div>
  );
}
