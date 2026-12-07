"use client";

import { useDeferredValue, useEffect, useRef, useState } from "react";

const A4_W = 794; // px at 96dpi
const A4_H = 1123;

/** Scaled, sandboxed A4 preview of the exact HTML that becomes the PDF. */
export function CvPreview({ html }: { html: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  const [height, setHeight] = useState(A4_H);
  const deferred = useDeferredValue(html);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(1, e.contentRect.width / A4_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Page margins are 14mm top and bottom, so each printed page holds about 1017px of content.
  const pages = Math.max(1, Math.ceil((height - 106) / 1017));

  return (
    <div>
      <div ref={wrap} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-border" style={{ height: height * scale }}>
        <iframe
          title="CV preview"
          srcDoc={deferred}
          sandbox="allow-same-origin"
          scrolling="no"
          style={{ width: A4_W, height, transform: `scale(${scale})`, transformOrigin: "top left", border: 0, display: "block" }}
          onLoad={(e) => {
            const d = e.currentTarget.contentDocument;
            if (d) setHeight(Math.max(A4_H, d.documentElement.scrollHeight));
          }}
        />
      </div>
      <p className="mt-2 text-center text-xs text-muted">
        About {pages} page{pages > 1 ? "s" : ""} (A4){pages > 2 ? " · consider trimming to 2 pages" : ""}
      </p>
    </div>
  );
}
