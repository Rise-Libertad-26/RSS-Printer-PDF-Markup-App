"use client";

import { PDFDocument } from "pdf-lib";
import { useEffect, useRef, useState } from "react";

const A4_RATIO = 1 / 1.414;

function laplacianVariance(image: ImageData): number {
  const { data, width, height } = image;
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    gray[p] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  }
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const value =
        gray[i - width] + gray[i + width] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += value;
      sumSq += value * value;
      count += 1;
    }
  }
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

function enhance(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    const boosted = gray < 140 ? Math.max(0, gray - 25) : Math.min(255, gray + 30);
    data[i] = data[i + 1] = data[i + 2] = boosted;
  }
  ctx.putImageData(image, 0, 0);
}

export function PhoneCapture({
  onCancel,
  onReady,
}: {
  onCancel: () => void;
  onReady: (pdf: Uint8Array) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const [pages, setPages] = useState<string[]>([]);
  const [message, setMessage] = useState("Align paper inside the frame · Hold flat · Good lighting");
  const [cameraError, setCameraError] = useState("");

  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      })
      .then((media) => {
        stream = media;
        if (videoRef.current) {
          videoRef.current.srcObject = media;
          void videoRef.current.play();
        }
      })
      .catch(() => {
        setCameraError("Camera could not start. Use the photo button below, or the office scanner.");
      });
    return () => {
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    function layout() {
      const stage = stageRef.current;
      if (!stage) return;
      const width = stage.clientWidth;
      const height = stage.clientHeight || width * 1.2;
      let frameHeight = height * 0.82;
      let frameWidth = frameHeight * A4_RATIO;
      if (frameWidth > width * 0.86) {
        frameWidth = width * 0.86;
        frameHeight = frameWidth / A4_RATIO;
      }
      setFrame({
        left: (width - frameWidth) / 2,
        top: (height - frameHeight) / 2,
        width: frameWidth,
        height: frameHeight,
      });
    }
    layout();
    window.addEventListener("resize", layout);
    return () => window.removeEventListener("resize", layout);
  }, []);

  function acceptCanvas(canvas: HTMLCanvasElement) {
    if (canvas.width < 700 || canvas.height < 980) {
      setMessage("That photo is too small. Move closer, or use the office scanner.");
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const sample = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (laplacianVariance(sample) < 40) {
      setMessage("That photo is too blurry. Hold still, use good lighting, or use the office scanner.");
      return;
    }
    enhance(ctx, canvas.width, canvas.height);
    setPages((current) => [...current, canvas.toDataURL("image/jpeg", 0.9)]);
    setMessage("Page saved. Snap another page, or make the PDF.");
  }

  function snap() {
    const video = videoRef.current;
    const stage = stageRef.current;
    if (!video || !stage || !video.videoWidth) {
      setMessage("Wait for the camera, then try again.");
      return;
    }
    const scaleX = video.videoWidth / stage.clientWidth;
    const scaleY = video.videoHeight / stage.clientHeight;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(frame.width * scaleX);
    canvas.height = Math.round(frame.height * scaleY);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(
      video,
      frame.left * scaleX,
      frame.top * scaleY,
      canvas.width,
      canvas.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    acceptCanvas(canvas);
  }

  async function fromFile(file: File) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    const targetRatio = A4_RATIO;
    let cropWidth = image.width;
    let cropHeight = cropWidth / targetRatio;
    if (cropHeight > image.height) {
      cropHeight = image.height;
      cropWidth = cropHeight * targetRatio;
    }
    canvas.width = Math.round(cropWidth);
    canvas.height = Math.round(cropHeight);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(
      image,
      (image.width - cropWidth) / 2,
      (image.height - cropHeight) / 2,
      cropWidth,
      cropHeight,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    URL.revokeObjectURL(url);
    acceptCanvas(canvas);
  }

  async function finish() {
    if (!pages.length) {
      setMessage("Snap at least one page first.");
      return;
    }
    const pdf = await PDFDocument.create();
    for (const page of pages) {
      const bytes = await fetch(page).then((response) => response.arrayBuffer());
      const jpg = await pdf.embedJpg(bytes);
      const a4 = pdf.addPage([595.28, 841.89]);
      a4.drawImage(jpg, { x: 0, y: 0, width: 595.28, height: 841.89 });
    }
    onReady(await pdf.save());
  }

  return (
    <div className="modal-backdrop">
      <div className="modal" style={{ width: "min(720px, 100%)" }}>
        <h2>Quick Site Markup Only</h2>
        <p className="help">use the Office Scanner for formal records</p>
        <p className="help">Align paper inside the frame · Hold flat · Good lighting</p>
        <div className="capture-stage" ref={stageRef} style={{ minHeight: 360 }}>
          <video ref={videoRef} playsInline muted />
          <div
            className="a4-frame"
            style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
          />
        </div>
        {cameraError ? <p className="error">{cameraError}</p> : null}
        <p className="status-line">{message}</p>
        <p className="help">{pages.length} page{pages.length === 1 ? "" : "s"} ready</p>
        <button className="big-btn" onClick={snap}>Snap Page</button>
        <div className="field" style={{ marginTop: 10 }}>
          <label htmlFor="capture-file">Or choose a photo</label>
          <input
            id="capture-file"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void fromFile(file);
            }}
          />
        </div>
        <button className="big-btn green" onClick={() => void finish()}>Open in PDF Editor</button>
        <button className="ghost-btn" style={{ width: "100%", marginTop: 8 }} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
