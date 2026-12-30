import { errorJson } from "./http";
import { isPdf, MAX_PDF_BYTES } from "./naming";

export async function readPdfFromRequest(request: Request): Promise<Uint8Array | Response> {
  const contentType = request.headers.get("content-type") || "";
  let bytes: Uint8Array;
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return errorJson("Please choose a PDF file.");
    }
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    bytes = new Uint8Array(await request.arrayBuffer());
  }
  if (bytes.byteLength === 0) return errorJson("The PDF file is empty.");
  if (bytes.byteLength > MAX_PDF_BYTES) return errorJson("That PDF is too large. Keep it under 25 MB.");
  if (!isPdf(bytes)) return errorJson("That file is not a PDF.");
  return bytes;
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = (await request.json()) as unknown;
    if (body && typeof body === "object") return body as Record<string, unknown>;
    return {};
  } catch {
    return {};
  }
}
