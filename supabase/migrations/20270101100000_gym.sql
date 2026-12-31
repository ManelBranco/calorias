-- Ginásio: treinos do plano, treinos feitos, medidas do corpo e preferências.
-- Os exercícios de cada treino vão em jsonb: lê-se e grava-se sempre o treino inteiro.

create table public.gym_workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  -- 0 = segunda, 6 = domingo. Vazio: treino livre.
  days smallint[] not null default '{}' check (days <@ array[0,1,2,3,4,5,6]::smallint[]),
  start_time time null,
  exercises jsonb not null check (jsonb_typeof(exercises) = 'array' and pg_column_size(exercises) < 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz default now()
);
alter table public.gym_workouts enable row level security;
create policy "own gym workouts" on public.gym_workouts for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index gym_workouts_user_id_idx on public.gym_workouts (user_id);

create table public.gym_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  -- Sem chave estrangeira: um treino feito nunca se perde por causa do plano.
  workout_id uuid null,
  name text not null check (char_length(name) between 1 and 40),
  log_date date not null,
  start_time time null,
  minutes int not null default 0 check (minutes between 0 and 600),
  exercises jsonb not null check (jsonb_typeof(exercises) = 'array' and pg_column_size(exercises) < 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz default now()
);
alter table public.gym_logs enable row level security;
create policy "own gym logs" on public.gym_logs for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index gym_logs_user_date_idx on public.gym_logs (user_id, log_date);

create table public.body_measures (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('peito','ombros','braco','antebraco','cintura','abdomen','anca','coxa','gemeo')),
  log_date date not null,
  value numeric(5,1) not null check (value between 5 and 400),
  updated_at timestamptz default now()
);
alter table public.body_measures enable row level security;
create policy "own body measures" on public.body_measures for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index body_measures_user_date_idx on public.body_measures (user_id, log_date);

create table public.gym_prefs (
  user_id uuid primary key references auth.users on delete cascade,
  goals jsonb not null default '{}' check (jsonb_typeof(goals) = 'object'),
  priorities text[] not null default '{}',
  notes jsonb not null default '{}' check (jsonb_typeof(notes) = 'object'),
  updated_at timestamptz default now()
);
alter table public.gym_prefs enable row level security;
create policy "own gym prefs" on public.gym_prefs for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
