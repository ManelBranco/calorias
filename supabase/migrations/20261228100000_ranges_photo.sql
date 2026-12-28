-- Hábitos com intervalo de datas (opcional) e limite diário das fotos do prato

alter table public.habits
  add column if not exists start_date date,
  add column if not exists end_date date,
  add constraint habits_range_check check (start_date is null or end_date is null or end_date >= start_date);

-- Cada foto custa dinheiro: conta-se por conta e por dia. Só a função `prato` lhe mexe.
create table public.photo_scans (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  count int not null default 0,
  primary key (user_id, day)
);
alter table public.photo_scans enable row level security;
revoke all on public.photo_scans from anon, authenticated;

-- Reserva uma foto: 'ok', 'user_limit' (20 por conta) ou 'app_limit' (300 no total).
create function public.claim_photo_scan(p_user uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Europe/Lisbon')::date;
  claimed int;
begin
  -- Um de cada vez, para o total nunca passar do limite.
  perform pg_advisory_xact_lock(hashtext('claim_photo_scan'));
  if (select coalesce(sum(count), 0) from public.photo_scans where day = today) >= 300 then
    return 'app_limit';
  end if;
  insert into public.photo_scans as s (user_id, day, count) values (p_user, today, 1)
  on conflict (user_id, day) do update set count = s.count + 1 where s.count < 20
  returning count into claimed;
  return case when claimed is null then 'user_limit' else 'ok' end;
end;
$$;
revoke execute on function public.claim_photo_scan(uuid) from public, anon, authenticated;
grant execute on function public.claim_photo_scan(uuid) to service_role;
