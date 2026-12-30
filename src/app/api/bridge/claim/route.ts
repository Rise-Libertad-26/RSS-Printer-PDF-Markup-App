import { requireBridge } from "@/lib/auth";
import { touchBridgePairing } from "@/lib/bridge-pairings";
import { errorJson, json } from "@/lib/http";
import { claimNextJob } from "@/lib/jobs";
import { readJson } from "@/lib/pdf-body";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireBridge(request);
  if (session instanceof Response) return session;
  const body = await readJson(request);
  const computerName = String(body.computerName ?? "").trim();
  if (!computerName) {
    return Response.json({ error: "computerName is required" }, { status: 400 });
  }
  if (!session.pairingId) return errorJson("Bridge secret is wrong.", 401);
  const limited = await enforceRateLimit(request, session.pairingId, RATE_LIMITS.bridge);
  if (limited) return limited;
  if (session.pairingId !== "local-dev") await touchBridgePairing(session.pairingId, computerName);
  const job = await claimNextJob(computerName, session.pairingId);
  const settings = await getSettings();
  return json({ job, printerIp: settings.printerIp });
}
