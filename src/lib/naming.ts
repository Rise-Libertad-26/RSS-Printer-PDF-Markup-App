const GENERIC_NAMES = new Set([
  "scan",
  "scan1",
  "scan 1",
  "scan01",
  "document",
  "document1",
  "untitled",
  "new document",
  "new scan",
  "pdf",
  "file",
  "test",
  "copy",
  "print",
  "markup",
  "photo",
  "image",
  "capture",
  "page",
  "pages",
  "unnamed",
]);

export type NameResult =
  | { ok: true; name: string; normalized: string }
  | { ok: false; error: string };

export function sanitizeDocumentName(raw: unknown): NameResult {
  if (typeof raw !== "string") {
    return { ok: false, error: "Please type a document name." };
  }
  const name = raw
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[\\/:*?"<>|]/g, "")
    .slice(0, 80);
  if (!name) {
    return { ok: false, error: "Please type a document name." };
  }
  if (name.length < 3) {
    return {
      ok: false,
      error: "Document name is too short. Use a clear name, like Switchboard Photo.",
    };
  }
  const normalized = name.toLowerCase();
  const compact = normalized.replace(/[\s_-]+/g, "");
  if (
    GENERIC_NAMES.has(normalized) ||
    GENERIC_NAMES.has(compact) ||
    /^scan\s*\d+$/i.test(name) ||
    /^document\s*\d+$/i.test(name) ||
    /^untitled\s*\d*$/i.test(name)
  ) {
    return {
      ok: false,
      error: "Please use a real document name, not a generic name like Scan 1.",
    };
  }
  return { ok: true, name, normalized };
}

export function perthDate(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Australia/Perth",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const year = parts.find((part) => part.type === "year")?.value ?? "1970";
  return `${day}-${month}-${year}`;
}

export function buildFilename(name: string, revision: number, date = new Date()): string {
  return `${name} - ${perthDate(date)} - Rev${revision}.pdf`;
}

export function suggestedDocumentName(filename: string): string | null {
  const stem = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[_]+/g, " ")
    .trim();
  const parsed = sanitizeDocumentName(stem);
  return parsed.ok ? parsed.name : null;
}

export function isPdf(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
