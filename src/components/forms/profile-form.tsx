"use client";

import { useActionState } from "react";
import { saveProfileAction } from "@/app/actions";
import { Button, Card } from "@/components/ui";
import { Field, FormStatus, inputClass } from "@/components/forms/fields";
import { initialFormState } from "@/lib/form-state";
import { PROFILE_FIELDS, type ApplicationProfile } from "@/lib/schemas";

export function ProfileForm({ initial }: { initial: ApplicationProfile }) {
  const [state, action, pending] = useActionState(saveProfileAction, initialFormState);
  const groups = [...new Set(PROFILE_FIELDS.map((f) => f.group))];

  return (
    <form action={action} className="space-y-4">
      {groups.map((group) => (
        <Card key={group} title={group}>
          <div className="grid gap-4 md:grid-cols-2">
            {PROFILE_FIELDS.filter((f) => f.group === group).map((f) => {
              const common = {
                id: f.name,
                name: f.name,
                defaultValue: initial[f.name],
                className: inputClass,
                "aria-invalid": state.errors?.[f.name] ? true : undefined,
              };
              return (
                <div key={f.name} className={f.type === "textarea" ? "md:col-span-2" : undefined}>
                  <Field label={f.label} name={f.name} help={f.help} error={state.errors?.[f.name]}>
                    {f.type === "textarea" ? (
                      <textarea {...common} rows={3} />
                    ) : f.type === "select" ? (
                      <select {...common}>
                        {f.options?.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input {...common} type={f.type === "number" ? "text" : (f.type ?? "text")} inputMode={f.type === "number" ? "decimal" : undefined} />
                    )}
                  </Field>
                </div>
              );
            })}
          </div>
        </Card>
      ))}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>
          Save profile
        </Button>
        <FormStatus state={state} pending={pending} />
      </div>
    </form>
  );
}
