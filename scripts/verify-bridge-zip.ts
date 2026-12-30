import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import {
  BRIDGE_ZIP_REQUIRED,
  assertBridgeZipLayout,
  buildBridgeZip,
  listBridgeZipEntries,
} from "../src/lib/bridge-bundle";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function checkSyntax(dir: string, name: string, bytes: Buffer) {
  const path = join(dir, name);
  writeFileSync(path, bytes);
  const checked = spawnSync(process.execPath, ["--check", path], { encoding: "utf8" });
  assert(checked.status === 0, `node --check ${name} failed: ${checked.stderr || checked.stdout}`);
}

async function main() {
  const token = "a".repeat(64);
  const appUrl = "https://print-markup.apps.grok.bot";
  const zipBytes = await buildBridgeZip(token, appUrl);
  const keyedZip = await buildBridgeZip(token, appUrl, "private-app-placeholder");
  const keyed = JSON.parse(await (await JSZip.loadAsync(keyedZip)).file("bridge-config.json")!.async("string")) as { appApiKey?: string };
  assert(keyed.appApiKey === "private-app-placeholder", "optional App API Key is baked into bridge-config.json");
  await assertBridgeZipLayout(zipBytes);

  const zipDir = mkdtempSync(join(tmpdir(), "rss-bridge-zip-file-"));
  const zipPath = join(zipDir, "RSS-Printer-Bridge-Rev12.zip");
  writeFileSync(zipPath, zipBytes);

  const pythonCheck = spawnSync(
    "python3",
    [
      "-c",
      "import sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); bad=z.testzip(); assert bad is None, bad; names=z.namelist(); print('\\n'.join(names)); assert all('/' not in n and '\\\\' not in n for n in names); assert not any(n.lower().endswith('.ps1') for n in names)",
      zipPath,
    ],
    { encoding: "utf8" },
  );
  assert(pythonCheck.status === 0, `python zipfile check failed: ${pythonCheck.stderr || pythonCheck.stdout}`);
  console.log("python zipfile namelist:");
  for (const name of pythonCheck.stdout.trim().split("\n")) {
    console.log(`  ${name}`);
  }

  const unzipTest = spawnSync("unzip", ["-t", zipPath], { encoding: "utf8" });
  assert(unzipTest.status === 0, `unzip -t failed: ${unzipTest.stderr || unzipTest.stdout}`);
  const unzipList = spawnSync("unzip", ["-l", zipPath], { encoding: "utf8" });
  assert(unzipList.status === 0, `unzip -l failed: ${unzipList.stderr || unzipList.stdout}`);
  console.log(unzipList.stdout.trim());
  for (const name of BRIDGE_ZIP_REQUIRED) {
    assert(unzipList.stdout.includes(name), `unzip -l is missing ${name}`);
  }
  assert(!/\.ps1\b/i.test(unzipList.stdout), "unzip -l must not list any .ps1 file");

  const entries = await listBridgeZipEntries(zipBytes);
  console.log("Rev 12 zip entries:");
  for (const entry of entries) {
    console.log(`  ${entry.name} (${entry.size} bytes)`);
  }

  assert(
    entries.every((entry) => !entry.name.toLowerCase().endsWith(".ps1")),
    "zip must contain zero .ps1 files",
  );

  const zip = await JSZip.loadAsync(zipBytes);
  const bat = await zip.file("Install-RSS-Printer-Bridge.bat")?.async("string");
  const installJs = await zip.file("install.js")?.async("string");
  assert(bat, "Install-RSS-Printer-Bridge.bat is missing");
  assert(installJs, "install.js is missing");
  assert(bat.includes("%~dp0install.js"), "bat must call install.js beside itself");
  assert(bat.includes("bridge.js"), "bat must check bridge.js");
  assert(bat.includes("bridge-config.json"), "bat must check bridge-config.json");
  assert(!/powershell/i.test(bat), "bat must not call PowerShell");
  assert(installJs.includes("bridge.js"), "install.js must copy bridge.js");
  assert(installJs.includes("bridge-config.json"), "install.js must copy bridge-config.json");
  assert(installJs.includes("Rev 12"), "install.js banner must print Rev 12");
  assert(installJs.includes("x-bridge-token"), "install.js sends X-Bridge-Token");
  assert(installJs.includes("x-cursor-app-token"), "install.js can send the Private app API key");
  const bridgeJs = await zip.file("bridge.js")?.async("string");
  assert(bridgeJs?.includes("x-bridge-token"), "bridge.js sends X-Bridge-Token");
  assert(bridgeJs?.includes("x-cursor-app-token"), "bridge.js can send the Private app API key");
  assert(installJs.includes("App API Key"), "install.js explains the Private app API key");

  for (const name of BRIDGE_ZIP_REQUIRED) {
    const entry = entries.find((item) => item.name === name);
    assert(entry && !entry.dir && entry.size > 0, `${name} must exist at the zip root and be non-empty`);
    assert(!name.includes("/"), `${name} must not be nested`);
  }

  const configBytes = await zip.file("bridge-config.json")!.async("uint8array");
  assert(!(configBytes[0] === 0xef && configBytes[1] === 0xbb && configBytes[2] === 0xbf), "bridge-config.json must not have a UTF-8 BOM");
  const configText = new TextDecoder("utf-8", { fatal: true }).decode(configBytes);
  const config = JSON.parse(configText) as { appUrl?: string; printerIp?: string; bridgeSecret?: string };
  assert(config.appUrl === appUrl, "bridge-config.json appUrl");
  assert(config.printerIp === "192.168.0.215", "bridge-config.json printerIp");
  assert(config.bridgeSecret === token, "bridge-config.json token");

  const dir = mkdtempSync(join(tmpdir(), "rss-bridge-zip-"));
  checkSyntax(dir, "install.js", await zip.file("install.js")!.async("nodebuffer"));
  checkSyntax(dir, "uninstall.js", await zip.file("uninstall.js")!.async("nodebuffer"));
  checkSyntax(dir, "bridge.js", await zip.file("bridge.js")!.async("nodebuffer"));

  console.log("Bridge zip verification passed");
}

void main();
