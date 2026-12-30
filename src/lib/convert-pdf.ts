import mammoth from "mammoth";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import sharp from "sharp";
import { LEGACY_DOC_MESSAGE, UNSUPPORTED_FILE_MESSAGE, classifyIncomingFile } from "./file-kinds";
import { isPdf, MAX_PDF_BYTES } from "./naming";

const A4_PORTRAIT = { width: 595.28, height: 841.89 };
const A4_LANDSCAPE = { width: 841.89, height: 595.28 };

export class ConvertError extends Error {}

export async function convertUploadToPdf(file: {
  name: string;
  type?: string;
  bytes: Uint8Array;
}): Promise<Uint8Array> {
  if (file.bytes.byteLength === 0) throw new ConvertError("That file is empty.");
  if (file.bytes.byteLength > MAX_PDF_BYTES) {
    throw new ConvertError("That file is too large. Keep it under 25 MB.");
  }

  const kind = detectKind(file);
  if (kind === "doc") throw new ConvertError(LEGACY_DOC_MESSAGE);
  if (kind === "unsupported") throw new ConvertError(UNSUPPORTED_FILE_MESSAGE);
  if (kind === "pdf") {
    if (!isPdf(file.bytes)) throw new ConvertError("That file is not a PDF.");
    return file.bytes;
  }
  if (kind === "image") return imageToPdf(file.bytes);
  return docxToPdf(file.bytes);
}

function detectKind(file: { name: string; type?: string; bytes: Uint8Array }) {
  const named = classifyIncomingFile(file);
  if (named !== "unsupported") return named;
  if (isPdf(file.bytes)) return "pdf";
  if (isPng(file.bytes) || isJpeg(file.bytes)) return "image";
  if (isZip(file.bytes) && file.name.toLowerCase().endsWith(".docx")) return "docx";
  if (isOle(file.bytes)) return "doc";
  return "unsupported";
}

