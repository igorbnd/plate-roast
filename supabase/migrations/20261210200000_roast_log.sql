-- Log of fresh (uncached) roasts, used by the Edge Function for rate limiting.
create table public.roast_log (
  id     bigint generated always as identity primary key,
  client text not null,
  at     timestamptz not null default now()
);
create index roast_log_at on public.roast_log (at);
create index roast_log_client_at on public.roast_log (client, at);
-- RLS on, no policies: only the service role (Edge Function) can touch it.
alter table public.roast_log enable row level security;
