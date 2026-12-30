import { appendFileSync, readFileSync, existsSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.0.0";
const ROOT = dirname(fileURLToPath(import.meta.url));
const LOG_PATH = join(ROOT, "bridge.log");

function readJson(path) {
  if (!existsSync(path)) return {};
  const raw = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(raw);
}

function loadConfig() {
  const baked = readJson(join(ROOT, "bridge-config.json"));
  const legacy = readJson(join(ROOT, "config.json"));
  const file = { ...legacy, ...baked };
  return {
    appUrl: String(process.env.APP_URL || file.appUrl || "").replace(/\/$/, ""),
    bridgeSecret: String(process.env.BRIDGE_SECRET || file.bridgeSecret || ""),
    computerName: String(process.env.COMPUTER_NAME || legacy.computerName || file.computerName || os.hostname()),
    printerIp: String(process.env.PRINTER_IP || file.printerIp || "192.168.0.215"),
    appApiKey: String(process.env.APP_API_KEY || file.appApiKey || "").trim(),
  };
}

function log(message) {
  const stamp = new Date().toLocaleTimeString("en-AU", { hour12: false });
  const line = `[${stamp}] ${message}`;
  console.log(line);
  try {
    appendFileSync(LOG_PATH, `${line}\n`);
  } catch {
    // Keep running even if the log file cannot be written.
  }
}

let config;
try {
  config = loadConfig();
} catch (error) {
  const message = error instanceof Error ? error.message : "Could not read the pairing file";
  log(`Startup failed: ${message}`);
  process.exit(1);
}
if (!config.appUrl || !config.bridgeSecret) {
  log("Missing pairing file. Download Office Printer Bridge again from History and Setup.");
  process.exit(1);
}

async function appFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("x-bridge-token", config.bridgeSecret);
  headers.set("BRIDGE_SECRET", config.bridgeSecret);
  headers.set("x-bridge-secret", config.bridgeSecret);
  headers.set("x-bridge-computer", config.computerName);
  if (config.appApiKey) {
    headers.set("x-cursor-app-token", config.appApiKey);
    headers.set("authorization", `Bearer ${config.appApiKey}`);
  } else {
    headers.set("authorization", `Bearer ${config.bridgeSecret}`);
  }
  const response = await fetch(`${config.appUrl}${path}`, { ...options, headers });
  return response;
}

async function heartbeat() {
  const response = await appFetch("/api/bridge/heartbeat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      computerName: config.computerName,
      printerIp: config.printerIp,
      version: VERSION,
    }),
  });
  if (!response.ok) {
    throw new Error(`Heartbeat failed (${response.status})`);
  }
  const data = await response.json();
  if (data.printerIp) config.printerIp = data.printerIp;
}

async function claimJob() {
  const response = await appFetch("/api/bridge/claim", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ computerName: config.computerName }),
  });
  if (!response.ok) throw new Error(`Claim failed (${response.status})`);
  const data = await response.json();
  if (data.printerIp) config.printerIp = data.printerIp;
  return data.job;
}

async function setStatus(jobId, status, error) {
  await appFetch(`/api/bridge/jobs/${jobId}/status`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status, error: error || null, computerName: config.computerName }),
  });
}

function requestRaw(url, { method = "GET", headers = {}, body = null, insecure = false, timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const lib = parsed.protocol === "https:" ? https : http;
    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers,
        rejectUnauthorized: insecure ? false : undefined,
        timeout,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("Printer request timed out"));
    });
    if (body) req.write(body);
    req.end();
  });
}

function u16(value) {
  const buf = Buffer.alloc(2);
  buf.writeUInt16BE(value);
  return buf;
}

function ippAttr(tag, name, value) {
  const nameBuf = Buffer.from(name, "utf8");
  const valueBuf = Buffer.isBuffer(value) ? value : Buffer.from(String(value), "utf8");
  return Buffer.concat([Buffer.from([tag]), u16(nameBuf.length), nameBuf, u16(valueBuf.length), valueBuf]);
}

function ippInteger(name, value) {
  const buf = Buffer.alloc(4);
  buf.writeInt32BE(value);
  return ippAttr(0x21, name, buf);
}

