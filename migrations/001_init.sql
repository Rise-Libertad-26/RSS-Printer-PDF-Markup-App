create table if not exists settings (
  id integer primary key default 1,
  phone_capture_enabled boolean not null default true,
  printer_ip text not null default '192.168.0.215',
  constraint settings_singleton check (id = 1)
);

insert into settings (id, phone_capture_enabled, printer_ip)
values (1, true, '192.168.0.215')
on conflict (id) do nothing;

create table if not exists document_revisions (
  normalized_name text primary key,
  document_name text not null,
  current_revision integer not null default 0
);

create table if not exists documents (
  id text primary key,
  document_name text not null,
  normalized_name text not null,
  revision integer not null,
  filename text not null,
  source text not null,
  pdf bytea not null,
  page_count integer,
  created_by_sub text,
  created_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists documents_normalized_idx on documents (normalized_name, revision desc);
create index if not exists documents_created_idx on documents (created_at desc);

create table if not exists bridges (
  id text primary key,
  computer_name text not null unique,
  last_heartbeat timestamptz not null,
  printer_ip text,
  version text
);

create table if not exists jobs (
  id text primary key,
  job_type text not null,
  status text not null,
  document_name text not null,
  document_id text,
  options jsonb not null default '{}'::jsonb,
  claimed_by text,
  claimed_at timestamptz,
  result_document_id text,
  error_message text,
  created_by_sub text,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists jobs_status_idx on jobs (status, created_at);

create table if not exists history (
  id text primary key,
  document_id text,
  document_name text not null,
  revision integer,
  filename text,
  action text not null,
  detail text,
  actor_name text,
  created_at timestamptz not null default now()
);

create index if not exists history_created_idx on history (created_at desc);
create index if not exists history_name_idx on history (document_name);
