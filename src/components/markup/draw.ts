import { dashFor, defaultFontSize, wrapText, type Annotation, type Point } from "./model";

function applyStroke(
  ctx: CanvasRenderingContext2D,
  color: string,
  thickness: number,
  style: Annotation["lineStyle"],
  scale: number,
) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, thickness * scale);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash(dashFor(style, Math.max(1, thickness * scale)));
}

function drawStroke(ctx: CanvasRenderingContext2D, points: Point[], mark: HTMLCanvasElement) {
  if (!points.length) return;
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x * mark.width, points[0].y * mark.height, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(points[0].x * mark.width, points[0].y * mark.height);
  for (const point of points.slice(1)) ctx.lineTo(point.x * mark.width, point.y * mark.height);
  ctx.stroke();
}

function drawArrowHead(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - 14 * Math.cos(angle - 0.4), y2 - 14 * Math.sin(angle - 0.4));
  ctx.lineTo(x2 - 14 * Math.cos(angle + 0.4), y2 - 14 * Math.sin(angle + 0.4));
  ctx.closePath();
  ctx.fill();
}

export function cloudPoints(x: number, y: number, w: number, h: number) {
  const points: Point[] = [];
  const left = Math.min(x, x + w);
  const top = Math.min(y, y + h);
  const width = Math.abs(w);
  const height = Math.abs(h);
  const bumpsX = Math.max(3, Math.round(width / 28));
  const bumpsY = Math.max(2, Math.round(height / 28));
  const addEdge = (count: number, pointAt: (t: number, bump: number) => Point) => {
    for (let i = 0; i < count; i += 1) {
      for (let step = 0; step <= 8; step += 1) {
        const t = step / 8;
        const along = (i + t) / count;
        points.push(pointAt(along, Math.sin(t * Math.PI)));
      }
    }
  };
  const bump = Math.min(16, Math.max(8, Math.min(width, height) * 0.18));
  addEdge(bumpsX, (t, wave) => ({ x: left + width * t, y: top - wave * bump }));
  addEdge(bumpsY, (t, wave) => ({ x: left + width + wave * bump, y: top + height * t }));
  addEdge(bumpsX, (t, wave) => ({ x: left + width * (1 - t), y: top + height + wave * bump }));
  addEdge(bumpsY, (t, wave) => ({ x: left - wave * bump, y: top + height * (1 - t) }));
  return points;
}

