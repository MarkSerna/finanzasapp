import { db, type SyncOperation, type SyncQueueItem, type SyncTableName } from '../lib/db'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type {
  Budget,
  Category,
  Debt,
  GroceryItem,
  GroceryTrip,
  HouseholdMember,
  ScheduledPayment,
  Transaction,
} from '../types/database'

const UPSERT_ORDER: SyncTableName[] = [
  'household_members',
  'categories',
  'debts',
  'transactions',
  'scheduled_payments',
  'budgets',
  'grocery_trips',
  'grocery_items',
]

const DELETE_ORDER: SyncTableName[] = [...UPSERT_ORDER].reverse()

const inFlightByHousehold = new Map<string, Promise<SyncResult>>()

export interface SyncResult {
  pushed: number
  pulled: number
  errors: string[]
  offline?: boolean
}

export async function enqueueMutation(params: {
  householdId: string
  userId: string
  table: SyncTableName
  operation: SyncOperation
  recordId: string
  payload: Record<string, unknown> | null
}): Promise<void> {
  const { householdId, userId, table, operation, recordId, payload } = params

  await db.transaction('rw', db.sync_queue, async () => {
    const existing = await db.sync_queue
      .where('record_id')
      .equals(recordId)
      .filter((item) => item.household_id === householdId && item.table === table)
      .toArray()

    if (existing.length > 0) {
      const ids = existing
        .map((item) => item.id)
        .filter((id): id is number => id !== undefined)
      await db.sync_queue.bulkDelete(ids)
    }

    await db.sync_queue.add({
      household_id: householdId,
      user_id: userId,
      table,
      operation,
      record_id: recordId,
      payload,
      created_at: new Date().toISOString(),
      retries: 0,
      last_error: null,
    })
  })
}

async function pushQueue(
  householdId: string,
): Promise<{ pushed: number; errors: string[] }> {
  const items = await db.sync_queue
    .where('household_id')
    .equals(householdId)
    .toArray()
  if (items.length === 0) return { pushed: 0, errors: [] }

  const upserts = items
    .filter((i) => i.operation === 'upsert')
    .sort((a, b) => UPSERT_ORDER.indexOf(a.table) - UPSERT_ORDER.indexOf(b.table))

  const deletes = items
    .filter((i) => i.operation === 'delete')
    .sort((a, b) => DELETE_ORDER.indexOf(a.table) - DELETE_ORDER.indexOf(b.table))

  const ordered: SyncQueueItem[] = [...upserts, ...deletes]
  let pushed = 0
  const errors: string[] = []

  for (const item of ordered) {
    if (item.id === undefined) continue

    try {
      if (item.operation === 'upsert' && item.payload) {
        const { error } = await supabase
          .from(item.table)
          .upsert(item.payload, { onConflict: 'id' })

        if (error) {
          if (error.code === '23505') {
            await db.table(item.table).delete(item.record_id)
            await db.sync_queue.delete(item.id)
            continue
          }
          throw new Error(`${error.message}${error.code ? ` (${error.code})` : ''}`)
        }
      } else if (item.operation === 'delete') {
        const { error } = await supabase
          .from(item.table)
          .delete()
          .eq('id', item.record_id)
          .eq('household_id', householdId)

        if (error) {
          throw new Error(`${error.message}${error.code ? ` (${error.code})` : ''}`)
        }
      }

      await db.sync_queue.delete(item.id)
      pushed += 1
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Error desconocido al sincronizar'
      console.warn(`[SyncEngine] ${item.table} (${item.operation}):`, message)
      errors.push(`${item.table} (${item.operation}): ${message}`)
      await db.sync_queue.update(item.id, {
        retries: item.retries + 1,
        last_error: message,
      })
    }
  }

  return { pushed, errors }
}

function normalizeNumber(val: unknown): number {
  const num = Number(val)
  return Number.isFinite(num) ? num : 0
}

