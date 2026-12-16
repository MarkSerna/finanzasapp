-- ============================================================================
-- FinanzasApp - Migración a Hogar Compartido con Código de Invitación Temporal
-- Ejecutar completo en el SQL Editor de Supabase (idempotente y preserva datos)
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. NUEVAS TABLAS: households, household_users, household_invites
-- ============================================================================
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Mi Hogar',
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_households_updated_at on public.households;
create trigger trg_households_updated_at
  before update on public.households
  for each row execute function public.set_updated_at();

create table if not exists public.household_users (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create index if not exists idx_household_users_user_id
  on public.household_users(user_id);

create table if not exists public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  code text not null unique,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_household_invites_household
  on public.household_invites(household_id);

-- ============================================================================
-- 2. COLUMNA active_household_id EN profiles Y household_id EN TABLAS FINANCIERAS
-- ============================================================================
alter table public.profiles
  add column if not exists active_household_id uuid references public.households(id) on delete set null;

alter table public.household_members
  add column if not exists household_id uuid references public.households(id) on delete cascade;

alter table public.categories
  add column if not exists household_id uuid references public.households(id) on delete cascade;

alter table public.debts
  add column if not exists household_id uuid references public.households(id) on delete cascade;

alter table public.transactions
  add column if not exists household_id uuid references public.households(id) on delete cascade;

alter table public.scheduled_payments
  add column if not exists household_id uuid references public.households(id) on delete cascade;

alter table public.budgets
  add column if not exists household_id uuid references public.households(id) on delete cascade;

-- ============================================================================
-- 3. MIGRACIÓN AUTOMÁTICA DE USUARIOS Y DATOS EXISTENTES (SIN PERDER NADA)
-- ============================================================================
do $$
declare
  rec record;
  v_household_id uuid;
begin
  for rec in
    select p.id as user_id, p.full_name, p.active_household_id
    from public.profiles p
  loop
    v_household_id := rec.active_household_id;

    if v_household_id is null then
      select hu.household_id into v_household_id
      from public.household_users hu
      where hu.user_id = rec.user_id
      order by hu.joined_at asc
      limit 1;
    end if;

    if v_household_id is null then
      insert into public.households (name, created_by)
      values (
        case
          when coalesce(trim(rec.full_name), '') <> '' then 'Hogar de ' || trim(rec.full_name)
          else 'Mi Hogar'
        end,
        rec.user_id
      )
      returning id into v_household_id;

      insert into public.household_users (household_id, user_id, role)
      values (v_household_id, rec.user_id, 'owner')
      on conflict (household_id, user_id) do nothing;
    end if;

    update public.profiles
    set active_household_id = v_household_id
    where id = rec.user_id and active_household_id is null;

    update public.household_members set household_id = v_household_id where user_id = rec.user_id and household_id is null;
    update public.categories set household_id = v_household_id where user_id = rec.user_id and household_id is null;
    update public.debts set household_id = v_household_id where user_id = rec.user_id and household_id is null;
    update public.transactions set household_id = v_household_id where user_id = rec.user_id and household_id is null;
    update public.scheduled_payments set household_id = v_household_id where user_id = rec.user_id and household_id is null;
    update public.budgets set household_id = v_household_id where user_id = rec.user_id and household_id is null;
  end loop;
end $$;

-- Asegurar NOT NULL en household_id tras back-fill
alter table public.household_members alter column household_id set not null;
alter table public.categories alter column household_id set not null;
alter table public.debts alter column household_id set not null;
alter table public.transactions alter column household_id set not null;
alter table public.scheduled_payments alter column household_id set not null;
alter table public.budgets alter column household_id set not null;

-- Actualizar índices y restricciones únicas por household_id
drop index if exists public.idx_household_members_unique_user_name;
create unique index if not exists idx_household_members_unique_household_name
  on public.household_members(household_id, lower(name));
create index if not exists idx_household_members_household_id
  on public.household_members(household_id);

drop index if exists public.idx_categories_unique_user_name_type;
create unique index if not exists idx_categories_unique_household_name_type
  on public.categories(household_id, lower(name), type);
create index if not exists idx_categories_household_id
  on public.categories(household_id);

create index if not exists idx_debts_household_status
  on public.debts(household_id, status);

create index if not exists idx_transactions_household_date
  on public.transactions(household_id, transaction_date desc);

create index if not exists idx_scheduled_payments_household_due
  on public.scheduled_payments(household_id, due_date);

alter table public.budgets drop constraint if exists uq_budgets_user_category_period;
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'uq_budgets_household_category_period'
  ) then
    alter table public.budgets
      add constraint uq_budgets_household_category_period
      unique (household_id, category_id, month, year);
  end if;
