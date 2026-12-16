import { db } from '../lib/db'
import type { FundType, GroceryItem, GroceryTrip } from '../types/database'
import { getCurrentPrimaPeriod, getTodayIso } from '../utils/dates'
import { saveTransaction, type ActorScope } from './financeService'
import { enqueueMutation } from './syncEngine'

export interface DraftCartItem {
  id: string
  product_name: string
  quantity: number
  unit_price: number
}

export interface ProductPriceEntry {
  itemId: string
  tripId: string
  storeName: string
  tripDate: string
  unitPrice: number
  quantity: number
  totalPrice: number
}

export interface ProductPriceComparison {
  normalizedName: string
  displayName: string
  purchaseCount: number
  latestPrice: number
  latestStore: string
  latestDate: string
  bestPrice: number
  bestStore: string
  highestPrice: number
  variationPct: number | null
  history: ProductPriceEntry[]
}

export function normalizeProductName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
}

export async function finalizeGroceryAccount(
  scope: ActorScope,
  params: {
    storeName: string
    tripDate?: string
    items: DraftCartItem[]
    saveHistory: boolean
    registerAsExpense: boolean
    memberId?: string | null
    categoryId?: string | null
    fundType?: FundType
    notes?: string
  },
): Promise<{ tripId: string | null; transactionId: string | null }> {
  const validItems = params.items.filter(
    (item) => item.product_name.trim() && item.quantity > 0 && item.unit_price >= 0,
  )
  const totalAmount = validItems.reduce(
    (acc, item) => acc + item.quantity * item.unit_price,
    0,
  )

  if (validItems.length === 0 || totalAmount <= 0) {
    return { tripId: null, transactionId: null }
  }

  const tripDate = params.tripDate || getTodayIso()
  const storeName = params.storeName.trim() || 'Supermercado'
  let transactionId: string | null = null

  // 1. Si el usuario eligió registrar como gasto en Transacciones
  if (params.registerAsExpense) {
    const fundType = params.fundType ?? 'salary'
    const tx = await saveTransaction(scope, {
      member_id: params.memberId ?? null,
      category_id: params.categoryId ?? null,
      debt_id: null,
      type: 'expense',
      fund_type: fundType,
      prima_period: fundType === 'prima' ? getCurrentPrimaPeriod() : null,
      is_ant_expense: false,
      amount: Math.round(totalAmount * 100) / 100,
      description: `Mercado - ${storeName} (${validItems.length} prod.)`,
      transaction_date: tripDate,
    })
    transactionId = tx.id
  }

  // 2. Si el usuario eligió guardar la cuenta para comparar precios más adelante
  if (!params.saveHistory) {
    return { tripId: null, transactionId }
  }

  const now = new Date().toISOString()
  const trip: GroceryTrip = {
    id: crypto.randomUUID(),
    household_id: scope.householdId,
    user_id: scope.userId,
    member_id: params.memberId ?? null,
    store_name: storeName,
    trip_date: tripDate,
    total_amount: Math.round(totalAmount * 100) / 100,
    transaction_id: transactionId,
    notes: params.notes?.trim() ?? '',
    created_at: now,
    updated_at: now,
  }

  const groceryItems: GroceryItem[] = validItems.map((item) => ({
    id: crypto.randomUUID(),
    trip_id: trip.id,
    household_id: scope.householdId,
    user_id: scope.userId,
    product_name: item.product_name.trim(),
    normalized_name: normalizeProductName(item.product_name),
    quantity: item.quantity,
    unit_price: item.unit_price,
    total_price: Math.round(item.quantity * item.unit_price * 100) / 100,
    created_at: now,
    updated_at: now,
  }))

  await db.transaction('rw', [db.grocery_trips, db.grocery_items], async () => {
    await db.grocery_trips.put(trip)
    await db.grocery_items.bulkPut(groceryItems)
  })

  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'grocery_trips',
    operation: 'upsert',
    recordId: trip.id,
    payload: trip as unknown as Record<string, unknown>,
  })

  for (const item of groceryItems) {
    await enqueueMutation({
      householdId: scope.householdId,
      userId: scope.userId,
      table: 'grocery_items',
      operation: 'upsert',
      recordId: item.id,
      payload: item as unknown as Record<string, unknown>,
    })
  }

  return { tripId: trip.id, transactionId }
}

export async function deleteGroceryTrip(
  scope: ActorScope,
  tripId: string,
): Promise<void> {
  const items = await db.grocery_items.where('trip_id').equals(tripId).toArray()
  await db.transaction('rw', [db.grocery_trips, db.grocery_items], async () => {
    await db.grocery_items.where('trip_id').equals(tripId).delete()
    await db.grocery_trips.delete(tripId)
  })

  for (const item of items) {
    await enqueueMutation({
      householdId: scope.householdId,
      userId: scope.userId,
      table: 'grocery_items',
      operation: 'delete',
      recordId: item.id,
      payload: null,
    })
  }

  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'grocery_trips',
    operation: 'delete',
    recordId: tripId,
    payload: null,
  })
}

export function buildPriceComparisons(
  trips: GroceryTrip[],
  items: GroceryItem[],
): ProductPriceComparison[] {
  const tripMap = new Map(trips.map((t) => [t.id, t]))
  const grouped = new Map<
    string,
    { displayName: string; entries: ProductPriceEntry[] }
  >()

  for (const item of items) {
    const trip = tripMap.get(item.trip_id)
    if (!trip) continue
    const key = item.normalized_name || normalizeProductName(item.product_name)
    if (!key) continue

    const entry: ProductPriceEntry = {
      itemId: item.id,
      tripId: trip.id,
      storeName: trip.store_name,
      tripDate: trip.trip_date,
      unitPrice: item.unit_price,
      quantity: item.quantity,
      totalPrice: item.total_price,
    }

    const existing = grouped.get(key)
    if (existing) {
      existing.entries.push(entry)
    } else {
      grouped.set(key, { displayName: item.product_name, entries: [entry] })
    }
  }

  const results: ProductPriceComparison[] = []
  for (const [normalizedName, group] of grouped) {
    const sorted = [...group.entries].sort((a, b) =>
      b.tripDate.localeCompare(a.tripDate),
    )
    const latest = sorted[0]
    const previous = sorted[1]

    let best = latest
    let highestPrice = latest.unitPrice
    for (const entry of sorted) {
      if (entry.unitPrice < best.unitPrice) best = entry
      if (entry.unitPrice > highestPrice) highestPrice = entry.unitPrice
    }

    const variationPct =
      previous && previous.unitPrice > 0
        ? ((latest.unitPrice - previous.unitPrice) / previous.unitPrice) * 100
        : null

    results.push({
      normalizedName,
      displayName: group.displayName,
      purchaseCount: sorted.length,
      latestPrice: latest.unitPrice,
      latestStore: latest.storeName,
      latestDate: latest.tripDate,
      bestPrice: best.unitPrice,
      bestStore: best.storeName,
      highestPrice,
      variationPct,
      history: sorted,
    })
  }

  return results.sort((a, b) => a.displayName.localeCompare(b.displayName))
}
