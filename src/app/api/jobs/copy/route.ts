import { rejectPreviewWrite, requireStaff, viewerName } from "@/lib/auth";
import { addHistory } from "@/lib/documents";
import { errorJson, json } from "@/lib/http";
import { createJob, parsePrintOptions, parseScanOptions } from "@/lib/jobs";
import { sanitizeDocumentName } from "@/lib/naming";
import { readJson } from "@/lib/pdf-body";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const limited = await enforceRateLimit(request, identity.sub, RATE_LIMITS.scan);
  if (limited) return limited;
  const body = await readJson(request);
  const parsed = sanitizeDocumentName(body.documentName);
  if (!parsed.ok) return errorJson(parsed.error);
  const options = { ...parseScanOptions(body), ...parsePrintOptions(body) };
  const job = await createJob({
    jobType: "copy",
    documentName: parsed.name,
    options,
    createdBySub: identity.sub,
    createdByName: viewerName(identity),
  });
  await addHistory({
    documentName: parsed.name,
    action: "copy-queued",
    detail: `Copy at 300 DPI, ${options.color}, ${options.sides}, ${options.paper}, ${options.copies}`,
    actorName: viewerName(identity),
    actorSub: identity.sub,
  });
  return json({ job });
}
