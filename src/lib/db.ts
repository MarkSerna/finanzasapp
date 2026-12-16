import Dexie, { type EntityTable } from 'dexie'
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

export type SyncTableName =
  | 'household_members'
  | 'categories'
  | 'debts'
  | 'transactions'
  | 'scheduled_payments'
  | 'budgets'
  | 'grocery_trips'
  | 'grocery_items'

export type SyncOperation = 'upsert' | 'delete'

export interface SyncQueueItem {
  id?: number
  household_id: string
  user_id: string
  table: SyncTableName
  operation: SyncOperation
  record_id: string
  payload: Record<string, unknown> | null
  created_at: string
  retries: number
  last_error: string | null
}

export interface SyncMeta {
  household_id: string
  last_synced_at: string | null
  seeded: boolean
}

class FinanzasAppDB extends Dexie {
  household_members!: EntityTable<HouseholdMember, 'id'>
  categories!: EntityTable<Category, 'id'>
  debts!: EntityTable<Debt, 'id'>
  transactions!: EntityTable<Transaction, 'id'>
  scheduled_payments!: EntityTable<ScheduledPayment, 'id'>
  budgets!: EntityTable<Budget, 'id'>
  grocery_trips!: EntityTable<GroceryTrip, 'id'>
  grocery_items!: EntityTable<GroceryItem, 'id'>
  sync_queue!: EntityTable<SyncQueueItem, 'id'>
  household_sync_meta!: EntityTable<SyncMeta, 'household_id'>

  constructor() {
    super('FinanzasAppDB')
    this.version(1).stores({
      household_members: 'id, user_id, name, updated_at',
      categories: 'id, user_id, type, name, updated_at',
      debts: 'id, user_id, member_id, status, due_day, updated_at',
      transactions:
        'id, user_id, member_id, category_id, debt_id, type, fund_type, is_ant_expense, transaction_date, updated_at',
      scheduled_payments:
        'id, user_id, member_id, category_id, debt_id, status, due_date, updated_at',
      budgets: 'id, user_id, category_id, [user_id+year+month], updated_at',
      sync_queue: '++id, user_id, table, record_id, created_at',
      sync_meta: 'user_id',
    })

    this.version(2).stores({
      household_members: 'id, household_id, user_id, name, updated_at',
      categories: 'id, household_id, user_id, type, name, updated_at',
      debts: 'id, household_id, user_id, member_id, status, due_day, updated_at',
      transactions:
        'id, household_id, user_id, member_id, category_id, debt_id, type, fund_type, is_ant_expense, transaction_date, updated_at',
      scheduled_payments:
        'id, household_id, user_id, member_id, category_id, debt_id, status, due_date, updated_at',
      budgets:
        'id, household_id, user_id, category_id, [household_id+year+month], updated_at',
      sync_queue: '++id, household_id, user_id, table, record_id, created_at',
      sync_meta: null,
      household_sync_meta: 'household_id',
    })

    this.version(3).stores({
      household_members: 'id, household_id, user_id, name, updated_at',
      categories: 'id, household_id, user_id, type, name, updated_at',
      debts: 'id, household_id, user_id, member_id, status, due_day, updated_at',
      transactions:
        'id, household_id, user_id, member_id, category_id, debt_id, type, fund_type, is_ant_expense, transaction_date, updated_at',
      scheduled_payments:
        'id, household_id, user_id, member_id, category_id, debt_id, status, due_date, updated_at',
      budgets:
        'id, household_id, user_id, category_id, [household_id+year+month], updated_at',
      grocery_trips: 'id, household_id, user_id, store_name, trip_date, updated_at',
      grocery_items:
        'id, trip_id, household_id, user_id, normalized_name, updated_at',
      sync_queue: '++id, household_id, user_id, table, record_id, created_at',
      household_sync_meta: 'household_id',
    })
  }
}

export const db = new FinanzasAppDB()
