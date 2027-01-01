export type AutomationMode = "manual" | "approval" | "autonomous";
export type AgentState = "running" | "paused" | "idle";

export const MODE_META: Record<
  AutomationMode,
  { label: string; icon: string; description: string; tone: "success" | "warning" | "neutral" }
> = {
  manual: {
    label: "Manual Mode",
    icon: "⚪",
    description: "Prepares applications but never submits.",
    tone: "neutral",
  },
  approval: {
    label: "Approval Mode",
    icon: "🟡",
    description: "Prepares applications and asks for approval before submitting.",
    tone: "warning",
  },
  autonomous: {
    label: "Autonomous Mode",
    icon: "🟢",
    description: "Submits qualifying applications automatically.",
    tone: "success",
  },
};

export const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: "▦" },
  { href: "/jobs", label: "Jobs", icon: "⌕" },
  { href: "/applications", label: "Applications", icon: "✉" },
  { href: "/market", label: "Market", icon: "◎" },
  { href: "/insights", label: "Insights", icon: "↗" },
  { href: "/network", label: "Network", icon: "◎" },
  { href: "/cv-builder", label: "CV Builder", icon: "▤" },
  { href: "/review-queue", label: "Manual Review", icon: "⚠" },
  { href: "/audit-log", label: "Audit Log", icon: "≡" },
  { href: "/settings", label: "Settings", icon: "⚙" },
] as const;
