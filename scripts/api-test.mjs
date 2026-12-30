import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const base = process.env.APP_URL || "http://127.0.0.1:3000";
const secret = process.env.BRIDGE_SECRET || "dev-bridge-secret";

async function makePdf(text) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText(text, { x: 50, y: 780, size: 18, font, color: rgb(0, 0, 0) });
  return Buffer.from(await pdf.save());
}

async function json(path, init = {}) {
  const headers = new Headers(init.headers || {});
  if (init.body && typeof init.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const response = await fetch(`${base}${path}`, { ...init, headers });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(`${path} ${response.status} ${JSON.stringify(data)}`);
  }
  return data;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const pdf = await makePdf("RSS test page");
const stamp = Date.now().toString().slice(-6);
const photoName = `Switchboard Photo ${stamp}`;
const docketName = `Delivery Docket ${stamp}`;

const bad = await fetch(`${base}/api/documents`, {
  method: "POST",
  headers: { "x-document-name": "Scan 1", "content-type": "application/pdf" },
  body: pdf,
});
assert(bad.status === 400, "generic Scan 1 names must be blocked");

const saved1 = await json("/api/documents", {
  method: "POST",
  headers: { "x-document-name": photoName, "content-type": "application/pdf" },
  body: pdf,
});
assert(saved1.document.revision === 1, "first save should be Rev1");
assert(new RegExp(`${photoName} - \\d{2}-\\d{2}-\\d{4} - Rev1\\.pdf`).test(saved1.document.filename), "filename convention");
assert(saved1.document.filename.includes("27-12-2026") || /\d{2}-\d{2}-\d{4}/.test(saved1.document.filename), "AWST date format");

const saved2 = await json("/api/documents", {
  method: "POST",
  headers: {
    "x-document-name": photoName,
    "x-document-source": "markup",
    "content-type": "application/pdf",
  },
  body: pdf,
});
assert(saved2.document.revision === 2, "second save should be Rev2");

const preview = await json(`/api/naming/preview?name=${encodeURIComponent(photoName)}`);
assert(preview.revision === 3, "preview should show next revision");
assert(preview.filename.includes("Rev3.pdf"), "preview filename");

const heartbeat = await fetch(`${base}/api/bridge/heartbeat`, {
  method: "POST",
  headers: { "content-type": "application/json", BRIDGE_SECRET: secret },
  body: JSON.stringify({ computerName: "Matt's PC", printerIp: "192.168.0.215" }),
});
assert(heartbeat.ok, "heartbeat should succeed");

const denied = await fetch(`${base}/api/bridge/heartbeat`, {
  method: "POST",
  headers: { "content-type": "application/json", BRIDGE_SECRET: "wrong" },
  body: JSON.stringify({ computerName: "Matt's PC" }),
});
assert(denied.status === 401, "wrong bridge secret must fail");

for (let i = 0; i < 20; i += 1) {
  const leftover = await json("/api/bridge/claim", {
    method: "POST",
    headers: { BRIDGE_SECRET: secret },
    body: JSON.stringify({ computerName: "Drain PC" }),
  });
  if (!leftover.job) break;
  await json(`/api/bridge/jobs/${leftover.job.id}/status`, {
    method: "POST",
    headers: { BRIDGE_SECRET: secret },
    body: JSON.stringify({ status: "done", computerName: "Drain PC" }),
  });
}

const printJob = await json("/api/jobs/print", {
  method: "POST",
  body: JSON.stringify({
    documentName: photoName,
    documentId: saved2.document.id,
    color: "bw",
    sides: "one-sided",
    paper: "A4",
    copies: 1,
  }),
});
assert(printJob.job.status === "queued", "print job queued");
assert(printJob.document.revision === 3, "print increments revision");

const [claimA, claimB] = await Promise.all([
  json("/api/bridge/claim", {
    method: "POST",
    headers: { BRIDGE_SECRET: secret },
    body: JSON.stringify({ computerName: "Matt's PC" }),
  }),
  json("/api/bridge/claim", {
    method: "POST",
    headers: { BRIDGE_SECRET: secret },
    body: JSON.stringify({ computerName: "Darren's PC" }),
  }),
]);
const claimed = [claimA.job, claimB.job].filter(Boolean);
assert(claimed.length === 1, "only one bridge can claim the job");
assert(claimed[0].id === printJob.job.id, "claimed the queued print job");

const claimedBy = claimA.job ? "Matt's PC" : "Darren's PC";
const file = await fetch(`${base}/api/bridge/jobs/${printJob.job.id}/file`, {
  headers: { BRIDGE_SECRET: secret, "x-bridge-computer": claimedBy },
});
assert(file.ok, "bridge can download print PDF");

const otherZipEarly = await fetch(`${base}/api/bridge/download`);
assert(otherZipEarly.ok, "second pairing download works");
const { default: JSZipEarly } = await import("jszip");
const otherArchiveEarly = await JSZipEarly.loadAsync(Buffer.from(await otherZipEarly.arrayBuffer()));
const otherBakedEarly = JSON.parse(await otherArchiveEarly.file("bridge-config.json").async("string"));
const stolen = await fetch(`${base}/api/bridge/jobs/${printJob.job.id}/file`, {
  headers: { BRIDGE_SECRET: otherBakedEarly.bridgeSecret, "x-bridge-computer": claimedBy },
});
assert(stolen.status === 404, "another pairing cannot download a claimed print file");

await json(`/api/bridge/jobs/${printJob.job.id}/status`, {
  method: "POST",
  headers: { BRIDGE_SECRET: secret },
  body: JSON.stringify({ status: "printing", computerName: claimedBy }),
});
await json(`/api/bridge/jobs/${printJob.job.id}/status`, {
  method: "POST",
  headers: { BRIDGE_SECRET: secret },
  body: JSON.stringify({ status: "done", computerName: claimedBy }),
});

const scanJob = await json("/api/jobs/scan", {
  method: "POST",
  body: JSON.stringify({
    documentName: docketName,
    source: "platen",
    color: "color",
    paper: "A4",
  }),
});
const scanClaim = await json("/api/bridge/claim", {
  method: "POST",
  headers: { BRIDGE_SECRET: secret },
  body: JSON.stringify({ computerName: "Darren's PC" }),
});
assert(scanClaim.job?.id === scanJob.job.id, "scan job claimed");
const complete = await fetch(`${base}/api/bridge/jobs/${scanJob.job.id}/complete`, {
  method: "POST",
  headers: { BRIDGE_SECRET: secret, "content-type": "application/pdf", "x-bridge-computer": "Darren's PC" },
  body: pdf,
});
const completeData = await complete.json();
assert(complete.ok, "scan upload should succeed");
assert(completeData.document.filename.includes(docketName), "scan saved with document name");
assert(completeData.document.revision === 1, "first scan is Rev1");

const zip = await fetch(`${base}/api/bridge/download`);
assert(zip.ok, "bridge download works");
assert((zip.headers.get("content-type") || "").includes("zip"), "download is a zip");
const zipName = zip.headers.get("content-disposition") || "";
assert(
  /filename="RSS-Printer-Bridge-Rev11-\d{8}-\d{6}-[a-z0-9]{8}\.zip"/.test(zipName),
  `download filename should be unique, got ${zipName}`,
);
const zipAgain = await fetch(`${base}/api/bridge/download`);
assert(zipAgain.ok, "second bridge download works");
const zipNameAgain = zipAgain.headers.get("content-disposition") || "";
assert(zipNameAgain !== zipName, "each download gets a fresh unique filename");
assert(
  /filename="RSS-Printer-Bridge-Rev11-\d{8}-\d{6}-[a-z0-9]{8}\.zip"/.test(zipNameAgain),
  `second download filename should be unique, got ${zipNameAgain}`,
);
const zipBytes = Buffer.from(await zip.arrayBuffer());
const { default: JSZip } = await import("jszip");
const archive = await JSZip.loadAsync(zipBytes);
assert(archive.file("Install-RSS-Printer-Bridge.bat"), "zip includes the Windows installer");
assert(archive.file("install.js"), "zip includes the Node installer");
assert(archive.file("Uninstall-RSS-Printer-Bridge.bat"), "zip includes the uninstaller");
assert(archive.file("uninstall.js"), "zip includes the Node uninstaller");
assert(archive.file("bridge.js"), "zip includes bridge.js");
assert(archive.file("package.json"), "zip includes package.json");
assert(!Object.keys(archive.files).some((name) => name.toLowerCase().endsWith(".ps1")), "zip contains no PowerShell files");
const installerBat = await archive.file("Install-RSS-Printer-Bridge.bat").async("string");
const installerJs = await archive.file("install.js").async("string");
assert(installerBat.includes("pause"), "installer window stays open");
assert(installerBat.includes("install.js"), "installer bat calls install.js");
assert(!/powershell/i.test(installerBat), "installer bat does not call PowerShell");
assert(installerJs.includes("CONNECTED & RUNNING"), "installer prints a clear success summary");
assert(installerJs.includes("bridge.log"), "installer writes bridge.log");
assert(installerJs.includes("App API Key"), "installer explains a Private app API key");
assert(!installerJs.includes("needs to be set to Public"), "installer does not insist the app be Public");
assert(installerJs.includes("https://cursor.com/dashboard/apps/print-markup.apps.grok.bot"), "installer opens the app settings page");
assert(installerJs.includes("Rev 11"), "installer banner prints Rev 11");
assert(installerJs.includes("RSS-Printer-Bridge-App"), "installer uses a unique Rev 11 folder");
assert(archive.file("app-revision.txt"), "zip includes the app revision");
assert((await archive.file("app-revision.txt").async("string")).includes("Rev 11"), "zip revision is Rev 11");
assert(!/[^\x00-\x7F]/.test(installerBat), "installer bat stays ASCII-safe");
const baked = JSON.parse(await archive.file("bridge-config.json").async("string"));
assert(
  baked.appUrl === base || baked.appUrl === "http://localhost:3000" || baked.appUrl === "http://127.0.0.1:3000",
  `pairing file uses this app's own address, got ${baked.appUrl}`,
);
assert(baked.printerIp === "192.168.0.215", "pairing file has the Brother printer IP");
assert(/^[0-9a-f]{64}$/.test(baked.bridgeSecret), "pairing file has a 32-byte token");

const pairedHeartbeat = await fetch(`${base}/api/bridge/heartbeat`, {
  method: "POST",
  headers: { "content-type": "application/json", BRIDGE_SECRET: baked.bridgeSecret },
  body: JSON.stringify({ computerName: "Paired Office PC", printerIp: "192.168.0.215" }),
});
assert(pairedHeartbeat.ok, "baked pairing token can heartbeat");

const tokenHeaderHeartbeat = await fetch(`${base}/api/bridge/heartbeat`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: "Bearer private-app-placeholder",
    "x-bridge-token": baked.bridgeSecret,
  },
  body: JSON.stringify({ computerName: "Paired Office PC", printerIp: "192.168.0.215" }),
});
assert(tokenHeaderHeartbeat.ok, "X-Bridge-Token works even when Authorization carries a different key");