function normalizeDebt(row: Debt): Debt {
  return {
    ...row,
    total_amount: normalizeNumber(row.total_amount),
    remaining_balance: normalizeNumber(row.remaining_balance),
    interest_rate: normalizeNumber(row.interest_rate),
    minimum_payment: normalizeNumber(row.minimum_payment),
    due_day: normalizeNumber(row.due_day),
    term_months: row.term_months !== null ? normalizeNumber(row.term_months) : null,
  }
}

function normalizeTransaction(row: Transaction): Transaction {
  return {
    ...row,
    amount: normalizeNumber(row.amount),
  }
}

function normalizeScheduledPayment(row: ScheduledPayment): ScheduledPayment {
  return {
    ...row,
    amount: normalizeNumber(row.amount),
  }
}

function normalizeBudget(row: Budget): Budget {
  return {
    ...row,
    limit_amount: normalizeNumber(row.limit_amount),
    month: normalizeNumber(row.month),
    year: normalizeNumber(row.year),
  }
}

function normalizeGroceryTrip(row: GroceryTrip): GroceryTrip {
  return {
    ...row,
    total_amount: normalizeNumber(row.total_amount),
  }
}

function normalizeGroceryItem(row: GroceryItem): GroceryItem {
  return {
    ...row,
    quantity: normalizeNumber(row.quantity),
    unit_price: normalizeNumber(row.unit_price),
    total_price: normalizeNumber(row.total_price),
  }
}

async function pullFromSupabase(
  householdId: string,
): Promise<{ pulled: number; errors: string[] }> {
  const errors: string[] = []
  let pulled = 0

  const [
    membersRes,
    categoriesRes,
    debtsRes,
    transactionsRes,
    scheduledRes,
    budgetsRes,
    groceryTripsRes,
    groceryItemsRes,
  ] = await Promise.all([
    supabase.from('household_members').select('*').eq('household_id', householdId),
    supabase.from('categories').select('*').eq('household_id', householdId),
    supabase.from('debts').select('*').eq('household_id', householdId),
    supabase.from('transactions').select('*').eq('household_id', householdId),
    supabase.from('scheduled_payments').select('*').eq('household_id', householdId),
    supabase.from('budgets').select('*').eq('household_id', householdId),
    supabase.from('grocery_trips').select('*').eq('household_id', householdId),
    supabase.from('grocery_items').select('*').eq('household_id', householdId),
  ])

  const pendingItems = await db.sync_queue
    .where('household_id')
    .equals(householdId)
    .toArray()
  const pendingByTable = new Map<SyncTableName, Set<string>>()
  for (const table of UPSERT_ORDER) {
    pendingByTable.set(table, new Set())
  }
  for (const item of pendingItems) {
    pendingByTable.get(item.table)?.add(item.record_id)
  }

  async function mergeTable<T extends { id: string; household_id: string }>(
    tableName: SyncTableName,
    remoteRows: T[] | null,
    remoteError: { message: string } | null,
    normalize?: (row: T) => T,
  ) {
    if (remoteError) {
      errors.push(`pull ${tableName}: ${remoteError.message}`)
      return
    }
    const rows = (remoteRows ?? []).map((row) => (normalize ? normalize(row) : row))
    const pendingIds = pendingByTable.get(tableName) ?? new Set<string>()
    const remoteIds = new Set(rows.map((r) => r.id))

    const tableRef = db.table<T, string>(tableName)
    await db.transaction('rw', tableRef, async () => {
      const localRows = await tableRef
        .where('household_id')
        .equals(householdId)
        .toArray()
      const idsToDelete = localRows
        .filter((local) => !remoteIds.has(local.id) && !pendingIds.has(local.id))
        .map((local) => local.id)

      if (idsToDelete.length > 0) {
        await tableRef.bulkDelete(idsToDelete)
      }

      const rowsToPut = rows.filter((r) => !pendingIds.has(r.id))
      if (rowsToPut.length > 0) {
        await tableRef.bulkPut(rowsToPut)
        pulled += rowsToPut.length
      }
    })
  }

  await mergeTable<HouseholdMember>(
    'household_members',
    membersRes.data as HouseholdMember[] | null,
    membersRes.error,
  )
  await mergeTable<Category>(
    'categories',
    categoriesRes.data as Category[] | null,
    categoriesRes.error,
  )
  await mergeTable<Debt>(
    'debts',
    debtsRes.data as Debt[] | null,
    debtsRes.error,
    normalizeDebt,
  )
  await mergeTable<Transaction>(
    'transactions',
    transactionsRes.data as Transaction[] | null,
    transactionsRes.error,
    normalizeTransaction,
  )
  await mergeTable<ScheduledPayment>(
    'scheduled_payments',
    scheduledRes.data as ScheduledPayment[] | null,
    scheduledRes.error,
    normalizeScheduledPayment,
  )
  await mergeTable<Budget>(
    'budgets',
    budgetsRes.data as Budget[] | null,
    budgetsRes.error,
    normalizeBudget,
  )
  // Si las tablas de mercado aún no se han migrado en Supabase, no bloquear el resto del sync
  if (
    !groceryTripsRes.error ||
    !groceryTripsRes.error.message.toLowerCase().includes('does not exist')
  ) {
    await mergeTable<GroceryTrip>(
      'grocery_trips',
      groceryTripsRes.data as GroceryTrip[] | null,
      groceryTripsRes.error,
      normalizeGroceryTrip,
    )
  }
  if (
    !groceryItemsRes.error ||
    !groceryItemsRes.error.message.toLowerCase().includes('does not exist')
  ) {
    await mergeTable<GroceryItem>(
      'grocery_items',
      groceryItemsRes.data as GroceryItem[] | null,
      groceryItemsRes.error,
      normalizeGroceryItem,
    )
  }

  return { pulled, errors }
}

