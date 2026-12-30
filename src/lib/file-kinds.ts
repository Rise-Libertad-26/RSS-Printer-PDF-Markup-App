export const OPEN_FILE_ACCEPT =
  ".pdf,.docx,.doc,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png";

export const LEGACY_DOC_MESSAGE =
  "Old Word .doc files are not supported. Save the file as .docx and try again.";

export const UNSUPPORTED_FILE_MESSAGE = "Please choose a PDF, Word .docx, JPG, or PNG.";

export type IncomingKind = "pdf" | "docx" | "doc" | "image" | "unsupported";

export function classifyIncomingFile(file: { name: string; type?: string }): IncomingKind {
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  if (name.endsWith(".pdf") || type === "application/pdf") return "pdf";
  if (name.endsWith(".docx") || type.includes("wordprocessingml")) return "docx";
  if (name.endsWith(".doc") || type === "application/msword") return "doc";
  if (
    name.endsWith(".png") ||
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg") ||
    type === "image/png" ||
    type === "image/jpeg"
  ) {
    return "image";
  }
  return "unsupported";
}
