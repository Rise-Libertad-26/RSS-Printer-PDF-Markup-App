import { randomUUID } from "node:crypto";
import { sql } from "./db";
import type { JobOptions, JobSummary } from "./types";

type JobRow = {
  id: string;
  job_type: "print" | "scan" | "copy";
  status: string;
  document_name: string;
  document_id: string | null;
  options: JobOptions | string;
  claimed_by: string | null;
  claimed_by_pairing_id: string | null;
  result_document_id: string | null;
  error_message: string | null;
  created_by_sub: string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

function parseOptions(value: JobOptions | string): JobOptions {
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as JobOptions;
    } catch {
      return { color: "bw", sides: "one-sided", paper: "A4", copies: 1 };
    }
  }
  return value;
}

export function toJob(row: JobRow): JobSummary {
  return {
    id: row.id,
    jobType: row.job_type,
    status: row.status,
    documentName: row.document_name,
    documentId: row.document_id,
    resultDocumentId: row.result_document_id,
    errorMessage: row.error_message,
    claimedBy: row.claimed_by,
    claimedByPairingId: row.claimed_by_pairing_id,
    createdBySub: row.created_by_sub,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    options: parseOptions(row.options),
  };
}

export async function createJob(input: {
  jobType: "print" | "scan" | "copy";
  documentName: string;
  documentId?: string | null;
  options: JobOptions;
  createdBySub?: string | null;
  createdByName?: string | null;
}): Promise<JobSummary> {
  const id = randomUUID();
  await sql(
    `insert into jobs
      (id, job_type, status, document_name, document_id, options, created_by_sub, created_by_name)
     values ($1,$2,'queued',$3,$4,$5::jsonb,$6,$7)`,
    [
      id,
      input.jobType,
      input.documentName,
      input.documentId ?? null,
      JSON.stringify(input.options),
      input.createdBySub ?? null,
      input.createdByName ?? null,
    ],
  );
  const job = await getJob(id);
  if (!job) throw new Error("Job was not saved");
  return job;
}

export async function getJob(id: string): Promise<JobSummary | null> {
  const rows = await sql<JobRow>("select * from jobs where id = $1", [id]);
  return rows[0] ? toJob(rows[0]) : null;
}

export async function listRecentJobs(limit = 20, ownerSub?: string | null): Promise<JobSummary[]> {
  const rows = ownerSub
    ? await sql<JobRow>(
        "select * from jobs where created_by_sub = $1 order by created_at desc limit $2",
        [ownerSub, limit],
      )
    : await sql<JobRow>(
        "select * from jobs order by created_at desc limit $1",
        [limit],
      );
  return rows.map(toJob);
}

export async function requeueStaleJobs(): Promise<void> {
  await sql(
    `update jobs
     set status = 'queued', claimed_by = null, claimed_by_pairing_id = null, claimed_at = null, updated_at = now()
     where status in ('claimed', 'printing', 'scanning')
       and claimed_at < now() - interval '10 minutes'`,
  );
}

export const QUEUE_TIMEOUT_SECONDS = 18;

export async function failStaleQueuedJobs(): Promise<void> {
  await sql(
    `update jobs
     set status = 'error',
         error_message = 'Office printer bridge is offline or did not respond',
         updated_at = now()
     where status = 'queued'
       and created_at < now() - interval '18 seconds'`,
  );
}

export async function claimNextJob(
  computerName: string,
  pairingId: string,
): Promise<JobSummary | null> {
  await requeueStaleJobs();
  await failStaleQueuedJobs();
  const rows = await sql<JobRow>(
    `update jobs
     set status = 'claimed', claimed_by = $1, claimed_by_pairing_id = $2, claimed_at = now(), updated_at = now()
     where id = (
       select id from jobs
       where status = 'queued'
       order by created_at asc
       limit 1
     )
     and status = 'queued'
     returning *`,
    [computerName, pairingId],
  );
  return rows[0] ? toJob(rows[0]) : null;
}

export async function updateJob(
  id: string,
  patch: {
    status?: string;
    errorMessage?: string | null;
    resultDocumentId?: string | null;
  },
): Promise<JobSummary | null> {
  await sql(
    `update jobs
     set status = coalesce($2, status),
         error_message = coalesce($3, error_message),
         result_document_id = coalesce($4, result_document_id),
         updated_at = now()
     where id = $1`,
    [id, patch.status ?? null, patch.errorMessage ?? null, patch.resultDocumentId ?? null],
  );
  return getJob(id);
}

export function clampCopies(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(20, Math.max(1, Math.round(n)));
}

export function parsePrintOptions(body: Record<string, unknown>): JobOptions {
  return {
    color: body.color === "color" ? "color" : "bw",
    sides: body.sides === "two-sided" ? "two-sided" : "one-sided",
    paper: body.paper === "A3" ? "A3" : "A4",
    copies: clampCopies(body.copies),
  };
}

export function parseScanOptions(body: Record<string, unknown>): JobOptions {
  return {
    color: body.color === "color" ? "color" : "bw",
    sides: "one-sided",
    paper: body.paper === "A3" ? "A3" : "A4",
    copies: 1,
    source: body.source === "adf" ? "adf" : "platen",
  };
}
