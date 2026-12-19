-- Água à medida, hábitos e chama (sequência)

-- Copos pequenos com objetivos altos passam dos 20; cada dia guarda o seu tamanho de copo
alter table public.water_days drop constraint water_days_glasses_check;
alter table public.water_days add constraint water_days_glasses_check check (glasses between 0 and 60);
alter table public.water_days add column glass_ml int not null default 250 check (glass_ml between 50 and 1000);

alter table public.user_settings
  add column water_goal int not null default 8 check (water_goal between 1 and 40),
  add column glass_ml int not null default 250 check (glass_ml between 50 and 1000),
  add column streak_water boolean not null default true,
  add column streak_food boolean not null default true;

create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 60),
  days int not null default 127 check (days between 1 and 127), -- bit 0 = domingo
  position int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.habits enable row level security;
create policy "own habits" on public.habits for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index habits_user_id_idx on public.habits (user_id);

create table public.habit_checks (
  habit_id uuid not null references public.habits on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  log_date date not null,
  done boolean not null default true,
  updated_at timestamptz default now(),
  primary key (habit_id, log_date)
);
alter table public.habit_checks enable row level security;
create policy "own habit checks" on public.habit_checks for all
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.habits h where h.id = habit_id and h.user_id = (select auth.uid()))
  );
create index habit_checks_user_id_idx on public.habit_checks (user_id);

-- Um registo por dia da chama: concluído, descanso ou recuperado
create table public.streak_days (
  user_id uuid not null references auth.users on delete cascade,
  log_date date not null,
  complete boolean not null default false,
  rest boolean not null default false,
  restored boolean not null default false,
  updated_at timestamptz default now(),
  primary key (user_id, log_date)
);
alter table public.streak_days enable row level security;
create policy "own streak days" on public.streak_days for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
