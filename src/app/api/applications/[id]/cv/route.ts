import { sql } from "@/server/pg";

// Serve only the attachment actually recorded on this account's application.
export async function GET(_request:Request, { params }: {params:Promise<{id:string}>}) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) return new Response(null,{status:404});
  const [cv] = await sql<{ pdf:Buffer }[]>`
    SELECT f.pdf FROM applications a JOIN cv_files f ON f.user_id=a.user_id
      AND f.file_path=(a.documents_json::jsonb -> 0 ->> 'path')
    WHERE a.user_id=current_user_id() AND a.id=${id}`;
  if (!cv) return new Response(null,{status:404});
  return new Response(new Uint8Array(cv.pdf),{headers:{
    "Content-Type":"application/pdf","Content-Disposition":'attachment; filename="application-cv.pdf"',
    "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",
  }});
}