const keyedZip = await fetch(`${base}/api/bridge/download`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ appApiKey: "private-app-placeholder" }),
});
assert(keyedZip.ok, "bridge download accepts an optional Private App API Key");
const keyedArchive = await JSZip.loadAsync(Buffer.from(await keyedZip.arrayBuffer()));
const keyedConfig = JSON.parse(await keyedArchive.file("bridge-config.json").async("string"));
assert(keyedConfig.appApiKey === "private-app-placeholder", "pairing file stores the optional App API Key");
assert(/^[0-9a-f]{64}$/.test(keyedConfig.bridgeSecret), "keyed download still includes a pairing token");

const pairedClaim = await fetch(`${base}/api/bridge/claim`, {
  method: "POST",
  headers: { "content-type": "application/json", BRIDGE_SECRET: baked.bridgeSecret },
  body: JSON.stringify({ computerName: "Paired Office PC" }),
});
assert(pairedClaim.ok, "baked pairing token can claim jobs");

const statusAfterPair = await json("/api/status");
assert(statusAfterPair.revision === "Rev 11", "status reports Rev 11");
const pairing = statusAfterPair.pairings.find((item) => item.computerName === "Paired Office PC");
assert(pairing, "paired office PC appears in status");

const revoked = await json(`/api/bridge/pairings/${pairing.id}/revoke`, { method: "POST" });
assert(revoked.ok, "pairing can be revoked");

