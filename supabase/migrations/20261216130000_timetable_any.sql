-- Aceita o link iCal de qualquer calendário (https). O limite de pedidos vive
-- numa tabela à parte para não se perder ao remover e voltar a guardar o link.
create table if not exists public.timetable_fetch_log (
  user_id uuid primary key references auth.users on delete cascade,
  last_fetch_at timestamptz not null
);
alter table public.timetable_fetch_log enable row level security;
revoke all on public.timetable_fetch_log from anon, authenticated;

create or replace function public.claim_timetable_fetch(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed boolean;
begin
  insert into public.timetable_fetch_log as l (user_id, last_fetch_at)
  values (p_user, now())
  on conflict (user_id) do update set last_fetch_at = now()
    where l.last_fetch_at < now() - interval '30 seconds'
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;
revoke execute on function public.claim_timetable_fetch(uuid) from public, anon, authenticated;
grant execute on function public.claim_timetable_fetch(uuid) to service_role;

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
  if p_url !~ '^https://' or length(p_url) > 2000 then
    raise exception 'invalid_timetable_url';
  end if;
  insert into public.timetable_sources (user_id, url, updated_at)
  values (auth.uid(), p_url, now())
  on conflict (user_id) do update set url = excluded.url, updated_at = now();
end;
$$;
revoke execute on function public.set_timetable_url(text) from public, anon;
grant execute on function public.set_timetable_url(text) to authenticated;