end $$;
create index if not exists idx_budgets_household_period
  on public.budgets(household_id, year, month);

-- ============================================================================
-- 4. ACTUALIZAR TRIGGER DE NUEVO USUARIO (CREA PERFIL + HOGAR POR DEFECTO)
-- ============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_currency text;
  v_full_name text;
  v_household_id uuid;
begin
  v_currency := coalesce(new.raw_user_meta_data ->> 'currency', 'COP');
  v_full_name := coalesce(new.raw_user_meta_data ->> 'full_name', '');

  insert into public.households (name, created_by)
  values (
    case
      when trim(v_full_name) <> '' then 'Hogar de ' || trim(v_full_name)
      else 'Mi Hogar'
    end,
    new.id
  )
  returning id into v_household_id;

  insert into public.household_users (household_id, user_id, role)
  values (v_household_id, new.id, 'owner')
  on conflict (household_id, user_id) do nothing;

  insert into public.profiles (id, full_name, currency, locale, ant_expense_threshold, active_household_id)
  values (
    new.id,
    v_full_name,
    v_currency,
    case
      when v_currency = 'USD' then 'en-US'
      when v_currency = 'EUR' then 'es-ES'
      when v_currency = 'MXN' then 'es-MX'
      else 'es-CO'
    end,
    case
      when v_currency in ('USD', 'EUR') then 10
      when v_currency = 'MXN' then 150
      else 30000
    end,
    v_household_id
  )
  on conflict (id) do update
    set active_household_id = coalesce(public.profiles.active_household_id, excluded.active_household_id);

  return new;
end;
$$;

-- ============================================================================
-- 5. ACTUALIZAR TRIGGER DE ABONOS A DEUDAS (POR household_id)
-- ============================================================================
create or replace function public.sync_debt_balance_from_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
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
      and household_id = old.household_id;
  end if;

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
      and household_id = new.household_id;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- ============================================================================
-- 6. HELPER DE SEGURIDAD RLS: is_household_member
-- ============================================================================
create or replace function public.is_household_member(target_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_users hu
    where hu.household_id = target_household_id
      and hu.user_id = auth.uid()
  );
$$;

-- ============================================================================
-- 7. POLÍTICAS RLS POR HOGAR COMPARTIDO
-- ============================================================================

-- households
alter table public.households enable row level security;

drop policy if exists "households_select_member" on public.households;
create policy "households_select_member"
  on public.households for select
  using (public.is_household_member(id));

drop policy if exists "households_update_owner" on public.households;
create policy "households_update_owner"
  on public.households for update
  using (
    exists (
      select 1 from public.household_users hu
      where hu.household_id = id and hu.user_id = auth.uid() and hu.role = 'owner'
    )
  );

-- household_users
alter table public.household_users enable row level security;

drop policy if exists "household_users_select_member" on public.household_users;
create policy "household_users_select_member"
  on public.household_users for select
  using (public.is_household_member(household_id));

-- household_invites
alter table public.household_invites enable row level security;

drop policy if exists "household_invites_select_member" on public.household_invites;
create policy "household_invites_select_member"
  on public.household_invites for select
  using (public.is_household_member(household_id));

-- Reemplazar políticas en las 6 tablas financieras para acceso compartido por hogar
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'household_members',
    'categories',
    'debts',
    'transactions',
    'scheduled_payments',
    'budgets'
  ]
  loop
    execute format('drop policy if exists "%s_select_own" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_insert_own" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_update_own" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_delete_own" on public.%I', tbl, tbl);

    execute format('drop policy if exists "%s_select_household" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_insert_household" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_update_household" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_delete_household" on public.%I', tbl, tbl);

    execute format(
      'create policy "%s_select_household" on public.%I for select using (public.is_household_member(household_id))',
      tbl, tbl
    );
    execute format(
      'create policy "%s_insert_household" on public.%I for insert with check (public.is_household_member(household_id))',
      tbl, tbl
    );
    execute format(
      'create policy "%s_update_household" on public.%I for update using (public.is_household_member(household_id)) with check (public.is_household_member(household_id))',
      tbl, tbl
    );
    execute format(
      'create policy "%s_delete_household" on public.%I for delete using (public.is_household_member(household_id))',
      tbl, tbl
    );
  end loop;
