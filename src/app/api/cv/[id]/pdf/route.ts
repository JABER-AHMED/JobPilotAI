import { getCvDoc } from "@/server/cv-docs-repo";
import { pdfFileName, renderCvPdf } from "@/server/cv-pdf";

export async function GET(_req: Request, ctx: RouteContext<"/api/cv/[id]/pdf">) {
  const { id } = await ctx.params;
  const doc = Number.isInteger(Number(id)) ? await getCvDoc(Number(id)) : null;
  if (!doc) return new Response("Not found", { status: 404 });
  try {
    const pdf = await renderCvPdf(doc);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${pdfFileName(doc.name)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("PDF generation failed. Is Chromium installed?", { status: 500 });
  }
}