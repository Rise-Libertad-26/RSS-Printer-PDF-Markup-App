import { ownerScope, requireStaff } from "@/lib/auth";
import { json } from "@/lib/http";
import { listRecentJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  return json({ jobs: await listRecentJobs(20, await ownerScope(request, identity)) });
}
