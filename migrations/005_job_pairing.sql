alter table jobs add column if not exists claimed_by_pairing_id text;

create index if not exists jobs_claimed_pairing_idx
  on jobs (claimed_by_pairing_id, status);
