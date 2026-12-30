import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { sql } from "./db";

export type BridgePairing = {
  id: string;
  label: string;
  computerName: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  online: boolean;
};

type PairingRow = {
  id: string;
  label: string;
  computer_name: string | null;
  created_at: string | Date;
  last_seen_at: string | Date | null;
  revoked_at: string | Date | null;
};

export function hashBridgeToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function secretsMatch(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function pairingLabel(date = new Date()) {
  const stamp = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Perth",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `Office PC · ${stamp}`;
}

export async function createBridgePairing(): Promise<{ id: string; token: string; label: string }> {
  const id = randomUUID();
  const token = randomBytes(32).toString("hex");
  const label = pairingLabel();
  await sql(
    `insert into bridge_pairings (id, label, token_hash)
     values ($1, $2, $3)`,
    [id, label, hashBridgeToken(token)],
  );
  return { id, token, label };
}

export async function findActivePairing(
  token: string,
): Promise<{ id: string; computerName: string | null } | null> {
  const rows = await sql<{ id: string; computer_name: string | null }>(
    `select id, computer_name from bridge_pairings
     where token_hash = $1 and revoked_at is null`,
    [hashBridgeToken(token)],
  );
  const row = rows[0];
  return row ? { id: row.id, computerName: row.computer_name } : null;
}

export async function touchBridgePairing(id: string, computerName?: string | null) {
  await sql(
    `update bridge_pairings
     set last_seen_at = now(),
         computer_name = coalesce($2, computer_name)
     where id = $1 and revoked_at is null`,
    [id, computerName?.trim() ? computerName.trim().slice(0, 80) : null],
  );
}

export async function listBridgePairings(): Promise<BridgePairing[]> {
  const rows = await sql<PairingRow>(
    `select id, label, computer_name, created_at, last_seen_at, revoked_at
     from bridge_pairings
     where revoked_at is null
     order by created_at desc`,
  );
  const now = Date.now();
  return rows.map((row) => {
    const last = row.last_seen_at ? new Date(row.last_seen_at) : null;
    return {
      id: row.id,
      label: row.label,
      computerName: row.computer_name,
      createdAt: new Date(row.created_at).toISOString(),
      lastSeenAt: last ? last.toISOString() : null,
      online: Boolean(last && now - last.getTime() < 20000),
    };
  });
}

export async function revokeBridgePairing(id: string): Promise<boolean> {
  const rows = await sql<{ id: string }>(
    `update bridge_pairings
     set revoked_at = now()
     where id = $1 and revoked_at is null
     returning id`,
    [id],
  );
  return rows.length > 0;
}
