import { sql } from "./db";
import type { BridgeInfo } from "./types";

export async function getSettings() {
  const rows = await sql<{ phone_capture_enabled: boolean; printer_ip: string }>(
    "select phone_capture_enabled, printer_ip from settings where id = 1",
  );
  return {
    phoneCaptureEnabled: Boolean(rows[0]?.phone_capture_enabled ?? true),
    printerIp: rows[0]?.printer_ip || "192.168.0.215",
  };
}

export async function updateSettings(input: {
  phoneCaptureEnabled?: boolean;
  printerIp?: string;
}) {
  const current = await getSettings();
  const phone =
    typeof input.phoneCaptureEnabled === "boolean"
      ? input.phoneCaptureEnabled
      : current.phoneCaptureEnabled;
  const printerIp = sanitizePrinterIp(input.printerIp) ?? current.printerIp;
  await sql(
    "update settings set phone_capture_enabled = $1, printer_ip = $2 where id = 1",
    [phone, printerIp],
  );
  return getSettings();
}

export function sanitizePrinterIp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const ip = value.trim();
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)) return null;
  const parts = ip.split(".").map(Number);
  if (parts.some((part) => part > 255)) return null;
  return ip;
}

export async function heartbeatBridge(input: {
  computerName: string;
  printerIp?: string | null;
  version?: string | null;
}) {
  const name = input.computerName.trim().slice(0, 80) || "Office PC";
  await sql(
    `insert into bridges (id, computer_name, last_heartbeat, printer_ip, version)
     values ($1, $2, now(), $3, $4)
     on conflict (computer_name) do update
     set last_heartbeat = now(),
         printer_ip = excluded.printer_ip,
         version = excluded.version`,
    [name, name, input.printerIp ?? null, input.version ?? null],
  );
}

export async function listBridges(): Promise<BridgeInfo[]> {
  const rows = await sql<{
    computer_name: string;
    last_heartbeat: string | Date;
    printer_ip: string | null;
  }>("select computer_name, last_heartbeat, printer_ip from bridges order by computer_name");
  const now = Date.now();
  return rows.map((row) => {
    const last = new Date(row.last_heartbeat);
    return {
      computerName: row.computer_name,
      lastHeartbeat: last.toISOString(),
      online: now - last.getTime() < 20000,
      printerIp: row.printer_ip,
    };
  });
}
