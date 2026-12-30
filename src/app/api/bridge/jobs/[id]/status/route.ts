import { bridgeOwnsJob, requireBridge } from "@/lib/auth";
import { addHistory } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";
import { getJob, updateJob } from "@/lib/jobs";
import { readJson } from "@/lib/pdf-body";

export const dynamic = "force-dynamic";

const TRANSITIONS: Record<string, Set<string>> = {
  claimed: new Set(["printing", "scanning", "done", "error"]),
  printing: new Set(["done", "error"]),
  scanning: new Set(["printing", "done", "error"]),
};

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await requireBridge(request);
  if (session instanceof Response) return session;
  const { id } = await context.params;
  const job = await getJob(id);
  if (!job) return errorJson("That job was not found.", 404);
  const body = await readJson(request);
  const status = String(body.status ?? "");
  if (!bridgeOwnsJob(job.claimedByPairingId, session)) {
    return errorJson("That job is not claimed by this office PC.", 403);
  }
  const allowed = TRANSITIONS[job.status];
  if (!allowed?.has(status)) {
    return errorJson("That job cannot move to that status.", 409);
  }
  const updated = await updateJob(id, {
    status,
    errorMessage: typeof body.error === "string" ? body.error.slice(0, 400) : null,
  });
  if (status === "done" || status === "error") {
    await addHistory({
      documentId: job.resultDocumentId ?? job.documentId,
      documentName: job.documentName,
      action: status === "done" ? `${job.jobType}-done` : `${job.jobType}-error`,
      detail: typeof body.error === "string" ? body.error.slice(0, 400) : job.claimedBy,
      actorName: job.claimedBy,
      actorSub: job.createdBySub,
    });
  }
  return json({ job: updated });
}
