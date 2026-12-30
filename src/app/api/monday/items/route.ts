import { requireStaff } from "@/lib/auth";
import { errorJson, json } from "@/lib/http";
import { listMondayItems, mondayConfigured } from "@/lib/integrations";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  if (!mondayConfigured()) {
    return json({
      configured: false,
      items: [],
      message:
        "Monday.com is not set up yet. Ask Matt to add MONDAY_API_TOKEN in App Secrets.",
    });
  }
  const boardId = new URL(request.url).searchParams.get("boardId") ?? "";
  if (!/^\d+$/.test(boardId)) return errorJson("Choose a Monday.com board.");
  try {
    return json({ configured: true, items: await listMondayItems(boardId) });
  } catch {
    return json({
      configured: true,
      items: [],
      message: "Could not load items from that board.",
    });
  }
}
