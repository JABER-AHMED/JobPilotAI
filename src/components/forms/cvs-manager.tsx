"use client";

import { useActionState } from "react";
import { deleteCvAction, saveCvAction } from "@/app/actions";
import { Badge, Button, Card } from "@/components/ui";
import { Field, FormStatus, inputClass } from "@/components/forms/fields";
import { initialFormState } from "@/lib/form-state";
import type { Cv } from "@/lib/prep/cv";

export function CvsManager({ cvs, maxMB }: { cvs: Cv[]; maxMB: number }) {
  const [state, action, pending] = useActionState(saveCvAction, initialFormState);
  const err = (n: string) => state.errors?.[n];
  return (
    <div className="space-y-4">
      <Card title="Add or update a CV version">
        <form action={action} className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Name" name="name" error={err("name")}>
            <input id="name" name="name" className={inputClass} placeholder="Full Stack" />
          </Field>
          <Field label="Version" name="version" error={err("version")}>
            <input id="version" name="version" type="number" min={1} defaultValue={1} className={inputClass} />
          </Field>
          <div className="md:col-span-2">
            <Field label="CV file" name="file" help={`PDF up to ${maxMB} MB`}>
              <input id="file" name="file" required type="file" accept=".pdf,application/pdf" className={inputClass}
                onChange={({currentTarget: input}) => input.setCustomValidity((input.files?.[0]?.size ?? 0) > maxMB * 1024 * 1024 ? `Choose a PDF up to ${maxMB} MB.` : "")} />
            </Field>
          </div>
          <div className="md:col-span-2">
            <Field label="CV text" name="text" error={err("text")} help="Plain text of the CV, used to choose the best CV for each job.">
              <textarea id="text" name="text" rows={6} className={inputClass} />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isDefault" /> Default CV
          </label>
          <div className="flex items-center gap-3 md:col-span-2">
            <Button type="submit" variant="primary" disabled={pending}>
              Save CV
            </Button>
            <FormStatus state={state} pending={pending} />
          </div>
        </form>
      </Card>
      {cvs.map((c) => (
        <Card key={c.id}>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="font-medium">
                {c.name} v{c.version} {c.isDefault && <Badge tone="success">Default</Badge>}
              </p>
              <p className="truncate font-mono text-xs text-muted">{c.text ? "Ready for skill matching" : "No matching text provided"}</p>
            </div>
            <Button
              variant="danger"
              onClick={() => {
                if (confirm("Delete this CV?")) deleteCvAction(c.id);
              }}
            >
              Delete
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
