import { Suspense } from "react";
import { connection } from "next/server";
import { AnswersManager } from "@/components/forms/answers-manager";
import { PageHeader } from "@/components/ui";
import { listAnswers } from "@/server/repo";

async function Manager() {
  await connection();
  const answers = await listAnswers();
  return <AnswersManager answers={answers} />;
}

export default function AnswersPage() {
  return (
    <>
      <PageHeader title="Answer Library" description="Approve an answer once; the agent reuses it. Only approved answers are used." />
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Manager />
      </Suspense>
    </>
  );
}