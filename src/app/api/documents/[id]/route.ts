import { canAccessOwned, requireStaff } from "@/lib/auth";
import { getDocument } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const { id } = await context.params;
  const document = await getDocument(id);
  if (!document || !await canAccessOwned(request, identity, document.createdBySub)) {
    return errorJson("That document was not found.", 404);
  }
  return json({
    document: {
      id: document.id,
      documentName: document.documentName,
      revision: document.revision,
      filename: document.filename,
      source: document.source,
      pageCount: document.pageCount,
      createdByName: document.createdByName,
      createdAt: document.createdAt,
    },
  });
}
