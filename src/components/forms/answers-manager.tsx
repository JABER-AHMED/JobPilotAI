"use client";

import { useActionState, useState } from "react";
import { deleteAnswerAction, saveAnswerAction, toggleAnswerApprovalAction } from "@/app/actions";
import { Badge, Button, Card } from "@/components/ui";
import { Field, FormStatus, inputClass } from "@/components/forms/fields";
import { initialFormState } from "@/lib/form-state";
import { ANSWER_KINDS, PROFILE_FIELDS } from "@/lib/schemas";
import type { ReusableAnswer } from "@/server/repo";

function AnswerForm({ answer, onDone }: { answer?: ReusableAnswer; onDone?: () => void }) {
  const [state, action, pending] = useActionState(async (p: typeof initialFormState, fd: FormData) => {
    const res = await saveAnswerAction(p, fd);
    if (res.ok) onDone?.();
    return res;
  }, initialFormState);
  const [kind, setKind] = useState<string>(answer?.kind ?? "static");
  const err = (n: string) => state.errors?.[n];

  return (
    <form action={action} className="space-y-3">
      {answer && <input type="hidden" name="id" value={answer.id} />}
      <Field label="Question" name="question" error={err("question")}>
        <input id="question" name="question" defaultValue={answer?.question} className={inputClass} placeholder="Are you authorized to work in Sweden?" />
      </Field>
      <Field label="Answer type" name="kind">
        <select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={inputClass}>
          {ANSWER_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </Field>
      {kind === "profile_field" ? (
        <Field label="Profile field" name="profileField" error={err("profileField")}>
          <select id="profileField" name="profileField" defaultValue={answer?.profileField} className={inputClass}>
            <option value="">Choose…</option>
            {PROFILE_FIELDS.map((f) => (
              <option key={f.name} value={f.name}>
                {f.label}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <Field
          label={kind === "ai_template" ? "Guidance for the AI" : "Answer"}
          name="answer"
          error={err("answer")}
          help={kind === "ai_template" ? "The AI customizes this using the job description. It must not invent facts." : undefined}
        >
          <textarea id="answer" name="answer" rows={3} defaultValue={answer?.answer} className={inputClass} />
        </Field>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>
          {answer ? "Save changes" : "Add answer"}
        </Button>
        <FormStatus state={state} pending={pending} />
      </div>
    </form>
  );
}

export function AnswersManager({ answers }: { answers: ReusableAnswer[] }) {
  const [editing, setEditing] = useState<number | null>(null);
  const [formKey, setFormKey] = useState(0);
  const kindLabel = (k: string) => ANSWER_KINDS.find((x) => x.value === k)?.label ?? k;

  return (
    <div className="space-y-4">
      <Card title="Add reusable answer">
        <AnswerForm key={formKey} onDone={() => setFormKey((k) => k + 1)} />
      </Card>

      {answers.length === 0 ? (
        <p className="text-sm text-muted">No reusable answers yet.</p>
      ) : (
        answers.map((a) => (
          <Card key={a.id}>
            {editing === a.id ? (
              <AnswerForm answer={a} onDone={() => setEditing(null)} />
            ) : (
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-medium">{a.question}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-muted">
                    {a.kind === "profile_field"
                      ? `→ ${PROFILE_FIELDS.find((f) => f.name === a.profileField)?.label ?? a.profileField}`
                      : a.answer}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Badge>{kindLabel(a.kind)}</Badge>
                    <Badge tone={a.approved ? "success" : "warning"}>{a.approved ? "Approved" : "Not approved"}</Badge>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button onClick={() => toggleAnswerApprovalAction(a.id, !a.approved)}>{a.approved ? "Revoke" : "Approve"}</Button>
                  <Button onClick={() => setEditing(a.id)}>Edit</Button>
                  <Button
                    variant="danger"
                    onClick={() => {
                      if (confirm("Delete this answer?")) deleteAnswerAction(a.id);
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            )}
          </Card>
        ))
      )}
    </div>
  );
}
