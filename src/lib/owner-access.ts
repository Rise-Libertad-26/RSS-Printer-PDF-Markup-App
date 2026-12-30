import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { normalizeEmail, OWNER_EMAIL } from "./staff";
import type { VerifiedIdentity } from "../../cursor/identity";

const COOKIE = "rss_owner_session";
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

export function ownerOverrideConfigured() {
  return Boolean(process.env.OWNER_OVERRIDE_CODE?.trim());
}

function hashCode(value: string) {
  return createHash("sha256").update(value).digest();
}

export function overrideCodeMatches(submitted: string) {
  const expected = process.env.OWNER_OVERRIDE_CODE?.trim() ?? "";
  if (!expected || !submitted) return false;
  const left = hashCode(submitted);
  const right = hashCode(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function signingKey() {
  const existing = await sql<{ value: string }>("select value from app_secrets_runtime where name = $1", ["owner-session"]);
  if (existing[0]?.value) return existing[0].value;
  const value = randomBytes(32).toString("hex");
  await sql(
    `insert into app_secrets_runtime (name, value) values ($1, $2) on conflict (name) do nothing`,
    ["owner-session", value],
  );
  const stored = await sql<{ value: string }>("select value from app_secrets_runtime where name = $1", ["owner-session"]);
  return stored[0]?.value || value;
}

function sign(payload: string, key: string) {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export async function ownerSessionCookie(request: Request) {
  const exp = Date.now() + SESSION_MS;
  const payload = Buffer.from(JSON.stringify({ role: "owner", exp })).toString("base64url");
  const sig = sign(payload, await signingKey());
  const secure = request.url.startsWith("https:") || request.headers.get("x-forwarded-proto") === "https";
  return `${COOKIE}=${payload}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}${secure ? "; Secure" : ""}`;
}

export async function hasOwnerSession(request: Request) {
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(/(?:^|;\s*)rss_owner_session=([^;]+)/);
  if (!match) return false;
  const [payload, sig] = match[1].split(".");
  if (!payload || !sig) return false;
  const expected = sign(payload, await signingKey());
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { role?: string; exp?: number };
    return data.role === "owner" && typeof data.exp === "number" && data.exp > Date.now();
  } catch {
    return false;
  }
}

export async function rememberedOwner() {
  const rows = await sql<{ sub: string; email: string }>("select sub, email from app_owner where id = 1");
  return rows[0] ?? null;
}

export async function rememberOwner(identity: VerifiedIdentity) {
  if (identity.kind !== "person") return;
  const email = normalizeEmail(identity.email);
  await sql(
    `insert into app_owner (id, sub, email, user_id, updated_at)
     values (1, $1, $2, $3, now())
     on conflict (id) do update set
       email = case when excluded.email <> '' then excluded.email else app_owner.email end,
       user_id = coalesce(excluded.user_id, app_owner.user_id),
       updated_at = now()
     where app_owner.sub = excluded.sub`,
    [identity.sub, email, identity.userId || null],
  );
}

export function emailLooksLikeOwner(email: string, rememberedEmail = "") {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  if (normalized === OWNER_EMAIL) return true;
  return Boolean(rememberedEmail && normalized === normalizeEmail(rememberedEmail));
}

export function identityDiagnostic(identity: VerifiedIdentity | null, reason?: string) {
  if (!identity) {
    return { signedIn: false, reason: reason || "identity unavailable" };
  }
  return {
    signedIn: true,
    kind: identity.kind,
    email: identity.kind === "person" ? identity.email : "",
    name: identity.name,
    appVisibility: identity.appVisibility,
    teamRole: identity.appVisibility === "team" ? identity.teamRole : "",
    userId: identity.kind === "person" ? identity.userId : 0,
  };
}
