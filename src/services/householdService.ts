import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type {
  Household,
  HouseholdAccount,
  HouseholdInvite,
} from '../types/database'

export function formatInviteCode(code: string): string {
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`
  }
  return clean
}

export async function getHouseholdDetails(
  householdId: string,
): Promise<Household | null> {
  if (!isSupabaseConfigured) return null
  const { data, error } = await supabase
    .from('households')
    .select('*')
    .eq('id', householdId)
    .maybeSingle()

  if (error || !data) return null
  return data as Household
}

export async function renameHousehold(
  householdId: string,
  name: string,
): Promise<{ error: string | null }> {
  if (!isSupabaseConfigured) {
    return { error: 'Supabase no está configurado.' }
  }
  const { error } = await supabase
    .from('households')
    .update({ name: name.trim() })
    .eq('id', householdId)

  return { error: error ? error.message : null }
}

export async function getHouseholdAccounts(
  householdId: string,
): Promise<HouseholdAccount[]> {
  if (!isSupabaseConfigured) return []
  const { data, error } = await supabase.rpc('get_household_accounts', {
    p_household_id: householdId,
  })
  if (error || !Array.isArray(data)) return []
  return data as HouseholdAccount[]
}

export async function createHouseholdInvite(
  householdId: string,
): Promise<{ invite: HouseholdInvite | null; error: string | null }> {
  if (!isSupabaseConfigured) {
    return { invite: null, error: 'Supabase no está configurado.' }
  }
  const { data, error } = await supabase.rpc('create_household_invite', {
    p_household_id: householdId,
  })

  if (error) {
    return { invite: null, error: error.message }
  }

  const row = Array.isArray(data) ? data[0] : data
  if (!row?.code) {
    return { invite: null, error: 'No se pudo generar el código.' }
  }

  return {
    invite: { code: row.code as string, expires_at: row.expires_at as string },
    error: null,
  }
}

export async function joinHouseholdByCode(code: string): Promise<{
  householdId: string | null
  householdName: string | null
  error: string | null
}> {
  if (!isSupabaseConfigured) {
    return {
      householdId: null,
      householdName: null,
      error: 'Supabase no está configurado.',
    }
  }

  const { data, error } = await supabase.rpc('join_household_by_code', {
    p_code: code,
  })

  if (error) {
    return { householdId: null, householdName: null, error: error.message }
  }

  const row = Array.isArray(data) ? data[0] : data
  return {
    householdId: (row?.household_id as string) ?? null,
    householdName: (row?.household_name as string) ?? null,
    error: null,
  }
}

export async function removeHouseholdAccount(
  householdId: string,
  targetUserId: string,
): Promise<{ error: string | null }> {
  if (!isSupabaseConfigured) {
    return { error: 'Supabase no está configurado.' }
  }
  const { error } = await supabase.rpc('remove_household_account', {
    p_household_id: householdId,
    p_target_user_id: targetUserId,
  })
  return { error: error ? error.message : null }
}
