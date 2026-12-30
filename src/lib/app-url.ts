function safeOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function isLocalOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
}

export function appUrlFromRequest(request: Request): string {
  const fromOrigin = safeOrigin(request.headers.get("origin"));
  if (fromOrigin) return fromOrigin;

  const referer = request.headers.get("referer");
  const fromReferer = safeOrigin(referer);
  if (fromReferer) return fromReferer;

  const fromRequest = safeOrigin(request.url);
  if (fromRequest && isLocalOrigin(fromRequest)) return fromRequest;

  throw new Error("Could not determine this app's address for the printer bridge.");
}
