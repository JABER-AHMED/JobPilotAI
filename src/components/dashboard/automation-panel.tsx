"use client";

import { useTransition } from "react";
import { agentControlAction, setModeAction } from "@/app/actions";
import { Button, Card, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/icons";
import { MODE_META, type AutomationMode } from "@/lib/automation";
import type { AgentStatus } from "@/lib/status";

const MODES: { id: AutomationMode; label: string; icon: IconName }[] = [
  { id: "manual", label: "Manual", icon: "pause" },
  { id: "approval", label: "Approval", icon: "check" },
  { id: "autonomous", label: "Autonomous", icon: "sparkles" },
];

export type AutomationPanelProps = {
  hosted: boolean;
  mode: AutomationMode;
  agent: AgentStatus;
  allPaused: boolean;
};

export function AutomationPanel({ mode, agent, allPaused, hosted }: AutomationPanelProps) {
  const [pending, start] = useTransition();
  const meta = MODE_META[mode];
  const submitting = mode === "autonomous" && !allPaused && agent !== "paused";
  const run = (c: Parameters<typeof agentControlAction>[0]) => start(() => agentControlAction(c));

  return (
    <Card title="Agent controls" description="Decide how much the agent may do on its own." className="flex h-full flex-col">
      {hosted ? <p className="text-sm">Manual mode · Choose a job to prepare, then apply on the employer’s website.</p> :
      <div role="radiogroup" aria-label="Automation mode" className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
        {MODES.map((m) => {
          const active = m.id === mode;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={pending}
              onClick={() => !active && start(() => setModeAction(m.id))}
              className={cx(
                "flex flex-col items-center gap-1 rounded-lg px-2 py-2.5 text-xs font-medium transition disabled:opacity-60",
                active ? "bg-surface text-primary shadow-sm ring-1 ring-border" : "text-muted hover:text-foreground",
              )}
            >
              <Icon name={m.icon} className="size-4" />
              {m.label}
            </button>
          );
        })}
      </div>}
      <p className="mt-3 min-h-10 text-xs leading-relaxed text-muted">{meta.description}</p>

      <div
        className={cx(
          "mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium",
          submitting ? "bg-success/12 text-success" : "bg-warning/14 text-warning",
        )}
      >
        <span className="size-2 rounded-full bg-current" />
        {allPaused ? "All applications paused" : submitting ? "Submissions enabled" : "New submissions are blocked"}
      </div>

      <div className="mt-auto space-y-2 pt-5">
        {allPaused ? (
          <Button variant="primary" className="w-full" disabled={pending} onClick={() => run("resume_all")}>
            <Icon name="play" className="size-4 fill-current" /> RESUME ALL APPLICATIONS
          </Button>
        ) : (
          <Button variant="danger" className="w-full" disabled={pending} onClick={() => run("pause_all")}>
            <Icon name="stop" className="size-4 fill-current" /> PAUSE ALL APPLICATIONS
          </Button>
        )}
        <div className="grid grid-cols-3 gap-2">
          <Button disabled={pending || agent === "paused"} onClick={() => run("pause")}>
            Pause
          </Button>
          <Button disabled={pending || agent !== "paused"} onClick={() => run("resume")}>
            Resume
          </Button>
          <Button disabled={pending} onClick={() => run("cancel")}>
            Cancel run
          </Button>
        </div>
      </div>
    </Card>
  );
}
