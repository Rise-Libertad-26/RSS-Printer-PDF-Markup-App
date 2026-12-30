export type MarkupTool =
  | "select"
  | "pan"
  | "pen"
  | "highlight"
  | "underline"
  | "strikeout"
  | "erase"
  | "textbox"
  | "typetext"
  | "note"
  | "box"
  | "circle"
  | "line"
  | "arrow"
  | "cloud"
  | "sign"
  | "image"
  | "attach"
  | "tick"
  | "cross";

export type LineStyle = "solid" | "dashed" | "dotted";
export type Point = { x: number; y: number };

export type Annotation = {
  id: string;
  page: number;
  type: Exclude<MarkupTool, "select" | "pan" | "erase">;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  thickness: number;
  lineStyle: LineStyle;
  fill?: boolean;
  text?: string;
  fontSize?: number;
  points?: Point[];
  image?: string;
  fileName?: string;
  mimeType?: string;
  fileData?: string;
  includeDate?: boolean;
  dateText?: string;
};

export const MARKUP_COLORS = [
  { id: "teal", value: "#6FCCDB", label: "RSS teal" },
  { id: "red", value: "#d32f2f", label: "Red" },
  { id: "blue", value: "#1565c0", label: "Blue" },
  { id: "green", value: "#2e7d32", label: "Green" },
  { id: "yellow", value: "#f9a825", label: "Yellow" },
  { id: "orange", value: "#ef6c00", label: "Orange" },
  { id: "black", value: "#111111", label: "Black" },
  { id: "white", value: "#ffffff", label: "White" },
];

export const TOOL_GROUPS: { label: string; tools: MarkupTool[] }[] = [
  { label: "Navigate", tools: ["select", "pan"] },
  { label: "Mark up", tools: ["pen", "highlight", "underline", "strikeout", "erase"] },
  { label: "Text", tools: ["textbox", "typetext", "note"] },
  { label: "Shapes", tools: ["box", "circle", "line", "arrow", "cloud"] },
  { label: "Insert", tools: ["sign", "image", "attach", "tick", "cross"] },
];

export const TOOL_LABELS: Record<MarkupTool, string> = {
  select: "Select",
  pan: "Pan",
  pen: "Pen",
  highlight: "Highlight",
  underline: "Underline",
  strikeout: "Strikeout",
  erase: "Erase",
  textbox: "Text box",
  typetext: "Type text",
  note: "Sticky note",
  box: "Box",
  circle: "Circle",
  line: "Line",
  arrow: "Arrow",
  cloud: "Cloud",
  sign: "Sign",
  image: "Image",
  attach: "Attach",
  tick: "Tick",
  cross: "Cross",
};

export function boundsOf(points: Point[]) {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
}

export function distanceToSegment(point: Point, start: Point, end: Point) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = dx * dx + dy * dy;
  if (length === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

export function normalizeBox(start: Point, end: Point) {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return { x, y, w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
}

export function dashFor(style: LineStyle, thickness: number) {
  if (style === "dashed") return [thickness * 3, thickness * 2];
  if (style === "dotted") return [thickness, thickness * 1.6];
  return [];
}

export function rotatePoint(point: Point): Point {
  return { x: 1 - point.y, y: point.x };
}

export function rotateAnnotation(item: Annotation): Annotation {
  const points = item.points?.map(rotatePoint);
  const corners = [
    rotatePoint({ x: item.x, y: item.y }),
    rotatePoint({ x: item.x + item.w, y: item.y }),
    rotatePoint({ x: item.x, y: item.y + item.h }),
    rotatePoint({ x: item.x + item.w, y: item.y + item.h }),
  ];
  const box = boundsOf(corners);
  return { ...item, ...box, points };
}

export function hitAnnotation(items: Annotation[], page: number, pos: Point, pageWidth: number) {
  return [...items].reverse().find((item) => {
    if (item.page !== page) return false;
    const pad = Math.max(0.012, (item.thickness / pageWidth) * 1.8);
    if ((item.type === "pen" || item.type === "highlight") && item.points?.length) {
      if (item.points.length === 1) {
        return Math.hypot(pos.x - item.points[0].x, pos.y - item.points[0].y) <= pad;
      }
      for (let index = 1; index < item.points.length; index += 1) {
        if (distanceToSegment(pos, item.points[index - 1], item.points[index]) <= pad) return true;
      }
      return false;
    }
    if (item.type === "line" || item.type === "arrow" || item.type === "underline" || item.type === "strikeout") {
      return distanceToSegment(pos, { x: item.x, y: item.y }, { x: item.x + item.w, y: item.y + item.h }) <= pad;
    }
    const minX = Math.min(item.x, item.x + item.w) - pad;
    const minY = Math.min(item.y, item.y + item.h) - pad;
    const maxX = Math.max(item.x, item.x + item.w) + pad;
    const maxY = Math.max(item.y, item.y + item.h) + pad;
    return pos.x >= minX && pos.x <= maxX && pos.y >= minY && pos.y <= maxY;
  });
}

export function moveAnnotation(item: Annotation, dx: number, dy: number): Annotation {
  const points = item.points?.map((point) => ({ x: point.x + dx, y: point.y + dy }));
  return { ...item, x: item.x + dx, y: item.y + dy, points };
}

export function resizeAnnotation(item: Annotation, handle: Point): Annotation {
  const nextW = Math.max(0.02, handle.x - item.x);
  const nextH = Math.max(0.02, handle.y - item.y);
  if ((item.type === "pen" || item.type === "highlight") && item.points?.length) {
    const scaleX = item.w === 0 ? 1 : nextW / item.w;
    const scaleY = item.h === 0 ? 1 : nextH / item.h;
    const points = item.points.map((point) => ({
      x: item.x + (point.x - item.x) * scaleX,
      y: item.y + (point.y - item.y) * scaleY,
    }));
    return { ...item, w: nextW, h: nextH, points };
  }
  if (item.type === "line" || item.type === "arrow" || item.type === "underline" || item.type === "strikeout") {
    return { ...item, w: handle.x - item.x, h: handle.y - item.y };
  }
  return { ...item, w: nextW, h: nextH };
}

export function defaultFontSize(type: Annotation["type"]) {
  if (type === "typetext") return 14;
  if (type === "textbox") return 12;
  return 12;
}

export function wrapText(text: string, maxWidth: number, measure: (value: string) => number) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (!paragraph) {
      lines.push("");
      continue;
    }
    const parts = paragraph.split(/(\s+)/);
    let current = "";
    for (const part of parts) {
      const next = current + part;
      if (current && measure(next) > maxWidth) {
        lines.push(current.replace(/\s+$/, ""));
        current = part.replace(/^\s+/, "");
      } else {
        current = next;
      }
    }
    lines.push(current);
  }
  return lines.length ? lines : [""];
}

export function dataUrlBytes(dataUrl: string) {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary);
}
