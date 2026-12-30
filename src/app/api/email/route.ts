import { canAccessOwned, rejectPreviewWrite, requireStaff, viewerEmail, viewerName } from "@/lib/auth";
import { addHistory, getDocument } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";
import { emailConfigured, sendEmailWithPdf, validEmail } from "@/lib/integrations";
import { readJson } from "@/lib/pdf-body";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const limited = await enforceRateLimit(request, identity.sub, RATE_LIMITS.email);
  if (limited) return limited;
  const body = await readJson(request);
  const documentId = typeof body.documentId === "string" ? body.documentId : "";
  const ownEmail = viewerEmail(identity).trim();
  const requested = typeof body.email === "string" ? body.email.trim() : "";
  if (!documentId) return errorJson("Choose a document to email.");
  if (!ownEmail || !validEmail(ownEmail)) {
    return errorJson("Your signed-in account has no email address to send to.");
  }
  if (requested && requested.toLowerCase() !== ownEmail.toLowerCase()) {
    return errorJson("Email to Myself can only send to your own signed-in email address.", 403);
  }
  if (!emailConfigured()) {
    return json({
      ok: false,
      configured: false,
      message:
        "Email is not set up yet. Ask Matt to add RESEND_API_KEY and EMAIL_FROM in App Secrets. You can still download the PDF.",
    });
  }
  const document = await getDocument(documentId);
  if (!document || !await canAccessOwned(request, identity, document.createdBySub)) {
    return errorJson("That document was not found.", 404);
  }
  const result = await sendEmailWithPdf({
    to: ownEmail,
    filename: document.filename,
    pdf: document.pdf,
    documentName: document.documentName,
  });
  if (!result.ok) return json({ ok: false, configured: true, message: result.message });
  await addHistory({
    documentId: document.id,
    documentName: document.documentName,
    revision: document.revision,
    filename: document.filename,
    action: "email",
    detail: `Emailed to ${ownEmail}`,
    actorName: viewerName(identity),
    actorSub: identity.sub,
  });
  return json({ ok: true, configured: true, message: `Sent ${document.filename} to ${ownEmail}.` });
}
