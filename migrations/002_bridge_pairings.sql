create table if not exists bridge_pairings (
  id text primary key,
  label text not null,
  token_hash text not null unique,
  computer_name text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);

create index if not exists bridge_pairings_active_idx
  on bridge_pairings (revoked_at, created_at desc);
