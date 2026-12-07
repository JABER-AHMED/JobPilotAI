"use client";

import { useActionState } from "react";
import { saveAutomationAction } from "@/app/actions";
import { Button, Card } from "@/components/ui";
import { Field, FormStatus, inputClass } from "@/components/forms/fields";
import { initialFormState } from "@/lib/form-state";
import type { AutomationSettings } from "@/lib/schemas";

const NUMBERS: { name: keyof AutomationSettings; label: string; help?: string }[] = [
  { name: "maxPerDay", label: "Maximum applications per day" },
  { name: "maxPerWeek", label: "Maximum applications per week" },
  { name: "minMatchScore", label: "Minimum match score (0–100)" },
  { name: "maxPerCompanyPerWeek", label: "Maximum applications per company per week" },
  { name: "maxPerRoleCompany", label: "Maximum applications per role/company combination" },
];

export function AutomationForm({ initial }: { initial: AutomationSettings }) {
  const [state, action, pending] = useActionState(saveAutomationAction, initialFormState);
  const err = (n: string) => state.errors?.[n];

  return (
    <form action={action} className="space-y-4">
      <Card title="Automation mode">
        <Field label="Mode" name="mode" error={err("mode")}>
          <select id="mode" name="mode" defaultValue={initial.mode} className={inputClass}>
            <option value="manual">Manual — prepare only, never submit</option>
            <option value="approval">Approval — ask before submitting</option>
            <option value="autonomous">Autonomous — submit qualifying applications</option>
          </select>
        </Field>
      </Card>

      <Card title="Limits (the agent stops when any limit is reached)">
        <div className="grid gap-4 md:grid-cols-2">
          {NUMBERS.map((n) => (
            <Field key={n.name} label={n.label} name={n.name} error={err(n.name)}>
              <input id={n.name} name={n.name} type="number" min={0} defaultValue={String(initial[n.name])} className={inputClass} />
            </Field>
          ))}
        </div>
      </Card>

      <Card title="Job preferences">
        <div className="grid gap-4">
          <Field label="Target roles" name="targetRoles" help="Comma or newline separated, e.g. Senior Full Stack Engineer, Staff Engineer" error={err("targetRoles")}>
            <textarea id="targetRoles" name="targetRoles" rows={2} defaultValue={initial.targetRoles} className={inputClass} />
          </Field>
          <Field label="Allowed locations" name="allowedLocations" help="e.g. Stockholm, Remote (EU)" error={err("allowedLocations")}>
            <textarea id="allowedLocations" name="allowedLocations" rows={2} defaultValue={initial.allowedLocations} className={inputClass} />
          </Field>
          <Field label="Allowed employment types" name="allowedEmploymentTypes" help="e.g. Full-time, Contract" error={err("allowedEmploymentTypes")}>
            <input id="allowedEmploymentTypes" name="allowedEmploymentTypes" defaultValue={initial.allowedEmploymentTypes} className={inputClass} />
          </Field>
        </div>
      </Card>

      <Card title="Schedule">
        <div className="flex flex-wrap items-end gap-6">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="scheduleEnabled" defaultChecked={initial.scheduleEnabled} /> Enable daily run
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="weekdaysOnly" defaultChecked={initial.weekdaysOnly} /> Weekdays only
          </label>
          <Field label="Start time" name="scheduleTime" error={err("scheduleTime")}>
            <input id="scheduleTime" name="scheduleTime" type="time" defaultValue={initial.scheduleTime} className={inputClass} />
          </Field>
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>
          Save settings
        </Button>
        <FormStatus state={state} pending={pending} />
      </div>
    </form>
  );
}
