import type { Debt, Transaction } from '../types/database'

export interface DebtBillingCycle {
  cycleStartExclusiveIso: string
  dueDateIso: string
  dueDate: Date
  daysUntilDue: number
}

export interface DebtCycleStatus {
  allowsPartialInstallment: boolean
  minimumPayment: number
  paidTowardInstallment: number
  paidTowardCapital: number
  remainingInstallment: number
  isInstallmentCovered: boolean
  installmentProgressPct: number
  dueDateIso: string
  daysUntilDue: number
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function buildClampedDate(year: number, monthIndex: number, dueDay: number): Date {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const clamped = Math.min(Math.max(1, Math.round(dueDay || 1)), daysInMonth)
  return new Date(year, monthIndex, clamped, 0, 0, 0, 0)
}

/**
 * Calcula el ciclo de facturación activo para una deuda según su `due_day`.
 * Ejemplo: si `due_day = 30` y hoy es 17 dic -> ciclo es (30 nov, 30 dic].
 * Si `due_day = 5` y hoy es 17 dic -> el 5 dic ya pasó, así que el ciclo activo es (5 dic, 5 ene].
 */
export function getDebtBillingCycle(
  dueDay: number,
  referenceDate = new Date(),
): DebtBillingCycle {
  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    0,
    0,
    0,
    0,
  )

  const currentMonthDue = buildClampedDate(
    today.getFullYear(),
    today.getMonth(),
    dueDay,
  )

  let dueDate: Date
  let prevDueDate: Date

  if (currentMonthDue >= today) {
    dueDate = currentMonthDue
    const prevMonth = today.getMonth() - 1
    const prevYear = prevMonth < 0 ? today.getFullYear() - 1 : today.getFullYear()
    prevDueDate = buildClampedDate(prevYear, (prevMonth + 12) % 12, dueDay)
  } else {
    prevDueDate = currentMonthDue
    const nextMonth = today.getMonth() + 1
    const nextYear = nextMonth > 11 ? today.getFullYear() + 1 : today.getFullYear()
    dueDate = buildClampedDate(nextYear, nextMonth % 12, dueDay)
  }

  const msPerDay = 24 * 60 * 60 * 1000
  const daysUntilDue = Math.round((dueDate.getTime() - today.getTime()) / msPerDay)

  return {
    cycleStartExclusiveIso: toIsoDate(prevDueDate),
    dueDateIso: toIsoDate(dueDate),
    dueDate,
    daysUntilDue,
  }
}

/**
 * Calcula cuánto se ha abonado a la cuota mínima vs. a capital dentro del ciclo
 * de facturación vigente y cuánto falta exactamente por pagar antes de la fecha límite.
 */
export function getDebtCycleStatus(
  debt: Debt,
  transactions: Transaction[],
  referenceDate = new Date(),
): DebtCycleStatus {
  const cycle = getDebtBillingCycle(debt.due_day, referenceDate)
  const allowsPartialInstallment = debt.allows_partial_installment !== false

  let paidTowardInstallment = 0
  let paidTowardCapital = 0

  for (const tx of transactions) {
    if (tx.debt_id !== debt.id || tx.type !== 'debt_payment') continue
    if (
      tx.transaction_date > cycle.cycleStartExclusiveIso &&
      tx.transaction_date <= cycle.dueDateIso
    ) {
      const paymentType = tx.debt_payment_type ?? 'installment'
      if (paymentType === 'capital') {
        paidTowardCapital += tx.amount
      } else {
        paidTowardInstallment += tx.amount
      }
    }
  }

  const minimumPayment = Math.max(0, debt.minimum_payment)
  const effectiveRequired =
    debt.status === 'paid' || debt.remaining_balance <= 0
      ? 0
      : allowsPartialInstallment
        ? Math.max(0, Math.min(debt.remaining_balance, minimumPayment - paidTowardInstallment))
        : paidTowardInstallment >= minimumPayment
          ? 0
          : Math.min(debt.remaining_balance, minimumPayment)

  const isInstallmentCovered =
    debt.status === 'paid' ||
    debt.remaining_balance <= 0 ||
    (minimumPayment > 0 && effectiveRequired <= 0)

  const installmentProgressPct =
    minimumPayment > 0
      ? Math.min(100, (paidTowardInstallment / minimumPayment) * 100)
      : isInstallmentCovered
        ? 100
        : 0

  return {
    allowsPartialInstallment,
    minimumPayment,
    paidTowardInstallment,
    paidTowardCapital,
    remainingInstallment: effectiveRequired,
    isInstallmentCovered,
    installmentProgressPct,
    dueDateIso: cycle.dueDateIso,
    daysUntilDue: cycle.daysUntilDue,
  }
}
