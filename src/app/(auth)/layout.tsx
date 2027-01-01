import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "JobPilot AI",
  description: "Autonomous, auditable job applications",
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}