"use client";

import { useTransition } from "react";
import { resolveReviewAction } from "@/app/actions";
import { Button, Card } from "@/components/ui";
import type { ReviewItem } from "@/server/repo";

export function ReviewList({ items }: { items: ReviewItem[] }) {
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      {items.map((i) => (
        <Card key={i.id}>
          <div className="flex flex-wrap items-start justify-between gap-4 border-l-4 border-warning pl-4">
            <div className="min-w-0">
              <p className="font-semibold">{i.title}</p>
              <p className="mt-1 text-sm">{i.reason}</p>
              {i.detail && <p className="mt-1 text-sm text-muted">{i.detail}</p>}
              <p className="mt-2 text-xs text-muted">{new Date(i.createdAt).toLocaleString("en-GB", { hour12: false })}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="primary" disabled={pending} onClick={() => start(() => resolveReviewAction(i.id, "resolved"))}>
                Resolved — continue
              </Button>
              <Button disabled={pending} onClick={() => start(() => resolveReviewAction(i.id, "dismissed"))}>
                Dismiss
              </Button>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
