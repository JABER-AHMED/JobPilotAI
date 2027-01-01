"use client";

import { Button, Card } from "@/components/ui";

export default function PageError({ retry }: { retry: () => void }) {
  return <Card title="We couldn’t load this page">
    <p role="alert" className="mb-4 text-sm text-muted">Try again in a moment. You can also use the navigation to open another page.</p>
    <Button onClick={retry}>Try again</Button>
  </Card>;
}
