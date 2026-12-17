import { db } from '../lib/db'
import type {
  Budget,
  Category,
  CategoryType,
  Debt,
  DebtPaymentType,
  DebtStatus,
  FundType,
  HouseholdMember,
  RateType,
  RecurrenceType,
  ScheduledPayment,
  ScheduledPaymentStatus,
  Transaction,
  TransactionType,
} from '../types/database'
import { getNextRecurrenceDate, getTodayIso } from '../utils/dates'
import { enqueueMutation } from './syncEngine'

export interface ActorScope {
  householdId: string
  userId: string
}

// ============================================================================
// HOUSEHOLD MEMBERS (Titulares del hogar)
// ============================================================================
export async function saveHouseholdMember(
  scope: ActorScope,
  input: { id?: string; name: string; color: string; is_default?: boolean },
): Promise<HouseholdMember> {
  const now = new Date().toISOString()
  const existing = input.id ? await db.household_members.get(input.id) : undefined
  const record: HouseholdMember = {
    id: existing?.id ?? crypto.randomUUID(),
    household_id: scope.householdId,
    user_id: existing?.user_id ?? scope.userId,
    name: input.name.trim(),
    color: input.color,
    is_default: input.is_default ?? existing?.is_default ?? false,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }

  await db.household_members.put(record)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'household_members',
    operation: 'upsert',
    recordId: record.id,
    payload: record as unknown as Record<string, unknown>,
  })
  return record
}

export async function deleteHouseholdMember(
  scope: ActorScope,
  id: string,
): Promise<void> {
  await db.household_members.delete(id)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'household_members',
    operation: 'delete',
    recordId: id,
    payload: null,
  })
}

// ============================================================================
// CATEGORIES
// ============================================================================
export async function saveCategory(
  scope: ActorScope,
  input: {
    id?: string
    name: string
    color: string
    icon: string
    type: CategoryType
    is_essential: boolean
  },
): Promise<Category> {
  const now = new Date().toISOString()
  const existing = input.id ? await db.categories.get(input.id) : undefined
  const record: Category = {
    id: existing?.id ?? crypto.randomUUID(),
    household_id: scope.householdId,
    user_id: existing?.user_id ?? scope.userId,
    name: input.name.trim(),
    color: input.color,
    icon: input.icon,
    type: input.type,
    is_essential: input.is_essential,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }

  await db.categories.put(record)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'categories',
    operation: 'upsert',
    recordId: record.id,
    payload: record as unknown as Record<string, unknown>,
  })
  return record
}

export async function deleteCategory(scope: ActorScope, id: string): Promise<void> {
  await db.categories.delete(id)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'categories',
    operation: 'delete',
    recordId: id,
    payload: null,
  })
}

// ============================================================================
// DEBTS
// ============================================================================
export async function saveDebt(
  scope: ActorScope,
  input: {
    id?: string
    member_id?: string | null
    name: string
    total_amount: number
    remaining_balance: number
    interest_rate: number
    rate_type: RateType
    minimum_payment: number
    due_day: number
    allows_partial_installment?: boolean
    term_months?: number | null
    start_date?: string | null
    status?: DebtStatus
    notes?: string
  },
): Promise<Debt> {
  const now = new Date().toISOString()
  const existing = input.id ? await db.debts.get(input.id) : undefined
  const safeRemaining = Math.max(0, Math.min(input.total_amount, input.remaining_balance))
  const computedStatus: DebtStatus =
    input.status ?? (safeRemaining === 0 ? 'paid' : 'active')

  const record: Debt = {
    id: existing?.id ?? crypto.randomUUID(),
    household_id: scope.householdId,
    user_id: existing?.user_id ?? scope.userId,
    member_id: input.member_id ?? null,
    name: input.name.trim(),
    total_amount: input.total_amount,
    remaining_balance: safeRemaining,
    interest_rate: input.interest_rate,
    rate_type: input.rate_type,
    minimum_payment: input.minimum_payment,
    due_day: Math.min(31, Math.max(1, Math.round(input.due_day))),
    allows_partial_installment:
      input.allows_partial_installment ??
      existing?.allows_partial_installment ??
      true,
    term_months: input.term_months ?? null,
    start_date: input.start_date || null,
    status: computedStatus,
    notes: input.notes?.trim() ?? '',
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }

  await db.debts.put(record)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'debts',
    operation: 'upsert',
    recordId: record.id,
    payload: record as unknown as Record<string, unknown>,
  })
  return record
}

