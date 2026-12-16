-- Carro: carros, abastecimentos, despesas, itens de lista com data e bucket das fotos

create table public.cars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  make text not null check (length(make) between 1 and 40),
  model text not null check (length(model) between 1 and 60),
  year int null check (year between 1950 and 2100),
  fuel text not null check (fuel in ('gasolina','gasoleo','gpl','eletrico','hibrido')),
  color text null check (length(color) <= 30),
  plate text null check (length(plate) <= 12),
  registration_date date null,
  last_inspection_date date null,
  insurance_renewal_date date null,
  oil_interval_km int null check (oil_interval_km between 1000 and 50000),
  last_oil_km int null check (last_oil_km >= 0),
  initial_km int not null default 0 check (initial_km >= 0),
  photo_version text null check (length(photo_version) <= 40),
  photo_settings jsonb not null default '{}'::jsonb,
  position int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.cars enable row level security;
create policy "own cars" on public.cars for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index cars_user_id_idx on public.cars (user_id);

create table public.car_refuels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  car_id uuid not null references public.cars on delete cascade,
  refuel_date date not null,
  refuel_time time null,
  odometer int not null check (odometer >= 0),
  liters numeric(7,2) not null check (liters > 0 and liters <= 200),
  total numeric(8,2) not null check (total > 0 and total <= 1000),
  full_tank boolean not null default true,
  station text null check (length(station) <= 60),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.car_refuels enable row level security;
create policy "own refuels" on public.car_refuels for all
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.cars c where c.id = car_id and c.user_id = (select auth.uid()))
  );
create index car_refuels_user_id_idx on public.car_refuels (user_id);
create index car_refuels_car_id_idx on public.car_refuels (car_id);

create table public.car_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  car_id uuid not null references public.cars on delete cascade,
  expense_date date not null,
  category text not null check (category in ('seguro','iuc','inspecao','revisao','pneus','portagens','estacionamento','lavagem','reparacao','outro')),
  amount numeric(10,2) not null check (amount > 0 and amount <= 100000),
  odometer int null check (odometer >= 0),
  notes text null check (length(notes) <= 200),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.car_expenses enable row level security;
create policy "own expenses" on public.car_expenses for all
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.cars c where c.id = car_id and c.user_id = (select auth.uid()))
  );
create index car_expenses_user_id_idx on public.car_expenses (user_id);
create index car_expenses_car_id_idx on public.car_expenses (car_id);

-- Itens de lista com dia e hora (hora só com dia)
alter table public.list_items
  add column due_date date null,
  add column due_time time null,
  add constraint list_items_due_time_needs_date check (due_time is null or due_date is not null);

-- Fotos dos carros: bucket privado, cada conta só mexe na sua pasta <user_id>/
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('car-photos', 'car-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

create policy "car photos select own" on storage.objects for select to authenticated
  using (bucket_id = 'car-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "car photos insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'car-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "car photos update own" on storage.objects for update to authenticated
  using (bucket_id = 'car-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'car-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "car photos delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'car-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