export async function syncHouseholdData(householdId: string): Promise<SyncResult> {
  if (!isSupabaseConfigured || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { pushed: 0, pulled: 0, errors: [], offline: true }
  }

  const existing = inFlightByHousehold.get(householdId)
  if (existing) return existing

  const run = (async (): Promise<SyncResult> => {
    const pushRes = await pushQueue(householdId)
    const pullRes = await pullFromSupabase(householdId)
    const allErrors = [...pushRes.errors, ...pullRes.errors]

    const prevMeta = await db.household_sync_meta.get(householdId)
    await db.household_sync_meta.put({
      household_id: householdId,
      last_synced_at: new Date().toISOString(),
      seeded: prevMeta?.seeded ?? false,
    })

    return {
      pushed: pushRes.pushed,
      pulled: pullRes.pulled,
      errors: allErrors,
    }
  })()

  inFlightByHousehold.set(householdId, run)
  try {
    return await run
  } finally {
    inFlightByHousehold.delete(householdId)
  }
}

export async function clearLocalCacheForHousehold(householdId: string): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.household_members,
      db.categories,
      db.debts,
      db.transactions,
      db.scheduled_payments,
      db.budgets,
      db.grocery_trips,
      db.grocery_items,
      db.sync_queue,
      db.household_sync_meta,
    ],
    async () => {
      await db.household_members.where('household_id').equals(householdId).delete()
      await db.categories.where('household_id').equals(householdId).delete()
      await db.debts.where('household_id').equals(householdId).delete()
      await db.transactions.where('household_id').equals(householdId).delete()
      await db.scheduled_payments.where('household_id').equals(householdId).delete()
      await db.budgets.where('household_id').equals(householdId).delete()
      await db.grocery_trips.where('household_id').equals(householdId).delete()
      await db.grocery_items.where('household_id').equals(householdId).delete()
      await db.sync_queue.where('household_id').equals(householdId).delete()
      await db.household_sync_meta.delete(householdId)
    },
  )
}
