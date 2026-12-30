import { degrees, LineCapStyle, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { cloudPoints } from "./draw";
import { dashFor, dataUrlBytes, defaultFontSize, wrapText, type Annotation, type Point } from "./model";

function hexRgb(hex: string) {
  const n = hex.replace("#", "");
  return rgb(parseInt(n.slice(0, 2), 16) / 255, parseInt(n.slice(2, 4), 16) / 255, parseInt(n.slice(4, 6), 16) / 255);
}

function pageAngle(page: PDFPage) {
  return ((page.getRotation().angle % 360) + 360) % 360;
}

function visualSize(page: PDFPage) {
  const { width, height } = page.getSize();
  const angle = pageAngle(page);
  if (angle === 90 || angle === 270) return { width: height, height: width, angle, mediaW: width, mediaH: height };
  return { width, height, angle, mediaW: width, mediaH: height };
}

function toPdf(nx: number, ny: number, page: PDFPage) {
  const { angle, mediaW, mediaH } = visualSize(page);
  if (angle === 90) return { x: ny * mediaW, y: nx * mediaH };
  if (angle === 180) return { x: (1 - nx) * mediaW, y: ny * mediaH };
  if (angle === 270) return { x: (1 - ny) * mediaW, y: (1 - nx) * mediaH };
  return { x: nx * mediaW, y: (1 - ny) * mediaH };
}

function pdfBox(item: Annotation, page: PDFPage) {
  const corners = [
    toPdf(item.x, item.y, page),
    toPdf(item.x + item.w, item.y, page),
    toPdf(item.x, item.y + item.h, page),
    toPdf(item.x + item.w, item.y + item.h, page),
  ];
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function imagePlacement(item: Annotation, page: PDFPage) {
  const view = visualSize(page);
  const left = item.x * view.width;
  const top = item.y * view.height;
  const width = Math.max(item.w * view.width, 8);
  const height = Math.max(item.h * view.height, 8);
  if (view.angle === 90) {
    return { x: top + height, y: left, width, height, rotate: degrees(90) };
  }
  if (view.angle === 180) {
    return { x: view.mediaW - left, y: top + height, width, height, rotate: degrees(180) };
  }
  if (view.angle === 270) {
    return { x: view.mediaW - top, y: view.mediaH - left, width, height, rotate: degrees(270) };
  }
  return { x: left, y: view.mediaH - top - height, width, height, rotate: degrees(0) };
}

export async function flattenMarkup(pdfBytes: Uint8Array, annotations: Annotation[]) {
  const pdf = await PDFDocument.load(pdfBytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();

  for (const item of annotations) {
    const pdfPage = pages[item.page - 1];
    if (!pdfPage) continue;
    const view = visualSize(pdfPage);
    const color = hexRgb(item.color);
    const dash = dashFor(item.lineStyle, item.thickness);
    const line = {
      thickness: item.thickness,
      color,
      dashArray: dash.length ? dash : undefined,
      lineCap: LineCapStyle.Round,
    };
    const textRotate = degrees(view.angle);

    if (item.type === "pen" || item.type === "highlight") {
      const points = item.points ?? [];
      const opacity = item.type === "highlight" ? 0.35 : 1;
      const thickness = item.type === "highlight" ? Math.max(item.thickness, 10) : item.thickness;
      if (points.length === 1) {
        const point = toPdf(points[0].x, points[0].y, pdfPage);
        pdfPage.drawCircle({ x: point.x, y: point.y, size: thickness / 2, color, opacity });
      }
      for (let index = 1; index < points.length; index += 1) {
        pdfPage.drawLine({
          start: toPdf(points[index - 1].x, points[index - 1].y, pdfPage),
          end: toPdf(points[index].x, points[index].y, pdfPage),
          thickness,
          color,
          opacity,
          lineCap: LineCapStyle.Round,
        });
      }
    } else if (item.type === "underline" || item.type === "strikeout" || item.type === "line" || item.type === "arrow") {
      const start = toPdf(item.x, item.y, pdfPage);
      const end = toPdf(item.x + item.w, item.y + item.h, pdfPage);
      pdfPage.drawLine({ start, end, ...line });
      if (item.type === "arrow") {
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        pdfPage.drawLine({
          start: end,
          end: { x: end.x - 12 * Math.cos(angle - 0.4), y: end.y - 12 * Math.sin(angle - 0.4) },
          ...line,
        });
        pdfPage.drawLine({
          start: end,
          end: { x: end.x - 12 * Math.cos(angle + 0.4), y: end.y - 12 * Math.sin(angle + 0.4) },
          ...line,
        });
      }
    } else if (item.type === "box") {
      const box = pdfBox(item, pdfPage);
      pdfPage.drawRectangle({
        ...box,
        borderColor: color,
        borderWidth: item.thickness,
        color: item.fill ? color : undefined,
        opacity: item.fill ? 0.12 : undefined,
        borderDashArray: dash.length ? dash : undefined,
      });
    } else if (item.type === "circle") {
      const box = pdfBox(item, pdfPage);
      pdfPage.drawEllipse({
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
        xScale: Math.max(box.width / 2, 1),
        yScale: Math.max(box.height / 2, 1),
        borderColor: color,
        borderWidth: item.thickness,
        color: item.fill ? color : undefined,
        opacity: item.fill ? 0.12 : undefined,
        borderDashArray: dash.length ? dash : undefined,
      });
    } else if (item.type === "cloud") {
      const points = cloudPoints(item.x * view.width, item.y * view.height, item.w * view.width, item.h * view.height);
      const mapped = points.map((point: Point) => toPdf(point.x / view.width, point.y / view.height, pdfPage));
      for (let index = 1; index < mapped.length; index += 1) {
        pdfPage.drawLine({ start: mapped[index - 1], end: mapped[index], ...line });
      }
    } else if (item.type === "textbox" || item.type === "typetext") {
      if (item.type === "textbox") {
        const box = pdfBox(item, pdfPage);
        pdfPage.drawRectangle({
          ...box,
          color: rgb(1, 1, 1),
          borderColor: color,
          borderWidth: Math.max(1, item.thickness),
          borderDashArray: dash.length ? dash : undefined,
        });
      }
      drawWrappedPdfText(pdfPage, font, item, view, textRotate);
    } else if (item.type === "note") {
      const box = pdfBox({ ...item, w: 18 / view.width, h: 18 / view.height }, pdfPage);
      pdfPage.drawRectangle({ ...box, color });
      const textAt = toPdf(item.x + 22 / view.width, item.y + 14 / view.height, pdfPage);
      pdfPage.drawText(item.text || "Note", {
        x: textAt.x,
        y: textAt.y,
        size: 10,
        font,
        color: rgb(0.1, 0.1, 0.1),
        rotate: textRotate,
      });
    } else if (item.type === "tick" || item.type === "cross") {
      const w = Math.abs(item.w);
      const h = Math.abs(item.h);
      if (item.type === "tick") {
        pdfPage.drawLine({
          start: toPdf(item.x, item.y + h * 0.55, pdfPage),
          end: toPdf(item.x + w * 0.35, item.y + h, pdfPage),
          ...line,
        });
        pdfPage.drawLine({
          start: toPdf(item.x + w * 0.35, item.y + h, pdfPage),
          end: toPdf(item.x + w, item.y, pdfPage),
          ...line,
        });
      } else {
        pdfPage.drawLine({ start: toPdf(item.x, item.y, pdfPage), end: toPdf(item.x + w, item.y + h, pdfPage), ...line });
        pdfPage.drawLine({ start: toPdf(item.x + w, item.y, pdfPage), end: toPdf(item.x, item.y + h, pdfPage), ...line });
      }
    } else if ((item.type === "sign" || item.type === "image") && item.image) {
      const bytes = dataUrlBytes(item.image);
      const embedded = item.image.startsWith("data:image/jpeg") || item.image.startsWith("data:image/jpg")
        ? await pdf.embedJpg(bytes)
        : await pdf.embedPng(bytes);
      pdfPage.drawImage(embedded, imagePlacement(item, pdfPage));
    } else if (item.type === "attach" && item.fileData && item.fileName) {
      const bytes = Uint8Array.from(atob(item.fileData), (char) => char.charCodeAt(0));
      await pdf.attach(bytes, item.fileName, {
        mimeType: item.mimeType || "application/octet-stream",
        description: item.fileName,
      });
      const box = pdfBox({ ...item, w: 18 / view.width, h: 18 / view.height }, pdfPage);
      pdfPage.drawRectangle({ ...box, color });
      const textAt = toPdf(item.x + 22 / view.width, item.y + 14 / view.height, pdfPage);
      pdfPage.drawText(item.fileName.slice(0, 24), {
        x: textAt.x,
        y: textAt.y,
        size: 9,
        font,
        color: rgb(0.1, 0.1, 0.1),
        rotate: textRotate,
      });
    }
  }

  return pdf.save();
}

function drawWrappedPdfText(
  pdfPage: PDFPage,
  font: PDFFont,
  item: Annotation,
  view: { width: number; height: number },
  rotate: ReturnType<typeof degrees>,
) {
  const size = item.fontSize ?? defaultFontSize(item.type);
  const pad = item.type === "textbox" ? Math.max(3, size * 0.35) : 0;
  const boxW = Math.max(item.w * view.width, 8);
  const boxH = Math.max(item.h * view.height, size);
  const lines = wrapText(item.text || "", Math.max(8, boxW - pad * 2), (value) => font.widthOfTextAtSize(value, size));
  const lineHeight = size * 1.25;
  const textColor = item.type === "textbox" ? rgb(0.1, 0.1, 0.1) : hexRgb(item.color);
  lines.forEach((line, index) => {
    const top = item.y * view.height + pad + index * lineHeight;
    if (top + size > item.y * view.height + boxH + 1) return;
    const at = toPdf((item.x * view.width + pad) / view.width, (top + size * 0.8) / view.height, pdfPage);
    pdfPage.drawText(line, { x: at.x, y: at.y, size, font, color: textColor, rotate });
  });
}

export async function rotatePdfPage(pdfBytes: Uint8Array, pageNumber: number) {
  const pdf = await PDFDocument.load(pdfBytes);
  const page = pdf.getPage(pageNumber - 1);
  const current = page.getRotation().angle;
  page.setRotation(degrees((current + 90) % 360));
  return pdf.save();
}

export async function rotateImageDataUrl(dataUrl: string) {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalHeight;
  canvas.height = image.naturalWidth;
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.translate(canvas.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(image, 0, 0);
  return canvas.toDataURL(dataUrl.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png");
}
