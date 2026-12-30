import { rejectPreviewWrite, requireAdmin, requireViewer } from "@/lib/auth";
import { revokeBridgePairing } from "@/lib/bridge-pairings";
import { errorJson, json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return identity;
  const denied = await requireAdmin(request, identity);
  if (denied) return denied;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const { id } = await context.params;
  const revoked = await revokeBridgePairing(id);
  if (!revoked) return errorJson("That office PC was not found.", 404);
  return json({ ok: true });
}
