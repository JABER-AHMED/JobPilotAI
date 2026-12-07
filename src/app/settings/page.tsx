import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/icons";

const SECTIONS: { href: string; title: string; text: string; icon: IconName }[] = [
  { href: "/settings/application-profile", title: "Application Profile", text: "Pre-approved answers the agent may reuse.", icon: "briefcase" },
  { href: "/settings/automation", title: "Automation & Limits", text: "Mode, daily/weekly limits, minimum match score, schedule.", icon: "settings" },
  { href: "/settings/answers", title: "Answer Library", text: "Reusable answers and templates.", icon: "list" },
  { href: "/settings/cvs", title: "CVs", text: "CV versions the agent can choose from.", icon: "inbox" },
];

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Control what the agent knows and what it may do." />
      <div className="grid gap-5 md:grid-cols-2">
        {SECTIONS.map((s) => (
          <Link key={s.href} href={s.href} className="group">
            <Card className="flex h-full items-start gap-4 transition group-hover:-translate-y-0.5 group-hover:border-primary/50">
              <span className="bg-brand grid size-11 shrink-0 place-items-center rounded-xl text-white">
                <Icon name={s.icon} className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{s.title}</p>
                <p className="mt-1 text-sm text-muted">{s.text}</p>
              </div>
              <span aria-hidden className="text-muted transition group-hover:translate-x-1 group-hover:text-primary">→</span>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
