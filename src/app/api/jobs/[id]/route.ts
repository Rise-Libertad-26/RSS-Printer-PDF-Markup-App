import { canAccessOwned, requireStaff } from "@/lib/auth";
import { getDocument } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";
import { failStaleQueuedJobs, getJob } from "@/lib/jobs";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const { id } = await context.params;
  await failStaleQueuedJobs();
  const job = await getJob(id);
  if (!job || !await canAccessOwned(request, identity, job.createdBySub)) {
    return errorJson("That job was not found.", 404);
  }
  const documentId = job.resultDocumentId ?? job.documentId;
  const result = documentId ? await getDocument(documentId) : null;
  if (result && !await canAccessOwned(request, identity, result.createdBySub)) {
    return errorJson("That job was not found.", 404);
  }
  return json({
    job,
    document: result
      ? {
          id: result.id,
          documentName: result.documentName,
          revision: result.revision,
          filename: result.filename,
          source: result.source,
          pageCount: result.pageCount,
          createdByName: result.createdByName,
          createdAt: result.createdAt,
        }
      : null,
  });
}
