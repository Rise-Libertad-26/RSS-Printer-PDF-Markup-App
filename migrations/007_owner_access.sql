create table if not exists app_owner (
  id integer primary key default 1 check (id = 1),
  sub text not null,
  email text not null default '',
  user_id integer,
  updated_at timestamptz not null default now()
);

create table if not exists app_secrets_runtime (
  name text primary key,
  value text not null,
  created_at timestamptz not null default now()
);
