import { ownerScope, rejectPreviewWrite, requireStaff, viewerName } from "@/lib/auth";
import { listDocuments, saveDocument } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";
import { sanitizeDocumentName } from "@/lib/naming";
import { readPdfFromRequest } from "@/lib/pdf-body";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return json({ documents: await listDocuments(q, 80, await ownerScope(request, identity)) });
}

export async function POST(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const limited = await enforceRateLimit(request, identity.sub, RATE_LIMITS.upload);
  if (limited) return limited;
  const contentType = request.headers.get("content-type") || "";
  let documentName = "";
  let source = "upload";
  let pdf: Uint8Array | Response;
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    documentName = String(form.get("documentName") ?? "");
    source = String(form.get("source") ?? "upload");
    const file = form.get("file");
    if (!(file instanceof File)) return errorJson("Please choose a PDF file.");
    const rebuilt = new Request(request.url, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: await file.arrayBuffer(),
    });
    pdf = await readPdfFromRequest(rebuilt);
  } else {
    documentName = request.headers.get("x-document-name") ?? "";
    source = request.headers.get("x-document-source") ?? "upload";
    pdf = await readPdfFromRequest(request);
  }
  if (pdf instanceof Response) return pdf;
  const parsed = sanitizeDocumentName(documentName);
  if (!parsed.ok) return errorJson(parsed.error);
  const allowed = new Set(["upload", "markup", "capture", "scan", "print"]);
  const document = await saveDocument({
    documentName: parsed.name,
    normalized: parsed.normalized,
    source: allowed.has(source) ? source : "upload",
    pdf,
    createdBySub: identity.sub,
    createdByName: viewerName(identity),
    action: source === "markup" ? "markup" : source === "capture" ? "capture" : "upload",
  });
  return json({ document });
}
