import { canAccessOwned, rejectPreviewWrite, requireStaff, viewerName } from "@/lib/auth";
import { addHistory, getDocument, saveDocument } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";
import { createJob, parsePrintOptions } from "@/lib/jobs";
import { sanitizeDocumentName } from "@/lib/naming";
import { readJson, readPdfFromRequest } from "@/lib/pdf-body";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const limited = await enforceRateLimit(request, identity.sub, RATE_LIMITS.print);
  if (limited) return limited;
  const contentType = request.headers.get("content-type") || "";
  let documentName = "";
  let documentId: string | null = null;
  let optionsBody: Record<string, unknown> = {};
  let pdf: Uint8Array | null = null;

  if (contentType.includes("application/json")) {
    const body = await readJson(request);
    documentName = String(body.documentName ?? "");
    documentId = typeof body.documentId === "string" ? body.documentId : null;
    optionsBody = body;
  } else if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    documentName = String(form.get("documentName") ?? "");
    documentId = form.get("documentId") ? String(form.get("documentId")) : null;
    optionsBody = {
      color: form.get("color"),
      sides: form.get("sides"),
      paper: form.get("paper"),
      copies: form.get("copies"),
    };
    const file = form.get("file");
    if (file instanceof File) {
      const rebuilt = new Request(request.url, {
        method: "POST",
        headers: { "content-type": "application/pdf" },
        body: await file.arrayBuffer(),
      });
      const parsedPdf = await readPdfFromRequest(rebuilt);
      if (parsedPdf instanceof Response) return parsedPdf;
      pdf = parsedPdf;
    }
  } else {
    return errorJson("Send the print job as a form or JSON.");
  }

  const parsed = sanitizeDocumentName(documentName);
  if (!parsed.ok) return errorJson(parsed.error);
  const options = parsePrintOptions(optionsBody);

  if (!pdf && documentId) {
    const existing = await getDocument(documentId);
    if (!existing || !await canAccessOwned(request, identity, existing.createdBySub)) {
      return errorJson("That document was not found.", 404);
    }
    pdf = existing.pdf;
  }
  if (!pdf) return errorJson("Choose a PDF to print.");

  const saved = await saveDocument({
    documentName: parsed.name,
    normalized: parsed.normalized,
    source: "print",
    pdf,
    createdBySub: identity.sub,
    createdByName: viewerName(identity),
    action: "print",
    detail: `${options.color}, ${options.sides}, ${options.paper}, ${options.copies} cop${options.copies === 1 ? "y" : "ies"}`,
  });

  const job = await createJob({
    jobType: "print",
    documentName: parsed.name,
    documentId: saved.id,
    options,
    createdBySub: identity.sub,
    createdByName: viewerName(identity),
  });
  await addHistory({
    documentId: saved.id,
    documentName: saved.documentName,
    revision: saved.revision,
    filename: saved.filename,
    action: "print-queued",
    detail: "Queued for the office Brother printer",
    actorName: viewerName(identity),
    actorSub: identity.sub,
  });
  return json({ job, document: saved });
}
