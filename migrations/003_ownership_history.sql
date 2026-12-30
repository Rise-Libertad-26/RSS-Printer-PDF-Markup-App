alter table history add column if not exists actor_sub text;

create index if not exists history_actor_idx on history (actor_sub, created_at desc);

alter table document_revisions add column if not exists owner_sub text not null default '';

alter table document_revisions drop constraint if exists document_revisions_pkey;

alter table document_revisions add primary key (owner_sub, normalized_name);

create index if not exists documents_owner_idx on documents (created_by_sub, created_at desc);
