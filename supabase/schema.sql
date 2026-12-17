-- ============================================================================
-- FinanzasApp - Esquema PostgreSQL / Supabase (Fase 1 + Complemento Familiar/Prima)
-- Ejecutar completo en el SQL Editor de Supabase
-- ============================================================================

-- Extensión para generación de UUIDs
create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. FUNCIÓN GENÉRICA PARA UPDATED_AT
-- ============================================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- 2. TABLA: profiles
-- ============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  currency text not null default 'COP' check (currency in ('COP', 'USD', 'EUR', 'MXN')),
  locale text not null default 'es-CO',
  monthly_income_goal numeric(14, 2) not null default 0 check (monthly_income_goal >= 0),
  ant_expense_threshold numeric(14, 2) not null default 30000 check (ant_expense_threshold >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Crear perfil automáticamente al registrar un usuario en auth.users
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, currency, locale, ant_expense_threshold)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'currency', 'COP'),
    case
      when coalesce(new.raw_user_meta_data ->> 'currency', 'COP') = 'USD' then 'en-US'
      when coalesce(new.raw_user_meta_data ->> 'currency', 'COP') = 'EUR' then 'es-ES'
      when coalesce(new.raw_user_meta_data ->> 'currency', 'COP') = 'MXN' then 'es-MX'
      else 'es-CO'
    end,
    case
      when coalesce(new.raw_user_meta_data ->> 'currency', 'COP') = 'USD' then 10
      when coalesce(new.raw_user_meta_data ->> 'currency', 'COP') = 'EUR' then 10
      when coalesce(new.raw_user_meta_data ->> 'currency', 'COP') = 'MXN' then 150
      else 30000
    end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- 3. TABLA: household_members (Titulares del hogar, ej. Pámela, Marco)
-- ============================================================================
create table if not exists public.household_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#10b981',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_household_members_user_id
  on public.household_members(user_id);
create unique index if not exists idx_household_members_unique_user_name
  on public.household_members(user_id, lower(name));

drop trigger if exists trg_household_members_updated_at on public.household_members;
create trigger trg_household_members_updated_at
  before update on public.household_members
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 4. TABLA: categories
-- ============================================================================
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#10b981',
  icon text not null default 'tag',
  type text not null check (type in ('income', 'expense')),
  is_essential boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_categories_user_id on public.categories(user_id);
create unique index if not exists idx_categories_unique_user_name_type
  on public.categories(user_id, lower(name), type);

