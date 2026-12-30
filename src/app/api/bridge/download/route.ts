import { rejectPreviewWrite, requireAdmin, requireViewer } from "@/lib/auth";
import { appUrlFromRequest } from "@/lib/app-url";
import { bridgeZipFilename, buildBridgeZip, cleanAppApiKey } from "@/lib/bridge-bundle";
import { createBridgePairing } from "@/lib/bridge-pairings";
import { errorJson } from "@/lib/http";
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

async function downloadBridge(request: Request, appApiKey: string) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return identity;
  const denied = await requireAdmin(request, identity);
  if (denied) return denied;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const limited = await enforceRateLimit(request, identity.sub, RATE_LIMITS.bridgeDownload);
  if (limited) return limited;
  let appUrl = "";
  try {
    appUrl = appUrlFromRequest(request);
  } catch {
    return errorJson("Could not determine this app's address for the printer bridge.", 400);
  }
  const pairing = await createBridgePairing();
  const zip = await buildBridgeZip(pairing.token, appUrl, appApiKey);
  const filename = bridgeZipFilename(pairing.id);
  return new Response(Buffer.from(zip), {
    status: 200,
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  });
}

export async function GET(request: Request) {
  return downloadBridge(request, "");
}

export async function POST(request: Request) {
  let appApiKey = "";
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as { appApiKey?: unknown } | null;
    if (body?.appApiKey != null && typeof body.appApiKey !== "string") {
      return errorJson("Paste the Private App API Key as text.", 400);
    }
    if (typeof body?.appApiKey === "string" && body.appApiKey.trim() && !cleanAppApiKey(body.appApiKey)) {
      return errorJson("That Private App API Key could not be used.", 400);
    }
    appApiKey = cleanAppApiKey(body?.appApiKey);
  }
  return downloadBridge(request, appApiKey);
}