export function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  item: Annotation,
  mark: HTMLCanvasElement,
  images: Map<string, HTMLImageElement>,
  selected: boolean,
  pageWidth = 800,
  editing = false,
) {
  const scale = mark.width / Math.max(mark.width, 1);
  const pageScale = 1;
  void scale;
  const x = item.x * mark.width;
  const y = item.y * mark.height;
  const w = item.w * mark.width;
  const h = item.h * mark.height;
  applyStroke(ctx, item.color, item.thickness, item.lineStyle, mark.width / 800);

  if (item.type === "pen" || item.type === "highlight") {
    ctx.globalAlpha = item.type === "highlight" ? 0.35 : 1;
    ctx.lineWidth = Math.max(item.type === "highlight" ? 10 : 1, item.thickness * (mark.width / 800));
    drawStroke(ctx, item.points ?? [], mark);
    ctx.globalAlpha = 1;
  } else if (item.type === "underline" || item.type === "strikeout" || item.type === "line") {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h);
    ctx.stroke();
  } else if (item.type === "arrow") {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h);
    ctx.stroke();
    drawArrowHead(ctx, x, y, x + w, y + h);
  } else if (item.type === "box") {
    if (item.fill) {
      ctx.globalAlpha = 0.12;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.strokeRect(x, y, w, h);
  } else if (item.type === "circle") {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    if (item.fill) {
      ctx.globalAlpha = 0.12;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.stroke();
  } else if (item.type === "cloud") {
    const points = cloudPoints(x, y, w, h);
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.closePath();
    ctx.stroke();
  } else if (item.type === "textbox") {
    const boxW = Math.max(w, 24);
    const boxH = Math.max(h, 20);
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    ctx.fillRect(x, y, boxW, boxH);
    applyStroke(ctx, item.color, item.thickness, item.lineStyle, mark.width / 800);
    ctx.strokeRect(x, y, boxW, boxH);
    if (!editing) drawWrappedText(ctx, item, x, y, boxW, boxH, mark, pageWidth, true);
  } else if (item.type === "typetext") {
    if (!editing) drawWrappedText(ctx, item, x, y, Math.max(w, 24), Math.max(h, 18), mark, pageWidth, false);
  } else if (item.type === "note") {
    ctx.fillStyle = item.color;
    ctx.fillRect(x, y, 22, 22);
    ctx.fillStyle = "#111";
    ctx.font = "14px sans-serif";
    ctx.fillText("N", x + 6, y + 16);
  } else if (item.type === "tick" || item.type === "cross") {
    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(2, item.thickness);
    ctx.setLineDash([]);
    ctx.beginPath();
    if (item.type === "tick") {
      ctx.moveTo(x, y + h * 0.55);
      ctx.lineTo(x + w * 0.35, y + h);
      ctx.lineTo(x + w, y);
    } else {
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y + h);
      ctx.moveTo(x + w, y);
      ctx.lineTo(x, y + h);
    }
    ctx.stroke();
  } else if ((item.type === "sign" || item.type === "image") && item.image) {
    const cached = images.get(item.image);
    if (cached?.complete) ctx.drawImage(cached, x, y, Math.max(w, 8), Math.max(h, 8));
  } else if (item.type === "attach") {
    ctx.fillStyle = item.color;
    ctx.fillRect(x, y, 22, 22);
    ctx.fillStyle = "#fff";
    ctx.font = "13px sans-serif";
    ctx.fillText("A", x + 6, y + 16);
  }

  ctx.setLineDash([]);
  if (selected) {
    const left = Math.min(x, x + w);
    const top = Math.min(y, y + h);
    const width = Math.max(Math.abs(w), 16);
    const height = Math.max(Math.abs(h), 16);
    ctx.strokeStyle = "#111";
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(left - 3, top - 3, width + 6, height + 6);
    ctx.setLineDash([]);
    ctx.fillStyle = "#111";
    if (item.type === "textbox" || item.type === "typetext") {
      for (const [hx, hy] of [[left, top], [left + width, top], [left, top + height], [left + width, top + height]]) {
        ctx.fillRect(hx - 5, hy - 5, 10, 10);
      }
    } else {
      ctx.fillRect(left + width - 5, top + height - 5, 10, 10);
    }
  }
  void pageScale;
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  item: Annotation,
  x: number,
  y: number,
  w: number,
  h: number,
  mark: HTMLCanvasElement,
  pageWidth: number,
  inset: boolean,
) {
  const fontPx = Math.max(8, (item.fontSize ?? defaultFontSize(item.type)) * (mark.width / Math.max(pageWidth, 1)));
  const pad = inset ? Math.max(4, fontPx * 0.35) : 0;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = item.type === "textbox" ? "#111111" : item.color;
  ctx.font = `${fontPx}px Helvetica, Arial, sans-serif`;
  ctx.textBaseline = "top";
  const lines = wrapText(item.text || "", Math.max(8, w - pad * 2), (value) => ctx.measureText(value).width);
  const lineHeight = fontPx * 1.25;
  lines.forEach((line, index) => {
    const lineY = y + pad + index * lineHeight;
    if (lineY > y + h) return;
    ctx.fillText(line, x + pad, lineY);
  });
  ctx.restore();
}

export function drawLiveStroke(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  color: string,
  thickness: number,
  highlight: boolean,
  mark: HTMLCanvasElement,
) {
  applyStroke(ctx, color, thickness, "solid", mark.width / 800);
  ctx.globalAlpha = highlight ? 0.35 : 1;
  ctx.lineWidth = Math.max(highlight ? 10 : 1, thickness * (mark.width / 800));
  drawStroke(ctx, points, mark);
  ctx.globalAlpha = 1;
}
