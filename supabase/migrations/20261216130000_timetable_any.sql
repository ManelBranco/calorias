-- Aceita o link iCal de qualquer calendário (https) e guarda o último pedido
-- ao feed, para limitar a frequência na função `horario`.
alter table public.timetable_sources add column if not exists last_fetch_at timestamptz null;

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
