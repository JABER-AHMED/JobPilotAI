import { Suspense } from "react";
import { connection } from "next/server";
import { ReviewList } from "@/components/forms/review-list";
import { EmptyState, PageHeader } from "@/components/ui";
import { listReviewItems } from "@/server/repo";

async function Queue() {
  await connection();
  const items = await listReviewItems("open");
  if (items.length === 0) return <EmptyState title="Nothing to review" description="Flagged applications will appear here." />;
  return <ReviewList items={items} />;
}

export default function ReviewQueuePage() {
  return (
    <>
      <PageHeader title="Manual Review Queue" description="Applications the agent stopped on and needs you to resolve." />
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Queue />
      </Suspense>
    </>
  );
}