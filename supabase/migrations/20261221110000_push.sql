-- Resumo da manhã: a app prepara as mensagens dos próximos dias e o servidor
-- só as entrega à hora certa (nunca lê a agenda nem o horário).
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  endpoint text not null unique check (
    length(endpoint) <= 1000 and
    endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
  ),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  last_test_at timestamptz null,
  updated_at timestamptz default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

create table public.push_messages (
  id bigint generated always as identity primary key,
  subscription_id uuid not null references public.push_subscriptions on delete cascade,
  send_at timestamptz not null,
  title text not null check (length(title) between 1 and 80),
  body text not null check (length(body) between 1 and 300)
);
alter table public.push_messages enable row level security;
revoke all on public.push_messages from anon, authenticated;
create index push_messages_send_at_idx on public.push_messages (send_at);
create index push_messages_subscription_idx on public.push_messages (subscription_id);

-- Chaves do envio: geradas no servidor, sem acesso para a app
create table public.push_config (
  id boolean primary key default true check (id),
  vapid_public text null,
  vapid_private jsonb null,
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
insert into public.push_config (id) values (true);

-- Guarda este aparelho e substitui as mensagens que ainda não saíram
create function public.save_push(p_endpoint text, p_p256dh text, p_auth text, p_messages jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  sub uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if jsonb_typeof(p_messages) <> 'array' or jsonb_array_length(p_messages) > 14 then
    raise exception 'invalid_messages';
  end if;
  -- O mesmo browser com outra conta: deixa de pertencer à anterior
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id <> uid;
  insert into public.push_subscriptions as s (user_id, endpoint, p256dh, auth)
  values (uid, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, updated_at = now()
  returning s.id into sub;
  if (select count(*) from public.push_subscriptions where user_id = uid) > 10 then
    raise exception 'too_many_devices';
  end if;
  delete from public.push_messages where subscription_id = sub;
  insert into public.push_messages (subscription_id, send_at, title, body)
  select sub, m.send_at, m.title, m.body
  from jsonb_to_recordset(p_messages) as m(send_at timestamptz, title text, body text)
  where m.send_at > now() and m.send_at < now() + interval '15 days';
end;
$$;
revoke execute on function public.save_push(text, text, text, jsonb) from public, anon;
grant execute on function public.save_push(text, text, text, jsonb) to authenticated;

create function public.delete_push(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
$$;
revoke execute on function public.delete_push(text) from public, anon;
grant execute on function public.delete_push(text) to authenticated;

-- Tira da fila o que já devia ter saído; com mais de 2 h de atraso, perde-se
create function public.claim_push_messages()
returns table (subscription_id uuid, endpoint text, p256dh text, auth text, title text, body text)
language sql
security definer
set search_path = ''
as $$
  with due as (
    delete from public.push_messages where send_at <= now()
    returning push_messages.subscription_id, send_at, title, body
  )
  select s.id, s.endpoint, s.p256dh, s.auth, d.title, d.body
  from due d join public.push_subscriptions s on s.id = d.subscription_id
  where d.send_at > now() - interval '2 hours';
$$;
revoke execute on function public.claim_push_messages() from public, anon, authenticated;
grant execute on function public.claim_push_messages() to service_role;

-- Teste pedido pelo utilizador: só para um aparelho seu, uma vez por minuto
create function public.claim_push_test(p_user uuid, p_endpoint text)
returns table (subscription_id uuid, endpoint text, p256dh text, auth text)
language sql
security definer
set search_path = ''
as $$
  update public.push_subscriptions s set last_test_at = now()
  where s.user_id = p_user and s.endpoint = p_endpoint
    and (s.last_test_at is null or s.last_test_at < now() - interval '1 minute')
  returning s.id, s.endpoint, s.p256dh, s.auth;
$$;
revoke execute on function public.claim_push_test(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_push_test(uuid, text) to service_role;

-- De 5 em 5 minutos, e só chama a função quando há mensagens para entregar
select cron.schedule('prumo-resumo', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://agmoetqqqucrtmzuuluv.supabase.co/functions/v1/resumo',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.cron_secret),
    body := '{"action":"send"}'::jsonb
  )
  from public.push_config c
  where exists (select 1 from public.push_messages where send_at <= now());
$cron$);
