-- ============================================================================
-- FinanzasApp - Migración: Calculadora de Mercado y Comparador de Precios
-- Ejecutar en el SQL Editor de Supabase (requiere migration_shared_household.sql)
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. TABLA: grocery_trips (Cuentas / viajes de mercado guardados)
-- ============================================================================
create table if not exists public.grocery_trips (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_id uuid references public.household_members(id) on delete set null,
  store_name text not null default 'Supermercado',
  trip_date date not null default current_date,
  total_amount numeric(14, 2) not null default 0 check (total_amount >= 0),
  transaction_id uuid references public.transactions(id) on delete set null,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_grocery_trips_household_date
  on public.grocery_trips(household_id, trip_date desc);

drop trigger if exists trg_grocery_trips_updated_at on public.grocery_trips;
create trigger trg_grocery_trips_updated_at
  before update on public.grocery_trips
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 2. TABLA: grocery_items (Productos y precios de cada mercado)
-- ============================================================================
create table if not exists public.grocery_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.grocery_trips(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  product_name text not null,
  normalized_name text not null,
  quantity numeric(10, 2) not null default 1 check (quantity > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  total_price numeric(14, 2) not null check (total_price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_grocery_items_trip_id
  on public.grocery_items(trip_id);
create index if not exists idx_grocery_items_household_product
  on public.grocery_items(household_id, normalized_name);

drop trigger if exists trg_grocery_items_updated_at on public.grocery_items;
create trigger trg_grocery_items_updated_at
  before update on public.grocery_items
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 3. POLÍTICAS RLS POR HOGAR COMPARTIDO
-- ============================================================================
alter table public.grocery_trips enable row level security;
alter table public.grocery_items enable row level security;

drop policy if exists "grocery_trips_select_household" on public.grocery_trips;
create policy "grocery_trips_select_household"
  on public.grocery_trips for select
  using (public.is_household_member(household_id));

drop policy if exists "grocery_trips_insert_household" on public.grocery_trips;
create policy "grocery_trips_insert_household"
  on public.grocery_trips for insert
  with check (public.is_household_member(household_id));

drop policy if exists "grocery_trips_update_household" on public.grocery_trips;
create policy "grocery_trips_update_household"
  on public.grocery_trips for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

drop policy if exists "grocery_trips_delete_household" on public.grocery_trips;
create policy "grocery_trips_delete_household"
  on public.grocery_trips for delete
  using (public.is_household_member(household_id));

drop policy if exists "grocery_items_select_household" on public.grocery_items;
create policy "grocery_items_select_household"
  on public.grocery_items for select
  using (public.is_household_member(household_id));

drop policy if exists "grocery_items_insert_household" on public.grocery_items;
create policy "grocery_items_insert_household"
  on public.grocery_items for insert
  with check (public.is_household_member(household_id));

drop policy if exists "grocery_items_update_household" on public.grocery_items;
create policy "grocery_items_update_household"
  on public.grocery_items for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

drop policy if exists "grocery_items_delete_household" on public.grocery_items;
create policy "grocery_items_delete_household"
  on public.grocery_items for delete
  using (public.is_household_member(household_id));
