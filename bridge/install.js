import { spawn, execSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  writeFileSync,
  appendFileSync,
  unlinkSync,
} from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP_REVISION = "Rev 11";
const SETTINGS_URL = "https://cursor.com/dashboard/apps/print-markup.apps.grok.bot";
const SOURCE_DIR = dirname(fileURLToPath(import.meta.url));
const LOCAL_APP_DATA = process.env.LOCALAPPDATA || join(os.homedir(), "AppData", "Local");
const APP_DATA = process.env.APPDATA || join(os.homedir(), "AppData", "Roaming");
const APP_ROOT = join(LOCAL_APP_DATA, "RSS-Printer-Bridge-App");
const STARTUP_DIR = join(APP_DATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup");

let installDir = "";
let installLog = "";

function stamp() {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

function log(message) {
  const line = `[${stamp()}] ${message}`;
  console.log(line);
  try {
    appendFileSync(join(os.tmpdir(), "RSS-Printer-Bridge-install.log"), `${line}\n`);
  } catch {
    // Keep going if the temp log cannot be written.
  }
  if (installLog) {
    try {
      appendFileSync(installLog, `${line}\n`);
    } catch {
      // Keep going if the install log cannot be written.
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readJson(path) {
  const raw = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(raw);
}

function writeUtf8(path, text) {
  writeFileSync(path, text, { encoding: "utf8" });
}

function assertFile(path, label) {
  if (!existsSync(path) || statSync(path).size <= 0) {
    throw new Error(`${label} is missing or empty.`);
  }
}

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

function stampNow() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function clearStartupEntries() {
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
}

function writeStartupCmd(nodePath, bridgeJs) {
  mkdirSync(STARTUP_DIR, { recursive: true });
  const cmd = [
    "@echo off",
    `cd /d "${installDir}"`,
    `start "" /min /b "${nodePath}" "${bridgeJs}"`,
    "",
  ].join("\r\n");
  writeFileSync(join(STARTUP_DIR, "RSS-Printer-Bridge.cmd"), cmd, { encoding: "ascii" });
}

function requestJson(url, token, appApiKey) {
  return new Promise((resolve) => {
    const parsed = new URL(url);
    const lib = parsed.protocol === "https:" ? https : http;
    const headers = {
      "content-type": "application/json",
      "x-bridge-token": token,
      "x-bridge-secret": token,
    };
    if (appApiKey) {
      headers["x-cursor-app-token"] = appApiKey;
      headers.authorization = `Bearer ${appApiKey}`;
    } else {
      headers.authorization = `Bearer ${token}`;
    }
    const req = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: "POST",
        headers,
        timeout: 20000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode || 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", (error) => resolve({ status: 0, body: error.message }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ status: 0, body: "The website did not answer in time." });
    });
    req.write(JSON.stringify({ computerName: os.hostname(), printerIp: "192.168.0.215" }));
    req.end();
  });
}

function testPrinter(printerIp) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: printerIp, port: 631 });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, 3000);
    socket.on("connect", () => {
      clearTimeout(timer);
      socket.end();
      resolve(true);
    });
    socket.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

function openSettings() {
  try {
    spawn("cmd.exe", ["/c", "start", "", SETTINGS_URL], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    }).unref();
  } catch {
    console.log(`Open this page to make print-markup Public: ${SETTINGS_URL}`);
  }
}

