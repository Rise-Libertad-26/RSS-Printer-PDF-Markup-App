create table if not exists staff_emails (
  email text primary key,
  added_by text,
  created_at timestamptz not null default now()
);