drop trigger if exists trg_categories_updated_at on public.categories;
create trigger trg_categories_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 5. TABLA: debts
-- ============================================================================
create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  member_id uuid references public.household_members(id) on delete set null,
  name text not null,
  total_amount numeric(14, 2) not null check (total_amount > 0),
  remaining_balance numeric(14, 2) not null check (remaining_balance >= 0),
  interest_rate numeric(6, 3) not null default 0 check (interest_rate >= 0),
  rate_type text not null default 'EA' check (rate_type in ('EA', 'MV')),
  minimum_payment numeric(14, 2) not null default 0 check (minimum_payment >= 0),
  due_day smallint not null check (due_day between 1 and 31),
  allows_partial_installment boolean not null default true,
  term_months smallint check (term_months is null or term_months > 0),
  start_date date,
  status text not null default 'active' check (status in ('active', 'paid', 'paused')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_debts_user_id on public.debts(user_id);
create index if not exists idx_debts_user_status on public.debts(user_id, status);
create index if not exists idx_debts_member_id on public.debts(member_id);

drop trigger if exists trg_debts_updated_at on public.debts;
create trigger trg_debts_updated_at
  before update on public.debts
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 6. TABLA: transactions (soporta Salario, Prima independiente y Extra)
-- ============================================================================
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  member_id uuid references public.household_members(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  debt_id uuid references public.debts(id) on delete set null,
  debt_payment_type text check (debt_payment_type is null or debt_payment_type in ('installment', 'capital')),
  type text not null check (type in ('income', 'expense', 'debt_payment')),
  fund_type text not null default 'salary' check (fund_type in ('salary', 'prima', 'extra')),
  prima_period text,
  is_ant_expense boolean not null default false,
  amount numeric(14, 2) not null check (amount > 0),
  description text not null default '',
  transaction_date date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_date
  on public.transactions(user_id, transaction_date desc);
create index if not exists idx_transactions_user_fund
  on public.transactions(user_id, fund_type, transaction_date desc);
create index if not exists idx_transactions_user_ant
  on public.transactions(user_id, is_ant_expense, transaction_date desc)
  where is_ant_expense = true;
create index if not exists idx_transactions_member_id
  on public.transactions(member_id);
create index if not exists idx_transactions_category_id
  on public.transactions(category_id);
create index if not exists idx_transactions_debt_id
  on public.transactions(debt_id);

drop trigger if exists trg_transactions_updated_at on public.transactions;
create trigger trg_transactions_updated_at
  before update on public.transactions
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 7. TRIGGER: Actualizar remaining_balance y status en debts al registrar/editar/eliminar abonos
-- ============================================================================
create or replace function public.sync_debt_balance_from_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Si es UPDATE o DELETE y la transacción anterior estaba vinculada a una deuda, revertir el abono anterior
  if (tg_op = 'DELETE' or tg_op = 'UPDATE') and old.debt_id is not null then
    update public.debts
    set
      remaining_balance = least(total_amount, remaining_balance + old.amount),
      status = case
        when least(total_amount, remaining_balance + old.amount) > 0 and status = 'paid' then 'active'
        else status
      end,
      updated_at = now()
    where id = old.debt_id
      and user_id = old.user_id;
  end if;

  -- Si es INSERT o UPDATE y la nueva transacción está vinculada a una deuda, descontar del saldo restante
  if (tg_op = 'INSERT' or tg_op = 'UPDATE') and new.debt_id is not null then
    update public.debts
    set
      remaining_balance = greatest(0, remaining_balance - new.amount),
      status = case
        when greatest(0, remaining_balance - new.amount) = 0 then 'paid'
        else status
      end,
      updated_at = now()
    where id = new.debt_id
      and user_id = new.user_id;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_transactions_sync_debt_balance on public.transactions;
create trigger trg_transactions_sync_debt_balance
  after insert or update of amount, debt_id or delete on public.transactions
  for each row execute function public.sync_debt_balance_from_transaction();

-- ============================================================================
-- 8. TABLA: scheduled_payments
-- ============================================================================
create table if not exists public.scheduled_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  member_id uuid references public.household_members(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  debt_id uuid references public.debts(id) on delete set null,
  title text not null,
  amount numeric(14, 2) not null check (amount >= 0),
  fund_type text not null default 'salary' check (fund_type in ('salary', 'prima', 'extra')),
  due_date date not null,
  recurrence text not null default 'once' check (recurrence in ('once', 'weekly', 'biweekly', 'monthly', 'yearly')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'overdue', 'cancelled')),
  reminder_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_scheduled_payments_user_due
  on public.scheduled_payments(user_id, due_date);
create index if not exists idx_scheduled_payments_user_status
  on public.scheduled_payments(user_id, status);
create index if not exists idx_scheduled_payments_member_id
  on public.scheduled_payments(member_id);

drop trigger if exists trg_scheduled_payments_updated_at on public.scheduled_payments;
create trigger trg_scheduled_payments_updated_at
  before update on public.scheduled_payments
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 9. TABLA: budgets
-- ============================================================================
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  month smallint not null check (month between 1 and 12),
  year smallint not null check (year between 2000 and 2100),
  limit_amount numeric(14, 2) not null check (limit_amount > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_budgets_user_category_period unique (user_id, category_id, month, year)
);

create index if not exists idx_budgets_user_period
  on public.budgets(user_id, year, month);

drop trigger if exists trg_budgets_updated_at on public.budgets;
create trigger trg_budgets_updated_at
  before update on public.budgets
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 10. ROW LEVEL SECURITY (RLS) ESTRICTA POR user_id
-- ============================================================================

-- profiles
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own"
  on public.profiles for delete
  using (auth.uid() = id);

-- household_members
alter table public.household_members enable row level security;

drop policy if exists "household_members_select_own" on public.household_members;
create policy "household_members_select_own"
  on public.household_members for select
  using (auth.uid() = user_id);

drop policy if exists "household_members_insert_own" on public.household_members;
create policy "household_members_insert_own"
  on public.household_members for insert
  with check (auth.uid() = user_id);

drop policy if exists "household_members_update_own" on public.household_members;
create policy "household_members_update_own"
  on public.household_members for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "household_members_delete_own" on public.household_members;
create policy "household_members_delete_own"
  on public.household_members for delete
  using (auth.uid() = user_id);

-- categories
alter table public.categories enable row level security;

drop policy if exists "categories_select_own" on public.categories;
create policy "categories_select_own"
  on public.categories for select
  using (auth.uid() = user_id);

drop policy if exists "categories_insert_own" on public.categories;
create policy "categories_insert_own"
  on public.categories for insert
  with check (auth.uid() = user_id);

drop policy if exists "categories_update_own" on public.categories;
create policy "categories_update_own"
  on public.categories for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "categories_delete_own" on public.categories;
create policy "categories_delete_own"
  on public.categories for delete
  using (auth.uid() = user_id);

-- debts
alter table public.debts enable row level security;

drop policy if exists "debts_select_own" on public.debts;
create policy "debts_select_own"
  on public.debts for select
  using (auth.uid() = user_id);

drop policy if exists "debts_insert_own" on public.debts;
create policy "debts_insert_own"
  on public.debts for insert
  with check (auth.uid() = user_id);

drop policy if exists "debts_update_own" on public.debts;
create policy "debts_update_own"
  on public.debts for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "debts_delete_own" on public.debts;
create policy "debts_delete_own"
  on public.debts for delete
  using (auth.uid() = user_id);

-- transactions
alter table public.transactions enable row level security;

drop policy if exists "transactions_select_own" on public.transactions;
create policy "transactions_select_own"
  on public.transactions for select
  using (auth.uid() = user_id);

drop policy if exists "transactions_insert_own" on public.transactions;
create policy "transactions_insert_own"
  on public.transactions for insert
  with check (auth.uid() = user_id);

drop policy if exists "transactions_update_own" on public.transactions;
create policy "transactions_update_own"
  on public.transactions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "transactions_delete_own" on public.transactions;
create policy "transactions_delete_own"
  on public.transactions for delete
  using (auth.uid() = user_id);

-- scheduled_payments
alter table public.scheduled_payments enable row level security;

drop policy if exists "scheduled_payments_select_own" on public.scheduled_payments;
create policy "scheduled_payments_select_own"
  on public.scheduled_payments for select
  using (auth.uid() = user_id);

drop policy if exists "scheduled_payments_insert_own" on public.scheduled_payments;
create policy "scheduled_payments_insert_own"
  on public.scheduled_payments for insert
  with check (auth.uid() = user_id);

drop policy if exists "scheduled_payments_update_own" on public.scheduled_payments;
create policy "scheduled_payments_update_own"
  on public.scheduled_payments for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "scheduled_payments_delete_own" on public.scheduled_payments;
create policy "scheduled_payments_delete_own"
  on public.scheduled_payments for delete
  using (auth.uid() = user_id);

-- budgets
alter table public.budgets enable row level security;

drop policy if exists "budgets_select_own" on public.budgets;
create policy "budgets_select_own"
  on public.budgets for select
  using (auth.uid() = user_id);

drop policy if exists "budgets_insert_own" on public.budgets;
create policy "budgets_insert_own"
  on public.budgets for insert
  with check (auth.uid() = user_id);

drop policy if exists "budgets_update_own" on public.budgets;
create policy "budgets_update_own"
  on public.budgets for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "budgets_delete_own" on public.budgets;
create policy "budgets_delete_own"
  on public.budgets for delete
  using (auth.uid() = user_id);
