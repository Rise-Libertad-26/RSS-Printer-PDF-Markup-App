import { optionalViewer } from "@/lib/auth";
import { errorJson, json } from "@/lib/http";
import { hasOwnerSession, overrideCodeMatches, ownerOverrideConfigured, ownerSessionCookie } from "@/lib/owner-access";
import { readJson } from "@/lib/pdf-body";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "unknown";
}

async function overrideAttempts(ip: string) {
  const rows = await sql<{ hits: number; oldest: string | Date | null }>(
    `select count(*)::int as hits, min(hit_at) as oldest
     from rate_limit_hits
     where bucket = $1 and hit_at > now() - interval '15 minutes'`,
    [`ip:owner-override:${ip}`],
  );
  return {
    hits: Number(rows[0]?.hits ?? 0),
    oldest: rows[0]?.oldest ? new Date(rows[0].oldest).getTime() : Date.now(),
  };
}

export async function GET(request: Request) {
  return json({
    available: ownerOverrideConfigured(),
    active: await hasOwnerSession(request),
  });
}

export async function POST(request: Request) {
  if (!ownerOverrideConfigured()) return errorJson("Owner override is not set up.", 404);
  const ip = clientIp(request);
  const attempts = await overrideAttempts(ip);
  if (attempts.hits >= 5) {
    const retryAfter = Math.max(1, Math.ceil((15 * 60 * 1000 - (Date.now() - attempts.oldest)) / 1000));
    return Response.json(
      { error: "Too many owner override attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(retryAfter), "cache-control": "private, no-store" } },
    );
  }
  await sql(`insert into rate_limit_hits (bucket) values ($1)`, [`ip:owner-override:${ip}`]);
  const body = await readJson(request);
  const code = typeof body.code === "string" ? body.code : "";
  if (!overrideCodeMatches(code)) {
    const viewer = await optionalViewer(request);
    console.info("owner override failed", {
      ip,
      signedIn: Boolean(viewer),
      email: viewer?.kind === "person" ? viewer.email : "",
    });
    return errorJson("That owner override code is wrong.", 403);
  }
  const response = json({ ok: true });
  response.headers.set("set-cookie", await ownerSessionCookie(request));
  return response;
}
