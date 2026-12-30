import { requireStaff } from "@/lib/auth";
import { peekNextRevision } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";
import { buildFilename, sanitizeDocumentName } from "@/lib/naming";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const name = new URL(request.url).searchParams.get("name") ?? "";
  const parsed = sanitizeDocumentName(name);
  if (!parsed.ok) return errorJson(parsed.error);
  const revision = await peekNextRevision(parsed.normalized, identity.sub);
  return json({
    documentName: parsed.name,
    revision,
    filename: buildFilename(parsed.name, revision),
  });
}
