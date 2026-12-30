import {
  LEGACY_DOC_MESSAGE,
  UNSUPPORTED_FILE_MESSAGE,
  classifyIncomingFile,
} from "./file-kinds";

export async function preparePdfFile(file: File): Promise<Uint8Array> {
  const kind = classifyIncomingFile(file);
  if (kind === "doc") throw new Error(LEGACY_DOC_MESSAGE);
  if (kind === "unsupported") throw new Error(UNSUPPORTED_FILE_MESSAGE);
  if (kind === "pdf") return new Uint8Array(await file.arrayBuffer());

  const form = new FormData();
  form.set("file", file);
  const response = await fetch("/api/convert", { method: "POST", body: form });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Could not convert that file.");
  }
  return new Uint8Array(await response.arrayBuffer());
}

export function pdfFileFromBytes(bytes: Uint8Array, originalName: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const name = originalName.replace(/\.[^.]+$/, "") + ".pdf";
  return new File([copy], name, { type: "application/pdf" });
}
