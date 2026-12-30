import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";

const LOCAL_APP_DATA = process.env.LOCALAPPDATA || join(os.homedir(), "AppData", "Local");
const APP_DATA = process.env.APPDATA || join(os.homedir(), "AppData", "Roaming");
const STARTUP_DIR = join(APP_DATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
const LEGACY_DIR = join(LOCAL_APP_DATA, "RSS-Printer-Bridge");
const APP_ROOT = join(LOCAL_APP_DATA, "RSS-Printer-Bridge-App");

function stopOldBridges() {
  const queries = [
    `wmic process where "name='node.exe' and commandline like '%RSS-Printer-Bridge%'" call terminate`,
    `wmic process where "name='node.exe' and commandline like '%RSS-Printer-Bridge-App%'" call terminate`,
  ];
  for (const query of queries) {
    try {
      execSync(query, { stdio: "ignore", windowsHide: true });
    } catch {
      // wmic is missing or found no matching process.
    }
  }
}

function stopPidFile(path) {
  try {
    if (!existsSync(path)) return;
    const pid = Number(readFileSync(path, "utf8").trim());
    if (pid) process.kill(pid);
  } catch {
    // The process is already gone.
  }
}

console.log("Removing RSS Office Printer Bridge...");
stopOldBridges();
stopPidFile(join(LEGACY_DIR, "bridge.pid"));
if (existsSync(APP_ROOT)) {
  for (const name of readdirSync(APP_ROOT)) {
    stopPidFile(join(APP_ROOT, name, "bridge.pid"));
  }
}

for (const name of [
  "RSS-Printer-Bridge.vbs",
  "RSS-Printer-Bridge.lnk",
  "RSS-Printer-Bridge.cmd",
  "RSS-Printer-Bridge.bat",
]) {
  const path = join(STARTUP_DIR, name);
  try {
    if (existsSync(path)) unlinkSync(path);
  } catch {
    // Ignore missing or locked startup files.
  }
}

try {
  if (existsSync(LEGACY_DIR)) rmSync(LEGACY_DIR, { recursive: true, force: true });
} catch {
  console.log(`Could not remove ${LEGACY_DIR}. Close any remaining bridge window and try again.`);
}
try {
  if (existsSync(APP_ROOT)) rmSync(APP_ROOT, { recursive: true, force: true });
} catch {
  console.log(`Could not remove ${APP_ROOT}. Close any remaining bridge window and try again.`);
}

console.log("The RSS Printer Bridge has been removed from this PC.");