const revokedHeartbeat = await fetch(`${base}/api/bridge/heartbeat`, {
  method: "POST",
  headers: { "content-type": "application/json", BRIDGE_SECRET: baked.bridgeSecret },
  body: JSON.stringify({ computerName: "Paired Office PC" }),
});
assert(revokedHeartbeat.status === 401, "revoked pairing token is rejected");

const email = await json("/api/email", {
  method: "POST",
  body: JSON.stringify({ documentId: saved1.document.id, email: "dev@example.com" }),
});
assert(email.configured === false, "email reports not configured without secrets");

const foreignEmail = await fetch(`${base}/api/email`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ documentId: saved1.document.id, email: "someone-else@example.com" }),
});
assert(foreignEmail.status === 403, "email cannot send to another address");

const monday = await json("/api/monday/boards");
assert(monday.configured === false, "monday reports not configured without token");

const visitor = { "x-dev-viewer-email": "visitor@example.com" };
const visitorStatus = await fetch(`${base}/api/status`, { headers: visitor });
const visitorStatusBody = await visitorStatus.json();
assert(visitorStatus.ok, "non-staff status still answers");
assert(visitorStatusBody.ok === true && visitorStatusBody.revision === "Rev 11", "non-staff status returns revision only");
assert(visitorStatusBody.settings == null && visitorStatusBody.bridges == null && visitorStatusBody.pairings == null, "non-staff status hides printer and bridge details");
assert(visitorStatusBody.viewer == null, "non-staff status hides viewer details");

