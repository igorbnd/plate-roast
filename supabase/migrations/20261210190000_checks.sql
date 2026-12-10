-- Every roasted car. Written only by the `roast` Edge Function (service role); readable by everyone.
create table public.checks (
  reg          text primary key,
  masked_reg   text not null,
  make         text,
  model        text,
  colour       text,
  fuel         text,
  year         int,
  mileage      int,
  tests        int,
  fails        int,
  heap_score   int not null default 0,
  ulez         text,
  spice        text,
  roast        jsonb,
  analysis     jsonb,
  image_url    text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.checks enable row level security;
create policy "anyone can read checks" on public.checks for select using (true);

-- Known model problems from Tavily, cached per make+model so the room shares one search.
create table public.model_issues (
  key        text primary key,
  summary    text,
  created_at timestamptz not null default now()
);
alter table public.model_issues enable row level security;

-- Live Hall of Shame + images arriving after the roast.
alter publication supabase_realtime add table public.checks;

-- Public bucket for generated car pictures.
insert into storage.buckets (id, name, public) values ('cars', 'cars', true)
on conflict (id) do nothing;
