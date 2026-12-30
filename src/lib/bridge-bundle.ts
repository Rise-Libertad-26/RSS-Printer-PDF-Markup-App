import { readFile } from "node:fs/promises";
import { join } from "node:path";
import JSZip from "jszip";
import { APP_REVISION } from "./revision";

export const BRIDGE_ZIP_FILES = [
  "Install-RSS-Printer-Bridge.bat",
  "install.js",
  "Uninstall-RSS-Printer-Bridge.bat",
  "uninstall.js",
  "bridge.js",
  "package.json",
  "README.txt",
] as const;

export const BRIDGE_ZIP_REQUIRED = [
  "Install-RSS-Printer-Bridge.bat",
  "install.js",
  "Uninstall-RSS-Printer-Bridge.bat",
  "uninstall.js",
  "bridge.js",
  "bridge-config.json",
  "package.json",
  "README.txt",
  "app-revision.txt",
] as const;

function perthStamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Perth",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "00";
  return `${value("year")}${value("month")}${value("day")}-${value("hour")}${value("minute")}${value("second")}`;
}

export function revisionSlug(revision = APP_REVISION) {
  return revision.replace(/\s+/g, "");
}

export function bridgeZipFilename(pairingId: string, date = new Date()) {
  const suffix = pairingId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toLowerCase() || "pair";
  return `RSS-Printer-Bridge-${revisionSlug()}-${perthStamp(date)}-${suffix}.zip`;
}

function withRevision(contents: Buffer) {
  return contents.toString("utf8").replaceAll("__APP_REVISION__", APP_REVISION);
}

export async function listBridgeZipEntries(zipBytes: Uint8Array) {
  const zip = await JSZip.loadAsync(zipBytes);
  const entries: { name: string; size: number; dir: boolean }[] = [];
  for (const name of Object.keys(zip.files).sort()) {
    const entry = zip.files[name];
    const data = entry.dir ? new Uint8Array() : await entry.async("uint8array");
    entries.push({ name, size: data.length, dir: entry.dir });
  }
  return entries;
}

export async function assertBridgeZipLayout(zipBytes: Uint8Array) {
  const zip = await JSZip.loadAsync(zipBytes);
  const names = Object.keys(zip.files);
  for (const name of names) {
    if (name.includes("/") || name.includes("\\") || zip.files[name].dir) {
      throw new Error(`Bridge zip entry ${name} is not a root file`);
    }
    if (name.toLowerCase().endsWith(".ps1")) {
      throw new Error(`Bridge zip must not contain PowerShell files: ${name}`);
    }
  }
  for (const required of BRIDGE_ZIP_REQUIRED) {
    const entry = zip.file(required);
    if (!entry) {
      throw new Error(`Bridge zip is missing ${required} at the zip root`);
    }
    const data = await entry.async("uint8array");
    if (!data.length) {
      throw new Error(`Bridge zip entry ${required} is empty`);
    }
  }
}

export function cleanAppApiKey(value: unknown): string {
  if (typeof value !== "string") return "";
  const key = value.trim();
  if (!key || key.length > 512 || /[\r\n\0]/.test(key)) return "";
  return key;
}

export async function buildBridgeZip(token: string, appUrl: string, appApiKey = ""): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const file of BRIDGE_ZIP_FILES) {
    const contents = await readFile(join(process.cwd(), "bridge", file));
    if (!contents.length) {
      throw new Error(`Bridge file ${file} is empty`);
    }
    const payload =
      file.endsWith(".bat") || file.endsWith(".txt")
        ? withRevision(contents)
        : contents;
    zip.file(file, payload, { createFolders: false });
  }
  zip.file("app-revision.txt", `${APP_REVISION}\n`, { createFolders: false });
  zip.file(
    "bridge-config.json",
    `${JSON.stringify(
      {
        appUrl,
        printerIp: "192.168.0.215",
        bridgeSecret: token,
        ...(appApiKey ? { appApiKey } : {}),
      },
      null,
      2,
    )}\n`,
    { createFolders: false },
  );
  const zipBytes = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
    platform: "DOS",
    streamFiles: false,
  });
  await assertBridgeZipLayout(zipBytes);
  return zipBytes;
}
