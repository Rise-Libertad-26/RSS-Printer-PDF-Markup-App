import { getIdentity, requireIdentity, type VerifiedIdentity } from "../../cursor/identity";
import { findActivePairing, secretsMatch, touchBridgePairing } from "./bridge-pairings";
import { errorJson } from "./http";
import { emailIsStaff, emailsMatch, OWNER_EMAIL } from "./staff";
import { emailLooksLikeOwner, hasOwnerSession, rememberOwner, rememberedOwner } from "./owner-access";

function withLocalTestViewer(request: Request, identity: VerifiedIdentity): VerifiedIdentity {
  if (publishedApp() || !identity.simulated || identity.kind !== "person") return identity;
  const email = request.headers.get("x-dev-viewer-email")?.trim().toLowerCase() ?? "";
  if (!email) return identity;
  return { ...identity, sub: `test:${email}`, email, name: email, appVisibility: "private" };
}

export async function requireViewer(
  request: Request,
): Promise<VerifiedIdentity | Response> {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  return withLocalTestViewer(request, identity);
}

export function viewerName(identity: VerifiedIdentity): string {
  if (identity.kind === "key") {
    return identity.name || "Service";
  }
  return identity.name || identity.email || "Staff";
}

export function viewerEmail(identity: VerifiedIdentity): string {
  return identity.kind === "person" ? identity.email : "";
}

export function staffGateEnabled() {
  const value = process.env.STAFF_GATE_ENABLED?.trim().toLowerCase() ?? "";
  return value === "1" || value === "true" || value === "on" || value === "yes";
}

function signedInViewer(identity: VerifiedIdentity) {
  return identity.kind === "person" || identity.kind === "key";
}

export function isAdmin(identity: VerifiedIdentity): boolean {
  if (!staffGateEnabled() && signedInViewer(identity)) return true;
  if (identity.kind !== "person") return false;
  if (emailsMatch(identity.email, OWNER_EMAIL)) return true;
  if (!publishedApp() && identity.simulated && identity.appVisibility === "team" && identity.teamRole === "admin") {
    return true;
  }
  return identity.appVisibility === "team" && identity.teamRole === "admin";
}

export async function viewerIsAdmin(request: Request, identity: VerifiedIdentity): Promise<boolean> {
  if (!staffGateEnabled() && signedInViewer(identity)) return true;
  if (await hasOwnerSession(request)) return true;
  if (isAdmin(identity)) {
    await rememberOwner(identity);
    return true;
  }
  if (identity.kind !== "person") return false;
  const owner = await rememberedOwner();
  if (owner?.sub && owner.sub === identity.sub) return true;
  if (emailLooksLikeOwner(identity.email, owner?.email ?? "")) {
    await rememberOwner(identity);
    return true;
  }
  return false;
}

export async function isStaff(identity: VerifiedIdentity, request?: Request): Promise<boolean> {
  if (!staffGateEnabled() && signedInViewer(identity)) return true;
  if (request && (await viewerIsAdmin(request, identity))) return true;
  if (isAdmin(identity)) return true;
  if (identity.kind !== "person") return false;
  if (!publishedApp() && identity.simulated && identity.email.trim().toLowerCase() === "dev@example.com") return true;
  const owner = await rememberedOwner();
  if (owner?.sub && owner.sub === identity.sub) return true;
  return emailIsStaff(identity.email) || emailLooksLikeOwner(identity.email, owner?.email ?? "");
}

export async function requireStaff(request: Request): Promise<VerifiedIdentity | Response> {
  const identity = await requireViewer(request);
  if (identity instanceof Response) return identity;
  const staff = await isStaff(identity, request);
  console.info("staff check", {
    kind: identity.kind,
    email: identity.kind === "person" ? identity.email : "",
    appVisibility: identity.appVisibility,
    teamRole: identity.appVisibility === "team" ? identity.teamRole : "",
    userId: identity.kind === "person" ? identity.userId : 0,
    staff,
  });
  if (staff) return identity;
  return errorJson("RSS staff only. Ask Matt for access.", 403);
}

export async function optionalViewer(request: Request) {
  const identity = await getIdentity(request);
  return identity.verified ? withLocalTestViewer(request, identity) : null;
}

export async function optionalViewerResult(request: Request) {
  const identity = await getIdentity(request);
  if (!identity.verified) return { identity: null, reason: identity.reason };
  return { identity: withLocalTestViewer(request, identity), reason: "" };
}

export async function canAccessOwned(
  request: Request,
  identity: VerifiedIdentity,
  ownerSub: string | null | undefined,
): Promise<boolean> {
  if (await viewerIsAdmin(request, identity)) return true;
  return Boolean(ownerSub && ownerSub === identity.sub);
}

export async function ownerScope(request: Request, identity: VerifiedIdentity): Promise<string | null> {
  return (await viewerIsAdmin(request, identity)) ? null : identity.sub;
}

export function bridgeTokenFromRequest(request: Request): string {
  const dedicated =
    request.headers.get("x-bridge-token") ||
    request.headers.get("x-bridge-secret") ||
    request.headers.get("bridge_secret") ||
    "";
  if (dedicated.trim()) return dedicated.trim();
  const authorization = request.headers.get("authorization") || "";
  if (/^Bearer\s+/i.test(authorization)) {
    return authorization.replace(/^Bearer\s+/i, "").trim();
  }
  return "";
}

export async function requireAdmin(request: Request, identity: VerifiedIdentity): Promise<Response | null> {
  if (await viewerIsAdmin(request, identity)) return null;
  return errorJson("Only an office admin can change these settings.", 403);
}

export function publishedApp(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

export function bridgeSecret(): string {
  const fromEnv = process.env.BRIDGE_SECRET?.trim() ?? "";
  if (fromEnv) return fromEnv;
  if (!publishedApp()) return "dev-bridge-secret";
  return "";
}

export type BridgeSession = {
  pairingId: string | null;
  computerName: string | null;
};

export function rejectPreviewWrite(identity: VerifiedIdentity): Response | null {
  if (identity.stage === "preview") {
    return errorJson("Preview cannot change live office data.", 403);
  }
  return null;
}

export function bridgeOwnsJob(
  claimedByPairingId: string | null | undefined,
  session: BridgeSession,
): boolean {
  const claimed = claimedByPairingId?.trim() ?? "";
  const pairingId = session.pairingId?.trim() ?? "";
  return Boolean(claimed && pairingId && claimed === pairingId);
}

export async function requireBridge(request: Request): Promise<BridgeSession | Response> {
  const header = bridgeTokenFromRequest(request);
  if (!header) return errorJson("Bridge secret is wrong.", 401);

  const pairing = await findActivePairing(header);
  if (pairing) {
    await touchBridgePairing(pairing.id);
    return { pairingId: pairing.id, computerName: pairing.computerName };
  }

  if (!publishedApp()) {
    const expected = bridgeSecret();
    if (expected && secretsMatch(header, expected)) {
      return { pairingId: "local-dev", computerName: null };
    }
  }

  return errorJson("Bridge secret is wrong.", 401);
}
