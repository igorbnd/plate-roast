-- One nickname per car, shown publicly; first claimer keeps it.
alter table public.checks add column nickname text;

-- Who claimed each car's nickname (private: RLS on, no policies, service role only).
create table public.nickname_claims (
  reg    text primary key references public.checks (reg) on delete cascade,
  client text not null,
  at     timestamptz not null default now()
);
alter table public.nickname_claims enable row level security;
