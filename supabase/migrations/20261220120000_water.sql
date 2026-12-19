-- Água: copos (250 ml) bebidos por dia
create table public.water_days (
  user_id uuid not null references auth.users on delete cascade,
  log_date date not null,
  glasses int not null default 0 check (glasses between 0 and 20),
  updated_at timestamptz default now(),
  primary key (user_id, log_date)
);
alter table public.water_days enable row level security;
create policy "own water days" on public.water_days for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
