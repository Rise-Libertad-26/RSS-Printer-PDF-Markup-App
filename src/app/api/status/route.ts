import { isStaff, optionalViewerResult, viewerEmail, viewerIsAdmin, viewerName } from "@/lib/auth";
import { json } from "@/lib/http";
import { emailConfigured, mondayConfigured } from "@/lib/integrations";
import { listBridgePairings } from "@/lib/bridge-pairings";
import { identityDiagnostic, ownerOverrideConfigured } from "@/lib/owner-access";
import { APP_REVISION } from "@/lib/revision";
import { getSettings, listBridges } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const seen = await optionalViewerResult(request);
  const identity = seen.identity;
  const staff = identity ? await isStaff(identity, request) : false;
  if (!identity || !staff) {
    return json({
      ok: true,
      revision: APP_REVISION,
      staff: false,
      ownerOverrideAvailable: ownerOverrideConfigured(),
      diagnostic: identityDiagnostic(identity, seen.reason || undefined),
    });
  }
  const admin = await viewerIsAdmin(request, identity);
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
