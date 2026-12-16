import { db } from '../lib/db'
import type { Category, CategoryType } from '../types/database'
import { enqueueMutation } from './syncEngine'

interface DefaultCategorySeed {
  name: string
  color: string
  icon: string
  type: CategoryType
  is_essential: boolean
}

const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  // Ingresos
  { name: 'Salario', color: '#10b981', icon: 'banknote', type: 'income', is_essential: true },
  { name: 'Horas Extras', color: '#06b6d4', icon: 'briefcase', type: 'income', is_essential: false },
  { name: 'Prima de Servicios', color: '#f59e0b', icon: 'sparkles', type: 'income', is_essential: false },
  { name: 'Otros Ingresos', color: '#14b8a6', icon: 'wallet', type: 'income', is_essential: false },

  // Gastos esenciales
  { name: 'Arriendo / Vivienda', color: '#6366f1', icon: 'home', type: 'expense', is_essential: true },
  { name: 'Servicios / Internet', color: '#3b82f6', icon: 'zap', type: 'expense', is_essential: true },
  { name: 'Mercado', color: '#84cc16', icon: 'shopping-cart', type: 'expense', is_essential: true },
  { name: 'Transporte / Gasolina', color: '#0ea5e9', icon: 'car', type: 'expense', is_essential: true },
  { name: 'Salud / Terapia', color: '#ec4899', icon: 'heart-pulse', type: 'expense', is_essential: true },
  { name: 'Aporte Familiar', color: '#8b5cf6', icon: 'users', type: 'expense', is_essential: true },

  // Gastos no esenciales / deudas / hormiga
  { name: 'Créditos y Deudas', color: '#f43f5e', icon: 'credit-card', type: 'expense', is_essential: false },
  { name: 'Streaming y Suscripciones', color: '#a855f7', icon: 'film', type: 'expense', is_essential: false },
  { name: 'Viajes y Recreación', color: '#f97316', icon: 'plane', type: 'expense', is_essential: false },
  { name: 'Regalos y Otros', color: '#eab308', icon: 'gift', type: 'expense', is_essential: false },
  { name: 'Gastos Hormiga', color: '#fb7185', icon: 'coffee', type: 'expense', is_essential: false },
]

export async function ensureDefaultCategories(
  householdId: string,
  userId: string,
): Promise<boolean> {
  const existingCount = await db.categories
    .where('household_id')
    .equals(householdId)
    .count()
  if (existingCount > 0) {
    const meta = await db.household_sync_meta.get(householdId)
    if (!meta?.seeded) {
      await db.household_sync_meta.put({
        household_id: householdId,
        last_synced_at: meta?.last_synced_at ?? null,
        seeded: true,
      })
    }
    return false
  }

  const now = new Date().toISOString()
  const rows: Category[] = DEFAULT_CATEGORIES.map((seed) => ({
    id: crypto.randomUUID(),
    household_id: householdId,
    user_id: userId,
    name: seed.name,
    color: seed.color,
    icon: seed.icon,
    type: seed.type,
    is_essential: seed.is_essential,
    created_at: now,
    updated_at: now,
  }))

  await db.categories.bulkPut(rows)
  for (const row of rows) {
    await enqueueMutation({
      householdId,
      userId,
      table: 'categories',
      operation: 'upsert',
      recordId: row.id,
      payload: row as unknown as Record<string, unknown>,
    })
  }

  const meta = await db.household_sync_meta.get(householdId)
  await db.household_sync_meta.put({
    household_id: householdId,
    last_synced_at: meta?.last_synced_at ?? null,
    seeded: true,
  })

  return true
}
