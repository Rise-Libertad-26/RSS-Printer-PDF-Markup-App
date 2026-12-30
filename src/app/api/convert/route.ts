import { rejectPreviewWrite, requireStaff } from "@/lib/auth";
import { ConvertError, convertUploadToPdf } from "@/lib/convert-pdf";
import { errorJson, pdfResponse } from "@/lib/http";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const limited = await enforceRateLimit(request, identity.sub, RATE_LIMITS.convert);
  if (limited) return limited;
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return errorJson("Please choose a PDF, Word .docx, JPG, or PNG.");
  try {
    const pdf = await convertUploadToPdf({
      name: file.name,
      type: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    const filename = file.name.replace(/\.[^.]+$/, "") + ".pdf";
    return pdfResponse(pdf, filename || "converted.pdf");
  } catch (error) {
    const message = error instanceof ConvertError ? error.message : "Could not convert that file.";
    return errorJson(message);
  }
}
