-- Passos por dia: objetivo, registo à mão e envio automático a partir do telemóvel.
-- O telemóvel usa um código pessoal que só serve para escrever passos (nunca para ler).
alter table public.user_settings
  add column step_goal int null check (step_goal between 500 and 100000),
  add column streak_steps boolean not null default false;

create table public.step_days (
  user_id uuid not null references auth.users on delete cascade,
  log_date date not null,
  steps int not null check (steps between 0 and 100000),
  updated_at timestamptz not null default now(),
  primary key (user_id, log_date)
);
alter table public.step_days enable row level security;
revoke all on public.step_days from anon;
grant select, insert, update, delete on public.step_days to authenticated;
create policy "own step days" on public.step_days for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Um código por pessoa. Só fica guardado o resumo (hash), sem acesso para a app.
create table public.step_codes (
  user_id uuid primary key references auth.users on delete cascade,
  code_hash text not null unique,
  tz text not null,
  created_at timestamptz not null default now(),
  last_at timestamptz null
);
alter table public.step_codes enable row level security;
revoke all on public.step_codes from anon, authenticated;

-- Cria o código (o anterior deixa de servir) e mostra-o esta única vez
create function public.create_step_code(p_tz text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  code text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  insert into public.step_codes (user_id, code_hash, tz)
  values (uid, encode(sha256(convert_to(code, 'UTF8')), 'hex'),
    coalesce((select name from pg_catalog.pg_timezone_names where name = p_tz limit 1), 'Europe/Lisbon'))
  on conflict (user_id) do update set code_hash = excluded.code_hash, tz = excluded.tz, created_at = now(), last_at = null;
  return code;
end;
$$;
revoke execute on function public.create_step_code(text) from public, anon;
grant execute on function public.create_step_code(text) to authenticated;

create function public.delete_step_code()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.step_codes where user_id = (select auth.uid());
$$;
revoke execute on function public.delete_step_code() from public, anon;
grant execute on function public.delete_step_code() to authenticated;

-- Sem linha = não há código. last_at diz quando chegaram passos pela última vez.
create function public.step_code_status()
returns table (last_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select c.last_at from public.step_codes c where c.user_id = (select auth.uid());
$$;
revoke execute on function public.step_code_status() from public, anon;
grant execute on function public.step_code_status() to authenticated;

-- Recebe os passos do telemóvel. O corpo do pedido é o único argumento:
--   Atalhos (iPhone):      { "code": "...", "steps": 8421 }            conta para hoje
--   HC Webhook (Android):  { "steps": [{ "count", "start_time" }] }    um total por dia, código em x-prumo-code
-- Fica sempre o número maior: um envio atrasado nunca apaga o que já lá está.
create function public.send_steps(jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  body jsonb := $1;
  code text;
  link public.step_codes;
  today date;
  raw text;
  saved int := 0;
  many boolean;
begin
  if jsonb_typeof(body) is distinct from 'object' then
    raise sqlstate 'PT400' using message = 'pedido_errado';
  end if;
  code := trim(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-prumo-code', body ->> 'code'));
  select * into link from public.step_codes c where c.code_hash = encode(sha256(convert_to(code, 'UTF8')), 'hex');
  if not found then
    raise sqlstate 'PT401' using message = 'codigo_errado', hint = 'Cria um código novo no Prumo, em Corrida.';
  end if;
  today := (now() at time zone link.tz)::date;

  if jsonb_typeof(body -> 'steps') = 'array' then
    if jsonb_array_length(body -> 'steps') > 5000 then
      raise sqlstate 'PT422' using message = 'escolhe_total_por_dia';
    end if;
    -- A hora local é a que vem escrita; em UTC (Z) usa-se o fuso da pessoa.
    with entries as (
      select (e ->> 'count')::numeric as n,
        case when e ->> 'start_time' like '%Z' then (e ->> 'start_time')::timestamptz at time zone link.tz
          else left(e ->> 'start_time', 19)::timestamp end as at
      from jsonb_array_elements(body -> 'steps') e
    ), days as (
      select at::date as d, count(*) as entries, max(n) filter (where at = date_trunc('day', at)) as n
      from entries group by at::date
    ), written as (
      -- Um dia que não começa à meia-noite está incompleto: não conta.
      insert into public.step_days as s (user_id, log_date, steps)
      select link.user_id, d, round(n)::int from days
      where entries = 1 and n between 1 and 100000 and d between today - 31 and today + 1
      on conflict (user_id, log_date) do update set steps = greatest(s.steps, excluded.steps), updated_at = now()
      returning 1
    )
    select (select count(*) from written), exists (select 1 from days where entries > 1) into saved, many;
    if many then
      raise sqlstate 'PT422' using message = 'escolhe_total_por_dia', hint = 'Em Steps, escolhe Daily.';
    end if;
  elsif jsonb_typeof(body -> 'steps') in ('number', 'string') then
    raw := trim(body ->> 'steps');
    -- "8.421" escrito como texto é oito mil; "8421,37" é uma soma com casas decimais.
    if jsonb_typeof(body -> 'steps') = 'string' and raw ~ '^\d{1,3}([.,]\d{3})+$' then
      raw := regexp_replace(raw, '[.,]', '', 'g');
    end if;
    raw := replace(raw, ',', '.');
    if raw !~ '^\d{1,9}(\.\d+)?$' or raw::numeric > 100000 then
      raise sqlstate 'PT422' using message = 'numero_errado', hint = 'Manda um só número: a soma dos passos de hoje.';
    end if;
    insert into public.step_days as s (user_id, log_date, steps) values (link.user_id, today, round(raw::numeric)::int)
    on conflict (user_id, log_date) do update set steps = greatest(s.steps, excluded.steps), updated_at = now();
    saved := 1;
  end if;

  if saved > 0 then update public.step_codes set last_at = now() where user_id = link.user_id; end if;
  return jsonb_build_object('ok', true, 'dias', saved);
end;
$$;
revoke execute on function public.send_steps(jsonb) from public;
grant execute on function public.send_steps(jsonb) to anon, authenticated;
