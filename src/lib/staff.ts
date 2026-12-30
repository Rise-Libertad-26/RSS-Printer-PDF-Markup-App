import { sql } from "./db";

export const OWNER_EMAIL = "matt.willis@rsswa.com.au";

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function emailsMatch(left: string, right: string) {
  const a = normalizeEmail(left);
  const b = normalizeEmail(right);
  return Boolean(a && b && a === b);
}

export function envStaffEmails() {
  return (process.env.STAFF_EMAILS ?? "")
    .split(",")
    .map(normalizeEmail)
    .filter(Boolean);
}

export async function listStaffEmails() {
  const rows = await sql<{ email: string }>("select email from staff_emails order by email asc");
  const emails = new Set([OWNER_EMAIL, ...envStaffEmails(), ...rows.map((row) => normalizeEmail(row.email))]);
  return [...emails].sort();
}

export async function addStaffEmail(email: string, addedBy: string) {
  const normalized = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error("Enter a valid email address.");
  }
  await sql(
    `insert into staff_emails (email, added_by)
     values ($1, $2)
     on conflict (email) do nothing`,
    [normalized, addedBy],
  );
  return listStaffEmails();
}

export async function removeStaffEmail(email: string) {
  const normalized = normalizeEmail(email);
  if (normalized === OWNER_EMAIL) {
    throw new Error("The owner email stays on the staff list.");
  }
  await sql("delete from staff_emails where email = $1", [normalized]);
  return listStaffEmails();
}

export async function emailIsStaff(email: string) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  if (emailsMatch(normalized, OWNER_EMAIL)) return true;
  if (envStaffEmails().includes(normalized)) return true;
  const rows = await sql<{ email: string }>("select email from staff_emails where email = $1", [normalized]);
  return rows.length > 0;
}
