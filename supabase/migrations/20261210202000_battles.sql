-- Car Battle: two roasted cars, the room votes which is the bigger heap.
create table public.battles (
  id         uuid primary key default gen_random_uuid(),
  reg_a      text not null references public.checks (reg) on delete cascade,
  reg_b      text not null references public.checks (reg) on delete cascade,
  votes_a    int not null default 0,
  votes_b    int not null default 0,
  created_at timestamptz not null default now(),
  check (reg_a <> reg_b)
);
alter table public.battles enable row level security;
create policy "anyone can read battles" on public.battles for select using (true);

-- One vote per visitor per battle (private).
create table public.battle_votes (
  battle_id uuid not null references public.battles (id) on delete cascade,
  client    text not null,
  side      text not null check (side in ('a', 'b')),
  primary key (battle_id, client)
);
alter table public.battle_votes enable row level security;

create function public.create_battle(a text, b text) returns uuid
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if a = b then raise exception 'Pick two different cars'; end if;
  if (select count(*) from checks where reg in (a, b)) < 2 then raise exception 'Roast both cars first'; end if;
  insert into battles (reg_a, reg_b) values (a, b) returning id into new_id;
  return new_id;
end $$;

create function public.vote_battle(bid uuid, pick text, voter text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if pick not in ('a', 'b') or length(voter) < 8 or length(voter) > 64 then raise exception 'Bad vote'; end if;
  insert into battle_votes (battle_id, client, side) values (bid, voter, pick)
  on conflict (battle_id, client) do update set side = excluded.side;
  update battles set
    votes_a = (select count(*) from battle_votes where battle_id = bid and side = 'a'),
    votes_b = (select count(*) from battle_votes where battle_id = bid and side = 'b')
  where id = bid;
end $$;

revoke all on function public.create_battle(text, text) from public;
revoke all on function public.vote_battle(uuid, text, text) from public;
grant execute on function public.create_battle(text, text) to anon, authenticated;
grant execute on function public.vote_battle(uuid, text, text) to anon, authenticated;

alter publication supabase_realtime add table public.battles;
