-- Agenda: definições, fonte do horário, entradas, listas e itens de lista

create table public.user_settings (
  user_id uuid primary key references auth.users on delete cascade,
  sleep_minutes int not null default 480 check (sleep_minutes between 240 and 720),
  prep_minutes int not null default 60 check (prep_minutes between 0 and 240),
  free_day_bedtime time null,
  default_lists_created boolean not null default false,
  updated_at timestamptz default now()
);
alter table public.user_settings enable row level security;
create policy "own settings" on public.user_settings for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Sem políticas: inacessível diretamente; só via RPC security definer
create table public.timetable_sources (
  user_id uuid primary key references auth.users on delete cascade,
  url text not null,
  updated_at timestamptz default now()
);
alter table public.timetable_sources enable row level security;

create table public.agenda_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('task','event')),
  title text not null check (length(title) between 1 and 200),
  entry_date date not null,
  start_time time null,
  end_time time null,
  done boolean not null default false,
  notes text null,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  check (kind = 'task' or (start_time is not null and end_time is not null and end_time > start_time)),
  check (end_time is null or start_time is not null)
);
alter table public.agenda_entries enable row level security;
create policy "own entries" on public.agenda_entries for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index agenda_entries_user_id_idx on public.agenda_entries (user_id);

create table public.lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 60),
  slug text null,
  position int not null default 0,
  created_at timestamptz default now(),
  unique (user_id, slug)
);
alter table public.lists enable row level security;
create policy "own lists" on public.lists for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index lists_user_id_idx on public.lists (user_id);

create table public.list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  text text not null check (length(text) between 1 and 200),
  done boolean not null default false,
  position int not null default 0,
  created_at timestamptz default now()
);
alter table public.list_items enable row level security;
create policy "own list items" on public.list_items for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index list_items_user_id_idx on public.list_items (user_id);
create index list_items_list_id_idx on public.list_items (list_id);

create or replace function public.set_timetable_url(p_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if p_url is null or length(trim(p_url)) = 0 then
    delete from public.timetable_sources where user_id = auth.uid();
    return;
  end if;
  if p_url !~ '^https://inforestudante\.ipleiria\.pt/' then
    raise exception 'invalid_timetable_url';
  end if;
  insert into public.timetable_sources (user_id, url, updated_at)
  values (auth.uid(), p_url, now())
  on conflict (user_id) do update set url = excluded.url, updated_at = now();
end;
$$;
revoke execute on function public.set_timetable_url(text) from public, anon;
grant execute on function public.set_timetable_url(text) to authenticated;

create or replace function public.has_timetable()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.timetable_sources where user_id = auth.uid());
$$;
revoke execute on function public.has_timetable() from public, anon;
grant execute on function public.has_timetable() to authenticated;