function isPng(bytes: Uint8Array) {
  return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

function isJpeg(bytes: Uint8Array) {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isZip(bytes: Uint8Array) {
  return bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function isOle(bytes: Uint8Array) {
  return bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}

async function imageToPdf(bytes: Uint8Array) {
  let png: Buffer;
  let width = 1;
  let height = 1;
  try {
    const image = sharp(bytes, { failOn: "none" }).rotate();
    const meta = await image.metadata();
    width = meta.width ?? 1;
    height = meta.height ?? 1;
    png = await image
      .resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    const sized = await sharp(png).metadata();
    width = sized.width ?? width;
    height = sized.height ?? height;
  } catch {
    throw new ConvertError("Could not read that image. Use a JPG or PNG.");
  }

  const landscape = width > height;
  const pageSize = landscape ? A4_LANDSCAPE : A4_PORTRAIT;
  const margin = 36;
  const maxW = pageSize.width - margin * 2;
  const maxH = pageSize.height - margin * 2;
  const scale = Math.min(maxW / width, maxH / height);
  const drawW = width * scale;
  const drawH = height * scale;

  const pdf = await PDFDocument.create();
  const embedded = await pdf.embedPng(png);
  const page = pdf.addPage([pageSize.width, pageSize.height]);
  page.drawImage(embedded, {
    x: (pageSize.width - drawW) / 2,
    y: (pageSize.height - drawH) / 2,
    width: drawW,
    height: drawH,
  });
  return pdf.save();
}

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "para"; text: string }
  | { kind: "item"; ordered: boolean; index: number; text: string };

async function docxToPdf(bytes: Uint8Array) {
  let html = "";
  try {
    const result = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    html = result.value || "";
  } catch {
    throw new ConvertError("Could not read that Word document. Save it as .docx and try again.");
  }

  const blocks = htmlToBlocks(html);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const margin = 54;
  const pageWidth = A4_PORTRAIT.width;
  const pageHeight = A4_PORTRAIT.height;
  const maxWidth = pageWidth - margin * 2;
  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensure = (needed: number) => {
    if (y - needed >= margin) return;
    page = pdf.addPage([pageWidth, pageHeight]);
    y = pageHeight - margin;
  };

  if (blocks.length === 0) {
    page.drawText("This Word document is empty.", {
      x: margin,
      y: y - 14,
      size: 12,
      font: regular,
      color: rgb(0.17, 0.17, 0.17),
    });
    return pdf.save();
  }

  for (const block of blocks) {
    const heading = block.kind === "heading";
    const size = heading ? (block.level <= 1 ? 18 : block.level === 2 ? 15 : 13) : 11;
    const font = heading ? bold : regular;
    const lineHeight = size + 5;
    const indent = block.kind === "item" ? 18 : 0;
    const prefix = block.kind === "item" ? (block.ordered ? `${block.index}. ` : "") : "";
    const lines = wrapText(`${prefix}${block.text}`, font, size, maxWidth - indent);
    const gap = heading ? 10 : 8;
    ensure(lines.length * lineHeight + gap);
    if (block.kind === "item" && !block.ordered) {
      page.drawCircle({
        x: margin + 5,
        y: y - size + 3,
        size: 1.6,
        color: rgb(0.1, 0.1, 0.1),
      });
    }
    for (const line of lines) {
      ensure(lineHeight);
      page.drawText(line, {
        x: margin + indent,
        y: y - size,
        size,
        font,
        color: rgb(0.1, 0.1, 0.1),
      });
      y -= lineHeight;
    }
    y -= gap;
  }

  return pdf.save();
}

function htmlToBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  const items: string[] = [];
  const withoutItems = html.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_full, inner: string) => {
    items.push(inner);
    return `<!--ITEM${items.length - 1}-->`;
  });

  const tokenRe = /<(h[1-6]|p|tr)\b[^>]*>([\s\S]*?)<\/\1>|<!--ITEM(\d+)-->/gi;
  let match: RegExpExecArray | null;
  let orderedIndex = 0;
  while ((match = tokenRe.exec(withoutItems))) {
    if (match[3] != null) {
      const text = plainText(items[Number(match[3])] ?? "");
      if (!text) continue;
      const before = withoutItems.slice(0, match.index);
      const ordered = before.lastIndexOf("<ol") > before.lastIndexOf("<ul");
      orderedIndex = ordered ? orderedIndex + 1 : 0;
      blocks.push({ kind: "item", ordered, index: Math.max(orderedIndex, 1), text });
      continue;
    }
    const tag = (match[1] || "p").toLowerCase();
    const text = plainText(match[2] || "");
    if (!text) continue;
    if (tag.startsWith("h")) blocks.push({ kind: "heading", level: Number(tag.slice(1)), text });
    else blocks.push({ kind: "para", text });
  }

  if (blocks.length === 0) {
    const text = plainText(html);
    if (text) blocks.push({ kind: "para", text });
  }
  return blocks;
}

function plainText(html: string) {
  return decodeEntities(
    html
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function decodeEntities(text: string) {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_full, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_full, code: string) => String.fromCharCode(parseInt(code, 16)));
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number) {
  const safe = toWinAnsi(text);
  const words = safe.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const pieces = splitLongWord(word, font, size, maxWidth);
    for (const piece of pieces) {
      const next = current ? `${current} ${piece}` : piece;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) {
        current = next;
      } else {
        if (current) lines.push(current);
        current = piece;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function splitLongWord(word: string, font: PDFFont, size: number, maxWidth: number) {
  if (font.widthOfTextAtSize(word, size) <= maxWidth) return [word];
  const pieces: string[] = [];
  let current = "";
  for (const char of word) {
    const next = current + char;
    if (current && font.widthOfTextAtSize(next, size) > maxWidth) {
      pieces.push(current);
      current = char;
    } else {
      current = next;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

function toWinAnsi(text: string) {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00a0/g, " ")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
}