const visitorMonday = await fetch(`${base}/api/monday/boards`, { headers: visitor });
assert(visitorMonday.status === 403, "non-staff cannot list Monday boards");
const visitorItems = await fetch(`${base}/api/monday/items?boardId=1`, { headers: visitor });
assert(visitorItems.status === 403, "non-staff cannot list Monday items");
const visitorMondaySave = await fetch(`${base}/api/monday/save`, {
  method: "POST",
  headers: { ...visitor, "content-type": "application/json" },
  body: JSON.stringify({ documentId: saved1.document.id, itemId: "1" }),
});
assert(visitorMondaySave.status === 403, "non-staff cannot save to Monday");

const visitorPrint = await fetch(`${base}/api/jobs/print`, {
  method: "POST",
  headers: { ...visitor, "content-type": "application/json" },
  body: JSON.stringify({ documentName: "Visitor Print", documentId: saved1.document.id }),
});
assert(visitorPrint.status === 403, "non-staff cannot queue a print job");
const visitorScan = await fetch(`${base}/api/jobs/scan`, {
  method: "POST",
  headers: { ...visitor, "content-type": "application/json" },
  body: JSON.stringify({ documentName: "Visitor Scan" }),
});
assert(visitorScan.status === 403, "non-staff cannot queue a scan job");
const visitorJob = await fetch(`${base}/api/jobs/${printJob.job.id}`, { headers: visitor });
assert(visitorJob.status === 403, "non-staff cannot read job status");

console.log("API tests passed");
console.log(saved1.document.filename);
console.log(saved2.document.filename);
console.log(printJob.document.filename);
