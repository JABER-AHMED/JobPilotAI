"use client";

import { useActionState } from "react";
import { addManualJobAction } from "@/app/actions";
import { Button } from "@/components/ui";
import { Field, FormStatus, inputClass } from "@/components/forms/fields";
import { initialFormState } from "@/lib/form-state";

export function AddJobForm() {
  const [state, action, pending] = useActionState(addManualJobAction, initialFormState);
  const err = (n: string) => state.errors?.[n];

  return (
    <details className="rounded-xl border border-border bg-surface p-5">
      <summary className="cursor-pointer text-sm font-semibold text-muted">Add a job manually</summary>
      <form action={action} className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <Field label="Job URL" name="url" error={err("url")}>
            <input id="url" name="url" type="url" className={inputClass} placeholder="https://…" />
          </Field>
        </div>
        <Field label="Company" name="company" error={err("company")}>
          <input id="company" name="company" className={inputClass} />
        </Field>
        <Field label="Title" name="title" error={err("title")}>
          <input id="title" name="title" className={inputClass} />
        </Field>
        <Field label="Location" name="location" error={err("location")}>
          <input id="location" name="location" className={inputClass} placeholder="Stockholm / Remote (EU)" />
        </Field>
        <Field label="Employment type" name="employmentType" error={err("employmentType")}>
          <input id="employmentType" name="employmentType" className={inputClass} placeholder="Full-time" />
        </Field>
        <div className="md:col-span-2">
          <Field label="Full job description" name="description" error={err("description")}>
            <textarea id="description" name="description" rows={8} className={inputClass} />
          </Field>
        </div>
        <div className="flex items-center gap-3 md:col-span-2">
          <Button type="submit" variant="primary" disabled={pending}>
            Add and evaluate
          </Button>
          <FormStatus state={state} pending={pending} />
        </div>
      </form>
    </details>
  );
}
