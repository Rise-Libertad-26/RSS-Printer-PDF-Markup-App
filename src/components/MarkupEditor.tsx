"use client";

import { useEffect, useRef, useState } from "react";
import { api, downloadUrl, fileUrl } from "@/lib/client";
import { OPEN_FILE_ACCEPT } from "@/lib/file-kinds";
import { suggestedDocumentName } from "@/lib/naming";
import { preparePdfFile } from "@/lib/prepare-file";
import { APP_REVISION } from "@/lib/revision";
import type { DocumentSummary } from "@/lib/types";
import { EmailModal, MondayModal } from "./ActionModals";
import { drawAnnotation, drawLiveStroke } from "./markup/draw";
import { flattenMarkup, rotateImageDataUrl, rotatePdfPage } from "./markup/export-pdf";
import {
  boundsOf,
  bytesToBase64,
  hitAnnotation,
  MARKUP_COLORS,
  moveAnnotation,
  normalizeBox,
  defaultFontSize,
  resizeAnnotation,
  rotateAnnotation,
  TOOL_GROUPS,
  TOOL_LABELS,
  type Annotation,
  type LineStyle,
  type MarkupTool,
  type Point,
} from "./markup/model";
import { PhoneCapture } from "./PhoneCapture";
import { SignatureModal, type SignatureDraft } from "./SignatureModal";

const DRAG_TOOLS: MarkupTool[] = ["underline", "strikeout", "box", "circle", "line", "arrow", "cloud"];

