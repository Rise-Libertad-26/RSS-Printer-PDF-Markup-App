import { rejectPreviewWrite, requireAdmin, requireStaff } from "@/lib/auth";
import { errorJson, json } from "@/lib/http";
import { readJson } from "@/lib/pdf-body";
import { addStaffEmail, listStaffEmails, removeStaffEmail } from "@/lib/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const denied = requireAdmin(identity);
  if (denied) return denied;
  return json({ emails: await listStaffEmails() });
}

export async function POST(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const denied = requireAdmin(identity);
  if (denied) return denied;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const body = await readJson(request);
  try {
    const emails = await addStaffEmail(String(body.email ?? ""), identity.email);
    return json({ emails });
  } catch (error) {
    return errorJson(error instanceof Error ? error.message : "Could not add that email.");
  }
}

export async function DELETE(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  const denied = requireAdmin(identity);
  if (denied) return denied;
  const preview = rejectPreviewWrite(identity);
  if (preview) return preview;
  const body = await readJson(request);
  try {
    const emails = await removeStaffEmail(String(body.email ?? ""));
    return json({ emails });
  } catch (error) {
    return errorJson(error instanceof Error ? error.message : "Could not remove that email.");
  }
}
