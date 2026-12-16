-- Dinheiro: movimentos, orçamentos mensais e objetivos de poupança,
-- mais os interruptores das fontes automáticas (guardados na conta).

create table public.money_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('expense','income')),
  amount numeric(10,2) not null check (amount >= 0.01 and amount <= 1000000),
  category text not null check (
    (kind = 'expense' and category in ('alimentacao','casa','transportes','lazer','saude','estudos','compras','outros'))
    or (kind = 'income' and category in ('salario','bolsa','outros_receita'))
  ),
  tx_date date not null,
  note text null check (length(note) <= 200),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.money_transactions enable row level security;
create policy "own money transactions" on public.money_transactions for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index money_transactions_user_id_idx on public.money_transactions (user_id);
create index money_transactions_user_date_idx on public.money_transactions (user_id, tx_date);

create table public.money_budgets (
  user_id uuid not null references auth.users on delete cascade,
  category text not null check (category in ('alimentacao','casa','transportes','lazer','saude','estudos','compras','outros')),
  monthly_limit numeric(10,2) not null check (monthly_limit >= 0.01 and monthly_limit <= 1000000),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  primary key (user_id, category)
);
alter table public.money_budgets enable row level security;
create policy "own money budgets" on public.money_budgets for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index money_budgets_user_id_idx on public.money_budgets (user_id);

create table public.money_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 40),
  target numeric(10,2) not null check (target >= 0.01 and target <= 1000000),
  saved numeric(10,2) not null default 0 check (saved >= 0 and saved <= 1000000),
  deadline date null,
  position int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.money_goals enable row level security;
create policy "own money goals" on public.money_goals for all
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index money_goals_user_id_idx on public.money_goals (user_id);

-- Fontes automáticas: contar (ou não) os gastos do Diário e do Carro
alter table public.user_settings
  add column money_auto_diary boolean not null default true,
  add column money_auto_car boolean not null default true;
