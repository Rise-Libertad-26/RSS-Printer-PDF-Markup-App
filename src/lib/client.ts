export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData) && !(init.body instanceof Blob) && !(init.body instanceof ArrayBuffer)
        ? { "content-type": "application/json" }
        : {}),
      ...(init?.headers || {}),
    },
  });
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const data = (await response.json()) as T & { error?: string };
    if (!response.ok) {
      throw new Error(data.error || "Something went wrong.");
    }
    return data;
  }
  if (!response.ok) {
    throw new Error("Something went wrong.");
  }
  return undefined as T;
}

export function downloadUrl(id: string) {
  return `/api/documents/${id}/file?download=1`;
}

export function fileUrl(id: string) {
  return `/api/documents/${id}/file`;
}