function buildPrintJob(pdf, options, printerUri) {
  const color = options.color === "color" ? "color" : "monochrome";
  const sides = options.sides === "two-sided" ? "two-sided-long-edge" : "one-sided";
  const media = options.paper === "A3" ? "iso_a3_297x420mm" : "iso_a4_210x297mm";
  const copies = Math.min(20, Math.max(1, Number(options.copies) || 1));
  const header = Buffer.alloc(8);
  header.writeUInt8(2, 0);
  header.writeUInt8(0, 1);
  header.writeUInt16BE(0x0002, 2);
  header.writeUInt32BE(1, 4);
  return Buffer.concat([
    header,
    Buffer.from([0x01]),
    ippAttr(0x47, "attributes-charset", "utf-8"),
    ippAttr(0x48, "attributes-natural-language", "en"),
    ippAttr(0x45, "printer-uri", printerUri),
    ippAttr(0x42, "requesting-user-name", "RSS Print"),
    ippAttr(0x49, "document-format", "application/pdf"),
    Buffer.from([0x02]),
    ippInteger("copies", copies),
    ippAttr(0x44, "sides", sides),
    ippAttr(0x44, "print-color-mode", color),
    ippAttr(0x44, "media", media),
    Buffer.from([0x03]),
    pdf,
  ]);
}

async function printPdf(pdf, options) {
  const printerUri = `ipp://${config.printerIp}:631/ipp/print`;
  const payload = buildPrintJob(pdf, options, printerUri);
  const response = await requestRaw(`http://${config.printerIp}:631/ipp/print`, {
    method: "POST",
    headers: {
      "content-type": "application/ipp",
      "content-length": payload.length,
    },
    body: payload,
    timeout: 120000,
  });
  if (response.status >= 400) {
    throw new Error(`Printer did not accept the job (HTTP ${response.status})`);
  }
  if (response.body.length >= 4) {
    const ippStatus = response.body.readUInt16BE(2);
    if (ippStatus > 0x00ff) {
      throw new Error(`Printer returned IPP status 0x${ippStatus.toString(16)}`);
    }
  }
}

function scanXml(options) {
  const paper = options.paper === "A3" ? { w: 3508, h: 4961 } : { w: 2480, h: 3508 };
  const source = options.source === "adf" ? "Feeder" : "Platen";
  const color = options.color === "bw" ? "Grayscale8" : "RGB24";
  return `<?xml version="1.0" encoding="UTF-8"?>
<scan:ScanSettings xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">
  <pwg:Version>2.0</pwg:Version>
  <pwg:ScanRegions>
    <pwg:ScanRegion>
      <pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits>
      <pwg:XOffset>0</pwg:XOffset>
      <pwg:YOffset>0</pwg:YOffset>
      <pwg:Width>${paper.w}</pwg:Width>
      <pwg:Height>${paper.h}</pwg:Height>
    </pwg:ScanRegion>
  </pwg:ScanRegions>
  <pwg:InputSource>${source}</pwg:InputSource>
  <scan:ColorMode>${color}</scan:ColorMode>
  <scan:XResolution>300</scan:XResolution>
  <scan:YResolution>300</scan:YResolution>
  <pwg:DocumentFormat>application/pdf</pwg:DocumentFormat>
  <scan:Intent>Document</scan:Intent>
</scan:ScanSettings>`;
}

