-- Painel de admin: só as contas desta tabela veem números da app.
-- Quem é admin é posto à mão (SQL), nunca pela app nem por este ficheiro.
create table public.admins (
  user_id uuid primary key references auth.users on delete cascade,
  created_at timestamptz default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Números agregados. Os emails saem mascarados; nunca sai o link do horário.
create function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;

  with activity as (
    select user_id, updated_at::date as d from public.items
    union select user_id, updated_at::date from public.money_transactions
    union select user_id, updated_at::date from public.agenda_entries
    union select user_id, updated_at::date from public.water_days
    union select user_id, updated_at::date from public.habit_checks
    union select user_id, updated_at::date from public.streak_days
  ),
  per_user as (
    select u.id, u.email, u.created_at, u.last_sign_in_at, u.email_confirmed_at,
      (select max(d) from activity a where a.user_id = u.id) as last_active,
      (select count(*) from public.items i where i.user_id = u.id) as foods,
      (select count(*) from public.streak_days s where s.user_id = u.id and s.complete) as lit_days
    from auth.users u
  )
  select jsonb_build_object(
    'users', jsonb_build_object(
      'total', (select count(*) from per_user),
      'confirmed', (select count(*) from per_user where email_confirmed_at is not null),
      'new7', (select count(*) from per_user where created_at > now() - interval '7 days'),
      'new30', (select count(*) from per_user where created_at > now() - interval '30 days'),
      'active1', (select count(distinct user_id) from activity where d >= current_date - 1),
      'active7', (select count(distinct user_id) from activity where d > current_date - 7),
      'active30', (select count(distinct user_id) from activity where d > current_date - 30)
    ),
    'daily', (
      select jsonb_agg(jsonb_build_object(
        'date', day::date,
        'signups', (select count(*) from per_user where created_at::date = day::date),
        'active', (select count(distinct user_id) from activity where d = day::date)
      ) order by day)
      from generate_series(current_date - 29, current_date, interval '1 day') as day
    ),
    'features', jsonb_build_object(
      'food', (select count(distinct user_id) from public.items),
      'agenda', (select count(distinct user_id) from public.agenda_entries),
      'money', (select count(distinct user_id) from public.money_transactions),
      'car', (select count(distinct user_id) from public.cars),
      'water', (select count(distinct user_id) from public.water_days),
      'habits', (select count(distinct user_id) from public.habits),
      'flame', (select count(distinct user_id) from public.streak_days where complete),
      'timetable', (select count(*) from public.timetable_sources),
      'push', (select count(distinct user_id) from public.push_subscriptions)
    ),
    'totals', jsonb_build_object(
      'foods', (select count(*) from public.items),
      'entries', (select count(*) from public.agenda_entries),
      'transactions', (select count(*) from public.money_transactions),
      'habits', (select count(*) from public.habits),
      'litDays', (select count(*) from public.streak_days where complete),
      'restored', (select count(*) from public.streak_days where restored)
    ),
    'people', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'email', case when email is null then null
          else left(split_part(email, '@', 1), 2) || '•••@' || split_part(email, '@', 2) end,
        'createdAt', created_at, 'lastSignIn', last_sign_in_at, 'lastActive', last_active,
        'confirmed', email_confirmed_at is not null, 'foods', foods, 'litDays', lit_days
      ) order by created_at desc), '[]'::jsonb)
      from (select * from per_user order by created_at desc limit 200) p
    )
  ) into result;
  return result;
end;
$$;
revoke execute on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;
