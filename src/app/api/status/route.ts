import { isAdmin, isStaff, optionalViewer, viewerEmail, viewerName } from "@/lib/auth";
import { json } from "@/lib/http";
import { emailConfigured, mondayConfigured } from "@/lib/integrations";
import { listBridgePairings } from "@/lib/bridge-pairings";
import { APP_REVISION } from "@/lib/revision";
import { getSettings, listBridges } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await optionalViewer(request);
  if (!identity || !(await isStaff(identity))) {
    return json({ ok: true, revision: APP_REVISION });
  }
  const admin = isAdmin(identity);
  const [bridges, pairings, settings] = await Promise.all([
    listBridges(),
    admin ? listBridgePairings() : Promise.resolve([]),
    getSettings(),
  ]);
  return json({
    ok: true,
    revision: APP_REVISION,
    staff: true,
    viewer: {
      name: viewerName(identity),
      email: viewerEmail(identity),
      admin,
      staff: true,
      simulated: identity.simulated,
    },
    bridges,
    pairings,
    settings,
    integrations: {
      email: emailConfigured(),
      monday: mondayConfigured(),
    },
  });
}
