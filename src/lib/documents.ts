import { randomUUID } from "node:crypto";
import { sql } from "./db";
import { asBytes } from "./http";
import { buildFilename } from "./naming";
import type { DocumentSummary } from "./types";

type DocumentRow = {
  id: string;
  document_name: string;
  normalized_name: string;
  revision: number;
  filename: string;
  source: string;
  pdf?: unknown;
  page_count: number | null;
  created_by_sub: string | null;
  created_by_name: string | null;
  created_at: string | Date;
};

export function toSummary(row: DocumentRow): DocumentSummary {
  return {
    id: row.id,
    documentName: row.document_name,
    revision: Number(row.revision),
    filename: row.filename,
    source: row.source,
    pageCount: row.page_count == null ? null : Number(row.page_count),
    createdByName: row.created_by_name,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function nextRevision(
  normalized: string,
  documentName: string,
  ownerSub: string,
): Promise<number> {
  const rows = await sql<{ current_revision: number }>(
    `insert into document_revisions (owner_sub, normalized_name, document_name, current_revision)
     values ($1, $2, $3, 1)
     on conflict (owner_sub, normalized_name) do update
     set current_revision = document_revisions.current_revision + 1,
         document_name = excluded.document_name
     returning current_revision`,
    [ownerSub, normalized, documentName],
  );
  return Number(rows[0]?.current_revision ?? 1);
}

export async function peekNextRevision(normalized: string, ownerSub: string): Promise<number> {
  const rows = await sql<{ current_revision: number }>(
    "select current_revision from document_revisions where owner_sub = $1 and normalized_name = $2",
    [ownerSub, normalized],
  );
  return Number(rows[0]?.current_revision ?? 0) + 1;
}

export async function saveDocument(input: {
  documentName: string;
  normalized: string;
  source: string;
  pdf: Uint8Array;
  pageCount?: number | null;
  createdBySub?: string | null;
  createdByName?: string | null;
  action: string;
  detail?: string | null;
}): Promise<DocumentSummary> {
  const ownerSub = input.createdBySub?.trim() || "";
  const revision = await nextRevision(input.normalized, input.documentName, ownerSub);
  const filename = buildFilename(input.documentName, revision);
  const id = randomUUID();
  await sql(
    `insert into documents
      (id, document_name, normalized_name, revision, filename, source, pdf, page_count, created_by_sub, created_by_name)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      id,
      input.documentName,
      input.normalized,
      revision,
      filename,
      input.source,
      Buffer.from(input.pdf),
      input.pageCount ?? null,
      input.createdBySub ?? null,
      input.createdByName ?? null,
    ],
  );
  await addHistory({
    documentId: id,
    documentName: input.documentName,
    revision,
    filename,
    action: input.action,
    detail: input.detail ?? null,
    actorName: input.createdByName ?? null,
    actorSub: input.createdBySub ?? null,
  });
  return {
    id,
    documentName: input.documentName,
    revision,
    filename,
    source: input.source,
    pageCount: input.pageCount ?? null,
    createdByName: input.createdByName ?? null,
    createdAt: new Date().toISOString(),
  };
}

export async function listDocuments(
  query = "",
  limit = 80,
  ownerSub?: string | null,
): Promise<DocumentSummary[]> {
  const like = `%${query.trim().toLowerCase()}%`;
  const rows = ownerSub
    ? query.trim()
      ? await sql<DocumentRow>(
          `select id, document_name, normalized_name, revision, filename, source, page_count, created_by_sub, created_by_name, created_at
           from documents
           where created_by_sub = $1 and (lower(document_name) like $2 or lower(filename) like $2)
           order by created_at desc
           limit $3`,
          [ownerSub, like, limit],
        )
      : await sql<DocumentRow>(
          `select id, document_name, normalized_name, revision, filename, source, page_count, created_by_sub, created_by_name, created_at
           from documents
           where created_by_sub = $1
           order by created_at desc
           limit $2`,
          [ownerSub, limit],
        )
    : query.trim()
      ? await sql<DocumentRow>(
          `select id, document_name, normalized_name, revision, filename, source, page_count, created_by_sub, created_by_name, created_at
           from documents
           where lower(document_name) like $1 or lower(filename) like $1
           order by created_at desc
           limit $2`,
          [like, limit],
        )
      : await sql<DocumentRow>(
          `select id, document_name, normalized_name, revision, filename, source, page_count, created_by_sub, created_by_name, created_at
           from documents
           order by created_at desc
           limit $1`,
          [limit],
        );
  return rows.map(toSummary);
}

export async function getDocument(
  id: string,
): Promise<(DocumentSummary & { pdf: Uint8Array; createdBySub: string | null }) | null> {
  const rows = await sql<DocumentRow>(
    `select id, document_name, normalized_name, revision, filename, source, pdf, page_count, created_by_sub, created_by_name, created_at
     from documents where id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return { ...toSummary(row), createdBySub: row.created_by_sub, pdf: asBytes(row.pdf) };
}

export async function addHistory(input: {
  documentId?: string | null;
  documentName: string;
  revision?: number | null;
  filename?: string | null;
  action: string;
  detail?: string | null;
  actorName?: string | null;
  actorSub?: string | null;
}): Promise<void> {
  await sql(
    `insert into history (id, document_id, document_name, revision, filename, action, detail, actor_name, actor_sub)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      randomUUID(),
      input.documentId ?? null,
      input.documentName,
      input.revision ?? null,
      input.filename ?? null,
      input.action,
      input.detail ?? null,
      input.actorName ?? null,
      input.actorSub ?? null,
    ],
  );
}

export async function listHistory(query = "", limit = 150, ownerSub?: string | null) {
  const like = `%${query.trim().toLowerCase()}%`;
  const rows = ownerSub
    ? query.trim()
      ? await sql<{
          id: string;
          document_id: string | null;
          document_name: string;
          revision: number | null;
          filename: string | null;
          action: string;
          detail: string | null;
          actor_name: string | null;
          created_at: string | Date;
        }>(
          `select id, document_id, document_name, revision, filename, action, detail, actor_name, created_at
           from history
           where actor_sub = $1 and (lower(document_name) like $2 or lower(coalesce(filename, '')) like $2)
           order by created_at desc
           limit $3`,
          [ownerSub, like, limit],
        )
      : await sql<{
          id: string;
          document_id: string | null;
          document_name: string;
          revision: number | null;
          filename: string | null;
          action: string;
          detail: string | null;
          actor_name: string | null;
          created_at: string | Date;
        }>(
          `select id, document_id, document_name, revision, filename, action, detail, actor_name, created_at
           from history
           where actor_sub = $1
           order by created_at desc
           limit $2`,
          [ownerSub, limit],
        )
    : query.trim()
      ? await sql<{
          id: string;
          document_id: string | null;
          document_name: string;
          revision: number | null;
          filename: string | null;
          action: string;
          detail: string | null;
          actor_name: string | null;
          created_at: string | Date;
        }>(
          `select id, document_id, document_name, revision, filename, action, detail, actor_name, created_at
           from history
           where lower(document_name) like $1 or lower(coalesce(filename, '')) like $1
           order by created_at desc
           limit $2`,
          [like, limit],
        )
      : await sql<{
          id: string;
          document_id: string | null;
          document_name: string;
          revision: number | null;
          filename: string | null;
          action: string;
          detail: string | null;
          actor_name: string | null;
          created_at: string | Date;
        }>(
          `select id, document_id, document_name, revision, filename, action, detail, actor_name, created_at
           from history
           order by created_at desc
           limit $1`,
          [limit],
        );
  return rows.map((row) => ({
    id: row.id,
    documentId: row.document_id,
    documentName: row.document_name,
    revision: row.revision == null ? null : Number(row.revision),
    filename: row.filename,
    action: row.action,
    detail: row.detail,
    actorName: row.actor_name,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}
