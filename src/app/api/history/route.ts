import { ownerScope, requireStaff } from "@/lib/auth";
import { listHistory } from "@/lib/documents";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return json({ history: await listHistory(q, 150, await ownerScope(request, identity)) });
}
