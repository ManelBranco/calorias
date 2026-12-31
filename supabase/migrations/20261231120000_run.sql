-- Corrida: planos (uns a seguir aos outros) e corridas feitas.
-- As semanas não se guardam: são calculadas na app a partir do plano e das corridas.

create table public.run_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  goal_km numeric(5,2) not null check (goal_km between 1 and 42.2),
  target_min numeric(6,2) null check (target_min between 3 and 600),
  now_km numeric(5,2) not null check (now_km between 1 and 42.2),
  now_min numeric(6,2) not null check (now_min between 3 and 600),
  pace_min numeric(6,2) null check (pace_min between 3 and 600),
  per_week int not null check (per_week between 2 and 4),
  start_date date not null,
  status text not null default 'active' check (status in ('active','done','stopped')),
  ended_on date null,
  created_at timestamptz not null default now(),
  updated_at timestamptz default now()
);
alter table public.run_plans enable row level security;
create policy "own run plans" on public.run_plans for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index run_plans_user_id_idx on public.run_plans (user_id);
-- Sem índice único de "um plano ativo": dois aparelhos sem ligação podem criar
-- um cada, e o segundo seria recusado e perdido. A app usa o mais recente.

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  -- Sem chave estrangeira pela mesma razão: uma corrida nunca se perde por causa do plano.
  plan_id uuid null,
  run_date date not null,
  km numeric(5,2) not null check (km between 0.1 and 100),
  secs int not null check (secs between 15 and 86400),
  hr int null check (hr between 40 and 230),
  walk boolean not null default false,
  effort text not null default 'right' check (effort in ('easy','right','hard')),
  pain text not null default 'none' check (pain in ('none','stitch','sore','bit','pain')),
  source text not null default 'manual' check (source in ('manual','captura','gps')),
  created_at timestamptz not null default now(),
  updated_at timestamptz default now()
);
alter table public.runs enable row level security;
create policy "own runs" on public.runs for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index runs_user_date_idx on public.runs (user_id, run_date);

-- Dias de ginásio (segunda a domingo: n nada, g ginásio, l pernas) e a corrida na chama.
alter table public.user_settings
  add column gym_days text not null default 'nnnnnnn' check (gym_days ~ '^[ngl]{7}$'),
  add column streak_run boolean not null default true;
