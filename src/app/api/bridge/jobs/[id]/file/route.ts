import { bridgeOwnsJob, requireBridge } from "@/lib/auth";
import { getDocument } from "@/lib/documents";
import { errorJson, pdfResponse } from "@/lib/http";
import { getJob } from "@/lib/jobs";

export const dynamic = "force-dynamic";

const ACTIVE_PRINT = new Set(["claimed", "printing"]);

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await requireBridge(request);
  if (session instanceof Response) return session;
  const { id } = await context.params;
  const job = await getJob(id);
  if (!job?.documentId) return errorJson("That print file was not found.", 404);
  if (job.jobType !== "print" && job.jobType !== "copy") {
    return errorJson("That print file was not found.", 404);
  }
  if (!ACTIVE_PRINT.has(job.status)) {
    return errorJson("That print file is no longer available.", 404);
  }
  if (!bridgeOwnsJob(job.claimedByPairingId, session)) {
    return errorJson("That print file was not found.", 404);
  }
  const document = await getDocument(job.documentId);
  if (!document) return errorJson("That print file was not found.", 404);
  return pdfResponse(document.pdf, document.filename, true);
}
