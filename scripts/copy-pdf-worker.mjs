import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs");
const to = join(root, "public/pdf.worker.min.mjs");
await mkdir(join(root, "public"), { recursive: true });
await copyFile(from, to);
console.log("copied pdf worker");