async function scannerRequest(path, options = {}) {
  const targets = [
    { base: `http://${config.printerIp}`, insecure: false },
    { base: `https://${config.printerIp}`, insecure: true },
    { base: `https://${config.printerIp}:443`, insecure: true },
  ];
  let lastError = null;
  for (const target of targets) {
    try {
      const response = await requestRaw(`${target.base}${path}`, {
        ...options,
        insecure: target.insecure,
      });
      if (response.status > 0) return { ...response, base: target.base };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Could not reach the office scanner");
}

function jpegToPdf(jpeg) {
  // Minimal single-page PDF wrapping a JPEG. The website stores whatever the printer returns.
  const width = 595;
  const height = 842;
  const objects = [];
  const add = (text) => {
    objects.push(text);
    return objects.length;
  };
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>`);
  const content = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
  add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const imageHeader = `<< /Type /XObject /Subtype /Image /Width 2480 /Height 3508 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`;
  const imageObj = Buffer.concat([
    Buffer.from(imageHeader, "utf8"),
    jpeg,
    Buffer.from("\nendstream", "utf8"),
  ]);
  const parts = [Buffer.from("%PDF-1.4\n", "utf8")];
  const offsets = [0];
  let offset = parts[0].length;
  objects.forEach((obj, index) => {
    const chunk = Buffer.from(`${index + 1} 0 obj\n${obj}\nendobj\n`, "utf8");
    offsets.push(offset);
    parts.push(chunk);
    offset += chunk.length;
  });
  offsets.push(offset);
  const imageChunk = Buffer.concat([
    Buffer.from("5 0 obj\n", "utf8"),
    imageObj,
    Buffer.from("\nendobj\n", "utf8"),
  ]);
  parts.push(imageChunk);
  offset += imageChunk.length;
  const xrefStart = offset;
  let xref = `xref\n0 6\n0000000000 65535 f \n`;
  for (let i = 1; i <= 5; i += 1) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  parts.push(Buffer.from(xref, "utf8"));
  return Buffer.concat(parts);
}

async function scanPdf(options) {
  const xml = scanXml(options);
  const created = await scannerRequest("/eSCL/ScanJobs", {
    method: "POST",
    headers: {
      "content-type": "text/xml",
      "content-length": Buffer.byteLength(xml),
    },
    body: xml,
    timeout: 30000,
  });
  if (created.status !== 201 && created.status !== 200) {
    throw new Error(`Scanner did not start the job (HTTP ${created.status})`);
  }
  const location = created.headers.location;
  if (!location) throw new Error("Scanner did not return a job location");
  const jobUrl = location.startsWith("http") ? location : `${created.base}${location}`;
  const nextUrl = `${jobUrl.replace(/\/$/, "")}/NextDocument`;
  const pages = [];
  let waiting = 0;
  while (waiting < 60 && pages.length < 50) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const page = await requestRaw(nextUrl, {
      insecure: nextUrl.startsWith("https:"),
      timeout: 60000,
    });
    if (page.status === 503) {
      waiting += 1;
      continue;
    }
    if (page.status === 404) {
      if (pages.length) break;
      waiting += 1;
      continue;
    }
    if (page.status !== 200) {
      throw new Error(`Scanner download failed (HTTP ${page.status})`);
    }
    pages.push(page);
    waiting = 0;
    if (options.source !== "adf") break;
  }
  if (!pages.length) throw new Error("The scanner did not return a page. Check the paper and try again.");
  const first = pages[0].body;
  if (first.slice(0, 4).toString() === "%PDF") return first;
  if (first[0] === 0xff && first[1] === 0xd8) return jpegToPdf(first);
  throw new Error("The scanner returned a file the bridge could not read.");
}

async function downloadJobPdf(jobId) {
  const response = await appFetch(`/api/bridge/jobs/${jobId}/file`);
  if (!response.ok) throw new Error("Could not download the PDF for this job");
  return Buffer.from(await response.arrayBuffer());
}

async function uploadScan(jobId, pdf) {
  const response = await appFetch(`/api/bridge/jobs/${jobId}/complete`, {
    method: "POST",
    headers: { "content-type": "application/pdf" },
    body: pdf,
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Could not upload the scan (${response.status}) ${text}`);
  }
}

async function runJob(job) {
  log(`Got ${job.jobType} job for "${job.documentName}"`);
  try {
    if (job.jobType === "print") {
      await setStatus(job.id, "printing");
      const pdf = await downloadJobPdf(job.id);
      await printPdf(pdf, job.options || {});
      await setStatus(job.id, "done");
      log("Print finished");
      return;
    }
    if (job.jobType === "scan") {
      await setStatus(job.id, "scanning");
      const pdf = await scanPdf(job.options || {});
      await uploadScan(job.id, pdf);
      log("Scan uploaded");
      return;
    }
    if (job.jobType === "copy") {
      await setStatus(job.id, "scanning");
      const pdf = await scanPdf(job.options || {});
      await uploadScan(job.id, pdf);
      await setStatus(job.id, "printing");
      await printPdf(pdf, job.options || {});
      await setStatus(job.id, "done");
      log("Copy finished");
      return;
    }
    throw new Error(`Unknown job type ${job.jobType}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Job failed";
    log(`Job error: ${message}`);
    await setStatus(job.id, "error", message).catch(() => undefined);
  }
}

async function loop() {
  log(`RSS Office Printer Bridge starting as ${config.computerName}`);
  log(`Website: ${config.appUrl}`);
  log(`Printer: ${config.printerIp}`);
  while (true) {
    try {
      await heartbeat();
      const job = await claimJob();
      if (job) await runJob(job);
    } catch (error) {
      log(error instanceof Error ? error.message : "Bridge loop error");
    }
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }
}

loop().catch((error) => {
  log(error instanceof Error ? error.message : "Bridge stopped");
  process.exit(1);
});