async function main() {
  console.log(`RSS Office Printer Bridge setup — Rise Specialised Services (${APP_REVISION})`);
  console.log("");

  const bridgeSrc = join(SOURCE_DIR, "bridge.js");
  const configSrc = join(SOURCE_DIR, "bridge-config.json");
  const packageSrc = join(SOURCE_DIR, "package.json");
  assertFile(bridgeSrc, "bridge.js");
  assertFile(configSrc, "bridge-config.json");

  const baked = readJson(configSrc);
  if (!baked.appUrl || !baked.bridgeSecret || !baked.printerIp) {
    throw new Error("This download is incomplete. Download Office Printer Bridge again from History and Setup.");
  }

  stopOldBridges();
  await sleep(500);

  installDir = join(APP_ROOT, `Rev11-${stampNow()}`);
  mkdirSync(installDir, { recursive: true });
  installLog = join(installDir, "install.log");
  writeUtf8(installLog, "");
  log(`Install folder: ${installDir}`);

  const bridgeDest = join(installDir, "bridge.js");
  const configDest = join(installDir, "bridge-config.json");
  copyFileSync(bridgeSrc, bridgeDest);
  const configText = readFileSync(configSrc, "utf8").replace(/^\uFEFF/, "");
  writeUtf8(configDest, configText.endsWith("\n") ? configText : `${configText}\n`);
  if (existsSync(packageSrc)) copyFileSync(packageSrc, join(installDir, "package.json"));
  writeUtf8(
    join(installDir, "config.json"),
    `${JSON.stringify(
      {
        appUrl: baked.appUrl,
        bridgeSecret: baked.bridgeSecret,
        computerName: os.hostname(),
        printerIp: baked.printerIp,
      },
      null,
      2,
    )}\n`,
  );

  assertFile(bridgeDest, "bridge.js");
  assertFile(configDest, "bridge-config.json");
  log("Copied bridge.js and bridge-config.json");

  clearStartupEntries();
  const nodePath = process.execPath;
  const bridgeJs = bridgeDest;
  writeStartupCmd(nodePath, bridgeJs);
  log("Registered Windows auto-start");

  const bridgeLog = join(installDir, "bridge.log");
  if (!existsSync(bridgeLog)) writeUtf8(bridgeLog, "");
  const logFd = openSync(bridgeLog, "a");
  const child = spawn(nodePath, [bridgeJs], {
    cwd: installDir,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", logFd, logFd],
  });
  if (!child.pid) throw new Error("Windows did not start the printer bridge.");
  writeUtf8(join(installDir, "bridge.pid"), `${child.pid}\n`);
  child.unref();
  log(`Started bridge process PID ${child.pid}`);
  await sleep(2500);

  let running = true;
  try {
    process.kill(child.pid, 0);
  } catch {
    running = false;
  }
  if (!running) {
    throw new Error(`The printer bridge started and then stopped. Read ${bridgeLog}`);
  }

  const heartbeat = await requestJson(
    `${String(baked.appUrl).replace(/\/$/, "")}/api/bridge/heartbeat`,
    baked.bridgeSecret,
    String(baked.appApiKey || "").trim(),
  );
  const printerReady = await testPrinter(baked.printerIp);
  const privateApp =
    heartbeat.status === 401 ||
    heartbeat.status === 403 ||
    /sign_in_required|sign-in/i.test(heartbeat.body);

  console.log("");
  if (heartbeat.status >= 200 && heartbeat.status < 300 && printerReady) {
    console.log("CONNECTED & RUNNING");
  } else {
    console.log("INSTALLED, NOT FULLY CONNECTED");
  }
  console.log(`Install folder: ${installDir}`);
  console.log(`Printer IP: ${baked.printerIp}`);
  console.log(`App URL: ${baked.appUrl}`);
  console.log(`Logs: ${installLog} and ${bridgeLog}`);

  if (privateApp) {
    console.log("");
    console.log("print-markup is Private, so this PC needs a Grok Build App API Key.");
    console.log("Keep the app Private, paste the App API Key in History & Setup, download the bridge again, and reinstall.");
    console.log("Opening the app settings page now so you can copy that key.");
    openSettings();
  } else if (heartbeat.status < 200 || heartbeat.status >= 300) {
    console.log(`Heartbeat failed (${heartbeat.status || "no response"}): ${heartbeat.body}`);
  }
  if (!printerReady) {
    console.log(`The Brother printer at ${baked.printerIp} did not answer.`);
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.log("");
  console.log("INSTALL FAILED");
  console.log(message);
  if (installDir) {
    console.log(`See ${join(installDir, "install.log")} and ${join(installDir, "bridge.log")}`);
  }
  process.exitCode = 1;
});