end $$;

-- ============================================================================
-- 8. RPCs SEGURAS PARA INVITAR, UNIRSE Y CONSULTAR MIEMBROS DEL HOGAR
-- ============================================================================

-- Generar código temporal de 8 caracteres (válido 24h, 1 solo uso)
create or replace function public.create_household_invite(p_household_id uuid)
returns table(code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text := '';
  v_i int;
  v_expires timestamptz := now() + interval '24 hours';
begin
  if not public.is_household_member(p_household_id) then
    raise exception 'No tienes permiso para invitar a este hogar.';
  end if;

  -- Generar código único de 8 caracteres
  loop
    v_code := '';
    for v_i in 1..8 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.household_invites hi where hi.code = v_code);
  end loop;

  insert into public.household_invites (household_id, code, created_by, expires_at)
  values (p_household_id, v_code, auth.uid(), v_expires);

  return query select v_code, v_expires;
end;
$$;

-- Unirse a un hogar existente usando el código temporal
create or replace function public.join_household_by_code(p_code text)
returns table(household_id uuid, household_name text)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_clean_code text;
  v_invite record;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión primero.';
  end if;

  v_clean_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));

  select * into v_invite
  from public.household_invites hi
  where hi.code = v_clean_code
  for update;

  if not found then
    raise exception 'Código de invitación inválido.';
  end if;

  if v_invite.used_at is not null then
    raise exception 'Este código ya fue utilizado.';
  end if;

  if v_invite.expires_at < now() then
    raise exception 'Este código ha expirado. Solicita uno nuevo.';
  end if;

  insert into public.household_users (household_id, user_id, role)
  values (v_invite.household_id, auth.uid(), 'member')
  on conflict on constraint household_users_pkey do nothing;

  update public.household_invites hi
  set used_by = auth.uid(), used_at = now()
  where hi.id = v_invite.id;

  update public.profiles p
  set active_household_id = v_invite.household_id
  where p.id = auth.uid();

  select h.name into v_name
  from public.households h
  where h.id = v_invite.household_id;

  return query select v_invite.household_id, coalesce(v_name, 'Hogar Compartido');
end;
$$;

-- Listar cuentas vinculadas a un hogar (solo visible para miembros de ese hogar)
create or replace function public.get_household_accounts(p_household_id uuid)
returns table(user_id uuid, full_name text, role text, joined_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_household_member(p_household_id) then
    raise exception 'No tienes acceso a este hogar.';
  end if;

  return query
  select
    hu.user_id,
    coalesce(nullif(trim(p.full_name), ''), 'Usuario') as full_name,
    hu.role,
    hu.joined_at
  from public.household_users hu
  left join public.profiles p on p.id = hu.user_id
  where hu.household_id = p_household_id
  order by hu.joined_at asc;
end;
$$;

-- Desvincular a un miembro (solo el dueño puede hacerlo)
create or replace function public.remove_household_account(p_household_id uuid, p_target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fallback_household uuid;
begin
  if not exists (
    select 1 from public.household_users hu
    where hu.household_id = p_household_id
      and hu.user_id = auth.uid()
      and hu.role = 'owner'
  ) then
    raise exception 'Solo el administrador del hogar puede desvincular cuentas.';
  end if;

  if p_target_user_id = auth.uid() then
    raise exception 'No puedes desvincularte a ti mismo como administrador.';
  end if;

  delete from public.household_users
  where household_id = p_household_id and user_id = p_target_user_id;

  -- Devolver al usuario desvinculado a su hogar propio si existe
  select hu.household_id into v_fallback_household
  from public.household_users hu
  where hu.user_id = p_target_user_id
  order by hu.joined_at asc
  limit 1;

  update public.profiles
  set active_household_id = v_fallback_household
  where id = p_target_user_id and active_household_id = p_household_id;
end;
$$;