export function MarkupEditor({
  phoneCaptureEnabled,
  defaultEmail,
  initialDocument,
  onPrinted,
  onToggleNav,
  onLeaveMarkup,
}: {
  phoneCaptureEnabled: boolean;
  defaultEmail: string;
  initialDocument: DocumentSummary | null;
  onPrinted: (document: DocumentSummary) => void;
  onToggleNav: () => void;
  onLeaveMarkup: () => void;
}) {
  const [documentName, setDocumentName] = useState(initialDocument?.documentName ?? "");
  const [filenamePreview, setFilenamePreview] = useState("");
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [zoom, setZoom] = useState(1.1);
  const [tool, setTool] = useState<MarkupTool>("select");
  const [color, setColor] = useState("#6FCCDB");
  const [thickness, setThickness] = useState(3);
  const [lineStyle, setLineStyle] = useState<LineStyle>("solid");
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState<DocumentSummary | null>(initialDocument);
  const [recent, setRecent] = useState<DocumentSummary[]>([]);
  const [showCapture, setShowCapture] = useState(false);
  const [emailId, setEmailId] = useState<string | null>(null);
  const [mondayId, setMondayId] = useState<string | null>(null);
  const [showSign, setShowSign] = useState(false);
  const [pendingSign, setPendingSign] = useState<SignatureDraft | null>(null);
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [openingFile, setOpeningFile] = useState(false);
  const [showColour, setShowColour] = useState(false);
  const [showLineStyle, setShowLineStyle] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showFind, setShowFind] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findNote, setFindNote] = useState("");
  const [findHits, setFindHits] = useState<Point[]>([]);
  const [fontSize, setFontSize] = useState(14);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const editRef = useRef<HTMLTextAreaElement>(null);
  const editingIdRef = useRef<string | null>(null);
  const editDraftRef = useRef("");
  editingIdRef.current = editingId;
  editDraftRef.current = editDraft;
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const attachInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const pdfCanvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const liveStroke = useRef<Point[] | null>(null);
  const erasing = useRef(false);
  const erasedIds = useRef<Set<string>>(new Set());
  const pageSize = useRef({ width: 595, height: 842 });
  const images = useRef(new Map<string, HTMLImageElement>());
  const transform = useRef<{
    id: string;
    mode: "move" | "resize";
    start: Point;
    origin: Annotation;
    before: Annotation[];
    anchor?: Point;
  } | null>(null);
  const panStart = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const pdfDocRef = useRef<{ numPages: number; getPage: (n: number) => Promise<unknown> } | null>(null);
  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  const clipboard = useRef<Annotation | null>(null);
  const past = useRef<Annotation[][]>([]);
  const redoRef = useRef<Annotation[][]>([]);
  const renderTask = useRef<{ cancel: () => void; promise: Promise<void> } | null>(null);

  function replaceRedo(next: Annotation[][]) {
    redoRef.current = next;
  }
  void onPrinted;

  useEffect(() => {
    api<{ documents: DocumentSummary[] }>("/api/documents")
      .then((data) => setRecent(data.documents))
      .catch(() => undefined);
  }, [saved]);

  useEffect(() => {
    if (!documentName.trim()) {
      setFilenamePreview("");
      return;
    }
    const handle = setTimeout(() => {
      api<{ filename: string }>(`/api/naming/preview?name=${encodeURIComponent(documentName)}`)
        .then((data) => setFilenamePreview(data.filename))
        .catch(() => setFilenamePreview(""));
    }, 250);
    return () => clearTimeout(handle);
  }, [documentName, saved]);

  useEffect(() => {
    if (editingId) editRef.current?.focus();
  }, [editingId]);

  useEffect(() => {
    if (initialDocument) void loadDocument(initialDocument);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDocument?.id]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if ((event.ctrlKey || event.metaKey) && (key === "y" || (key === "z" && event.shiftKey))) {
        event.preventDefault();
        redoLast();
      } else if ((event.ctrlKey || event.metaKey) && key === "c") {
        const selected = annotationsRef.current.find((item) => item.id === selectedId);
        if (selected) clipboard.current = selected;
      } else if ((event.ctrlKey || event.metaKey) && key === "v") {
        if (!clipboard.current) return;
        event.preventDefault();
        pasteClipboard();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        if (!selectedId) return;
        event.preventDefault();
        deleteSelected();
      } else if (event.key === "Enter" && selectedId) {
        const selected = annotationsRef.current.find((item) => item.id === selectedId);
        if (selected && (selected.type === "textbox" || selected.type === "typetext" || selected.type === "note")) {
          event.preventDefault();
          beginEdit(selected);
        }
      } else if (event.key === "Escape" && editingIdRef.current) {
        event.preventDefault();
        commitEdit();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  async function loadBytes(bytes: Uint8Array, keepMarkup = false) {
    try {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      const loading = pdfjs.getDocument({ data: bytes.slice() });
      const doc = await loading.promise;
      pdfDocRef.current = doc;
      setPdfBytes(bytes);
      setPageCount(doc.numPages);
      if (!keepMarkup) {
        setPage(1);
        setAnnotations([]);
        annotationsRef.current = [];
        past.current = [];
        replaceRedo([]);
        setSelectedId(null);
      }
      return true;
    } catch (error) {
      console.error("Could not open PDF", error);
      setPdfBytes(null);
      pdfDocRef.current = null;
      setMessage("Could not open that PDF.");
      return false;
    }
  }

  async function openIncomingFile(file: File) {
    setOpeningFile(true);
    setMessage("Opening file…");
    try {
      const bytes = await preparePdfFile(file);
      const opened = await loadBytes(bytes);
      if (!opened) return;
      setSaved(null);
      if (!documentName.trim()) {
        const suggested = suggestedDocumentName(file.name);
        if (suggested) setDocumentName(suggested);
      }
      const converted = !file.name.toLowerCase().endsWith(".pdf");
      setMessage(converted ? `Converted ${file.name} to PDF and opened it.` : `Opened ${file.name}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not open that file.");
    } finally {
      setOpeningFile(false);
    }
  }

  function onDragEnter(event: React.DragEvent) {
    event.preventDefault();
    dragDepth.current += 1;
    setDropActive(true);
  }
  function onDragOver(event: React.DragEvent) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }
  function onDragLeave(event: React.DragEvent) {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropActive(false);
  }
  function onDropFile(event: React.DragEvent) {
    event.preventDefault();
    dragDepth.current = 0;
    setDropActive(false);
    const file = event.dataTransfer.files[0];
    if (file) void openIncomingFile(file);
  }

  async function loadDocument(document: DocumentSummary) {
    try {
      setDocumentName(document.documentName);
      setSaved(document);
      const response = await fetch(fileUrl(document.id));
      const bytes = new Uint8Array(await response.arrayBuffer());
      const opened = await loadBytes(bytes);
      if (opened) setMessage(`Opened ${document.filename}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not open that PDF.");
    }
  }

  async function renderPage() {
    const doc = pdfDocRef.current as {
      getPage: (n: number) => Promise<{
        getViewport: (opts: { scale: number }) => { width: number; height: number };
        render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number }; canvas: HTMLCanvasElement }) => { promise: Promise<void>; cancel: () => void };
      }>;
    } | null;
    const canvas = pdfCanvas.current;
    const mark = overlay.current;
    if (!doc || !canvas || !mark) return;
    const pdfPage = await doc.getPage(page);
    const base = pdfPage.getViewport({ scale: 1 });
    pageSize.current = { width: base.width, height: base.height };
    const viewport = pdfPage.getViewport({ scale: zoom });
    renderTask.current?.cancel();
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    mark.width = viewport.width;
    mark.height = viewport.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const task = pdfPage.render({ canvasContext: ctx, viewport, canvas });
    renderTask.current = task;
    try {
      await task.promise;
    } catch (error) {
      if (error instanceof Error && (/cancel/i.test(error.message) || error.name === "RenderingCancelledException")) return;
      throw error;
    }
    if (renderTask.current === task) drawOverlay();
  }

  function drawOverlay() {
    const mark = overlay.current;
    if (!mark) return;
    const ctx = mark.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, mark.width, mark.height);
    for (const hit of findHits) {
      ctx.fillStyle = "rgba(111, 204, 219, 0.45)";
      ctx.fillRect(hit.x * mark.width, hit.y * mark.height, 18, 14);
    }
    for (const item of annotations.filter((entry) => entry.page === page)) {
      if ((item.type === "sign" || item.type === "image") && item.image && !images.current.get(item.image)) {
        const image = new Image();
        image.onload = () => drawOverlay();
        image.src = item.image;
        images.current.set(item.image, image);
      }
      drawAnnotation(ctx, item, mark, images.current, item.id === selectedId && item.id !== editingId, pageSize.current.width, item.id === editingId);
    }
    if (liveStroke.current?.length) {
      drawLiveStroke(ctx, liveStroke.current, color, thickness, tool === "highlight", mark);
    }
  }

  useEffect(() => {
    void renderPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, zoom, pdfBytes, annotations, selectedId, findHits, editingId]);

  function pointerPos(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    };
  }

  function pushHistory(next: Annotation[]) {
    past.current = [...past.current, annotationsRef.current];
    replaceRedo([]);
    annotationsRef.current = next;
    setAnnotations(next);
  }

  function undo() {
    const previous = past.current[past.current.length - 1];
    if (!previous) return;
    const current = annotationsRef.current;
    past.current = past.current.slice(0, -1);
    replaceRedo([...redoRef.current, current]);
    annotationsRef.current = previous;
    setAnnotations(previous);
    setSelectedId(null);
  }

  function redoLast() {
    const last = redoRef.current[redoRef.current.length - 1];
    if (!last) return;
    past.current = [...past.current, annotationsRef.current];
    annotationsRef.current = last;
    setAnnotations(last);
    replaceRedo(redoRef.current.slice(0, -1));
  }

  function deleteSelected() {
    if (!selectedId) return;
    pushHistory(annotationsRef.current.filter((item) => item.id !== selectedId));
    setSelectedId(null);
  }

  function copySelected() {
    const selected = annotationsRef.current.find((item) => item.id === selectedId);
    if (!selected) {
      setMessage("Select a markup first, then copy it.");
      return;
    }
    clipboard.current = selected;
    pasteClipboard();
    setMessage("Duplicated the selected markup.");
  }

  function pasteClipboard() {
    const source = clipboard.current;
    if (!source) return;
    const copy = moveAnnotation({ ...source, id: crypto.randomUUID(), page }, 0.03, 0.03);
    pushHistory([...annotationsRef.current, copy]);
    setSelectedId(copy.id);
  }

  function baseAnnotation(type: Annotation["type"], box: { x: number; y: number; w: number; h: number }, extra: Partial<Annotation> = {}): Annotation {
    return {
      id: crypto.randomUUID(),
      page,
      type,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      color,
      thickness,
      lineStyle,
      fontSize,
      ...extra,
    };
  }

  function beginEdit(item: Annotation) {
    setSelectedId(item.id);
    setEditingId(item.id);
    setEditDraft(item.text ?? "");
    editDraftRef.current = item.text ?? "";
    setFontSize(item.fontSize ?? defaultFontSize(item.type));
  }

  function commitEdit() {
    const id = editingIdRef.current;
    if (!id) return;
    const item = annotationsRef.current.find((entry) => entry.id === id);
    const text = editDraftRef.current;
    editingIdRef.current = null;
    setEditingId(null);
    if (!item) return;
    if ((item.type === "textbox" || item.type === "typetext") && !text.trim()) {
      pushHistory(annotationsRef.current.filter((entry) => entry.id !== id));
      setSelectedId(null);
      return;
    }
    if ((item.text ?? "") === text) return;
    pushHistory(annotationsRef.current.map((entry) => (entry.id === id ? { ...entry, text } : entry)));
  }

  function updateSelectedText(patch: Partial<Annotation>) {
    const item = annotationsRef.current.find((entry) => entry.id === selectedId);
    if (!item || (item.type !== "textbox" && item.type !== "typetext" && item.type !== "note")) return;
    pushHistory(annotationsRef.current.map((entry) => (entry.id === item.id ? { ...entry, ...patch } : entry)));
  }

  function eraseAt(pos: Point) {
    const hit = hitAnnotation(annotationsRef.current, page, pos, pageSize.current.width);
    if (!hit || erasedIds.current.has(hit.id)) return;
    if (erasedIds.current.size === 0) past.current = [...past.current, annotationsRef.current];
    erasedIds.current.add(hit.id);
    annotationsRef.current = annotationsRef.current.filter((item) => item.id !== hit.id);
    setAnnotations(annotationsRef.current);
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.preventDefault();
    if (editingIdRef.current) {
      commitEdit();
      return;
    }
    const pos = pointerPos(event);
    if (tool === "pan") {
      const wrap = wrapRef.current;
      if (!wrap) return;
      panStart.current = { x: event.clientX, y: event.clientY, left: wrap.scrollLeft, top: wrap.scrollTop };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (tool === "sign" && pendingSign) {
      placeImage("sign", pendingSign.image, pos, { text: pendingSign.text, includeDate: pendingSign.includeDate, dateText: pendingSign.dateText });
      setPendingSign(null);
      setTool("select");
      return;
    }
    if (tool === "image" && pendingImage) {
      placeImage("image", pendingImage, pos);
      setPendingImage(null);
      setTool("select");
      return;
    }
    if (tool === "select") {
      const selected = annotationsRef.current.find((item) => item.id === selectedId && item.page === page);
      if (selected) {
        const handle = 0.03;
        const left = Math.min(selected.x, selected.x + selected.w);
        const right = Math.max(selected.x, selected.x + selected.w);
        const top = Math.min(selected.y, selected.y + selected.h);
        const bottom = Math.max(selected.y, selected.y + selected.h);
        const corners = selected.type === "textbox" || selected.type === "typetext"
          ? [[left, top], [right, top], [left, bottom], [right, bottom]]
          : [[right, bottom]];
        const corner = corners.find(([hx, hy]) => Math.abs(pos.x - hx) <= handle && Math.abs(pos.y - hy) <= handle);
        if (corner) {
          const anchor = {
            x: Math.abs(corner[0] - left) <= handle ? right : left,
            y: Math.abs(corner[1] - top) <= handle ? bottom : top,
          };
          transform.current = { id: selected.id, mode: "resize", start: pos, origin: selected, before: annotationsRef.current, anchor };
          event.currentTarget.setPointerCapture(event.pointerId);
          return;
        }
      }
      const hit = hitAnnotation(annotationsRef.current, page, pos, pageSize.current.width);
      setSelectedId(hit?.id ?? null);
      if (hit?.type === "note") beginEdit(hit);
      if (hit?.type === "textbox" || hit?.type === "typetext") {
        setFontSize(hit.fontSize ?? defaultFontSize(hit.type));
      }
      if (hit && hit.type !== "note") {
        transform.current = { id: hit.id, mode: "move", start: pos, origin: hit, before: annotationsRef.current };
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      return;
    }
    if (tool === "erase") {
      erasing.current = true;
      erasedIds.current = new Set();
      replaceRedo([]);
      event.currentTarget.setPointerCapture(event.pointerId);
      eraseAt(pos);
      return;
    }
    if (tool === "typetext") {
      const item = baseAnnotation("typetext", { x: pos.x, y: pos.y, w: 0.28, h: 0.06 }, { text: "", fontSize, color: color === "#6FCCDB" ? "#111111" : color });
      pushHistory([...annotationsRef.current, item]);
      beginEdit(item);
      return;
    }
    if (tool === "textbox") {
      drag.current = pos;
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (tool === "note") {
      const item = baseAnnotation("note", { x: pos.x, y: pos.y, w: 0.04, h: 0.03 }, { text: "" });
      pushHistory([...annotationsRef.current, item]);
      beginEdit(item);
      return;
    }
    if (tool === "tick" || tool === "cross") {
      const stampColor = color === "#6FCCDB" ? (tool === "tick" ? "#2e7d32" : "#d32f2f") : color;
      const item = baseAnnotation(tool, { x: pos.x, y: pos.y, w: 0.035, h: 0.035 }, { color: stampColor, thickness: Math.max(thickness, 3) });
      pushHistory([...annotationsRef.current, item]);
      setSelectedId(item.id);
      return;
    }
    if (tool === "pen" || tool === "highlight") {
      liveStroke.current = [pos];
      event.currentTarget.setPointerCapture(event.pointerId);
      drawOverlay();
      return;
    }
    if (DRAG_TOOLS.includes(tool)) {
      drag.current = pos;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  function placeImage(type: "sign" | "image", image: string, pos: Point, extra: Partial<Annotation> = {}) {
    const cached = images.current.get(image);
    const w = type === "sign" ? 0.36 : 0.32;
    const aspect = cached?.naturalWidth ? cached.naturalHeight / cached.naturalWidth : 0.4;
    const h = Math.min(0.4, Math.max(0.08, w * aspect * (pageSize.current.width / pageSize.current.height)));
    const item = baseAnnotation(type, {
      x: Math.min(Math.max(pos.x - w / 2, 0), 1 - w),
      y: Math.min(Math.max(pos.y - h / 2, 0), 1 - h),
      w,
      h,
    }, { image, ...extra });
    pushHistory([...annotationsRef.current, item]);
    setSelectedId(item.id);
    setMessage(type === "sign" ? "Signature placed. Drag to move it, or drag the corner to resize." : "Image placed. Drag to move it, or drag the corner to resize.");
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (panStart.current && wrapRef.current) {
      wrapRef.current.scrollLeft = panStart.current.left - (event.clientX - panStart.current.x);
      wrapRef.current.scrollTop = panStart.current.top - (event.clientY - panStart.current.y);
      return;
    }
    if (transform.current) {
      const pos = pointerPos(event);
      const state = transform.current;
      const dx = pos.x - state.start.x;
      const dy = pos.y - state.start.y;
      annotationsRef.current = annotationsRef.current.map((item) => {
        if (item.id !== state.id) return item;
        if (state.mode === "move") return moveAnnotation(state.origin, dx, dy);
        if (state.mode === "resize" && state.anchor && (state.origin.type === "textbox" || state.origin.type === "typetext")) {
          const box = normalizeBox(state.anchor, pos);
          return { ...state.origin, x: box.x, y: box.y, w: Math.max(0.04, box.w), h: Math.max(0.03, box.h) };
        }
        return resizeAnnotation(state.origin, pos);
      });
      setAnnotations(annotationsRef.current);
      return;
    }
    if (tool === "erase" && erasing.current) {
      eraseAt(pointerPos(event));
      return;
    }
    if ((tool !== "pen" && tool !== "highlight") || !liveStroke.current) return;
    const pos = pointerPos(event);
    const last = liveStroke.current[liveStroke.current.length - 1];
    if (Math.hypot(pos.x - last.x, pos.y - last.y) < 0.0015) return;
    liveStroke.current = [...liveStroke.current, pos];
    drawOverlay();
  }

  function finishStroke() {
    const points = liveStroke.current;
    liveStroke.current = null;
    if (!points?.length) return;
    const box = boundsOf(points);
    pushHistory([
      ...annotationsRef.current,
      baseAnnotation(tool === "highlight" ? "highlight" : "pen", box, {
        points,
        thickness: tool === "highlight" ? Math.max(thickness, 10) : thickness,
      }),
    ]);
  }

  function onPointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    panStart.current = null;
    if (transform.current) {
      const before = transform.current.before;
      transform.current = null;
      if (JSON.stringify(before) !== JSON.stringify(annotationsRef.current)) {
        past.current = [...past.current, before];
        replaceRedo([]);
      }
      setAnnotations(annotationsRef.current);
      return;
    }
    if (tool === "erase") {
      erasing.current = false;
      return;
    }
    if (tool === "pen" || tool === "highlight") {
      finishStroke();
      return;
    }
    if (tool === "textbox" && drag.current) {
      const end = pointerPos(event);
      const start = drag.current;
      drag.current = null;
      const dragged = Math.hypot(end.x - start.x, end.y - start.y) >= 0.015;
      const box = dragged ? normalizeBox(start, end) : { x: start.x, y: start.y, w: 0.28, h: 0.08 };
      const item = baseAnnotation("textbox", box, { text: "", fontSize });
      pushHistory([...annotationsRef.current, item]);
      beginEdit(item);
      return;
    }
    if (!drag.current || !DRAG_TOOLS.includes(tool)) return;
    const end = pointerPos(event);
    const start = drag.current;
    drag.current = null;
    if (tool === "underline" || tool === "strikeout" || tool === "line" || tool === "arrow") {
      const y = tool === "underline" || tool === "strikeout" ? start.y : start.y;
      const endY = tool === "underline" || tool === "strikeout" ? start.y : end.y;
      pushHistory([...annotationsRef.current, baseAnnotation(tool, { x: start.x, y, w: end.x - start.x, h: endY - y })]);
      return;
    }
    const box = normalizeBox(start, end);
    if (box.w < 0.01 && box.h < 0.01) return;
    pushHistory([...annotationsRef.current, baseAnnotation(tool as Annotation["type"], box, { fill: tool === "box" || tool === "circle" })]);
  }

  function onPointerCancel() {
    liveStroke.current = null;
    drag.current = null;
    erasing.current = false;
    transform.current = null;
    panStart.current = null;
    drawOverlay();
  }

  async function saveRevision() {
    try {
      if (!pdfBytes) throw new Error("Open a PDF first.");
      commitEdit();
      const bytes = await flattenMarkup(pdfBytes, annotationsRef.current);
      const form = new FormData();
      form.set("documentName", documentName);
      form.set("source", "markup");
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      form.set("file", new File([copy], "markup.pdf", { type: "application/pdf" }));
      const result = await api<{ document: DocumentSummary }>("/api/documents", { method: "POST", body: form });
      setSaved(result.document);
      await loadBytes(bytes);
      setMessage(`Saved ${result.document.filename}`);
      return result.document;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save.");
      return null;
    }
  }

  async function withSaved(action: (document: DocumentSummary) => void) {
    const document = saved && annotations.length === 0 ? saved : await saveRevision();
    if (document) action(document);
  }

  async function rotatePage() {
    if (!pdfBytes) return;
    try {
      const next = await rotatePdfPage(pdfBytes, page);
      const rotated = await Promise.all(annotationsRef.current.map(async (item) => {
        if (item.page !== page) return item;
        const next = rotateAnnotation(item);
        if ((item.type === "sign" || item.type === "image") && item.image) {
          const image = await rotateImageDataUrl(item.image);
          images.current.delete(item.image);
          return { ...next, image };
        }
        return next;
      }));
      annotationsRef.current = rotated;
      setAnnotations(rotated);
      await loadBytes(next, true);
      setMessage("Rotated this page 90° clockwise.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not rotate that page.");
    }
  }

  async function runFind(query: string) {
    setFindQuery(query);
    const doc = pdfDocRef.current as {
      getPage: (n: number) => Promise<{
        getViewport: (opts: { scale: number }) => { width: number; height: number; convertToViewportPoint: (x: number, y: number) => number[] };
        getTextContent: () => Promise<{ items: Array<{ str?: string; transform?: number[] }> }>;
      }>;
    } | null;
    if (!doc || !query.trim()) {
      setFindHits([]);
      setFindNote("");
      return;
    }
    const pdfPage = await doc.getPage(page);
    const content = await pdfPage.getTextContent();
    const textItems = content.items.filter((item) => item.str?.trim());
    if (!textItems.length) {
      setFindHits([]);
      setFindNote("This PDF is a scanned image with no text layer, so Find cannot search it.");
      return;
    }
    const viewport = pdfPage.getViewport({ scale: 1 });
    const needle = query.trim().toLowerCase();
    const hits: Point[] = [];
    for (const item of textItems) {
      if (!item.str?.toLowerCase().includes(needle) || !item.transform) continue;
      const [vx, vy] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      hits.push({ x: vx / viewport.width, y: vy / viewport.height });
    }
    setFindHits(hits);
    setFindNote(hits.length ? `${hits.length} match${hits.length === 1 ? "" : "es"} on this page.` : "No matches on this page.");
  }

  function chooseTool(next: MarkupTool) {
    setShowColour(false);
    setShowLineStyle(false);
    setShowShare(false);
    if (next === "sign") {
      setShowSign(true);
      return;
    }
    if (next === "image") {
      imageInput.current?.click();
      return;
    }
    if (next === "attach") {
      attachInput.current?.click();
      return;
    }
    setPendingSign(null);
    setPendingImage(null);
    setTool(next);
  }

  async function onImageFile(file: File) {
    const data = await fileToDataUrl(file);
    const image = new Image();
    image.src = data;
    await image.decode();
    images.current.set(data, image);
    setPendingImage(data);
    setTool("image");
    setMessage("Click the page to place the image.");
  }

  async function onAttachFile(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const item = baseAnnotation("attach", { x: 0.08, y: 0.08, w: 0.04, h: 0.03 }, {
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      fileData: bytesToBase64(bytes),
      text: file.name,
    });
    pushHistory([...annotationsRef.current, item]);
    setSelectedId(item.id);
    setTool("select");
    setMessage(`Attached ${file.name}. Drag the paperclip to place it.`);
  }

  function downloadAttachment(item: Annotation) {
    if (!item.fileData || !item.fileName) return;
    const bytes = Uint8Array.from(atob(item.fileData), (char) => char.charCodeAt(0));
    const blob = new Blob([bytes], { type: item.mimeType || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = item.fileName;
    link.click();
    URL.revokeObjectURL(url);
  }

  const selected = annotations.find((item) => item.id === selectedId) ?? null;

  return (
    <div className="markup-shell">
      <div className="markup-top">
        <div className="markup-bar">
          <div className="markup-title">
            <button className="ghost-btn" onClick={onToggleNav}>Menu</button>
            <button className="ghost-btn" onClick={onLeaveMarkup}>Print & Scan</button>
            <div className="breadcrumb">
              <span className="crumb-root">RSS Print & Markup</span>
              <span className="crumb-sep"> / </span>
              <strong>PDF Markup</strong>
            </div>
          </div>
          <span className="app-rev-pill">{APP_REVISION}</span>
        </div>
        <div className="markup-meta">
          <div className="markup-name-block">
            <div className="field">
              <label htmlFor="markup-name">Document Name</label>
              <input id="markup-name" value={documentName} onChange={(event) => setDocumentName(event.target.value)} placeholder="Example: Switchboard Photo" />
            </div>
            <p className="help">Next file: {filenamePreview || "Type a document name to see the file name"}</p>
          </div>
          <div className="markup-actions">
            <select className="markup-select" defaultValue="" onChange={(event) => {
              const found = recent.find((item) => item.id === event.target.value);
              if (found) void loadDocument(found);
            }}>
              <option value="">Recent documents</option>
              {recent.map((item) => <option key={item.id} value={item.id}>{item.filename}</option>)}
            </select>
            {phoneCaptureEnabled ? (
              <button className="tool-btn" onClick={() => setShowCapture(true)}>Quick Phone Capture (Markup Only)</button>
            ) : null}
          </div>
        </div>

        <div className="markup-toolbar" role="toolbar" aria-label="PDF markup tools">
          {TOOL_GROUPS.map((group) => (
            <div className="markup-tool-section" key={group.label}>
              <span className="markup-tool-group-label">{group.label}</span>
              <div className="markup-tool-row">
                {group.tools.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`markup-tool ${tool === item || (item === "sign" && pendingSign) || (item === "image" && pendingImage) ? "active" : ""}`}
                    aria-label={TOOL_LABELS[item]}
                    aria-pressed={tool === item}
                    onClick={() => chooseTool(item)}
                  >
                    <ToolIcon name={item} />
                    <span>{TOOL_LABELS[item]}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}

          <div className="markup-tool-section">
            <span className="markup-tool-group-label">Style and edit</span>
            <div className="markup-tool-row">
              <div className="markup-pop">
                <button type="button" className={`markup-tool ${showColour ? "active" : ""}`} aria-label="Colour" onClick={() => { setShowColour((value) => !value); setShowLineStyle(false); }}>
                  <span className="colour-dot" style={{ background: color }} />
                  <span>Colour</span>
                </button>
                {showColour ? (
                  <div className="markup-popover" role="dialog" aria-label="Colour">
                    {MARKUP_COLORS.map((item) => (
                      <button key={item.id} type="button" className={`swatch ${color === item.value ? "active" : ""}`} style={{ background: item.value }} aria-label={item.label} title={item.label} onClick={() => { setColor(item.value); updateSelectedText({ color: item.value }); setShowColour(false); }} />
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="markup-pop">
                <button type="button" className={`markup-tool ${showLineStyle ? "active" : ""}`} aria-label="Line style" onClick={() => { setShowLineStyle((value) => !value); setShowColour(false); }}>
                  <ToolIcon name="line" />
                  <span>Line style</span>
                </button>
                {showLineStyle ? (
                  <div className="markup-popover line-style-pop" role="dialog" aria-label="Line style">
                    <label>
                      Thickness
                      <input type="range" min={1} max={16} value={thickness} aria-label="Line thickness" onChange={(event) => { const next = Number(event.target.value); setThickness(next); updateSelectedText({ thickness: next }); }} />
                    </label>
                    <label>
                      Font size
                      <input type="range" min={8} max={36} value={fontSize} aria-label="Font size" onChange={(event) => { const next = Number(event.target.value); setFontSize(next); updateSelectedText({ fontSize: next }); }} />
                    </label>
                    <div className="line-style-choices">
                      {(["solid", "dashed", "dotted"] as LineStyle[]).map((item) => (
                        <button key={item} type="button" className={`tool-btn ${lineStyle === item ? "active" : ""}`} onClick={() => { setLineStyle(item); updateSelectedText({ lineStyle: item }); }}>{item}</button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
              <button type="button" className="markup-tool" aria-label="Undo" onClick={undo}><ToolIcon name="undo" /><span>Undo</span></button>
              <button type="button" className="markup-tool" aria-label="Redo" onClick={redoLast}><ToolIcon name="redo" /><span>Redo</span></button>
              <button type="button" className="markup-tool" aria-label="Copy" onClick={copySelected}><ToolIcon name="copy" /><span>Copy</span></button>
              <button type="button" className="markup-tool" aria-label="Delete" onClick={deleteSelected}><ToolIcon name="delete" /><span>Delete</span></button>
            </div>
          </div>

          <div className="markup-tool-section">
            <span className="markup-tool-group-label">Navigate</span>
            <div className="markup-tool-row">
              <button type="button" className="markup-tool" aria-label="Zoom in" onClick={() => setZoom((value) => Math.min(2.8, Number((value + 0.15).toFixed(2))))}><ToolIcon name="zoomin" /><span>Zoom in</span></button>
              <button type="button" className="markup-tool" aria-label="Zoom out" onClick={() => setZoom((value) => Math.max(0.5, Number((value - 0.15).toFixed(2))))}><ToolIcon name="zoomout" /><span>Zoom out</span></button>
              <button type="button" className="markup-tool" aria-label="Rotate" onClick={() => void rotatePage()}><ToolIcon name="rotate" /><span>Rotate</span></button>
              <button type="button" className={`markup-tool ${showFind ? "active" : ""}`} aria-label="Find" onClick={() => setShowFind((value) => !value)}><ToolIcon name="find" /><span>Find</span></button>
            </div>
          </div>

          <div className="markup-tool-section">
            <span className="markup-tool-group-label">File</span>
            <div className="markup-tool-row">
              <button type="button" className="markup-tool" aria-label="Open" onClick={() => fileInput.current?.click()}><ToolIcon name="open" /><span>Open</span></button>
              <button type="button" className="markup-tool" aria-label="Save" onClick={() => void saveRevision()}><ToolIcon name="save" /><span>Save</span></button>
              <div className="markup-pop">
                <button type="button" className={`markup-tool ${showShare ? "active" : ""}`} aria-label="Share" onClick={() => setShowShare((value) => !value)}><ToolIcon name="share" /><span>Share</span></button>
                {showShare ? (
                  <div className="markup-popover share-pop" role="menu" aria-label="Share">
                    <button type="button" role="menuitem" onClick={() => { setShowShare(false); void withSaved((document) => setMondayId(document.id)); }}>Save to Monday.com</button>
                    <button type="button" role="menuitem" onClick={() => { setShowShare(false); void withSaved((document) => setEmailId(document.id)); }}>Email to Myself</button>
                    <button type="button" role="menuitem" onClick={() => { setShowShare(false); void withSaved((document) => { window.location.href = downloadUrl(document.id); }); }}>Download PDF</button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {showFind ? (
          <div className="find-bar">
            <input value={findQuery} onChange={(event) => void runFind(event.target.value)} placeholder="Find text on this page" aria-label="Find text" />
            <span className="help">{findNote}</span>
          </div>
        ) : null}

        <div className="markup-page-nav">
          <button className="tool-btn" onClick={() => setPage((value) => Math.max(1, value - 1))}>Prev Page</button>
          <button className="tool-btn" onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>Next Page</button>
          <span className="pill">Page {page} of {pageCount}</span>
        </div>

        <input ref={fileInput} type="file" accept={OPEN_FILE_ACCEPT} hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void openIncomingFile(file); }} />
        <input ref={imageInput} type="file" accept="image/png,image/jpeg" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void onImageFile(file); }} />
        <input ref={attachInput} type="file" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void onAttachFile(file); }} />

        {selected?.type === "attach" ? (
          <button className="tool-btn" onClick={() => downloadAttachment(selected)}>Download {selected.fileName}</button>
        ) : null}
        {message ? <p className={/^(Could|Please)|not supported|too large|not a PDF|is empty|scanned/.test(message) ? "error" : "ok"}>{message}</p> : null}
      </div>

      <div ref={wrapRef} className={`canvas-wrap ${dropActive ? "drop-active" : ""} ${tool === "pan" ? "pan-ready" : ""}`} onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDropFile}>
        {dropActive ? <div className="drop-banner">Drop PDF, Word, JPG, or PNG to open</div> : null}
        {pdfBytes ? (
          <div className="page-stage markup-stage">
            <canvas ref={pdfCanvas} />
            <canvas
              className="overlay"
              ref={overlay}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              onDoubleClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                const pos = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
                const hit = hitAnnotation(annotationsRef.current, page, pos, pageSize.current.width);
                if (!hit || (hit.type !== "textbox" && hit.type !== "typetext" && hit.type !== "note")) return;
                beginEdit(hit);
              }}
            />
            {editingId ? (() => {
              const editing = annotations.find((item) => item.id === editingId);
              if (!editing) return null;
              const pagePx = overlay.current?.clientWidth || 800;
              const shownSize = (editing.fontSize ?? fontSize) * (pagePx / Math.max(pageSize.current.width, 1));
              const note = editing.type === "note";
              return (
                <textarea
                  ref={editRef}
                  className={`inline-text-editor ${editing.type === "textbox" ? "boxed" : ""} ${note ? "note" : ""}`}
                  aria-label={note ? "Sticky note" : editing.type === "textbox" ? "Text box" : "Type text"}
                  value={editDraft}
                  style={{
                    left: `${(note ? editing.x + 0.035 : editing.x) * 100}%`,
                    top: `${editing.y * 100}%`,
                    width: `${(note ? 0.28 : Math.max(editing.w, 0.08)) * 100}%`,
                    height: `${(note ? 0.12 : Math.max(editing.h, 0.05)) * 100}%`,
                    color: editing.type === "textbox" || note ? "#111111" : editing.color,
                    border: editing.type === "typetext" ? "0" : undefined,
                    fontSize: `${Math.max(11, shownSize)}px`,
                    borderColor: editing.color,
                    borderStyle: editing.lineStyle === "solid" ? "solid" : editing.lineStyle,
                  }}
                  onChange={(event) => setEditDraft(event.target.value)}
                  onBlur={() => commitEdit()}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      commitEdit();
                    }
                    event.stopPropagation();
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                />
              );
            })() : null}
          </div>
        ) : (
          <button type="button" className={`empty-canvas ${dropActive ? "drop-active" : ""}`} onClick={() => fileInput.current?.click()}>
            <h2>Open a file to mark up</h2>
            <p className="help">{openingFile ? "Opening file…" : "Click or drag a PDF, Word doc, JPG, or PNG here to mark up"}</p>
          </button>
        )}
      </div>

      {showCapture ? <PhoneCapture onCancel={() => setShowCapture(false)} onReady={(bytes) => { setShowCapture(false); void loadBytes(bytes); setMessage("Phone capture opened. Save a revision when the markup is ready."); }} /> : null}
      {emailId ? <EmailModal documentId={emailId} defaultEmail={defaultEmail} onClose={() => setEmailId(null)} /> : null}
      {mondayId ? <MondayModal documentId={mondayId} onClose={() => setMondayId(null)} /> : null}
      {showSign ? (
        <SignatureModal
          onCancel={() => setShowSign(false)}
          onPlace={(draft) => {
            void (async () => {
              const image = new Image();
              image.src = draft.image;
              await image.decode();
              images.current.set(draft.image, image);
              setShowSign(false);
              setPendingSign(draft);
              setTool("sign");
              setMessage("Click the PDF to place the signature.");
            })();
          }}
        />
      ) : null}
    </div>
  );
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.readAsDataURL(file);
  });
}

function ToolIcon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    select: "M5 4l6 16 2-6 6-2z",
    pan: "M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4",
    pen: "M4 20c3-1 5-6 8-9l5-5 2 2-5 5c-3 3-8 5-10 7z",
    highlight: "M4 20h6M14.5 4.5l5 5L9 20H4v-5z",
    underline: "M6 5v8a6 6 0 0012 0V5M5 20h14",
    strikeout: "M5 12h14M8 7h8M8 17h8",
    erase: "M4 15l7-7 8 8-4 4H8zM9 20h11",
    textbox: "M5 6h14v12H5zM8 10h8M8 14h5",
    typetext: "M5 6h14M12 6v12M8 18h8",
    note: "M6 4h9l3 3v13H6zM15 4v3h3",
    box: "M5 5h14v14H5z",
    circle: "M12 5a7 7 0 100 14 7 7 0 000-14z",
    line: "M5 19L19 5",
    arrow: "M5 19L19 5M10 5h9v9",
    cloud: "M7 16a4 4 0 010-8 5 5 0 019-1 4 4 0 011 8H7z",
    sign: "M4 18c4-1 6-7 8-10 1 4 2 7 5 8M3 20h18",
    image: "M4 6h16v12H4zM8 14l3-3 3 3 2-2 3 3",
    attach: "M8 12l6-6a3 3 0 114 4l-8 8a5 5 0 01-7-7l8-8",
    tick: "M5 13l4 4 10-10",
    cross: "M6 6l12 12M18 6L6 18",
    undo: "M9 8H5V4M5 8a8 8 0 11-1 6",
    redo: "M15 8h4V4M19 8a8 8 0 10 1 6",
    copy: "M8 8h10v12H8zM6 16H4V4h12v2",
    delete: "M5 7h14M9 7V5h6v2M8 7l1 12h6l1-12",
    zoomin: "M11 5a6 6 0 100 12 6 6 0 000-12zM20 20l-4-4M11 8v6M8 11h6",
    zoomout: "M11 5a6 6 0 100 12 6 6 0 000-12zM20 20l-4-4M8 11h6",
    rotate: "M4 12a8 8 0 0114-5M18 4v4h-4",
    find: "M11 5a6 6 0 100 12 6 6 0 000-12zM20 20l-4-4",
    open: "M4 8h6l2 2h8v8H4z",
    save: "M6 4h10l4 4v12H6zM9 4v5h6",
    share: "M12 4v10M8 8l4-4 4 4M6 14v6h12v-6",
  };
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name] ?? paths.select} />
    </svg>
  );
}
