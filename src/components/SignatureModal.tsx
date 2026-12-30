"use client";

import { useEffect, useRef, useState } from "react";
import { perthDate } from "@/lib/naming";

type SignMode = "type" | "draw";

export type SignatureDraft = {
  image: string;
  text: string;
  includeDate: boolean;
  dateText: string;
};

function signatureFontFamily() {
  const probe = document.createElement("span");
  probe.style.fontFamily = "var(--font-signature), cursive";
  document.body.appendChild(probe);
  const family = getComputedStyle(probe).fontFamily || "cursive";
  probe.remove();
  return family;
}

export async function renderSignaturePng(options: {
  mode: SignMode;
  name: string;
  includeDate: boolean;
  drawn?: string;
}): Promise<string> {
  const dateText = perthDate();
  const width = 900;
  const height = options.includeDate ? 280 : 220;
  const scale = 3;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare the signature.");
  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, width, height);

  if (options.mode === "draw" && options.drawn) {
    const image = await loadImage(options.drawn);
    const maxH = options.includeDate ? 190 : 200;
    const ratio = Math.min((width - 40) / image.width, maxH / image.height);
    const drawW = image.width * ratio;
    const drawH = image.height * ratio;
    ctx.drawImage(image, (width - drawW) / 2, 16, drawW, drawH);
  } else {
    const family = signatureFontFamily();
    try {
      await document.fonts.load(`72px ${family}`);
    } catch {
      await document.fonts.ready;
    }
    ctx.fillStyle = "#111111";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let fontSize = 78;
    ctx.font = `${fontSize}px ${family}`;
    while (fontSize > 36 && ctx.measureText(options.name).width > width - 48) {
      fontSize -= 2;
      ctx.font = `${fontSize}px ${family}`;
    }
    ctx.fillText(options.name, width / 2, options.includeDate ? 108 : 112);
  }

  if (options.includeDate) {
    ctx.fillStyle = "#2c2c2c";
    ctx.font = "28px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(dateText, width / 2, height - 36);
  }

  return trimSignature(canvas).toDataURL("image/png");
}

function trimSignature(source: HTMLCanvasElement) {
  const ctx = source.getContext("2d");
  if (!ctx) return source;
  const { width, height } = source;
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] < 12) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return source;
  const pad = 18;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);
  const trimmed = document.createElement("canvas");
  trimmed.width = maxX - minX + 1;
  trimmed.height = maxY - minY + 1;
  const next = trimmed.getContext("2d");
  if (!next) return source;
  next.drawImage(source, minX, minY, trimmed.width, trimmed.height, 0, 0, trimmed.width, trimmed.height);
  return trimmed;
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read the signature."));
    image.src = src;
  });
}

export function SignatureModal({
  onCancel,
  onPlace,
}: {
  onCancel: () => void;
  onPlace: (draft: SignatureDraft) => void;
}) {
  const [mode, setMode] = useState<SignMode>("type");
  const [name, setName] = useState("");
  const [includeDate, setIncludeDate] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const hasInk = useRef(false);
  const dateText = perthDate();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode !== "draw") return;
    const scale = 2;
    canvas.width = 520 * scale;
    canvas.height = 180 * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.clearRect(0, 0, 520, 180);
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    hasInk.current = false;
  }, [mode]);

  function padPos(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * 520,
      y: ((event.clientY - rect.top) / rect.height) * 180,
    };
  }

  async function place() {
    setError("");
    if (mode === "type" && !name.trim()) {
      setError("Type the name to sign with.");
      return;
    }
    if (mode === "draw" && !hasInk.current) {
      setError("Draw the signature first.");
      return;
    }
    setBusy(true);
    try {
      const drawn = mode === "draw" ? canvasRef.current?.toDataURL("image/png") : undefined;
      const image = await renderSignaturePng({
        mode,
        name: name.trim(),
        includeDate,
        drawn,
      });
      onPlace({
        image,
        text: mode === "type" ? name.trim() : "Drawn signature",
        includeDate,
        dateText,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare the signature.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal sign-modal" onClick={(event) => event.stopPropagation()}>
        <h2>Sign</h2>
        <p className="help">Type a name for a handwritten signature, or draw one. Then place it on the PDF.</p>
        <div className="segment">
          <button className={`choice-btn ${mode === "type" ? "active" : ""}`} onClick={() => setMode("type")}>
            Type Name
          </button>
          <button className={`choice-btn ${mode === "draw" ? "active" : ""}`} onClick={() => setMode("draw")}>
            Draw Signature
          </button>
        </div>
        {mode === "type" ? (
          <>
            <div className="field">
              <label htmlFor="sign-name">Name</label>
              <input
                id="sign-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Example: Matt Willis"
              />
            </div>
            <div className="sign-preview" aria-live="polite">
              <span className="sign-preview-name">{name.trim() || "Your signature"}</span>
              {includeDate ? <span className="sign-preview-date">{dateText}</span> : null}
            </div>
          </>
        ) : (
          <canvas
            ref={canvasRef}
            className="sign-pad"
            onPointerDown={(event) => {
              event.preventDefault();
              const ctx = event.currentTarget.getContext("2d");
              if (!ctx) return;
              drawing.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
              const pos = padPos(event);
              ctx.beginPath();
              ctx.moveTo(pos.x, pos.y);
            }}
            onPointerMove={(event) => {
              if (!drawing.current) return;
              event.preventDefault();
              const ctx = event.currentTarget.getContext("2d");
              if (!ctx) return;
              const pos = padPos(event);
              ctx.lineTo(pos.x, pos.y);
              ctx.stroke();
              hasInk.current = true;
            }}
            onPointerUp={() => {
              drawing.current = false;
            }}
            onPointerCancel={() => {
              drawing.current = false;
            }}
          />
        )}
        <label className="sign-date-toggle">
          <input
            type="checkbox"
            checked={includeDate}
            onChange={(event) => setIncludeDate(event.target.checked)}
          />
          Include today&apos;s Perth date ({dateText})
        </label>
        {error ? <p className="error">{error}</p> : null}
        <div className="sign-actions">
          <button className="ghost-btn" onClick={onCancel}>Cancel</button>
          <button className="big-btn" disabled={busy} onClick={() => void place()}>
            Place Signature
          </button>
        </div>
      </div>
    </div>
  );
}
