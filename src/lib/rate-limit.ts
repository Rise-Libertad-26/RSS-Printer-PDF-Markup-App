import { sql } from "./db";

export type RateLimitRule = {
  name: string;
  limit: number;
  windowMs: number;
};

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

function tooMany(retryAfter: number): Response {
  return Response.json(
    { error: "Too many requests. Try again shortly." },
    {
      status: 429,
      headers: {
        "cache-control": "private, no-store",
        "Retry-After": String(Math.max(1, retryAfter)),
      },
    },
  );
}

async function bucketState(bucket: string, windowMs: number) {
  const rows = await sql<{ hits: string | number; oldest: string | Date | null }>(
    `select count(*)::int as hits, min(hit_at) as oldest
     from rate_limit_hits
     where bucket = $1 and hit_at > now() - ($2::text || ' milliseconds')::interval`,
    [bucket, String(windowMs)],
  );
  return {
    hits: Number(rows[0]?.hits ?? 0),
    oldest: rows[0]?.oldest ? new Date(rows[0].oldest).getTime() : Date.now(),
  };
}

export async function enforceRateLimit(
  request: Request,
  userKey: string,
  rule: RateLimitRule,
): Promise<Response | null> {
  const buckets = [`user:${rule.name}:${userKey}`, `ip:${rule.name}:${clientIp(request)}`];
  let retryAfter = 1;
  for (const bucket of buckets) {
    const state = await bucketState(bucket, rule.windowMs);
    if (state.hits >= rule.limit) {
      retryAfter = Math.max(
        retryAfter,
        Math.ceil((rule.windowMs - (Date.now() - state.oldest)) / 1000),
      );
      return tooMany(retryAfter);
    }
  }
  for (const bucket of buckets) {
    await sql(`insert into rate_limit_hits (bucket) values ($1)`, [bucket]);
  }
  await sql(`delete from rate_limit_hits where hit_at < now() - interval '2 hours'`);
  return null;
}

export const RATE_LIMITS = {
  upload: { name: "upload", limit: 20, windowMs: 60_000 },
  convert: { name: "convert", limit: 20, windowMs: 60_000 },
  scan: { name: "scan", limit: 15, windowMs: 60_000 },
  print: { name: "print", limit: 15, windowMs: 60_000 },
  email: { name: "email", limit: 5, windowMs: 60_000 },
  bridgeDownload: { name: "bridge-download", limit: 8, windowMs: 60_000 },
  bridge: { name: "bridge", limit: 120, windowMs: 60_000 },
} as const;
