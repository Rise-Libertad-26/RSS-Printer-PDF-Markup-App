import { requireBridge } from "@/lib/auth";
import { touchBridgePairing } from "@/lib/bridge-pairings";
import { json } from "@/lib/http";
import { readJson } from "@/lib/pdf-body";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getSettings, heartbeatBridge, sanitizePrinterIp } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireBridge(request);
  if (session instanceof Response) return session;
  const limited = await enforceRateLimit(request, session.pairingId || "bridge", RATE_LIMITS.bridge);
  if (limited) return limited;
  const body = await readJson(request);
  const computerName = String(body.computerName ?? "").trim();
  if (!computerName) {
    return Response.json({ error: "computerName is required" }, { status: 400 });
  }
  const settings = await getSettings();
  await heartbeatBridge({
    computerName,
    printerIp: sanitizePrinterIp(body.printerIp) ?? settings.printerIp,
    version: typeof body.version === "string" ? body.version.slice(0, 40) : "1.0.0",
  });
  if (session.pairingId) await touchBridgePairing(session.pairingId, computerName);
  return json({ ok: true, printerIp: settings.printerIp });
}
