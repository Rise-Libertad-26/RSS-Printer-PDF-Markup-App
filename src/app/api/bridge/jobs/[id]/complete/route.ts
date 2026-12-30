import { bridgeOwnsJob, requireBridge } from "@/lib/auth";
import { getDocument, saveDocument } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";
import { getJob, updateJob } from "@/lib/jobs";
import { sanitizeDocumentName } from "@/lib/naming";
import { readPdfFromRequest } from "@/lib/pdf-body";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await requireBridge(request);
  if (session instanceof Response) return session;
  const { id } = await context.params;
  const job = await getJob(id);
  if (!job) return errorJson("That job was not found.", 404);
  if (job.status !== "claimed" && job.status !== "scanning") {
    return errorJson("That scan job is no longer waiting for a file.", 409);
  }
  if (job.jobType !== "scan" && job.jobType !== "copy") {
    return errorJson("Only scan and copy jobs upload a PDF.");
  }
  if (!bridgeOwnsJob(job.claimedByPairingId, session)) {
    return errorJson("That job is not claimed by this office PC.", 403);
  }
  const pdf = await readPdfFromRequest(request);
  if (pdf instanceof Response) return pdf;
  const parsed = sanitizeDocumentName(job.documentName);
  if (!parsed.ok) return errorJson(parsed.error);
  const document = await saveDocument({
    documentName: parsed.name,
    normalized: parsed.normalized,
    source: job.jobType === "copy" ? "copy" : "scan",
    pdf,
    createdBySub: job.createdBySub,
    createdByName: job.claimedBy,
    action: job.jobType,
    detail: "Saved from the office Brother scanner",
  });
  const updated = await updateJob(id, {
    status: job.jobType === "copy" ? "printing" : "done",
    resultDocumentId: document.id,
  });
  const saved = await getDocument(document.id);
  return json({
    job: updated,
    document: saved
      ? {
          id: saved.id,
          documentName: saved.documentName,
          revision: saved.revision,
          filename: saved.filename,
        }
      : document,
  });
}