export async function deleteDebt(scope: ActorScope, id: string): Promise<void> {
  await db.debts.delete(id)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'debts',
    operation: 'delete',
    recordId: id,
    payload: null,
  })
}

// ============================================================================
// TRANSACTIONS
// ============================================================================
async function adjustLocalDebtBalance(debtId: string, delta: number): Promise<void> {
  const debt = await db.debts.get(debtId)
  if (!debt) return
  const nextRemaining = Math.max(0, Math.min(debt.total_amount, debt.remaining_balance + delta))
  const nextStatus: DebtStatus =
    nextRemaining === 0
      ? 'paid'
      : debt.status === 'paid' && nextRemaining > 0
        ? 'active'
        : debt.status

  await db.debts.update(debtId, {
    remaining_balance: nextRemaining,
    status: nextStatus,
    updated_at: new Date().toISOString(),
  })
}

export async function saveTransaction(
  scope: ActorScope,
  input: {
    id?: string
    member_id?: string | null
    category_id?: string | null
    debt_id?: string | null
    debt_payment_type?: DebtPaymentType | null
    type: TransactionType
    fund_type?: FundType
    prima_period?: string | null
    is_ant_expense?: boolean
    amount: number
    description: string
    transaction_date: string
  },
): Promise<Transaction> {
  const now = new Date().toISOString()
  const existing = input.id ? await db.transactions.get(input.id) : undefined

  const record: Transaction = {
    id: existing?.id ?? crypto.randomUUID(),
    household_id: scope.householdId,
    user_id: existing?.user_id ?? scope.userId,
    member_id: input.member_id ?? null,
    category_id: input.category_id ?? null,
    debt_id: input.debt_id ?? null,
    debt_payment_type:
      input.type === 'debt_payment'
        ? (input.debt_payment_type ?? existing?.debt_payment_type ?? 'installment')
        : null,
    type: input.type,
    fund_type: input.fund_type ?? 'salary',
    prima_period:
      (input.fund_type ?? 'salary') === 'prima' ? (input.prima_period ?? null) : null,
    is_ant_expense: input.type === 'expense' ? Boolean(input.is_ant_expense) : false,
    amount: input.amount,
    description: input.description.trim(),
    transaction_date: input.transaction_date,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }

  await db.transaction('rw', [db.transactions, db.debts, db.sync_queue], async () => {
    if (existing?.debt_id) {
      await adjustLocalDebtBalance(existing.debt_id, existing.amount)
    }
    if (record.debt_id) {
      await adjustLocalDebtBalance(record.debt_id, -record.amount)
    }
    await db.transactions.put(record)
  })

  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'transactions',
    operation: 'upsert',
    recordId: record.id,
    payload: record as unknown as Record<string, unknown>,
  })

  return record
}

export async function deleteTransaction(scope: ActorScope, id: string): Promise<void> {
  const existing = await db.transactions.get(id)
  await db.transaction('rw', [db.transactions, db.debts], async () => {
    if (existing?.debt_id) {
      await adjustLocalDebtBalance(existing.debt_id, existing.amount)
    }
    await db.transactions.delete(id)
  })

  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'transactions',
    operation: 'delete',
    recordId: id,
    payload: null,
  })
}

