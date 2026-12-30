import { rejectPreviewWrite, requireAdmin, requireStaff } from "@/lib/auth";
import { errorJson, json } from "@/lib/http";
import { readJson } from "@/lib/pdf-body";
import { getSettings, sanitizePrinterIp, updateSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  return json({ settings: await getSettings() });
}

export async function POST(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const denied = await requireAdmin(request, identity);
  if (denied) return denied;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const body = await readJson(request);
  if (body.printerIp != null && !sanitizePrinterIp(body.printerIp)) {
    return errorJson("Printer IP must look like 192.168.0.215.");
  }
  const settings = await updateSettings({
    phoneCaptureEnabled:
      typeof body.phoneCaptureEnabled === "boolean" ? body.phoneCaptureEnabled : undefined,
    printerIp: typeof body.printerIp === "string" ? body.printerIp : undefined,
  });
  return json({ settings });
}
