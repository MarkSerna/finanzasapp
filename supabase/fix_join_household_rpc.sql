-- ============================================================================
-- Parche rápido: corrige el error "column reference household_id is ambiguous"
-- en la función RPC join_household_by_code.
-- Ejecutar en Supabase -> SQL Editor.
-- ============================================================================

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
