import { canAccessOwned, rejectPreviewWrite, requireStaff, viewerName } from "@/lib/auth";
import { addHistory, getDocument } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";
import { mondayConfigured, savePdfToMondayItem } from "@/lib/integrations";
import { readJson } from "@/lib/pdf-body";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  if (!mondayConfigured()) {
    return json({
      ok: false,
      configured: false,
      message:
        "Monday.com is not set up yet. Ask Matt to add MONDAY_API_TOKEN in App Secrets. You can still download the PDF.",
    });
  }
  const body = await readJson(request);
  const documentId = typeof body.documentId === "string" ? body.documentId : "";
  const itemId = typeof body.itemId === "string" ? body.itemId : "";
  if (!documentId) return errorJson("Choose a document to save.");
  if (!/^\d+$/.test(itemId)) return errorJson("Choose a Monday.com item.");
  const document = await getDocument(documentId);
  if (!document || !await canAccessOwned(request, identity, document.createdBySub)) {
    return errorJson("That document was not found.", 404);
  }
  try {
    await savePdfToMondayItem({
      itemId,
      filename: document.filename,
      pdf: document.pdf,
    });
  } catch {
    return json({
      ok: false,
      configured: true,
      message: "Could not save the PDF to that Monday.com item.",
    });
  }
  await addHistory({
    documentId: document.id,
    documentName: document.documentName,
    revision: document.revision,
    filename: document.filename,
    action: "monday",
    detail: `Saved to Monday.com item ${itemId}`,
    actorName: viewerName(identity),
    actorSub: identity.sub,
  });
  return json({ ok: true, configured: true, message: `Saved ${document.filename} to Monday.com.` });
}