// ============================================================================
// BUDGETS
// ============================================================================
export async function saveBudget(
  scope: ActorScope,
  input: {
    id?: string
    category_id: string
    month: number
    year: number
    limit_amount: number
  },
): Promise<Budget> {
  const now = new Date().toISOString()

  let existing = input.id ? await db.budgets.get(input.id) : undefined
  if (!existing) {
    existing = await db.budgets
      .where('[household_id+year+month]')
      .equals([scope.householdId, input.year, input.month])
      .filter((b) => b.category_id === input.category_id)
      .first()
  }

  const record: Budget = {
    id: existing?.id ?? crypto.randomUUID(),
    household_id: scope.householdId,
    user_id: existing?.user_id ?? scope.userId,
    category_id: input.category_id,
    month: input.month,
    year: input.year,
    limit_amount: input.limit_amount,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }

  await db.budgets.put(record)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'budgets',
    operation: 'upsert',
    recordId: record.id,
    payload: record as unknown as Record<string, unknown>,
  })
  return record
}

export async function deleteBudget(scope: ActorScope, id: string): Promise<void> {
  await db.budgets.delete(id)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'budgets',
    operation: 'delete',
    recordId: id,
    payload: null,
  })
}

// ============================================================================
// SCHEDULED PAYMENTS
// ============================================================================
export async function saveScheduledPayment(
  scope: ActorScope,
  input: {
    id?: string
    member_id?: string | null
    category_id?: string | null
    debt_id?: string | null
    title: string
    amount: number
    fund_type?: FundType
    due_date: string
    recurrence: RecurrenceType
    status?: ScheduledPaymentStatus
    reminder_enabled?: boolean
  },
): Promise<ScheduledPayment> {
  const now = new Date().toISOString()
  const existing = input.id ? await db.scheduled_payments.get(input.id) : undefined

  const record: ScheduledPayment = {
    id: existing?.id ?? crypto.randomUUID(),
    household_id: scope.householdId,
    user_id: existing?.user_id ?? scope.userId,
    member_id: input.member_id ?? null,
    category_id: input.category_id ?? null,
    debt_id: input.debt_id ?? null,
    title: input.title.trim(),
    amount: Math.max(0, input.amount),
    fund_type: input.fund_type ?? 'salary',
    due_date: input.due_date,
    recurrence: input.recurrence,
    status: input.status ?? existing?.status ?? 'pending',
    reminder_enabled: input.reminder_enabled ?? existing?.reminder_enabled ?? true,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }

  await db.scheduled_payments.put(record)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'scheduled_payments',
    operation: 'upsert',
    recordId: record.id,
    payload: record as unknown as Record<string, unknown>,
  })
  return record
}

export async function deleteScheduledPayment(
  scope: ActorScope,
  id: string,
): Promise<void> {
  await db.scheduled_payments.delete(id)
  await enqueueMutation({
    householdId: scope.householdId,
    userId: scope.userId,
    table: 'scheduled_payments',
    operation: 'delete',
    recordId: id,
    payload: null,
  })
}

export async function markScheduledPaymentAsPaid(
  scope: ActorScope,
  payment: ScheduledPayment,
  actualAmount: number,
  primaPeriod?: string | null,
): Promise<void> {
  const paidAmount = actualAmount > 0 ? actualAmount : payment.amount
  if (paidAmount <= 0) {
    throw new Error('Ingresa un monto mayor a 0 para registrar el pago.')
  }

  await saveTransaction(scope, {
    member_id: payment.member_id,
    category_id: payment.category_id,
    debt_id: payment.debt_id,
    type: payment.debt_id ? 'debt_payment' : 'expense',
    fund_type: payment.fund_type,
    prima_period: payment.fund_type === 'prima' ? (primaPeriod ?? null) : null,
    amount: paidAmount,
    description: payment.title,
    transaction_date: getTodayIso(),
  })

  const nextDate = getNextRecurrenceDate(payment.due_date, payment.recurrence)
  if (nextDate) {
    await saveScheduledPayment(scope, {
      ...payment,
      amount: paidAmount,
      due_date: nextDate,
      status: 'pending',
    })
  } else {
    await saveScheduledPayment(scope, {
      ...payment,
      amount: paidAmount,
      status: 'paid',
    })
  }
}
