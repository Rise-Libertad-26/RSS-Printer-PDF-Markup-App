import { requireStaff } from "@/lib/auth";
import { json } from "@/lib/http";
import { listMondayBoards, mondayConfigured } from "@/lib/integrations";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  if (!mondayConfigured()) {
    return json({
      configured: false,
      boards: [],
      message:
        "Monday.com is not set up yet. Ask Matt to add MONDAY_API_TOKEN in App Secrets. You can still download the PDF.",
    });
  }
  try {
    return json({ configured: true, boards: await listMondayBoards() });
  } catch {
    return json({
      configured: true,
      boards: [],
      message: "Monday.com could not be reached. Check the API token and try again.",
    });
  }
}
